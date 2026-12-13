/*
 * gen_iptv_json.js — merge the channel data sources into the JSON catalogue
 * that the app fetches on demand and hands to pwaplayer.wasm.
 *
 * Usage:
 *   node build/gen_iptv_json.js <project_root>
 *   node build/gen_iptv_json.js <project_root> --check
 *
 * Inputs (plain data modules, never shipped to the browser):
 *   cpp/iptvchannels.js       hand-maintained channels (first, order kept)
 *   cpp/iptvorg_channels.js   generated iptv-org snapshot (TV)
 *   cpp/radiochannels.js      generated radio-browser snapshot (radio)
 * Output:
 *   source/iptvchannels.json  (the build copies it to docs/)
 *
 * Catalogues are merged in that order. A generated channel whose name matches
 * a hand-maintained one only contributes URLs the curated list does not have
 * yet, so Fox News from iptv-org does not create a second "Fox News" row.
 *
 * The file is deterministic (no timestamp) so --check can compare it byte for
 * byte and the committed JSON stays reviewable.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const root = process.argv[2] && !process.argv[2].startsWith("--")
    ? process.argv[2]
    : path.join(__dirname, "..");
const checkOnly = process.argv.includes("--check");
const outputPath = path.join(root, "source", "iptvchannels.json");

function loadChannels(file, exportName) {
    if (!fs.existsSync(file)) {
        console.warn(`missing data file, skipping: ${file}`);
        return [];
    }
    const source = fs.readFileSync(file, "utf8");
    const body = source
        .replace(/^(?:\s*\/\/[^\n]*\n)+/, "")
        .replace(new RegExp(`export\\s+const\\s+${exportName}\\s*=`), "return ");
    // The data files are plain object/array literals; evaluating them is safe
    // and avoids hand writing a parser that would drift from the syntax.
    return new Function(body)();
}

function channelUrls(ch) {
    return Array.isArray(ch.urls) ? ch.urls : (ch.url ? [ch.url] : []);
}

function normalizeName(name) {
    return (name || "").trim().toLowerCase().replace(/\s+/g, " ");
}

// Channel names come from third-party databases; drop control characters and
// collapse whitespace so the rendered DOM never gets a raw NUL/newline.
function cleanName(name) {
    return (name || "")
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

// Curated entries win; generated entries add missing URLs to an entry with the
// same name, or are appended as new entries. URLs are globally unique so the
// same stream cannot show up under two names.
function mergeCatalogues(curated, generatedLists) {
    // Dedupe the curated list too: the same stream is sometimes listed under
    // two hand-maintained names, and the JSON should carry each URL once.
    const seenUrls = new Set();
    const channels = [];
    for (const ch of curated) {
        const urls = [];
        for (const raw of channelUrls(ch)) {
            const url = String(raw).trim();
            if (!url || seenUrls.has(url)) continue;
            seenUrls.add(url);
            urls.push(url);
        }
        if (!ch.name || urls.length === 0) continue;
        channels.push({
            name: cleanName(ch.name),
            urls,
            nsfw: !!ch.nsfw,
            cors: !!ch.cors,
            radio: !!ch.radio,
            zhcn: ch.nameLocalized && ch.nameLocalized.zhcn ? ch.nameLocalized.zhcn : ""
        });
    }
    const byName = new Map();
    const remember = (ch) => {
        for (const url of ch.urls) seenUrls.add(url);
        const key = normalizeName(ch.name);
        if (!byName.has(key)) byName.set(key, ch);
    };
    channels.forEach(remember);

    for (const list of generatedLists) {
        for (const source of list) {
            const urls = channelUrls(source)
                .map((url) => String(url).trim())
                .filter((url) => url && !seenUrls.has(url));
            if (urls.length === 0) continue;

            const key = normalizeName(source.name);
            const existing = byName.get(key);
            if (existing) {
                existing.urls.push(...urls);
                urls.forEach((url) => seenUrls.add(url));
                if (source.nsfw) existing.nsfw = true;
                if (source.cors) existing.cors = true;
                if (source.radio) existing.radio = true;
                continue;
            }

            const ch = {
                name: cleanName(source.name) || "Unknown channel",
                urls,
                nsfw: !!source.nsfw,
                cors: !!source.cors,
                radio: !!source.radio,
                zhcn: ""
            };
            channels.push(ch);
            remember(ch);
        }
    }

    // A merged entry can end up with no URL only if every source was deduped.
    return channels.filter((ch) => ch.name && ch.urls.length !== 0);
}

function serialize(channels) {
    const lines = ["{\"version\":1,\"channels\":["];
    channels.forEach((ch, index) => {
        const fields = [
            `"name":${JSON.stringify(ch.name)}`,
            `"urls":[${ch.urls.map((url) => JSON.stringify(url)).join(",")}]`
        ];
        if (ch.nsfw) fields.push("\"nsfw\":true");
        if (ch.cors) fields.push("\"cors\":true");
        if (ch.radio) fields.push("\"radio\":true");
        if (ch.zhcn) fields.push(`"zhcn":${JSON.stringify(ch.zhcn)}`);
        lines.push(`{${fields.join(",")}}${index + 1 === channels.length ? "" : ","}`);
    });
    lines.push("]}");
    lines.push("");
    return lines.join("\n");
}

function main() {
    const curated = loadChannels(path.join(root, "cpp", "iptvchannels.js"), "iptvChannels");
    const iptvOrg = loadChannels(path.join(root, "cpp", "iptvorg_channels.js"), "iptvOrgChannels");
    const radio = loadChannels(path.join(root, "cpp", "radiochannels.js"), "radioChannels");
    const channels = mergeCatalogues(curated, [iptvOrg, radio]);
    if (channels.length === 0) {
        console.error("no channels: refusing to write an empty catalogue");
        process.exit(1);
    }

    const output = serialize(channels);
    if (checkOnly) {
        const current = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, "utf8") : "";
        if (current !== output) {
            console.error("source/iptvchannels.json is stale; run node build/gen_iptv_json.js .");
            process.exit(1);
        }
        console.log(`IPTV catalogue is up to date: ${channels.length} channels`);
        return;
    }
    fs.writeFileSync(outputPath, output, "utf8");

    const urls = channels.reduce((total, ch) => total + ch.urls.length, 0);
    const radioCount = channels.reduce((total, ch) => total + (ch.radio ? 1 : 0), 0);
    const bytes = Buffer.byteLength(output);
    console.log(`IPTV catalogue: ${channels.length} channels ` +
        `(${radioCount} radio), ${urls} urls, ${(bytes / 1048576).toFixed(2)} MiB`);
    console.log("WROTE:", outputPath);
}

main();
