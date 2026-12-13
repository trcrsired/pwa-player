/*
 * gen_radio_from_radiobrowser.js — snapshot a global radio catalogue from the
 * community radio-browser.info database into cpp/radiochannels.js.
 *
 * Usage:
 *   node build/gen_radio_from_radiobrowser.js [project_root]
 *
 * The API is queried per country for the most-clicked working stations, so the
 * result covers the whole globe instead of only the handful of very large
 * stations that dominate a global "top N" list. The generated file is
 * committed; builds and tests never touch the network.
 *
 * Filtering rules:
 *   - only stations whose last check succeeded (hidebroken=true + lastcheckok),
 *   - only direct audio streams (MP3/AAC/OGG/OPUS), not HLS or playlist files,
 *   - at most RADIO_PER_COUNTRY stations per country, deduplicated by URL.
 *
 * Licensing: radio-browser.info data is published under CC0.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const root = process.argv[2] || path.join(__dirname, "..");
const outputPath = path.join(root, "cpp", "radiochannels.js");

const API = "https://de1.api.radio-browser.info";
// Default per-country quota; China's catalogue is mostly HLS, and the major
// national/provincial stations all live there, so it gets a larger quota.
const RADIO_PER_COUNTRY = 6;
const RADIO_PER_COUNTRY_OVERRIDES = { CN: 20 };
const REQUESTS_PER_COUNTRY = 25;
const REQUEST_OVERRIDES = { CN: 200 };
const CONCURRENCY = 4;
const ALLOWED_CODECS = new Set(["MP3", "AAC", "AAC+", "OGG", "OPUS"]);
const MAX_URLS_PER_STATION = 3;

async function fetchJSON(url) {
    let lastError;
    for (let attempt = 0; attempt !== 4; ++attempt) {
        try {
            const res = await fetch(url, {
                headers: { "user-agent": "pwa-player-catalogue-generator/1.0" }
            });
            if (res.status === 429) throw new Error(`${url}: HTTP 429`);
            if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
            return await res.json();
        } catch (err) {
            lastError = err;
            await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
        }
    }
    throw lastError;
}

function cleanName(name) {
    return (name || "").replace(/\s+/g, " ").trim();
}

function usable(station, country) {
    if (!station || station.lastcheckok !== 1) return false;
    const codec = (station.codec || "").toUpperCase();
    const hls = station.hls === 1 || station.hls === "1";
    // Other countries keep the direct-audio rule; CN accepts HLS because the
    // national (CNR/CRI) and most provincial feeds are HLS-only there.
    if (country === "CN") {
        if (!hls && !ALLOWED_CODECS.has(codec)) return false;
    } else if (hls || !ALLOWED_CODECS.has(codec)) {
        return false;
    }
    const url = (station.url_resolved || station.url || "").trim();
    if (!/^https?:\/\//i.test(url)) return false;
    let pathname;
    try {
        pathname = new URL(url).pathname.toLowerCase();
    } catch (e) {
        pathname = url.toLowerCase();
    }
    // Playlist wrappers are not audio; a direct .m3u8 is allowed for CN.
    if (/\.(mpd|pls|m3u|asx)$/.test(pathname)) return false;
    if (country !== "CN" && /\.m3u8$/.test(pathname)) return false;
    return !!cleanName(station.name);
}

async function main() {
    const countries = await fetchJSON(`${API}/json/countries`);
    if (!Array.isArray(countries)) throw new Error("countries response is not an array");
    const targets = countries
        .filter((c) => c && c.iso_3166_1 && typeof c.stationcount === "number" && c.stationcount > 0)
        .sort((a, b) => a.iso_3166_1.localeCompare(b.iso_3166_1));

    const stations = [];
    const seenUrls = new Set();
    let next = 0;

    async function worker() {
        while (next < targets.length) {
            const country = targets[next++];
            const code = country.iso_3166_1;
            const limit = REQUEST_OVERRIDES[code] || REQUESTS_PER_COUNTRY;
            const perCountry = RADIO_PER_COUNTRY_OVERRIDES[code] || RADIO_PER_COUNTRY;
            const url = `${API}/json/stations/search?countrycode=${encodeURIComponent(code)}` +
                `&hidebroken=true&order=clickcount&reverse=true&limit=${limit}`;
            let list;
            try {
                list = await fetchJSON(url);
            } catch (err) {
                console.warn(`skipping ${code}: ${err.message}`);
                continue;
            }
            if (!Array.isArray(list)) continue;

            // Group the same station's alternative streams under one row so
            // e.g. CNR-1's MP3 and HLS mirrors do not appear twice.
            const grouped = new Map();
            for (const station of list) {
                if (!usable(station, code)) continue;
                const stationUrl = (station.url_resolved || station.url).trim();
                if (seenUrls.has(stationUrl)) continue;
                const name = cleanName(station.name);
                const key = name.toLowerCase();
                let group = grouped.get(key);
                if (!group) {
                    group = { name, urls: [] };
                    grouped.set(key, group);
                }
                if (group.urls.length >= MAX_URLS_PER_STATION) continue;
                seenUrls.add(stationUrl);
                group.urls.push(stationUrl);
            }

            let taken = 0;
            for (const group of grouped.values()) {
                if (taken === perCountry) break;
                stations.push({
                    name: group.name,
                    country: code,
                    urls: group.urls
                });
                ++taken;
            }
        }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

    stations.sort((a, b) => {
        const an = a.name.toLowerCase();
        const bn = b.name.toLowerCase();
        if (an !== bn) return an < bn ? -1 : 1;
        return a.country.localeCompare(b.country);
    });

    const lines = [];
    lines.push("// Generated by build/gen_radio_from_radiobrowser.js — DO NOT EDIT.");
    lines.push("// Source: https://www.radio-browser.info (CC0)");
    lines.push(`// Snapshot: ${new Date().toISOString()}`);
    lines.push(`// stations: ${stations.length}, countries: ${new Set(stations.map((s) => s.country)).size}`);
    lines.push("export const radioChannels = [");
    let urlCount = 0;
    for (const station of stations) {
        const name = `Radio - ${station.name} (${station.country})`;
        const urls = station.urls || [station.url];
        urlCount += urls.length;
        if (urls.length === 1) {
            lines.push(`  { name: ${JSON.stringify(name)}, radio: true, url: ${JSON.stringify(urls[0])} },`);
        } else {
            lines.push(`  { name: ${JSON.stringify(name)}, radio: true, urls: [${urls.map((u) => JSON.stringify(u)).join(", ")}] },`);
        }
    }
    lines.push("];");
    lines.push("");
    fs.writeFileSync(outputPath, lines.join("\n"), "utf8");

    console.log(`Radio snapshot: ${stations.length} stations, ${urlCount} urls, across ` +
        `${new Set(stations.map((s) => s.country)).size} countries`);
    console.log("WROTE:", outputPath);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
