/*
 * test_iptv.js — data + wasm checks for the IPTV/radio catalogue.
 *
 * Usage:
 *   node build/test_iptv.js [project_root]
 *
 * There is no browser here: the test verifies the committed JSON, regenerates
 * it (--check, so a stale catalogue fails), then instantiates pwaplayer.wasm,
 * uploads the JSON through the same pwa_catalogue_ptr/iptv_load_catalogue path
 * the browser uses, and exercises search, kind filters, paging and URL flags.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const nodeCrypto = require("crypto");

const root = process.argv[2] || path.join(__dirname, "..");
const cataloguePath = path.join(root, "source", "iptvchannels.json");
const wasmPath = path.join(root, "source", "pwaplayer.wasm");

let failures = 0;
function check(condition, message) {
    if (condition) {
        console.log(`ok - ${message}`);
    } else {
        ++failures;
        console.error(`not ok - ${message}`);
    }
}

function loadChannels(file, exportName) {
    const source = fs.readFileSync(file, "utf8");
    const body = source
        .replace(/^(?:\s*\/\/[^\n]*\n)+/, "")
        .replace(new RegExp(`export\\s+const\\s+${exportName}\\s*=`), "return ");
    return new Function(body)();
}

function channelUrls(ch) {
    return Array.isArray(ch.urls) ? ch.urls : (ch.url ? [ch.url] : []);
}

async function main() {
    // 1. The committed JSON must match its sources.
    try {
        execFileSync(process.execPath, [path.join(__dirname, "gen_iptv_json.js"), root, "--check"], {
            stdio: "pipe"
        });
        check(true, "source/iptvchannels.json is in sync with cpp/*channels.js");
    } catch (err) {
        check(false, "source/iptvchannels.json is in sync with cpp/*channels.js");
    }

    // 2. Source data sanity.
    const curated = loadChannels(path.join(root, "cpp", "iptvchannels.js"), "iptvChannels");
    const org = loadChannels(path.join(root, "cpp", "iptvorg_channels.js"), "iptvOrgChannels");
    const radio = loadChannels(path.join(root, "cpp", "radiochannels.js"), "radioChannels");
    check(Array.isArray(curated) && curated.length > 0, "curated catalogue has channels");
    check(Array.isArray(org) && org.length > 5000, "iptv-org snapshot has channels");
    check(Array.isArray(radio) && radio.length > 100, "radio snapshot has stations");

    const fox = curated.find((ch) => /fox business/i.test(ch.name));
    check(!!fox, "curated catalogue contains Fox Business");
    check(!!fox && channelUrls(fox).includes(
        "https://247preview.foxbusiness.com/hls/live/2020026/fbnv3preview/primary.m3u8"),
        "Fox Business uses the 247preview URL");

    const cctv1 = curated.find((ch) => ch.name === "CCTV-1 (CCTV-1 综合)");
    check(!!cctv1, "CCTV-1 is still present");
    check(!!cctv1 && channelUrls(cctv1).some((url) => url.includes("63.141.230.178")),
        "CCTV-1 keeps its original stream URL");
    check(!!cctv1 && channelUrls(cctv1).some((url) => url.includes("38.75.136.137")),
        "CCTV-1 has an extra verified non-DRM stream");
    const drmUrls = curated.flatMap(channelUrls).filter((url) => url.includes("cdrmld"));
    check(drmUrls.length === 0, "no audio-only CCTV DRM URLs remain");
    const pageUrls = curated.flatMap(channelUrls).filter((url) => url.includes("tv.cctv.com/live/"));
    check(pageUrls.length === 0, "no non-working CCTV iframe page URLs remain");

    // 3. Committed JSON sanity.
    const catalogue = JSON.parse(fs.readFileSync(cataloguePath, "utf8"));
    check(catalogue.version === 1, "catalogue JSON version is 1");
    check(Array.isArray(catalogue.channels) && catalogue.channels.length > 10000,
        "catalogue JSON contains the merged catalogue");
    let urls = 0;
    const seen = new Set();
    let radioCount = 0;
    let badChannel = null;
    for (const ch of catalogue.channels) {
        const list = channelUrls(ch);
        if (!ch.name || list.length === 0) {
            badChannel = ch;
            break;
        }
        if (ch.radio) ++radioCount;
        for (const url of list) {
            if (!/^https?:\/\//i.test(url) || seen.has(url)) {
                badChannel = { name: ch.name, url };
                break;
            }
            seen.add(url);
            ++urls;
        }
        if (badChannel) break;
    }
    check(!badChannel, `every JSON channel has a name, URL${badChannel ? ` (bad: ${JSON.stringify(badChannel)})` : ""}`);
    check(radioCount > 100, "catalogue JSON contains radio stations");
    const chinaRadio = catalogue.channels.filter((ch) => ch.radio && /\(CN\)$/.test(ch.name));
    check(chinaRadio.length >= 15, "catalogue JSON contains China radio stations");
    check(urls > 10000, "catalogue JSON contains the iptv-org streams");

    // 4. Load the JSON through the wasm parser, as the browser does.
    const bytes = fs.readFileSync(cataloguePath);
    let exports = null;
    const importObject = {
        wasi_snapshot_preview1: {
            proc_exit(code) { throw new Error(`wasm exited with ${code}`); },
            random_get(ptr, len) {
                const webcrypto = globalThis.crypto || nodeCrypto.webcrypto;
                webcrypto.getRandomValues(new Uint8Array(exports.memory.buffer, ptr, len));
                return 0;
            }
        }
    };
    const { instance } = await WebAssembly.instantiate(fs.readFileSync(wasmPath), importObject);
    exports = instance.exports;
    exports.__wasm_call_ctors();
    const decoder = new TextDecoder("utf-8");

    function upload(buffer) {
        const ptr = exports.pwa_catalogue_ptr(buffer.length);
        new Uint8Array(exports.memory.buffer, ptr, buffer.length).set(buffer);
        return exports.iptv_load_catalogue(buffer.length);
    }

    function nameOf(index, lang = 0) {
        const len = exports.iptv_channel_name(index, lang);
        return len ? decoder.decode(new Uint8Array(exports.memory.buffer, exports.iptv_out_ptr(), len)) : "";
    }

    function count(search, nsfw, kind) {
        const encoded = new TextEncoder().encode(search);
        const ptr = exports.pwa_input_ptr();
        new Uint8Array(exports.memory.buffer, ptr, encoded.length).set(encoded);
        return exports.iptv_filtered_count(ptr, encoded.length, nsfw ? 1 : 0, kind);
    }

    function render(search, start, take, nsfw, kind) {
        const encoded = new TextEncoder().encode(search);
        const ptr = exports.pwa_input_ptr();
        new Uint8Array(exports.memory.buffer, ptr, encoded.length).set(encoded);
        const rendered = exports.iptv_render_page(ptr, encoded.length, start, take,
            nsfw ? 1 : 0, 0, kind);
        const html = rendered
            ? decoder.decode(new Uint8Array(exports.memory.buffer, exports.iptv_html_ptr(), exports.iptv_html_len()))
            : "";
        return { rendered, html };
    }

    const loaded = upload(bytes);
    check(loaded === catalogue.channels.length,
        `wasm parsed every JSON channel (${loaded} / ${catalogue.channels.length})`);
    check(exports.iptv_load_error() === 0, "wasm reports no catalogue parse error");
    check(exports.iptv_channel_count() === loaded, "iptv_channel_count matches the parse result");

    const all = count("", false, 0);
    const tv = count("", false, 1);
    const radioFiltered = count("", false, 2);
    check(tv + radioFiltered === all, "kind=TV + kind=radio equals kind=all");
    check(tv > 10000, "TV filter returns the merged TV catalogue");
    check(radioFiltered > 100, "radio filter returns the radio stations");

    const foxCount = count("fox business", false, 1);
    check(foxCount >= 1, "TV search finds Fox Business");
    const foxPage = render("fox business", 0, 10, false, 1);
    check(foxPage.html.includes("Fox Business"), "rendered page contains Fox Business");
    check(foxPage.html.includes("247preview.foxbusiness.com"), "rendered page contains its URL");

    const cctvFiltered = count("cctv-1", false, 1);
    check(cctvFiltered >= 1, "TV search finds CCTV-1");

    const firstPage = render("", 0, 5, false, 1);
    check(firstPage.rendered === 5, "paging renders the requested number of rows");
    check((firstPage.html.match(/class="iptv-node"/g) || []).length === 5,
        "rendered markup contains one iptv-node per row");
    const beyondEnd = render("", tv + 10, 5, false, 1);
    check(beyondEnd.rendered === 0, "a page beyond the end renders nothing");

    let radioIndex = -1;
    for (let i = 0; i < loaded; ++i) {
        if (exports.iptv_channel_flags(i) & 4) {
            radioIndex = i;
            break;
        }
    }
    check(radioIndex >= 0, "at least one parsed channel carries the radio flag");
    check(radioIndex >= 0 && /^Radio - /.test(nameOf(radioIndex)), "radio flag matches the Radio name prefix");

    const urlFlags = exports.pwa_url_flags;
    {
        const encoded = new TextEncoder().encode("http://1.2.3.4/stream.m3u8");
        const ptr = exports.pwa_input_ptr();
        new Uint8Array(exports.memory.buffer, ptr, encoded.length).set(encoded);
        check(urlFlags(ptr, encoded.length) === 3, "pwa_url_flags marks IP + plain HTTP URLs");
    }

    // 5. Escaped strings go through the decode arena, not the raw buffer.
    const escapedName = "A \"quote\" \\ 名";
    const escapedUrl = "https://example.com/a\"b";
    const escaped = new TextEncoder().encode(JSON.stringify({
        version: 1,
        channels: [{ name: escapedName, urls: [escapedUrl] }]
    }));
    check(upload(escaped) === 1, "escaped JSON uploads");
    check(nameOf(0) === escapedName, "escaped characters decode correctly");
    {
        const len = exports.iptv_channel_url(0, 0);
        const url = decoder.decode(new Uint8Array(exports.memory.buffer, exports.iptv_out_ptr(), len));
        check(url === escapedUrl, "escaped URL decodes correctly");
    }

    // 6. A malformed upload must not crash, and a reload must recover.
    const broken = new TextEncoder().encode("{\"version\":1,\"channels\":[");
    check(upload(broken) === 0, "malformed JSON is rejected");
    check(exports.iptv_load_error() !== 0, "malformed JSON sets a load error");
    check(upload(bytes) === catalogue.channels.length, "a valid reload recovers after a parse error");

    if (failures !== 0) {
        console.error(`\n${failures} check(s) failed`);
        process.exit(1);
    }
    console.log(`\nall IPTV checks passed (${loaded} channels, ${urls} urls)`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
