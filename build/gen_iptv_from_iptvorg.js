/*
 * gen_iptv_from_iptvorg.js — snapshot the iptv-org catalogue into
 * cpp/iptvorg_channels.js, which build/gen_iptv_json.js merges after the
 * hand-maintained list in cpp/iptvchannels.js.
 *
 * Usage:
 *   node build/gen_iptv_from_iptvorg.js [project_root]
 *   node build/gen_iptv_from_iptvorg.js [project_root] --channels channels.csv --streams streams.json
 *
 * Without --channels/--streams the script downloads the current snapshot:
 *   https://raw.githubusercontent.com/iptv-org/database/master/data/channels.csv
 *   https://iptv-org.github.io/api/streams.json
 *
 * The generated file is committed, so a build without network still works.
 * The database repo only carries channel metadata; stream URLs come from the
 * API (built from the iptv-org/iptv playlists).
 *
 * Filtering rules:
 *   - closed channels are dropped,
 *   - streams that need a specific Referer/User-Agent are dropped (a <video>
 *     element cannot send them),
 *   - DASH (.mpd) and other formats the player cannot use are dropped,
 *   - duplicate URLs are kept once, and are merged into a channel that has
 *     the same name in cpp/iptvchannels.js by gen_iptv_json.js.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const root = process.argv[2] || path.join(__dirname, "..");
const args = process.argv.slice(2);
const outputPath = path.join(root, "cpp", "iptvorg_channels.js");

const CHANNELS_URL = "https://raw.githubusercontent.com/iptv-org/database/master/data/channels.csv";
const STREAMS_URL = "https://iptv-org.github.io/api/streams.json";

function argValue(name) {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : null;
}

// Minimal RFC 4180 parser: quoted fields, doubled quotes, embedded commas and
// newlines. The database uses commas inside quoted names.
function parseCSV(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < text.length; ++i) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    ++i;
                } else {
                    quoted = false;
                }
            } else {
                field += ch;
            }
        } else if (ch === '"') {
            quoted = true;
        } else if (ch === ",") {
            row.push(field);
            field = "";
        } else if (ch === "\n") {
            if (field.endsWith("\r")) field = field.slice(0, -1);
            row.push(field);
            rows.push(row);
            row = [];
            field = "";
        } else {
            field += ch;
        }
    }
    if (field !== "" || row.length) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}

async function fetchText(url) {
    let lastError;
    for (let attempt = 0; attempt !== 4; ++attempt) {
        try {
            const res = await fetch(url, {
                headers: { "user-agent": "pwa-player-catalogue-generator/1.0" }
            });
            if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
            return await res.text();
        } catch (err) {
            lastError = err;
            await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
        }
    }
    throw lastError;
}

function loadInputs() {
    const channelsPath = argValue("--channels");
    const streamsPath = argValue("--streams");
    if (channelsPath && streamsPath) {
        return {
            channelsCSV: fs.readFileSync(channelsPath, "utf8"),
            streamsJSON: fs.readFileSync(streamsPath, "utf8"),
            channelsSource: path.resolve(channelsPath),
            streamsSource: path.resolve(streamsPath)
        };
    }
    return (async () => ({
        channelsCSV: await fetchText(CHANNELS_URL),
        streamsJSON: await fetchText(STREAMS_URL),
        channelsSource: CHANNELS_URL,
        streamsSource: STREAMS_URL
    }))();
}

function streamIsUsable(stream) {
    if (!stream || typeof stream.url !== "string") return false;
    const url = stream.url.trim();
    if (!/^https?:\/\//i.test(url)) return false;
    // A <video> element cannot attach the headers these streams expect.
    if (stream.referrer || stream.user_agent) return false;
    const pathname = (() => {
        try {
            return new URL(url).pathname.toLowerCase();
        } catch (e) {
            return url.toLowerCase();
        }
    })();
    if (/\.(mpd|flv|smil|m3u|pls)$/.test(pathname)) return false;
    return true;
}

function main() {
    Promise.resolve(loadInputs()).then(({ channelsCSV, streamsJSON, channelsSource, streamsSource }) => {
        const csvRows = parseCSV(channelsCSV);
        if (csvRows.length === 0) throw new Error("channels.csv is empty");
        const header = csvRows[0];
        const column = Object.fromEntries(header.map((name, i) => [name, i]));
        for (const required of ["id", "name", "country", "is_nsfw", "closed"]) {
            if (column[required] === undefined) {
                throw new Error(`channels.csv is missing the "${required}" column`);
            }
        }

        const metadata = new Map();
        for (const row of csvRows.slice(1)) {
            const id = row[column.id];
            if (!id) continue;
            metadata.set(id, {
                id,
                name: (row[column.name] || "").trim(),
                country: (row[column.country] || "").trim(),
                nsfw: (row[column.is_nsfw] || "").trim().toUpperCase() === "TRUE",
                closed: (row[column.closed] || "").trim() !== ""
            });
        }

        const streams = JSON.parse(streamsJSON);
        if (!Array.isArray(streams)) throw new Error("streams.json is not an array");

        // Group every stream under its channel id, or under its title when the
        // API could not match it to a database channel.
        const groups = new Map();
        const seenUrls = new Set();
        let skippedClosed = 0;
        let skippedUnusable = 0;
        for (const stream of streams) {
            if (!streamIsUsable(stream)) {
                ++skippedUnusable;
                continue;
            }
            const meta = stream.channel ? metadata.get(stream.channel) : null;
            if (meta && meta.closed) {
                ++skippedClosed;
                continue;
            }
            const key = stream.channel ? `id:${stream.channel}` : `title:${stream.title || stream.url}`;
            let group = groups.get(key);
            if (!group) {
                const name = (meta && meta.name) || (stream.title || "").trim() || stream.channel || "Unknown channel";
                group = {
                    name,
                    country: (meta && meta.country) || "",
                    nsfw: !!(meta && meta.nsfw),
                    urls: []
                };
                groups.set(key, group);
            }
            const url = stream.url.trim();
            if (seenUrls.has(url)) continue;
            seenUrls.add(url);
            group.urls.push(url);
        }

        const channels = [...groups.values()]
            .filter((group) => group.urls.length !== 0)
            .sort((a, b) => {
                const an = a.name.toLowerCase();
                const bn = b.name.toLowerCase();
                return an < bn ? -1 : an > bn ? 1 : 0;
            });

        const lines = [];
        lines.push("// Generated by build/gen_iptv_from_iptvorg.js — DO NOT EDIT.");
        lines.push("// Sources:");
        lines.push(`//   ${channelsSource}`);
        lines.push(`//   ${streamsSource}`);
        lines.push(`// Snapshot: ${new Date().toISOString()}`);
        lines.push(`// channels: ${channels.length}, urls: ${seenUrls.size}`);
        lines.push("export const iptvOrgChannels = [");
        for (const ch of channels) {
            const props = [`name: ${JSON.stringify(ch.name)}`];
            if (ch.nsfw) props.push("nsfw: true");
            if (ch.urls.length === 1) {
                props.push(`url: ${JSON.stringify(ch.urls[0])}`);
            } else {
                props.push(`urls: [${ch.urls.map((url) => JSON.stringify(url)).join(", ")}]`);
            }
            lines.push(`  { ${props.join(", ")} },`);
        }
        lines.push("];");
        lines.push("");
        fs.writeFileSync(outputPath, lines.join("\n"), "utf8");

        console.log(`iptv-org snapshot: ${channels.length} channels, ${seenUrls.size} urls`);
        console.log(`skipped: ${skippedClosed} closed, ${skippedUnusable} unusable/header-bound`);
        console.log("WROTE:", outputPath);
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}

main();
