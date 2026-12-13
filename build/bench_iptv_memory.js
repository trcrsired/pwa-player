/*
 * bench_iptv_memory.js — compare the retained memory of
 *   (A) parsing the shipped catalogue JSON in JavaScript, and
 *   (B) the same JSON parsed by pwaplayer.wasm.
 *
 * Usage:
 *   node --expose-gc build/bench_iptv_memory.js [project_root]
 *
 * Numbers are V8 numbers; a browser reports the same shape (JS heap for the
 * object graph, a separate ArrayBuffer backing store for wasm memory).
 */
"use strict";

const fs = require("fs");
const path = require("path");
const nodeCrypto = require("crypto");

const root = process.argv[2] || path.join(__dirname, "..");
const wasmPath = path.join(root, "source", "pwaplayer.wasm");
const cataloguePath = path.join(root, "source", "iptvchannels.json");

if (typeof global.gc !== "function") {
    console.error("Run me with: node --expose-gc build/bench_iptv_memory.js");
    process.exit(1);
}

function snapshot() {
    global.gc();
    global.gc();
    const usage = process.memoryUsage();
    return {
        heap: usage.heapUsed,
        external: usage.external + usage.arrayBuffers,
        rss: usage.rss
    };
}

const fmt = (n) => `${(n / 1024).toFixed(1)} KiB`;
const delta = (after, before) => ({
    heap: after.heap - before.heap,
    external: after.external - before.external,
    rss: after.rss - before.rss
});

function measureOld(bytes) {
    const before = snapshot();
    const started = process.hrtime.bigint();

    const catalogue = JSON.parse(bytes.toString("utf8"));
    // Touch every entry the way a JS renderer would, so V8 cannot keep any
    // string lazy or the object graph unmaterialised.
    let urls = 0;
    for (const channel of catalogue.channels) {
        urls += channel.urls.length;
        void channel.name.length;
        for (const url of channel.urls) void url.length;
    }

    const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
    const after = snapshot();

    return {
        label: "A. JS JSON.parse",
        detail: `${catalogue.channels.length} channels, ${urls} urls`,
        ...delta(after, before),
        wasmMemory: 0,
        elapsed
    };
}

async function measureNew(bytes) {
    const before = snapshot();
    const started = process.hrtime.bigint();

    let exports = null;
    const importObject = {
        wasi_snapshot_preview1: {
            proc_exit(code) { throw new Error("exit " + code); },
            random_get(bufPtr, bufLen) {
                const webcrypto = globalThis.crypto || nodeCrypto.webcrypto;
                webcrypto.getRandomValues(new Uint8Array(exports.memory.buffer, bufPtr, bufLen));
                return 0;
            }
        }
    };
    const { instance } = await WebAssembly.instantiate(fs.readFileSync(wasmPath), importObject);
    exports = instance.exports;
    exports.__wasm_call_ctors();

    const ptr = exports.pwa_catalogue_ptr(bytes.length);
    new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes);
    const count = exports.iptv_load_catalogue(bytes.length);
    if (!count) throw new Error("catalogue parse failed: " + exports.iptv_load_error());

    // One rendered page (the only work done up front in the app).
    exports.iptv_render_page(0, 0, 0, 50, 1, 0, 1);

    const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
    const after = snapshot();

    return {
        label: "B. pwaplayer.wasm JSON parser",
        detail: `${count} channels (linear memory ${fmt(exports.memory.buffer.byteLength)})`,
        ...delta(after, before),
        wasmMemory: exports.memory.buffer.byteLength,
        elapsed
    };
}

(async () => {
    const bytes = fs.readFileSync(cataloguePath);
    const results = [measureOld(bytes), await measureNew(bytes)];
    results.forEach((r) => {
        console.log(`${r.label}`);
        console.log(`  ${r.detail}`);
        console.log(`  JS heap        : ${fmt(r.heap)}`);
        console.log(`  external       : ${fmt(r.external)}`);
        console.log(`  wasm linear mem: ${fmt(r.wasmMemory)}`);
        console.log(`  load + init    : ${r.elapsed.toFixed(2)} ms`);
        console.log("");
    });
    const [oldR, newR] = results;
    console.log(`JS heap retained: ${fmt(oldR.heap)} -> ${fmt(newR.heap)} ` +
        `(${(100 - (newR.heap / oldR.heap) * 100).toFixed(1)}% less, GC no longer traces the catalogue)`);
})();
