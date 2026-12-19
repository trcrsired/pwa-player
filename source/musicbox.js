/* WoW MusicBox export.
 *
 * MusicBox (the World of Warcraft add-on) stores custom playlists as Lua
 * tables of { path, duration } pairs. PWA Player's external_storage mounts
 * are local directories opened through the File System Access API, so their
 * files already have a real relative layout. This module turns a playlist or
 * a storage folder/file into a Lua table that can be pasted into MusicBox's
 * AceOptions "PWA Player" panel.
 *
 * The path prefix is user editable because browsers do not expose the
 * absolute path of a mounted directory. By default it is "music/".
 */
(function () {
    "use strict";

    const MUSICBOX_PREFIX_KEY = "musicboxExportPrefix";
    const MUSICBOX_DEFAULT_PREFIX = "music/";
    const MUSICBOX_AUDIO_EXTENSIONS = new Set([
        ".mp3", ".ogg", ".wav", ".flac", ".m4a", ".aac", ".opus"
    ]);

    function musicBoxIsAudioFile(name) {
        if (typeof name !== "string") return false;
        const lower = name.trim().toLowerCase();
        const dot = lower.lastIndexOf(".");
        if (dot < 0) return false;
        return MUSICBOX_AUDIO_EXTENSIONS.has(lower.slice(dot));
    }

    function normalizeMusicBoxPrefix(value) {
        let prefix = String(value == null ? "" : value).trim();
        prefix = prefix.replace(/\\/g, "/");
        prefix = prefix.replace(/\/+/g, "/");
        prefix = prefix.replace(/^\/+/, "");
        if (prefix && !prefix.endsWith("/")) prefix += "/";
        return prefix;
    }

    function escapeLuaString(value) {
        let out = '"';
        for (const ch of String(value)) {
            const code = ch.codePointAt(0);
            if (ch === "\\") out += "\\\\";
            else if (ch === '"') out += '\\"';
            else if (ch === "\n") out += "\\n";
            else if (ch === "\r") out += "\\r";
            else if (ch === "\t") out += "\\t";
            else if (code < 0x20 || code === 0x7f) {
                out += "\\" + String(code).padStart(3, "0");
            } else {
                out += ch;
            }
        }
        return out + '"';
    }

    function formatMusicBoxDuration(seconds) {
        return String(Math.round(seconds * 1000) / 1000);
    }

    function readMusicBoxAudioDuration(file) {
        return new Promise((resolve) => {
            const url = URL.createObjectURL(file);
            const audio = document.createElement("audio");
            let done = false;
            let timer = null;

            const finish = (duration) => {
                if (done) return;
                done = true;
                if (timer !== null) clearTimeout(timer);
                audio.removeAttribute("src");
                try { audio.load(); } catch (_) { /* ignore */ }
                URL.revokeObjectURL(url);
                resolve(Number.isFinite(duration) && duration > 0 ? duration : null);
            };

            timer = setTimeout(() => finish(null), 10000);
            audio.preload = "metadata";
            audio.addEventListener("loadedmetadata", () => finish(audio.duration), { once: true });
            audio.addEventListener("error", () => finish(null), { once: true });
            audio.src = url;
        });
    }

    async function promptMusicBoxPrefix() {
        const saved = localStorage.getItem(MUSICBOX_PREFIX_KEY);
        const input = await glassPrompt(
            t("musicBoxPrefixPrompt"),
            saved === null ? MUSICBOX_DEFAULT_PREFIX : saved
        );
        if (input === null) return null;
        const prefix = normalizeMusicBoxPrefix(input);
        localStorage.setItem(MUSICBOX_PREFIX_KEY, prefix);
        return prefix;
    }

    async function resolveExternalMusicBoxItem(item, mountCache) {
        if (item.fileHandle) return item.fileHandle;

        let mountHandle = mountCache.get(item.mountName);
        if (!mountHandle) {
            const externalDirs = await loadExternalDirs();
            mountHandle = externalDirs[item.mountName];
            if (!mountHandle) {
                throw new Error(t("musicBoxMountMissing", { name: item.mountName }));
            }
            const ok = await verifyPermission(mountHandle);
            if (!ok) {
                throw new Error(t("musicBoxPermissionDenied", { name: item.mountName }));
            }
            mountCache.set(item.mountName, mountHandle);
        }

        const parts = item.relativePath.split("/").filter(Boolean);
        let dirHandle = mountHandle;
        for (let i = 0; i + 1 < parts.length; ++i) {
            dirHandle = await dirHandle.getDirectoryHandle(parts[i], { create: false });
        }
        return await dirHandle.getFileHandle(parts[parts.length - 1], { create: false });
    }

    async function runMusicBoxExport(items, initialSkipped) {
        if (!items || items.length === 0) {
            alert(t("musicBoxNoAudioFiles"));
            return;
        }

        const prefix = await promptMusicBoxPrefix();
        if (prefix === null) return;

        const mountCache = new Map();
        const lines = [];
        let skipped = initialSkipped || 0;

        for (let i = 0; i < items.length; ++i) {
            const item = items[i];
            if (i === 0 || (i + 1) % 5 === 0 || i + 1 === items.length) {
                showToast(t("musicBoxExportProgress", {
                    current: i + 1,
                    total: items.length
                }), 0);
            }
            try {
                const handle = await resolveExternalMusicBoxItem(item, mountCache);
                const file = await handle.getFile();
                const duration = await readMusicBoxAudioDuration(file);
                if (!duration) {
                    ++skipped;
                    continue;
                }
                const relative = item.relativePath.replace(/^\/+/, "");
                const wowPath = prefix + relative;
                lines.push(`    { ${escapeLuaString(wowPath)}, ${formatMusicBoxDuration(duration)} },`);
            } catch (err) {
                console.warn("MusicBox export skipped", item.relativePath, err);
                ++skipped;
            }
        }

        if (typeof hideToast === "function") hideToast();

        if (lines.length === 0) {
            alert(t("musicBoxNothingToExport"));
            return;
        }

        let message = t("musicBoxExportMessage", { count: lines.length });
        if (skipped > 0) {
            message += "\n" + t("musicBoxExportSkipped", { count: skipped });
        }

        const lua = "return {\n" + lines.join("\n") + "\n}\n";
        glassCopyDialog({
            title: t("musicBoxExportTitle"),
            message,
            text: lua,
            copyLabel: t("copy"),
            closeLabel: t("close"),
            copiedMessage: t("copied")
        });
    }

    async function exportPlaylistToMusicBox(playlistName) {
        const playlists = await playlists_load();
        const list = playlists[playlistName] || [];
        const items = [];
        let skipped = 0;

        for (const entry of list) {
            if (!entry || typeof entry.path !== "string" || !entry.path.startsWith("external_storage://external/")) {
                ++skipped;
                continue;
            }
            const fullPath = entry.path.slice("external_storage://external/".length);
            const parts = fullPath.split("/");
            const mountName = parts.shift();
            const relativePath = parts.join("/");
            const basename = parts.length ? parts[parts.length - 1] : mountName;
            if (!mountName || !relativePath || !musicBoxIsAudioFile(basename)) {
                ++skipped;
                continue;
            }
            items.push({ mountName, relativePath });
        }

        if (items.length === 0) {
            alert(t("musicBoxOnlyExternal"));
            return;
        }

        await runMusicBoxExport(items, skipped);
    }

    async function collectMusicBoxDirectoryItems(dirHandle, mountName, baseRelativePath, result) {
        const entries = [];
        for await (const [name, handle] of dirHandle.entries()) {
            const relativePath = baseRelativePath ? `${baseRelativePath}/${name}` : name;
            if (handle.kind === "directory") {
                const sub = await collectMusicBoxDirectoryItems(handle, mountName, relativePath, result);
                entries.push(...sub);
            } else if (handle.kind === "file") {
                if (musicBoxIsAudioFile(name)) {
                    entries.push({ mountName, relativePath, fileHandle: handle });
                } else {
                    ++result.skipped;
                }
            }
        }
        return entries;
    }

    async function exportStorageDirectoryToMusicBox(entry, dirPath, parent) {
        if (entry.schema !== "external_storage") {
            alert(t("musicBoxUnsupportedStorage"));
            return;
        }

        const parts = String(dirPath || "").split("/").filter(Boolean);
        const mountName = parts.shift();
        if (!mountName) {
            alert(t("musicBoxNoAudioFiles"));
            return;
        }

        const externalDirs = parent || await loadExternalDirs();
        let dirHandle = externalDirs[mountName];
        if (!dirHandle) {
            alert(t("musicBoxMountMissing", { name: mountName }));
            return;
        }
        const ok = await verifyPermission(dirHandle);
        if (!ok) {
            alert(t("musicBoxPermissionDenied", { name: mountName }));
            return;
        }

        try {
            for (const part of parts) {
                dirHandle = await dirHandle.getDirectoryHandle(part, { create: false });
            }
        } catch (err) {
            console.warn("Failed to open directory for MusicBox export:", err);
            alert(t("musicBoxNoAudioFiles"));
            return;
        }

        const baseRelativePath = parts.join("/");
        const result = { skipped: 0 };
        const items = await collectMusicBoxDirectoryItems(dirHandle, mountName, baseRelativePath, result);
        items.sort((a, b) => (a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0));

        if (items.length === 0) {
            alert(t("musicBoxNoAudioFiles"));
            return;
        }

        await runMusicBoxExport(items, result.skipped);
    }

    async function exportStorageFileToMusicBox(entry, name, handle, fullPath) {
        if (entry.schema !== "external_storage") {
            alert(t("musicBoxUnsupportedStorage"));
            return;
        }
        if (!musicBoxIsAudioFile(name)) {
            alert(t("musicBoxAudioOnly"));
            return;
        }

        const parts = String(fullPath || "").split("/").filter(Boolean);
        const mountName = parts.shift();
        const relativePath = parts.join("/");
        if (!mountName || !relativePath) {
            const externalDirs = await loadExternalDirs();
            for (const [candidateMount, dirHandle] of Object.entries(externalDirs || {})) {
                if (!handle || typeof handle.getFile !== "function") continue;
                try {
                    // Fallback only when the caller did not provide a usable fullPath.
                    const directFile = await dirHandle.getFileHandle(name, { create: false });
                    if (directFile === handle) {
                        await runMusicBoxExport([{ mountName: candidateMount, relativePath: name, fileHandle: handle }], 0);
                        return;
                    }
                } catch (_) { /* keep looking */ }
            }
            alert(t("musicBoxNoAudioFiles"));
            return;
        }

        await runMusicBoxExport([{ mountName, relativePath, fileHandle: handle }], 0);
    }

    window.musicBoxIsAudioFile = musicBoxIsAudioFile;
    window.exportPlaylistToMusicBox = exportPlaylistToMusicBox;
    window.exportStorageDirectoryToMusicBox = exportStorageDirectoryToMusicBox;
    window.exportStorageFileToMusicBox = exportStorageFileToMusicBox;
})();
