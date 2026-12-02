function getAllViews() {
  return Array.from(document.querySelectorAll(".overlay-view"));
}

function getActiveView() {
  // Sheets in their closing animation no longer count as active
  return getAllViews().find(v => !v.classList.contains("hidden") && !v.classList.contains("sheet-closing")) || null;
}

// Scroll position storage for each view (includes search state)
const viewScrollPositions = {};

// Get the scrollable content element for a view
function getScrollableElement(view) {
  if (!view) return null;
  // Priority: .list element, then .content element
  const listEl = view.querySelector(".list");
  if (listEl) return listEl;
  const contentEl = view.querySelector(".content");
  if (contentEl) return contentEl;
  return null;
}

// Get search input for a view (if applicable)
function getSearchInput(viewId) {
  if (viewId === "iptvView") return document.getElementById("iptvSearch");
  return null;
}

// Save scroll position for a view (includes search state)
function saveViewScrollPosition(view) {
  if (!view) return;
  const scrollEl = getScrollableElement(view);
  if (scrollEl) {
    const searchInput = getSearchInput(view.id);
    viewScrollPositions[view.id] = {
      scrollTop: scrollEl.scrollTop,
      searchValue: searchInput ? searchInput.value.trim() : ""
    };
  }
}

// Restore scroll position for a view (only if search state matches)
function restoreViewScrollPosition(viewId) {
  const view = document.getElementById(viewId);
  if (!view) return;
  const scrollEl = getScrollableElement(view);
  const saved = viewScrollPositions[viewId];
  if (scrollEl && saved !== undefined) {
    const searchInput = getSearchInput(viewId);
    const currentSearch = searchInput ? searchInput.value.trim() : "";
    // Only restore if search state matches what was saved
    if (saved.searchValue === currentSearch) {
      scrollEl.scrollTop = saved.scrollTop;
    }
  }
}

// Clear scroll position for a view (when content fundamentally changes)
function clearViewScrollPosition(viewId) {
  delete viewScrollPositions[viewId];
}

function switchView(viewId) {
  // Close any open context menu
  const openMenu = document.querySelector(".context-menu");
  if (openMenu) openMenu.remove();

  // A side sheet is transient — drop its history entry and close it
  // before navigating to a full-page view
  if (history.state && history.state.sidePanel) {
    history.replaceState(null, "", location.href);
  }
  if (typeof closeSidePanel === 'function') closeSidePanel(true);

  // Save scroll position of current view before switching
  const currentView = getActiveView();
  saveViewScrollPosition(currentView);

  const targetView = document.getElementById(viewId);
  targetView.classList.remove("side-sheet", "sheet-left", "sheet-right", "sheet-visible", "sheet-closing");
  targetView.style.transform = "";
  targetView.style.transition = "";
  targetView.classList.remove("hidden");
  document.getElementById("playerContainer").classList.add("hidden");
  history.pushState({ view: viewId }, "", location.href);

  // Note: Scroll restoration should be called by the view's render function after content is ready

  // Update subtitle position when view opens
  if (typeof controls !== 'undefined') {
    updateSubtitlePosition(false);
  }
}

function closeActiveView() {
  // Close any open context menu
  const openMenu = document.querySelector(".context-menu");
  if (openMenu) openMenu.remove();

  // A side sheet is a transient overlay on top of the player (or of
  // a full-page view) — dismiss it first and leave the rest alone
  if (typeof closeSidePanel === 'function' && closeSidePanel()) {
    return;
  }

  const view = getActiveView();
  if (view) {
    // Save scroll position before closing
    saveViewScrollPosition(view);

    view.classList.add("hidden");
    document.getElementById("playerContainer").classList.remove("hidden");
    // Only update history if we're not already navigating back
    if (history.state && history.state.view) {
      history.replaceState(null, "", location.href);
    }
    // Update subtitle position when view closes
    if (typeof controls !== 'undefined') {
      updateSubtitlePosition(!controls.classList.contains("hidden"));
    }
  }
}

// Handle back/forward gesture/button - navigate between views and main player
window.addEventListener("popstate", (e) => {
  // Close any open context menu
  const openMenu = document.querySelector(".context-menu");
  if (openMenu) openMenu.remove();

  // Side sheets push their own history entries — handle them first
  const openSheetId = (typeof getSidePanelView === 'function') ? getSidePanelView() : null;
  if (e.state && e.state.sidePanel) {
    if (openSheetId !== e.state.sidePanel && typeof openSidePanel === 'function') {
      openSidePanel(e.state.sidePanel, true);
    }
    return;
  }
  if (openSheetId && typeof closeSidePanel === 'function') {
    closeSidePanel(false, true);
    if (!(e.state && e.state.view)) return;
  }

  const activeView = getActiveView();

  if (e.state && e.state.view) {
    // Forward navigation or restore view - open the view
    const viewId = e.state.view;
    const viewEl = document.getElementById(viewId);

    // Save scroll position of current view before switching
    saveViewScrollPosition(activeView);

    if (viewEl) {
      viewEl.classList.remove("hidden");
      document.getElementById("playerContainer").classList.add("hidden");

      // Restore scroll position for the target view
      restoreViewScrollPosition(viewId);

      // Update subtitle position when view opens
      if (typeof controls !== 'undefined') {
        updateSubtitlePosition(false);
      }
      // Trigger scroll button update if available
      if (typeof window.updateScrollButtons === 'function') {
        setTimeout(window.updateScrollButtons, 50);
        setTimeout(window.updateScrollButtons, 200);
      }
    }
  } else if (activeView) {
    // Back navigation from view - close it
    // Save scroll position before closing
    saveViewScrollPosition(activeView);

    activeView.classList.add("hidden");
    document.getElementById("playerContainer").classList.remove("hidden");
    // Update subtitle position when view closes
    if (typeof controls !== 'undefined') {
      updateSubtitlePosition(!controls.classList.contains("hidden"));
    }
    // Trigger scroll button hiding if available
    if (typeof window.updateScrollButtons === 'function') {
      window.updateScrollButtons();
    }
  }
  // If no active view and no state, let browser handle normally (exit app)
});

function nop() {}

async function verifyPermission(fileHandle, mode = "read") {
  const opts = { mode };

  if (typeof fileHandle.queryPermission !== "function") {
    return true;
  }

  const permission = await fileHandle.queryPermission(opts);
  if (permission === "granted") {
    return true;
  }
  const request = await fileHandle.requestPermission(opts);
  return request === "granted";
}

async function getMediaMetadataFromSource(sourceobject) {
  let blobURL = null;
  let mediasource = {}

  // Handle temporary entries with file property (dropped files)
  if (sourceobject && sourceobject.file && (sourceobject.file instanceof File || sourceobject.file instanceof Blob)) {
    blobURL = URL.createObjectURL(sourceobject.file);
    mediasource.title = sourceobject.name || sourceobject.file.name;
  }
  // Handle temporary directory entries with handle property
  else if (sourceobject && sourceobject.handle && typeof sourceobject.handle.getFile === 'function') {
    const handle = sourceobject.handle;
    if (! await verifyPermission(handle)) return null;
    const file = await handle.getFile();
    blobURL = URL.createObjectURL(file);
    mediasource.title = sourceobject.name || file.name;
  } else if (sourceobject instanceof FileSystemFileHandle) {
    if (! await verifyPermission(sourceobject)) return null;

    const file = await sourceobject.getFile();
    blobURL = URL.createObjectURL(file);
    mediasource.title = file.name;
  } else if (sourceobject instanceof File || sourceobject instanceof Blob || sourceobject instanceof MediaSource) {
    blobURL = URL.createObjectURL(sourceobject);
    mediasource.title = sourceobject.name || null;
  } else if (typeof sourceobject === "string") {
    blobURL = sourceobject;
    try {
        // Use the URL constructor to parse the string safely
        const urlObj = new URL(sourceobject);
        // Get the last segment of the pathname
        const rawFileName = urlObj.pathname.split("/").pop();
        // Decode characters like %20, %E3... to human-readable text
        mediasource.title = rawFileName ? decodeURIComponent(rawFileName) : "Remote File";
    } catch (e) {
        // Fallback for strings that aren't valid full URLs
        const rawFileName = sourceobject.split("/").pop()?.split("?")[0] || "";
        mediasource.title = decodeURIComponent(rawFileName) || "Unknown";
    }
  } else {
    console.warn("Unsupported sourceobject type:", sourceobject);
    return null;
  }

  return [
  sourceobject,
  blobURL,
  mediasource,
  ];
}

const playerWrapper = document.getElementById("playerWrapper");
const video = document.getElementById("player");
let hasActiveSource = false;
let currentBlobURL = null;
let currentMediaMetadata = null; // Store original metadata for subtitle updates
let currentCoverURL = null; // Store cover image URL for showing after metadata loads

// Video status overlay elements
const videoStatusOverlay = document.getElementById("videoStatusOverlay");
const videoStatusIcon = document.getElementById("videoStatusIcon");
const videoStatusText = document.getElementById("videoStatusText");

function showVideoLoading() {
  if (!videoStatusOverlay) return;
  videoStatusOverlay.classList.remove("compact");
  videoStatusIcon.className = "video-status-icon loading";
  videoStatusIcon.textContent = "";
  videoStatusText.textContent = t("videoLoading", "Loading...");
  videoStatusOverlay.classList.remove("hidden");
}

function showVideoError(message) {
  if (!videoStatusOverlay) return;
  videoStatusOverlay.classList.remove("compact");
  videoStatusIcon.className = "video-status-icon error";
  videoStatusText.textContent = message;
  videoStatusOverlay.classList.remove("hidden");
}

function hideVideoStatus() {
  if (!videoStatusOverlay) return;
  // During a rewind hold each seek fires canplay → hideVideoStatus, while the
  // next tick re-shows the time pill — a hide/show flicker loop. Don't fight
  // the rewind ticks; releaseTouchGesture hides the pill itself afterwards.
  if (touchGestureActive === 'rewind') return;
  videoStatusOverlay.classList.add("hidden");
  clearGestureCue();
}

// Mirror of the status overlay for video-element fullscreen: nothing outside
// the fullscreened <video>'s subtree is rendered there, but text-track cues
// are painted by the video itself — so seek/gesture feedback survives in
// Chrome's overlay video mode.
let gestureTrack = null;
let gestureCue = null;

function getGestureTrack() {
    if (!gestureTrack) {
        gestureTrack = video.addTextTrack("captions", "Gestures", "en");
    }
    return gestureTrack;
}

function syncGestureCue(text) {
    const inVideoFs = document.fullscreenElement === video ||
                      document.webkitFullscreenElement === video ||
                      video.webkitDisplayingFullscreen === true;
    if (!inVideoFs || !text) {
        clearGestureCue();
        return;
    }
    const track = getGestureTrack();
    if (!gestureCue) {
        gestureCue = new VTTCue(0, Number.MAX_SAFE_INTEGER, text);
        track.addCue(gestureCue);
    } else {
        gestureCue.text = text;
    }
    track.mode = "showing";
}

function clearGestureCue() {
    if (gestureTrack && gestureCue) {
        try { gestureTrack.removeCue(gestureCue); } catch (e) {}
        gestureCue = null;
        gestureTrack.mode = "disabled";
    }
}

// Leaving fullscreen while a cue is showing must not leak it into playback
document.addEventListener("fullscreenchange", clearGestureCue);
document.addEventListener("webkitfullscreenchange", clearGestureCue);

function getFileExtension(filename) {
  if (!filename) return "";
  const lastDot = filename.lastIndexOf(".");
  if (lastDot === -1) return "";
  return filename.substring(lastDot).toLowerCase();
}

function isLikelyUnsupportedVideo(filename) {
  const ext = getFileExtension(filename);
  // Check if it's not a webm video
  return ext && ext !== ".webm";
}

function getUnsupportedVideoMessage(filename) {
  if (isLikelyUnsupportedVideo(filename)) {
    return t("videoFormatNotSupported", `This video format may not be supported. .webm is the web standard format that works best across all platforms with no licensing fees. For example, Microsoft Edge on Android only supports .webm videos. Convert to .webm using tools such as FFmpeg, or try another browser such as Google Chrome.`);
  }
  return t("videoLoadFailed", "Failed to load video. The format may not be supported.");
}

function revokeBlobURL() {
  if (currentBlobURL && currentBlobURL.startsWith("blob:")) {
    URL.revokeObjectURL(currentBlobURL);
  }
  currentBlobURL = null;
}
const playBtn = document.getElementById("playBtn");
const npPlayBtn = document.getElementById("npPlayBtn");
const stopBtn = document.getElementById("stopBtn");
const npStopBtn = document.getElementById("npStopBtn");
const skipBackBtn = document.getElementById("skipBackBtn");
const skipForwardBtn = document.getElementById("skipForwardBtn");
const npSkipBackBtn = document.getElementById("npSkipBackBtn");
const npSkipForwardBtn = document.getElementById("npSkipForwardBtn");
const pickerBtn = document.getElementById("pickerBtn");
const volumeSlider = document.getElementById("volumeSlider");
const npVolumeSlider = document.getElementById("npVolumeSlider");
const timeDisplay = document.getElementById("timeDisplay");
const npTimeDisplay = document.getElementById("npTimeDisplay");
const progressBar = document.getElementById("progressBar");
const npProgressBar = document.getElementById("npProgressBar");
const progressContainer = document.getElementById("progressContainer");
const videoPreview = document.getElementById("videoPreview");
const previewVideo = document.getElementById("previewVideo");
const previewImage = document.getElementById("previewImage");
const previewTime = document.getElementById("previewTime");
const rotationBtn = document.getElementById("rotationBtn");
const fullscreenBtn = document.getElementById("fullscreenBtn");
const controls = document.getElementById("controls");
const volumeToggleBtn = document.getElementById("volumeToggle");

// Block context menu on all control buttons (prevents Edge long-press gesture menu)
controls.addEventListener('contextmenu', (e) => {
    if (e.target.tagName === 'BUTTON') {
        e.preventDefault();
    }
});

// Also block for Now Playing controls
const npControls = document.querySelector('.np-controls');
if (npControls) {
    npControls.addEventListener('contextmenu', (e) => {
        if (e.target.tagName === 'BUTTON') {
            e.preventDefault();
        }
    });
}
const npVolumeToggleBtn = document.getElementById("npVolumeToggle");
const burgerBtn = document.getElementById('burgerBtn');
const configOptions = document.getElementById('configOptions');
const fileWebRow = document.getElementById('fileWebRow');
const subtitleBtn = document.getElementById('subtitleBtn');

// Make timeDisplay clickable to seek to a specific time
window.timeInputActive = false;
window.npTimeInputActive = false;


// Get active player duration (handles both video and embedded)
function getActiveDuration() {
    if (typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive()) {
      if (typeof getEmbeddedDuration === 'function') {
          const duration = getEmbeddedDuration();
          // Handle Promise (Vimeo) or direct value (YouTube)
          if (duration && typeof duration.then === 'function') {
              return window._cachedEmbeddedDuration || 0;
          }
          return duration || 0;
      }
      return 0;
    }
    const video = document.getElementById("player");
    return video ? video.duration : 0;
}

// Seekable range for the active player. Live streams have duration = Infinity,
// so fall back to video.seekable (DVR window). Returns null when nothing can
// be seeked yet — callers must not seek or show seek previews in that case.
function getSeekableBounds() {
    if (typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive()) {
        const d = getActiveDuration();
        return (isFinite(d) && d > 0) ? { start: 0, end: d } : null;
    }
    const video = document.getElementById("player");
    if (!video) return null;
    try {
        if (video.seekable && video.seekable.length > 0) {
            const start = video.seekable.start(0);
            const end = video.seekable.end(video.seekable.length - 1);
            if (isFinite(start) && isFinite(end) && end > start) {
                return { start, end };
            }
        }
    } catch (e) {}
    const d = video.duration;
    return (isFinite(d) && d > 0) ? { start: 0, end: d } : null;
}

// Seek active player to time (handles both video and embedded)
function seekActivePlayerToTime(seconds) {
  // Reject non-finite targets (Infinity/NaN): assigning them to
  // video.currentTime throws TypeError, which would leave pendingSeekTarget
  // stuck and freeze the time display.
  if (!isFinite(seconds) || seconds < 0) {
    return;
  }
  const activeduration = getActiveDuration();
  if (!activeduration)
  {
    return;
  }

  if (typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive()) {
    if (typeof seekEmbeddedPlayerToTime === 'function') {
        seekEmbeddedPlayerToTime(seconds);
    }
  } else {
    const video = document.getElementById("player");
    if (video) video.currentTime = seconds;
  }
}

function handleTimeEdit(displayElement, activeFlagName) {
    const isEmbedded = typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive();
    const duration = getActiveDuration();

    // Only allow if something is playing and duration is valid
    if (!hasActiveSource && !isEmbedded) return;
    if (!isFinite(duration) || duration <= 0) return;
    if (window[activeFlagName]) return;

    window[activeFlagName] = true;

    const originalText = displayElement.textContent;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = originalText.split(' / ')[0];
    input.placeholder = 'mm:ss';
    input.style.cssText =
        'width: 80px; font-size: 12px; padding: 2px 4px; border: 1px solid #666;' +
        'border-radius: 4px; background: rgba(0,0,0,0.8); color: #fff; text-align: center;';

    displayElement.textContent = '';
    displayElement.appendChild(input);
    input.focus();
    input.select();

    const finishEdit = () => finishTimeEdit(displayElement, originalText, activeFlagName);

    input.addEventListener('blur', finishEdit);

    input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            finishEdit();
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const seconds = parseTimeString(input.value.trim());
            if (seconds !== null && seconds >= 0 && seconds <= duration) {
                seekActivePlayerToTime(seconds);
            }
            finishEdit();
        }
    });
}

function finishTimeEdit(displayElement, originalText, activeFlagName) {
    window[activeFlagName] = false;
    displayElement.textContent = originalText;
}

function setupTimeDisplay(displayElement, activeFlagName) {
    if (!displayElement) return;
    displayElement.style.cursor = 'pointer';
    displayElement.addEventListener('click', () => handleTimeEdit(displayElement, activeFlagName));
}

// Apply to both
setupTimeDisplay(timeDisplay, 'timeInputActive');
setupTimeDisplay(npTimeDisplay, 'npTimeInputActive');

// Parse time string like "1:23:45" or "12:34" or "45" (seconds)
function parseTimeString(str) {
    if (!str) return null;

    // Try to parse as seconds only
    if (/^\d+(\.\d+)?$/.test(str)) {
        return parseFloat(str);
    }

    // Parse mm:ss or hh:mm:ss
    const parts = str.split(':').map(p => parseInt(p, 10));
    if (parts.some(isNaN)) return null;

    if (parts.length === 2) {
        const [mm, ss] = parts;
        if (ss < 0 || ss >= 60) return null;
        return mm * 60 + ss;
    } else if (parts.length === 3) {
        const [hh, mm, ss] = parts;
        if (mm < 0 || mm >= 60 || ss < 0 || ss >= 60) return null;
        return hh * 3600 + mm * 60 + ss;
    }

    return null;
}

// Clear all subtitles properly
function clearSubtitles() {
  // Disable and remove text tracks
  for (let i = 0; i != video.textTracks.length; ++i) {
    video.textTracks[i].mode = 'disabled';
  }
  // Remove track elements
  const existingTracks = video.querySelectorAll('track');
  existingTracks.forEach(t => {
    if (t.src.startsWith('blob:')) URL.revokeObjectURL(t.src);
    t.remove();
  });
  setIcon(subtitleBtn, 'subtitles');
  // Restore original metadata without subtitle text, but preserve artwork if set
  if (currentMediaMetadata) {
    const metadata = {
      title: currentMediaMetadata.title,
      artist: currentMediaMetadata.artist || '',
      album: currentMediaMetadata.album || ''
    };
    if (currentCoverURL) {
      metadata.artwork = [{ src: currentCoverURL, type: 'image/webp' }];
    }
    navigator.mediaSession.metadata = new MediaMetadata(metadata);
  }
}

function updateTimeDisplay(txtct)
{
  // Check for screen recording (show elapsed time with monitor icon)
  if (typeof window.getScreenRecordingElapsedTime === 'function') {
    const screenElapsed = window.getScreenRecordingElapsedTime();
    if (screenElapsed !== null) {
      const elapsedStr = window.formatRecordingTimeShort(screenElapsed);
      if (!window.timeInputActive) {
        timeDisplay.innerHTML = `${icon('monitor')} ${elapsedStr}`;
      }
      if (!window.npTimeInputActive) {
        npTimeDisplay.textContent = txtct; // npTimeDisplay shows normal time
      }
      return;
    }
  }

  // Check for image viewer (show queue position i/n)
  if (typeof window.isImageViewerActive === 'function' && window.isImageViewerActive()) {
    if (typeof window.updateImageTimeDisplay === 'function') {
      window.updateImageTimeDisplay();
    }
    if (typeof window.updateImageProgressBars === 'function') {
      window.updateImageProgressBars();
    }
    return;
  }

  // Check for video recording (append elapsed time with record icon)
  let finalText = txtct;
  let finalHtml = null;
  if (typeof window.getVideoRecordingElapsedTime === 'function') {
    const videoElapsed = window.getVideoRecordingElapsedTime();
    if (videoElapsed !== null) {
      const elapsedStr = window.formatRecordingTimeShort(videoElapsed);
      finalHtml = `${txtct} ${icon('record', 'rec')} ${elapsedStr}`;
    }
  }

  if (!window.timeInputActive) {
    if (finalHtml !== null) {
      timeDisplay.innerHTML = finalHtml;
    } else {
      timeDisplay.textContent = finalText;
    }
  }
  if (!window.npTimeInputActive) {
    npTimeDisplay.textContent = txtct; // npTimeDisplay shows normal time without recording indicator
  }
}

// Try to auto-load sidecar files (subtitles + cover image) from storage path
function getSubtitleSidecarPaths(basePath) {
  const mode = typeof getSubtitleAutoLoadMode === 'function' ? getSubtitleAutoLoadMode() : 'both';
  if (mode === 'off') return [];

  const lang = typeof getSubtitleLanguage === 'function' ? getSubtitleLanguage() : '';
  const langVtt = lang ? basePath + '.' + lang + '.vtt' : null;

  if (mode === 'plain') return [basePath + '.vtt'];
  if (mode === 'lang') return langVtt ? [langVtt] : [];
  if (mode === 'both') {
    const paths = [];
    if (langVtt) paths.push(langVtt);
    if (lang && lang !== 'en') paths.push(basePath + '.en.vtt');
    paths.push(basePath + '.vtt');
    return paths;
  }
  return [];
}

async function tryAutoLoadSidecars(entryPath) {
  if (!entryPath) return;
  const lastDot = entryPath.lastIndexOf('.');
  if (lastDot === -1) return;
  const basePath = entryPath.substring(0, lastDot);

  const coverEnabled = typeof isAutoLoadCoverEnabled === 'function' && isAutoLoadCoverEnabled();
  const subtitlePaths = getSubtitleSidecarPaths(basePath);
  if (!subtitlePaths.length && !coverEnabled) return;

  // Handle REMOTE_STORAGE (HTTP/HTTPS URLs)
  if (entryPath.startsWith('http://') || entryPath.startsWith('https://')) {
    for (const vttUrl of subtitlePaths) {
      try {
        const r = await fetch(vttUrl, { method: 'HEAD', mode: "cors" });
        if (r.ok) { await loadSubtitle(vttUrl); break; }
      } catch (e) {}
    }
    if (coverEnabled) {
      try {
        const r = await fetch(basePath + '.cover.webp', { method: 'HEAD', mode: "cors" });
        if (r.ok) await setCoverFromUrl(basePath + '.cover.webp');
      } catch (e) {}
    }
    return;
  }

  // Handle IndexedDB paths
  if (entryPath.startsWith('indexeddb://')) {
    const pathParts = entryPath.replace('indexeddb://idb/', '').split('/');
    if (pathParts.length < 1) return;
    const folder = pathParts.length > 1 ? pathParts.slice(0, -1).join('/') : pathParts[0];
    const filename = pathParts[pathParts.length - 1];
    const baseFilename = filename.substring(0, filename.lastIndexOf('.'));
    const idbTargets = subtitlePaths.map(p => baseFilename + p.slice(basePath.length));

    try {
      const files = await window.idb_getFilesInFolder(folder);
      if (files) {
        for (const target of idbTargets) {
          const f = files.find(x => x.name === target);
          if (f) { await loadSubtitle(new File([f.blob], f.name, { type: f.type || 'text/vtt' })); break; }
        }
        if (coverEnabled) {
          const cf = files.find(x => x.name === baseFilename + '.cover.webp');
          if (cf) await setCoverFromBlob(cf.blob);
        }
      }
    } catch (e) {}
    return;
  }

  // Handle navigator_storage and external_storage paths
  if (!entryPath.startsWith('navigator_storage://') && !entryPath.startsWith('external_storage://')) return;

  for (const vttPath of subtitlePaths) {
    try {
      const h = await storage_resolvePath(vttPath);
      if (h && h instanceof FileSystemFileHandle) { await loadSubtitle(await h.getFile()); break; }
    } catch (e) {}
  }

  if (coverEnabled) {
    try {
      const h = await storage_resolvePath(basePath + '.cover.webp');
      if (h && h instanceof FileSystemFileHandle) await setCoverFromBlob(await h.getFile());
    } catch (e) {}
  }
}

// Set cover from a URL (for remote sources)
async function setCoverFromUrl(url) {
  try {
    const response = await fetch(url);
    const blob = await response.blob();
    await setCoverFromBlob(blob);
  } catch (err) {
    console.warn("Failed to load cover from URL:", err);
  }
}

// Set cover from a Blob/File — always sets MediaSession artwork,
// and shows full-window cover in the UI for audio-only files
async function setCoverFromBlob(blob) {
  if (!blob || !currentMediaMetadata) return;

  const url = URL.createObjectURL(blob);
  currentCoverURL = url;

  const img = new Image();
  img.onload = () => {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentMediaMetadata.title || '',
      artist: currentMediaMetadata.artist || '',
      album: currentMediaMetadata.album || '',
      artwork: [{ src: url, type: 'image/webp', sizes: `${img.naturalWidth}x${img.naturalHeight}` }]
    });
    // Show cover in UI (checks audio-only after metadata is available)
    showAudioCover();
  };
  img.onerror = () => {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentMediaMetadata.title || '',
      artist: currentMediaMetadata.artist || '',
      album: currentMediaMetadata.album || '',
      artwork: [{ src: url, type: 'image/webp' }]
    });
    showAudioCover();
  };
  img.src = url;
}

// Show/hide audio cover in the player UI (only for audio-only)
function showAudioCover() {
  const coverEl = document.getElementById("audioCover");
  if (!coverEl || !currentCoverURL) return;

  const vW = video.videoWidth;
  const vH = video.videoHeight;
  const isAudioOnly = !vW || !vH || vW === 0 || vH === 0;

  if (isAudioOnly) {
    coverEl.src = currentCoverURL;
    coverEl.classList.remove("hidden");
    // Video element above cover so subtitles render on top
    video.style.position = 'relative';
    video.style.zIndex = '1';
    // Make video background transparent so cover (behind it) is visible
    video.style.background = 'transparent';
  } else {
    hideAudioCover();
  }
}

function hideAudioCover() {
  const coverEl = document.getElementById("audioCover");
  if (coverEl) {
    coverEl.classList.add("hidden");
    coverEl.removeAttribute("src");
  }
  video.style.position = '';
  video.style.zIndex = '';
  video.style.background = '';
  currentCoverURL = null;
}

// Build a replayable queue entry for an ad-hoc source (file/URL played
// outside of the now-playing queue)
function makeAdhocQueueEntry(sourceobject, mediametadata, playlist) {
  const name = playlist?.entryName || mediametadata?.title || "media";
  // Storage paths resolve back to the file — the preferred replay key
  if (playlist?.entryPath) return { name, path: playlist.entryPath };
  if (typeof sourceobject === "string") return { name, path: sourceobject };
  if (sourceobject && typeof sourceobject.getFile === "function") return { name, handle: sourceobject };
  if (sourceobject instanceof File || sourceobject instanceof Blob) return { name, file: sourceobject };
  return { name, path: null }; // MediaStream etc. — cannot replay
}

async function play_source_internal(blobURL, mediametadata, sourceobject, playlist, corsBypass = null) {
  // Queue plays carry an index; anything else is ad-hoc and becomes its
  // own single-item queue so an old playlist can't resume when this ends
  const isQueuePlay = playlist && typeof playlist.index === 'number';
  if (!isQueuePlay && typeof setAdhocNowPlayingQueue === 'function') {
    setAdhocNowPlayingQueue(makeAdhocQueueEntry(sourceobject, mediametadata, playlist));
  }

  // Check if this is an embedded URL (YouTube, Vimeo, etc.) - use embedded player instead
  if (typeof playEmbeddedUrl === 'function' && typeof isEmbeddedUrl === 'function' && isEmbeddedUrl(blobURL)) {
    // Use entry name from playlist if provided
    // For embedded URLs without entry name, use the full URL instead of extracted filename
    let entryName = playlist?.entryName;
    if (!entryName) {
        entryName = sourceobject; // Full URL
    }
    playEmbeddedUrl(blobURL, {
      playlist: playlist,
      entryName: entryName,
      title: mediametadata.title,
      sourceobject: sourceobject
    });
    return;
  }

  // Check if this is an image file - use image viewer instead
  const entryPath = playlist?.entryPath || mediametadata.title || '';
  if (typeof window.isImageFile === 'function' && window.isImageFile(entryPath)) {
    if (typeof window.viewImage === 'function') {
      window.viewImage(sourceobject, entryPath);
      return;
    }
  }

  // Hide image viewer if active (switching from image to video)
  if (typeof window.hideImageViewer === 'function') {
    window.hideImageViewer();
  }

  // Stop embedded player (YouTube/Vimeo) if active - we're switching to normal video
  if (typeof stopEmbeddedPlayer === 'function') {
    stopEmbeddedPlayer();
  }

  try {
    revokeBlobURL();
    currentBlobURL = blobURL;

    // Clear previous subtitles
    clearSubtitles();
    hideAudioCover();

    // Reset video position to start
    video.currentTime = 0;

    // Show loading indicator
    showVideoLoading();

    // Apply CORS bypass for network URLs
    let videoSrc = blobURL;
    const isNetworkUrl = typeof blobURL === 'string' && (blobURL.startsWith('http://') || blobURL.startsWith('https://'));
    if (isNetworkUrl && typeof applyCorsBypass === 'function') {
      videoSrc = applyCorsBypass(blobURL, corsBypass);
    }

    video.srcObject = null;
    video.src = videoSrc;
    // Keep the direction the user last picked rather than starting upright
    restoreVideoRotation();
    hasActiveSource = true;
    hideControls();

    // Store filename for error messages
    const filename = mediametadata.title;
    let retryCount = 0;
    let srcResetCount = 0; // Separate counter for src reset tracking
    const maxRetries = isNetworkUrl ? (typeof getNetworkRetryCount === 'function' ? getNetworkRetryCount() : 256) : 0;
    const retryDelay = typeof getRetryDelay === 'function' ? getRetryDelay() : 0;
    const retryBeforeSrcReset = typeof getRetryBeforeSrcReset === 'function' ? getRetryBeforeSrcReset() : 8;

    // Handle video errors with retry for network URLs
    video.onerror = (e) => {
      if (isNetworkUrl && retryCount < maxRetries) {
        ++retryCount;
        ++srcResetCount;
            const retryMsg = t('retryingLoad', 'Retrying ({count}/{max})...').replace('{count}', retryCount).replace('{max}', maxRetries);
        showVideoError(retryMsg);
        videoStatusOverlay.classList.remove("hidden");
        videoStatusIcon.className = "video-status-icon loading";
        setTimeout(() => {
          // Only reset src after configured number of retries
          if (retryBeforeSrcReset > 0 && srcResetCount >= retryBeforeSrcReset) {
            srcResetCount = 0; // Reset the counter
            const oldSrc = video.src;
            video.src = "";
            video.load();
            video.src = oldSrc;
          } else {
            video.load();
          }
        }, retryDelay);
        return;
      }
      hideVideoStatus();
      showVideoError(getUnsupportedVideoMessage(filename));
      hasActiveSource = false;
      clearVideoPreview();
    };

    // Hide loading when video starts playing
    video.oncanplay = () => {
      hideVideoStatus();
      retryCount = 0; // Reset retry count on successful load
    };

    // Handle stalled/waiting states
    video.onwaiting = () => {
      // Paused rewind steps fire 'waiting' every tick — showing the spinner
      // each time makes the overlay flicker madly.
      if (touchGestureActive === 'rewind') return;
      showVideoLoading();
    };

    video.onplaying = () => {
      hideVideoStatus();
      retryCount = 0; // Reset retry count on successful playback
    };

    // Wait for metadata before playing
    video.onloadedmetadata = () => {
      hideVideoStatus(); // Hide loading when metadata loads
      // Ensure video starts from beginning
      video.currentTime = 0;
      video.play().catch(err => console.warn("Play failed:", err));
      // Resize window to video dimensions if enabled
      if (typeof resizeWindowToVideo === 'function') {
        resizeWindowToVideo(video.videoWidth, video.videoHeight);
      }
      // Show cover image in UI only for audio-only files
      showAudioCover();
    };

    // Ensure video loads the new source
    video.load();

    setIcon(playBtn, "pause");
    setIcon(npPlayBtn, playBtn.dataset.icon);

    // Store original metadata for subtitle updates
    currentMediaMetadata = { ...mediametadata };
    // Set MediaSession - use entry name if available
    // For embedded URLs without entry name, use full URL instead of extracted filename
    let displayTitle;
    if (playlist?.entryName) {
        displayTitle = playlist.entryName;
    } else if (typeof isEmbeddedUrl === 'function' && isEmbeddedUrl(blobURL)) {
        displayTitle = sourceobject; // Full URL for embedded content without custom name
    } else {
        displayTitle = mediametadata.title;
    }
    navigator.mediaSession.metadata = new MediaMetadata({
      title: displayTitle,
      artist: mediametadata.artist || '',
      album: mediametadata.album || ''
    });
    document.title = `PWA Player — ${displayTitle}`;

    const entry = {
      name: displayTitle,
      artist: mediametadata.artist || "",
      path: playlist?.entryPath || blobURL
    };

    updateNowPlayingInfo(entry);

    // Try to auto-load subtitle for storage paths
    if (playlist?.entryPath) {
      tryAutoLoadSidecars(playlist.entryPath);
    }

    if (playlist) {
      kv_delete("lastplayed").catch(() => {});
      kv_set("lastplaylist", playlist).catch(() => {});
    } else {
      const lp = await kv_get("lastplaylist");
      if (!lp) {
        kv_set("lastplayed", sourceobject).catch(() => {});
      }
    }
  } catch (err) {
    console.warn(err);
    hideVideoStatus();
    showVideoError(getUnsupportedVideoMessage(mediametadata?.title));
  }
}

async function play_source_title(sourceobject, customTitle, playlist, corsBypass = null) {
  try {
    // Get metadata as usual
    const result = await getMediaMetadataFromSource(sourceobject);
    if (!result) return;

    const blobURL = result[1];
    const mediametadata = result[2];

    // Override the title
    mediametadata.title = customTitle;

    // Now call the internal playback handler
    await play_source_internal(blobURL, mediametadata, sourceobject, playlist, corsBypass);
  } catch (err) {
    console.warn(err);
  }
}

async function play_source(sourceobject, playlist, corsBypass = null) {
  try {
    const result = await getMediaMetadataFromSource(sourceobject);
    if (!result) return;

    const blobURL = result[1];
    const mediametadata = result[2];

    // Call the shared internal logic
    await play_source_internal(blobURL, mediametadata, sourceobject, playlist, corsBypass);

  } catch (err) {
    console.warn(err);
  }
}

// Play IPTV channel with multiple URLs and fallback
// urls: array of URL strings
// title: channel name
// corsBypass: whether to use CORS bypass
async function play_iptv_with_fallback(urls, title, corsBypass = null) {
  if (!urls || urls.length === 0) return;

  // Channel played outside the queue — single-item ad-hoc queue
  if (typeof setAdhocNowPlayingQueue === 'function') {
    setAdhocNowPlayingQueue({ name: title, path: urls[0] });
  }

  const retryPerSource = typeof getIptvSourceRetryCount === 'function' ? getIptvSourceRetryCount() : 3;
  for (let i = 0; i != urls.length; ++i) {
    const url = urls[i];
    const attemptNum = i + 1;
    const totalSources = urls.length;

    // Show which source we're trying
    if (totalSources > 1) {
      showVideoLoading();
      videoStatusText.textContent = t('tryingSource', `Source ${attemptNum}/${totalSources}...`);
    }

    // Try this URL
    const success = await tryPlayUrl(url, title, corsBypass, retryPerSource, attemptNum, totalSources);

    if (success) {
      return; // Playing successfully
    }

    // Failed - try next source if available
    if (i < urls.length - 1) {
      console.log(`[IPTV] Source ${attemptNum} failed, trying next...`);
    }
  }

  // All sources failed
  showVideoError(t('allSourcesFailed', 'All sources failed'));
}

// Try to play a single URL with retry
// Returns true if successful, false if failed
function tryPlayUrl(url, title, corsBypass, maxRetries, sourceNum, totalSources) {
  return new Promise((resolve) => {
    revokeBlobURL();
    currentBlobURL = url;
    clearSubtitles();
    showVideoLoading();

    // Apply CORS bypass
    let videoSrc = url;
    const isNetworkUrl = typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'));
    if (isNetworkUrl && typeof applyCorsBypass === 'function') {
      videoSrc = applyCorsBypass(url, corsBypass);
    }

    video.srcObject = null;
    video.src = videoSrc;
    // Keep the direction the user last picked rather than starting upright
    restoreVideoRotation();
    hasActiveSource = true;
    hideControls();

    let retryCount = 0;
    let srcResetCount = 0; // Separate counter for src reset tracking
    let resolved = false;

    const retryDelay = typeof getRetryDelay === 'function' ? getRetryDelay() : 0;
    const retryBeforeSrcReset = typeof getRetryBeforeSrcReset === 'function' ? getRetryBeforeSrcReset() : 8;

    const cleanup = () => {
      video.onerror = null;
      video.oncanplay = null;
      video.onplaying = null;
      video.onloadedmetadata = null;
    };

    const fail = () => {
      if (resolved) return;
      resolved = true;
      cleanup();
      video.removeAttribute('src');
      video.load();
      resolve(false);
    };

    const succeed = () => {
      if (resolved) return;
      resolved = true;
      cleanup();
      resolve(true);
    };

    video.onerror = () => {
      if (retryCount < maxRetries) {
        ++retryCount;
        ++srcResetCount;
        const retryMsg = totalSources > 1
          ? t('retryingSource', `Source ${sourceNum}/${totalSources} - Retry ${retryCount}/${maxRetries}`)
          : t('retryingLoad', `Retrying (${retryCount}/${maxRetries})...`);
        showVideoError(retryMsg);
        setTimeout(() => {
          // Only reset src after configured number of retries
          if (retryBeforeSrcReset > 0 && srcResetCount >= retryBeforeSrcReset) {
            srcResetCount = 0; // Reset the counter
            const oldSrc = video.src;
            video.src = "";
            video.load();
            video.src = oldSrc;
          } else {
            video.load();
          }
        }, retryDelay);
      } else {
        fail();
      }
    };

    video.oncanplay = () => {
      hideVideoStatus();
      succeed();
    };

    video.onplaying = () => {
      hideVideoStatus();
      succeed();
    };

    video.onloadedmetadata = () => {
      hideVideoStatus();
      video.play().catch(err => console.warn("Play failed:", err));
      if (typeof resizeWindowToVideo === 'function') {
        resizeWindowToVideo(video.videoWidth, video.videoHeight);
      }
      succeed();
    };

    video.load();

    // Update UI
    setIcon(playBtn, "pause");
    setIcon(npPlayBtn, playBtn.dataset.icon);
    currentMediaMetadata = { title };
    navigator.mediaSession.metadata = new MediaMetadata({ title });
    document.title = `PWA Player — ${title}`;

    updateNowPlayingInfo({ name: title, path: url });
  });
}

const player = video;
const container = document.getElementById("playerContainer");

// Only drags carrying real files count as drops — those always come from
// outside the window. In-page drags (images, selected text, links) never
// have a "Files" type and are left to the browser's default behavior.
function isExternalFileDrag(e) {
    const types = e.dataTransfer && e.dataTransfer.types;
    return !!types && Array.prototype.indexOf.call(types, "Files") !== -1;
}

["dragenter", "dragover", "dragleave", "drop"].forEach(eventName => {
    window.addEventListener(eventName, e => {
        if (isExternalFileDrag(e)) e.preventDefault();
    });
});

window.addEventListener("dragover", e => {
    container.style.outline = isExternalFileDrag(e) ? "3px dashed #4caf50" : "none";
});

window.addEventListener("dragleave", () => {
    container.style.outline = "none";
});

window.addEventListener("drop", async e => {
    container.style.outline = "none";
    if (!isExternalFileDrag(e)) return;
    // Check for directory drag (using DataTransferItem)
    const items = e.dataTransfer.items;
    if (items && items.length > 0) {
        for (const item of items) {
            if (item.kind === "file") {
                const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
                if (entry && entry.isDirectory) {
                    // It's a directory - check if we're in storage view
                    const storageView = document.getElementById('storageView');
                    const isInStorageView = storageView && !storageView.classList.contains('hidden');

                    try {
                        const dirHandle = await item.getAsFileSystemHandle();
                        if (dirHandle && dirHandle.kind === "directory") {
                            if (isInStorageView) {
                                // In storage view - add to external storage
                                await addDirectoryToExternalStorage(dirHandle);
                            } else {
                                // Not in storage view - play as temporary directory
                                await playTemporaryDirectory(dirHandle);
                            }
                        }
                    } catch (err) {
                        console.error("Failed to handle directory:", err);
                        alert(t('failedToImportExternal', "Failed to add directory to external storage."));
                    }
                    return;
                }
            }
        }
    }

    // Handle multiple files (images and media)
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
        // Check if images are disabled from being added to playlist
        const imagesDisabled = typeof window.isImageToPlaylistDisabled === 'function' && window.isImageToPlaylistDisabled();

        // Check if all are images
        const imageFiles = Array.from(files).filter(f => window.isImageFile && window.isImageFile(f.name));
        const mediaFiles = Array.from(files).filter(f => f.type.startsWith("video/") || f.type.startsWith("audio/"));

        if (imageFiles.length > 0 && mediaFiles.length === 0) {
            // Only images
            if (imagesDisabled) {
                // Images disabled - just view the first image without adding to queue
                if (typeof window.viewImage === 'function') {
                    window.viewImage(imageFiles[0], imageFiles[0].name);
                }
            } else {
                // Add to now playing queue and play first (temporary entries)
                const queue = imageFiles.map(f => ({
                    name: f.name,
                    file: f, // File object from drop
                    isTemporary: true // Mark as temporary - cannot be saved to playlists
                }));
                if (typeof startNowPlayingFromPlaylistTable === 'function') {
                    startNowPlayingFromPlaylistTable(queue, 0, null, true);
                }
            }
            return;
        }

        if (mediaFiles.length > 0) {
            // Media files - play first
            play_source(mediaFiles[0]);
            return;
        }

        // Mixed files or unknown types - just play first
        if (files.length > 0) {
            play_source(files[0]);
        }
        return;
    }

    alert(t('dropMediaOrDirectory', "Please drop a video, audio file, image, or directory"));
});

// Play a temporary directory (not added to storage)
async function playTemporaryDirectory(dirHandle) {
    // Verify permission first
    if (!await verifyPermission(dirHandle)) {
        alert(t('permissionDenied', 'Permission denied'));
        return;
    }

    // Check if images are disabled from being added to playlist
    const imagesDisabled = typeof window.isImageToPlaylistDisabled === 'function' && window.isImageToPlaylistDisabled();

    // Collect playable files from directory
    const files = [];
    for await (const [name, handle] of dirHandle.entries()) {
        if (handle.kind === "file" && window.isPlayableOrImageFile && window.isPlayableOrImageFile(name)) {
            // Skip images if disabled
            if (imagesDisabled && window.isImageFile && window.isImageFile(name)) continue;
            files.push({ name, handle });
        }
    }

    if (files.length === 0) {
        alert(t('noPlayableFiles', 'No playable files found in folder'));
        return;
    }

    // Sort files by name
    files.sort((a, b) => a.name.localeCompare(b.name));

    // Create queue entries with file handles - these are temporary and NOT persistable
    const queue = files.map(f => ({
        name: f.name,
        handle: f.handle, // FileSystemFileHandle - used to get file on play
        dirHandle: dirHandle, // Keep directory handle for permission renewal
        isTemporary: true // Mark as temporary - should not be saved to playlists
    }));

    // Play from now playing
    if (typeof startNowPlayingFromPlaylistTable === 'function') {
        startNowPlayingFromPlaylistTable(queue, 0, null, true);
    }
}

// Add directory to external storage (like Import External button)
async function addDirectoryToExternalStorage(dirHandle) {
    const ok = await verifyPermission(dirHandle);
    if (!ok) return;

    const name = dirHandle.name;

    // Load existing external dirs
    let dirs = await kv_get("external_dirs") || {};

    // Prevent overwriting an existing entry
    if (dirs[name]) {
        alert(`External directory "${name}" already exists.`);
        return;
    }

    // Save new entry
    dirs[name] = dirHandle;
    await kv_set("external_dirs", dirs);

    // Update in-memory cache
    window.externalStorageRoot = dirs;

    // Re-render storage if the function exists
    if (typeof renderStorage === 'function') {
        renderStorage();
    }
    if (await glassConfirm(`External directory "${name}" added.\nDo you want to play now`)) {
      addDirectoryToPlaylist(await loadExternalDirs(), "external_storage", "external", name, null);
    }
}

async function togglePlayBtn()
{
    // If embedded player (YouTube) is active → let embeddedplayer.js handle it
    if (typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive()) {
        return;
    }
    // If a video is already loaded and playable → toggle play/pause
    if (hasActiveSource && video.readyState >= 3 && !video.ended) {
        video.paused ? video.play() : video.pause();
        setIcon(playBtn, video.paused ? "play" : "pause");
        setIcon(npPlayBtn, playBtn.dataset.icon);
        return;
    }
    // No active source or video ended → try to restore or play default playlist
    const restored = await restoreLastPlayback();
    if (restored) return;
    // Nothing to restore → open picker
    pickerBtn.click();
}

playBtn.onclick = togglePlayBtn;
npPlayBtn.onclick = togglePlayBtn;

// Clear video source when switching to embedded player (iframe)
function clearVideoSource() {
  video.pause();
  video.currentTime = 0;
  video.srcObject = null;
  video.removeAttribute("src");
  // Drop load handlers — a pending retry timer could otherwise re-fire
  // onerror and resurrect the loading/error overlay over embedded players
  video.onerror = null;
  video.onwaiting = null;
  video.load();
  hasActiveSource = false;
  clearVideoPreview();
  revokeBlobURL();
  hideAudioCover();
  hideVideoStatus();
}
// Make it globally accessible for embedded player
window.clearVideoSource = clearVideoSource;

async function toggleStopBtn()
{
    stopSkip(true);
    video.pause();
    video.currentTime = 0;
    video.srcObject = null;
    video.removeAttribute("src");
    video.load();
    hasActiveSource = false;
    clearVideoPreview();
    revokeBlobURL();
    currentMediaMetadata = null;
    setIcon(playBtn, "play");
    setIcon(npPlayBtn, "play");
    // Clear subtitles
    clearSubtitles();
    hideAudioCover();

    navigator.mediaSession.metadata = new MediaMetadata({});
    document.title = `PWA Player`;
    // Clear last played/playlist so default playlist can take over on next play
    kv_delete("lastplaylist").catch(() => {});
    kv_delete("lastplayed").catch(() => {});
    // Clear A-B loop
    if (typeof clearABLoop === 'function') clearABLoop();
    // Show controls when nothing is playing
    ensureControlsVisibility();
}

stopBtn.onclick = toggleStopBtn;
npStopBtn.onclick = toggleStopBtn;

// =====================================================
// Skip Back/Forward buttons with exponential long press support
// =====================================================
const LONG_PRESS_DELAY = 500; // ms before acceleration starts
const FAST_SKIP_INTERVAL = 100; // ms between visual updates

let skipIntervalId = null;
let skipDirection = 0;
let skipPressStartTime = 0;
window.pendingSeekTarget = null; // track where we want to seek to (global for settings.js)

function performSkip(direction, pressDuration = 0) {
    if (pressDuration < 0) pressDuration = 0;
    direction = Math.sign(direction) || 0;

    const bounds = getSeekableBounds();
    const seekStart = bounds ? bounds.start : 0;
    const seekEnd = bounds ? bounds.end : 0;

    let currentTime = getActiveCurrentTime();
    if (!isFinite(currentTime)) currentTime = seekStart;
    currentTime = Math.max(seekStart, Math.min(currentTime, seekEnd));

    let clampedTime;
    if (!bounds || !direction || seekEnd <= seekStart)
    {
      clampedTime = currentTime;
    }
    else if (currentTime <= seekStart && direction < 0)
    {
      clampedTime = seekStart;
    }
    else if (currentTime >= seekEnd && direction > 0)
    {
      clampedTime = seekEnd;
    }
    else
    {

      // Fixed skip parameters
      const skipShortBack = 2;        // backward only, 0–1s
      const skipMedium = 5;           // 1–3s
      const skipMid = 15;             // minimum after 3s
      const skipPercentMax = 2;       // max skip as percentage of video duration

      const t1 = 1000;                // 1 second
      const t2 = 3000;                // 3 seconds
      const accelEnd = 30000;         // 30 seconds

      const maxSkip = (seekEnd - seekStart) * (skipPercentMax / 100);

      let skipAmount;

      if (pressDuration <= t1) {
          // Phase 1: 0–1s
          skipAmount = direction < 0 ? skipShortBack : skipMedium;

      } else if (pressDuration <= t2) {
          // Phase 2: 1–3s → always 5s
          skipAmount = skipMedium;

      } else if (pressDuration >= accelEnd) {
          // Phase 4: cap at max skip
          skipAmount = maxSkip;

      } else {
          // Phase 3: logarithmic growth from 15 → maxSkip
          const t = (pressDuration - t2) / (accelEnd - t2); // normalized 0 → 1

          // Logarithmic smoothing (0 → 1)
          const smooth = Math.log(1 + 9 * t) / Math.log(10);

          skipAmount = skipMid + (maxSkip - skipMid) * smooth;

          if (skipAmount < skipMid) skipAmount = skipMid;
      }
      const newTime = currentTime + direction * skipAmount;
      clampedTime = Math.max(seekStart, Math.min(newTime, seekEnd));

    }
    if (!isFinite(clampedTime)) clampedTime = currentTime;

    const displaystring = `${formatTime(clampedTime)} / ${formatTime(seekEnd)}`;

    // Store pending seek target
    window.pendingSeekTarget = clampedTime;

    updateTimeDisplay(displaystring);

    // Update progress bar visually (without triggering seek)
    progressBar.max = seekEnd;
    progressBar.value = clampedTime;
    npProgressBar.max = seekEnd;
    npProgressBar.value = clampedTime;
}

function startSkip(direction) {
    // Clear any existing skip timer first — repeated pointerdown (multi-touch,
    // lost pointerup, fast re-press) must never stack intervals
    if (skipIntervalId) {
        clearTimeout(skipIntervalId);
        clearInterval(skipIntervalId);
        skipIntervalId = null;
    }

    skipDirection = direction;
    skipPressStartTime = Date.now();
    window.pendingSeekTarget = null;
    window.hasControlsPointerActivity = true;
    skippingTime = null;

    if (!getSeekableBounds())
    {
      skipDirection = 0;
      skipPressStartTime = 0;
      window.hasControlsPointerActivity = false;
      return;
    }
    // Initial visual update (no seek)
    performSkip(direction, 0);

    // Start visual acceleration after LONG_PRESS_DELAY
    skipIntervalId = setTimeout(() => {

        skipIntervalId = setInterval(() => {
            // Effective long-press duration (time since acceleration started)
            const pressDuration = Date.now() - skipPressStartTime;
            performSkip(direction, pressDuration); // visual updates only
        }, FAST_SKIP_INTERVAL);

    }, LONG_PRESS_DELAY);
}

let skippingTime;

function stopSkip(noseek) {
    if (skipIntervalId) {
        clearTimeout(skipIntervalId);
        clearInterval(skipIntervalId);
        skipIntervalId = null;
    }
    // Perform final actual seek to pending target
    if (window.pendingSeekTarget !== null) {
      if(!noseek)
      {
        seekActivePlayerToTime(window.pendingSeekTarget);
      }
      window.pendingSeekTarget = null;
    }
    skipDirection = 0;
    skipPressStartTime = 0;
    skippingTime = null;
    window.pendingSeekTarget = null;
    window.hasControlsPointerActivity = false;
}

function stopSkipPointer() {
    stopSkip();
    // Restart auto-hide timer after interaction ends
    if (hasActiveSource) {
        showControls(true);
    }
}

// Setup skip button event handlers using pointer events for VR compatibility
function setupSkipButton(btn, direction) {
    btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        startSkip(direction);
    });
    btn.addEventListener('pointerup', stopSkipPointer);
    btn.addEventListener('pointerleave', stopSkipPointer);
    btn.addEventListener('pointercancel', stopSkipPointer);
    btn.addEventListener('lostpointercapture', stopSkipPointer);
}

setupSkipButton(skipBackBtn, -1);
setupSkipButton(skipForwardBtn, 1);
setupSkipButton(npSkipBackBtn, -1);
setupSkipButton(npSkipForwardBtn, 1);

function pickFileSafariFallback(accept = "*/*") {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;

    input.onchange = () => resolve(input.files[0]);
    input.click();
  });
}

pickerBtn.onclick = async (e) => {
  try {
    let file;

    if (typeof window.showOpenFilePicker === "function") {
      // Modern browsers (Chrome / Edge)
      // Use startIn: 'videos' as default, but allow all media types
      const [handle] = await window.showOpenFilePicker({
        startIn: 'videos',
        types: [
          {
            description: 'Video Files',
            accept: {
              'video/*': ['.mp4', '.webm', '.mkv', '.mov']
            }
          },
          {
            description: 'Audio Files',
            accept: {
              'audio/*': ['.mp3', '.wav', '.m4a', '.flac', '.ogg']
            }
          },
          {
            description: 'Image Files',
            accept: {
              'image/*': ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg', '.ico', '.avif']
            }
          }
        ]
      });
      file = handle; // pass handle to your existing logic
    } else {
      // Safari / Firefox fallback - accept video, audio, and image
      file = await pickFileSafariFallback("video/*,audio/*,image/*");
    }

    // Check if it's an image file
    const fileName = file.name || (file.getFile ? (await file.getFile()).name : '');
    if (window.isImageFile && window.isImageFile(fileName)) {
      window.viewImage(file, fileName);
    } else {
      play_source(file).catch(nop);
    }
  } catch (err) {
    // User cancelled the picker — do nothing
  }
};

// Decode HTML entities in subtitle text (e.g., &gt; → >, &amp; → &)
function decodeHtmlEntities(text) {
  const textarea = document.createElement('textarea');
  textarea.innerHTML = text;
  return textarea.value;
}

// Update MediaSession with current subtitle text
function updateMediaSessionSubtitle(subtitleText) {
  if (!currentMediaMetadata) return;

  // Check if subtitle in MediaSession is enabled
  if (typeof isSubtitleInMediaSessionEnabled === 'function' && !isSubtitleInMediaSessionEnabled()) {
    return;
  }

  if (subtitleText) {
    // Decode HTML entities and clean up the text
    let cleanText = decodeHtmlEntities(subtitleText);
    // Split into lines
    const lines = cleanText.split(/[\r\n]+/).filter(line => line.trim());

    // First line as title (use space if empty to prevent Android showing URL)
    const firstLine = lines[0] ? lines[0].trim() : ' ';
    // Remaining lines as artist (use space if empty to prevent Android showing URL)
    const remainingLines = lines.slice(1).join(' ').trim() || ' ';

    const updatedMetadata = {
      title: firstLine,
      artist: remainingLines,
      album: currentMediaMetadata.album || ''
    };
    if (currentCoverURL) {
      updatedMetadata.artwork = [{ src: currentCoverURL, type: 'image/webp' }];
    }
    navigator.mediaSession.metadata = new MediaMetadata(updatedMetadata);
  } else {
    // No active subtitle - show space to prevent Android showing URL
    const metadata = {
      title: ' ',
      artist: ' ',
      album: currentMediaMetadata.album || ''
    };
    if (currentCoverURL) {
      metadata.artwork = [{ src: currentCoverURL, type: 'image/webp' }];
    }
    navigator.mediaSession.metadata = new MediaMetadata(metadata);
  }
}

// Set up cuechange listener for a text track
function setupSubtitleMediaSession(textTrack) {
  textTrack.addEventListener('cuechange', () => {
    if (textTrack.mode !== 'showing') return;

    const activeCues = textTrack.activeCues;
    if (activeCues && activeCues.length > 0) {
      const cue = activeCues[0];
      const subtitleText = cue.text || '';
      updateMediaSessionSubtitle(subtitleText);
    } else {
      updateMediaSessionSubtitle('');
    }
  });
}

// Force subtitle MediaSession update on seek (browsers may not fire cuechange on seek)
video.addEventListener('seeked', () => {
  rewindSeekPending = false;
  const tracks = video.textTracks;
  for (let i = 0; i < tracks.length; i++) {
    if (tracks[i].mode === 'showing') {
      const activeCues = tracks[i].activeCues;
      if (activeCues && activeCues.length > 0) {
        updateMediaSessionSubtitle(activeCues[0].text || '');
      } else {
        updateMediaSessionSubtitle('');
      }
      break;
    }
  }
});

// Subtitle loader
async function loadSubtitle(file) {
  let url;
  let isBlob = false;

  // 1. Handle the different input types
  if (typeof file === 'string') {
    // Remote storage: it's already a URL
    url = file;
  } else if (file instanceof FileSystemFileHandle) {
    // Local storage (OPFS/External): get the File object, then create URL
    const fileObj = await file.getFile();
    url = URL.createObjectURL(fileObj);
    isBlob = true;
  } else if (file instanceof File || file instanceof Blob) {
    // Direct File/Blob object
    url = URL.createObjectURL(file);
    isBlob = true;
  } else {
    throw new Error("Unsupported subtitle file type");
  }

  // 2. Remove existing subtitles
  for (let i = 0; i < video.textTracks.length; ++i) {
    video.textTracks[i].mode = 'disabled';
  }
  
  const existingTracks = video.querySelectorAll('track');
  existingTracks.forEach(t => {
    // Only revoke if it was a local blob we created
    if (t.src.startsWith('blob:')) {
        URL.revokeObjectURL(t.src);
    }
    t.remove();
  });

  // 3. Add new track
  const track = document.createElement('track');
  track.kind = 'subtitles';
  track.label = 'Loaded Subtitles';
  track.srclang = 'en';
  track.src = url;
  track.default = true;
  
  // CORS Requirement: If it's a remote URL, the video element needs crossOrigin
  if (typeof file === 'string') {
    video.crossOrigin = "anonymous";
  }

  video.appendChild(track);

  // 4. Enable the track
  // Wait for the track to be added to the DOM properly
  track.onload = () => {
      const textTrack = Array.from(video.textTracks).find(t => t.label === 'Loaded Subtitles');
      if (textTrack) {
          textTrack.mode = 'showing';
          setupSubtitleMediaSession(textTrack);
      }
      
      if (!controls.classList.contains('hidden')) {
        updateSubtitlePosition(true);
      }
  };

  setIcon(subtitleBtn, 'subtitlesOn');
}

// Expose loadSubtitle globally for storage.js to use
window.loadSubtitle = loadSubtitle;

subtitleBtn.onclick = async () => {
  // If subtitles already loaded, toggle them
  const tracks = video.textTracks;
  if (tracks.length > 0) {
    const track = tracks[0];
    if (track.mode === 'showing') {
      track.mode = 'hidden';
      setIcon(subtitleBtn, 'subtitles');
      // Restore original metadata when hiding subtitles
      updateMediaSessionSubtitle('');
      return;
    } else {
      track.mode = 'showing';
      setIcon(subtitleBtn, 'subtitlesOn');
      return;
    }
  }

  // No subtitles loaded yet - check if video is playing
  if (!hasActiveSource) {

    // Pick video first (without auto-play), then subtitle
    try {
      let videoFile;
      if (typeof window.showOpenFilePicker === "function") {
        const [handle] = await window.showOpenFilePicker({
          startIn: 'videos'
        });
        videoFile = handle;
      } else {
        videoFile = await pickFileSafariFallback("video/*");
      }

      // Now pick subtitle
      try {
        let subhd;
        if (typeof window.showOpenFilePicker === "function") {
          const [subHandle] = await window.showOpenFilePicker({
            types: [{
              description: 'Subtitle Files',
              accept: { 'text/vtt': ['.vtt'] }
            }]
          });
          await play_source(videoFile, null);
          await loadSubtitle(subHandle);
        } else {
          const subFile = await pickFileSafariFallback(".vtt");
          if (subFile)
          {
            await play_source(videoFile, null);
            await loadSubtitle(subFile);
          }
        }
      } catch (err) {
        // User cancelled subtitle picker - play video without subtitles
      }

    } catch (err) {
      // User cancelled video picker
    }
    return;
  }

  // Video is playing - pick subtitle file
  try {
    if (typeof window.showOpenFilePicker === "function") {
      const [handle] = await window.showOpenFilePicker({
        types: [{
          description: 'Subtitle Files',
          accept: { 'text/vtt': ['.vtt'] }
        }]
      });
      await loadSubtitle(handle);
    } else {
      const file = await pickFileSafariFallback(".vtt");
      if (file) await loadSubtitle(file);
    }
  } catch (err) {
    // User cancelled
  }
};

webBtn.onclick = async () => {
  try {
    const url = await glassPrompt(t('enterWebURL', "Enter web URL:"));

    if (url)
    {
      // Check if it's a YouTube URL first
      if (typeof playEmbeddedUrl === 'function' && playEmbeddedUrl(url)) {
        return; // YouTube player created successfully
      }
      play_source(url).catch(nop);
    }
  }
  catch (err) {
      console.warn("web picker cancelled or failed:", err);
  }
};

function volumeSliderInput(objVolumeSlider)
{
  const percent = parseInt(objVolumeSlider.value, 10); // raw percent
  const normalized = Math.min(1, Math.max(0, percent / 100));

  if (volumeToggleBtn.dataset.icon === "volume") {
    player.volume = normalized;
  }
}

volumeSlider.addEventListener("input", () => {
  volumeSliderInput(volumeSlider);
});

npVolumeSlider.addEventListener("input", () => {
  volumeSliderInput(npVolumeSlider);
});

// Track volume slider pointer activity to prevent auto-hide
volumeSlider.addEventListener("pointerdown", () => {
  window.hasControlsPointerActivity = true;
});
volumeSlider.addEventListener("pointerup", () => {
  window.hasControlsPointerActivity = false;
  if (hasActiveSource) showControls(true);
});
volumeSlider.addEventListener("pointercancel", () => {
  window.hasControlsPointerActivity = false;
});

npVolumeSlider.addEventListener("pointerdown", () => {
  window.hasControlsPointerActivity = true;
});
npVolumeSlider.addEventListener("pointerup", () => {
  window.hasControlsPointerActivity = false;
  if (hasActiveSource) showControls(true);
});
npVolumeSlider.addEventListener("pointercancel", () => {
  window.hasControlsPointerActivity = false;
});

function volumeToggleBtnClick()
{
  if (volumeToggleBtn.dataset.icon === "volume") {
    video.volume = 0;
    setIcon(volumeToggleBtn, "volumeOff");
  } else {
    const percent = parseInt(volumeSlider.value, 10); // raw percent
    const normalized = Math.min(1, Math.max(0, percent / 100));
    player.volume = normalized;
    setIcon(volumeToggleBtn, "volume");
  }
  setIcon(npVolumeToggleBtn, volumeToggleBtn.dataset.icon);
}

// Toggle visibility on button click
volumeToggleBtn.addEventListener("click", volumeToggleBtnClick);
npVolumeToggleBtn.addEventListener("click", volumeToggleBtnClick);

// The rotate-view button is a view preference, not a per-file property: the
// last direction is remembered and reused for every source and page load,
// unless Settings → "Remember rotate direction" is turned off.
const VIDEO_ROTATION_STORAGE_KEY = "videoRotationDeg";

function isKeepRotationEnabled() {
  return localStorage.getItem("keepRotation") !== "false";
}

function normalizeVideoRotation(deg) {
  const rounded = Math.round((Number(deg) || 0) / 90) * 90;
  return ((rounded % 360) + 360) % 360;
}

function getSavedVideoRotation() {
  if (!isKeepRotationEnabled()) return 0;
  try {
    const saved = parseInt(localStorage.getItem(VIDEO_ROTATION_STORAGE_KEY), 10);
    return normalizeVideoRotation(saved);
  } catch (e) {
    return 0;
  }
}

function saveVideoRotation(deg) {
  try {
    if (isKeepRotationEnabled()) {
      localStorage.setItem(VIDEO_ROTATION_STORAGE_KEY, String(deg));
    } else {
      localStorage.removeItem(VIDEO_ROTATION_STORAGE_KEY);
    }
  } catch (e) {}
}

let videoRotationDeg = getSavedVideoRotation();

function setVideoRotation(deg) {
  videoRotationDeg = normalizeVideoRotation(deg);
  saveVideoRotation(videoRotationDeg);
  const applyRotClasses = (el) => {
    if (!el) return;
    el.classList.toggle("rot90", videoRotationDeg === 90);
    el.classList.toggle("rot180", videoRotationDeg === 180);
    el.classList.toggle("rot270", videoRotationDeg === 270);
  };
  applyRotClasses(video);
  // Rotate the audio cover the same way so music art follows the view
  applyRotClasses(document.getElementById("audioCover"));
  // Rotate the embedded player (YouTube/Spotify/... iframes) as well. The
  // iframe content is painted first and then transformed by CSS, so this
  // works for third-party embeds we cannot script into.
  refreshEmbeddedRotation();
  // Cues follow the video through the same transform, so their offset has to
  // be recomputed against the new orientation (and dropped when rotated).
  updateSubtitlePosition(!controls.classList.contains("hidden"));
}

// Re-apply the remembered direction instead of resetting to upright
function restoreVideoRotation() {
  setVideoRotation(getSavedVideoRotation());
}
window.restoreVideoRotation = restoreVideoRotation;

// Rotation for embeds lives on #embeddedPlayer, whose transform reaches the
// iframe inside it. An iframe that fullscreens itself (platform FS button /
// allowfullscreen) is promoted to the top layer and no longer inherits that
// transform, so the classes are moved onto the iframe instead.
function refreshEmbeddedRotation() {
  const container = document.getElementById("embeddedPlayer");
  if (!container) return;
  const rotClasses = ["rot90", "rot180", "rot270"];
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement ||
               document.mozFullScreenElement || null;
  const fsIframe = fsEl && fsEl.tagName === "IFRAME" && container.contains(fsEl) ? fsEl : null;
  const applyTo = (el) => {
    rotClasses.forEach((cls) => {
      el.classList.toggle(cls, videoRotationDeg === parseInt(cls.slice(3), 10));
    });
  };
  const strip = (el) => rotClasses.forEach((cls) => el.classList.remove(cls));

  // Only one element may carry the rotation, otherwise it is applied twice
  container.querySelectorAll("iframe").forEach((f) => {
    if (f !== fsIframe) strip(f);
  });
  if (fsIframe) {
    strip(container);
    applyTo(fsIframe);
  } else {
    applyTo(container);
  }
}
window.refreshEmbeddedRotation = refreshEmbeddedRotation;

rotationBtn.addEventListener("click", () => {
  setVideoRotation(videoRotationDeg + 90);
});

video.addEventListener("timeupdate", () => {
  // Skip when embedded player is active - let embedded player handle progress
  if (typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive()) {
    return;
  }

  // Don't update display while we're showing skip preview
  if (window.pendingSeekTarget !== null) {
    return;
  }

  const duration = video.duration;
  if (!hasActiveSource || Number.isNaN(duration))
  {
    updateTimeDisplay("00:00 / 00:00");
    progressBar.max = 0;
    progressBar.value = 0;
    npProgressBar.max = 0;
    npProgressBar.value = 0;
    return;
  }
  const currentTime = video.currentTime;
  const current = formatTime(currentTime);

  let total = null;
  if (Number.isFinite(video.duration) && video.duration > 0) {
      total = formatTime(video.duration);
  }

  // Don't update progress bar value while user is dragging it
  if (!window.isDraggingProgressBar) {
    let todisplay;
    if (total) {
      todisplay = `${current} / ${total}`;
    } else {
      todisplay = current;
    }
    updateTimeDisplay(todisplay);
    progressBar.max = duration;
    progressBar.value = currentTime;
    npProgressBar.max = duration;
    npProgressBar.value = currentTime;
  }
});

function fullscreencallback()
{
  const embeddedActive = typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive();
  const inNativeVideoFs = video.webkitDisplayingFullscreen === true;

  if (document.fullscreenElement || document.webkitFullscreenElement || inNativeVideoFs) {
    if (document.exitFullscreen) {
        document.exitFullscreen();
    } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
    }
    if (inNativeVideoFs) video.webkitExitFullscreen();
    if (!embeddedActive) {
        showControls(hasActiveSource);
    }
  } else {
    // Document-level fullscreen keeps our dock and status overlay usable.
    // Exception: iOS Safari on iPhone has no element fullscreen at all —
    // video.webkitEnterFullscreen (native player UI) is the only option.
    const docFs = document.documentElement.requestFullscreen ||
                  document.documentElement.webkitRequestFullscreen;
    if (!embeddedActive && !docFs && video.webkitEnterFullscreen &&
        hasActiveSource && video.readyState >= 1) {
        video.webkitEnterFullscreen();
    } else if (docFs) {
        // navigationUI:"hide" removes the Android system nav bar in
        // fullscreen ("show"/default keeps it painted on top)
        const p = docFs.call(document.documentElement, { navigationUI: "hide" });
        if (p && p.catch) p.catch(() => {});
    }
    // For embedded player, don't hide controls - fullscreen works same as non-fullscreen
    if (hasActiveSource && !embeddedActive) {
        hideControls();
    }
  }
}

fullscreenBtn.onclick = fullscreencallback;

// Progress bar input handler - updates time display during drag
function handleProgressBarInput(bar, timeDisplayEl) {
  const time = parseFloat(bar.value);
  if (isFinite(video.duration) && video.duration > 0) {
    const current = formatTime(time);
    const total = formatTime(video.duration);
    if (timeDisplayEl) {
      timeDisplayEl.textContent = `${current} / ${total}`;
    }
  }
}

progressBar.oninput = () => handleProgressBarInput(progressBar, timeDisplay);
progressBar.onchange = () => {
  video.currentTime = progressBar.value;
  window.isDraggingProgressBar = false;
  window.hasControlsPointerActivity = false;
  if (hasActiveSource) showControls(true);
};

npProgressBar.oninput = () => handleProgressBarInput(npProgressBar, npTimeDisplay);
npProgressBar.onchange = () => {
  video.currentTime = npProgressBar.value;
  window.isDraggingProgressBar = false;
  window.hasControlsPointerActivity = false;
  if (hasActiveSource) showControls(true);
};

// =====================================================
// Video/Image Preview on Progress Bar
// =====================================================
let previewLoadedSrc = null;
let previewLoadedImageQueue = null; // For image preview, store the queue

function showVideoPreview(time, xPos) {
  // Skip if image viewer is active
  if (typeof window.isImageViewerActive === 'function' && window.isImageViewerActive()) {
    showImagePreview(time, xPos);
    return;
  }

  if (!videoPreview || !previewVideo || !hasActiveSource) return;
  if (!isFinite(video.duration) || video.duration === Infinity) return;
  // Check if video preview is enabled
  if (typeof isVideoPreviewEnabled === 'function' && !isVideoPreviewEnabled()) return;
  // Only show preview for videos (has width/height), not audio
  if (!video.videoWidth || !video.videoHeight || video.videoWidth === 0 || video.videoHeight === 0) return;

  // Hide image preview, show video preview
  if (previewImage) previewImage.style.display = "none";
  previewVideo.style.display = "block";

  // Set source if not already set
  if (previewLoadedSrc !== video.src) {
    previewVideo.src = video.src;
    previewLoadedSrc = video.src;
  }

  // Show preview
  videoPreview.style.display = "block";
  previewTime.textContent = formatTime(time);

  // Position preview
  const containerRect = progressContainer.getBoundingClientRect();
  const previewWidth = 160;
  let left = xPos - previewWidth / 2;
  left = Math.max(0, Math.min(left, containerRect.width - previewWidth));
  videoPreview.style.left = left + "px";

  // Seek preview video (already muted in HTML)
  previewVideo.currentTime = time;
}

// Image/Video preview when viewing items in queue
async function showImagePreview(index, xPos) {
  if (!videoPreview) return;

  // Get the queue
  const queue = typeof getActiveQueue === 'function' ? getActiveQueue() : null;
  if (!queue || queue.length === 0) return;

  // Get the target entry
  const targetIndex = Math.max(0, Math.min(Math.floor(index), queue.length - 1));
  const entry = queue[targetIndex];

  if (!entry) return;

  // Check if this entry is an image or video
  const entryName = entry.name || entry.path || '';
  const isImage = typeof window.isImageFile === 'function' && window.isImageFile(entryName);

  // For images, check if image preview is enabled (disabled by default due to performance)
  if (isImage && typeof window.isImagePreviewEnabled === 'function' && !window.isImagePreviewEnabled()) {
    // Just show the index number without loading the image
    videoPreview.style.display = "block";
    if (previewImage) previewImage.style.display = "none";
    if (previewVideo) previewVideo.style.display = "none";
    previewTime.textContent = `${targetIndex + 1}/${queue.length}`;
    const containerRect = progressContainer.getBoundingClientRect();
    const previewWidth = 160;
    let left = xPos - previewWidth / 2;
    left = Math.max(0, Math.min(left, containerRect.width - previewWidth));
    videoPreview.style.left = left + "px";
    return;
  }

  try {
    // Get blob URL for the entry
    let blobURL = null;
    let fileHandle = null;

    if (entry.handle && typeof entry.handle.getFile === 'function') {
      fileHandle = entry.handle;
      const file = await entry.handle.getFile();
      blobURL = URL.createObjectURL(file);
    } else if (entry.file && (entry.file instanceof File || entry.file instanceof Blob)) {
      blobURL = URL.createObjectURL(entry.file);
    } else if (entry.path && entry.path.startsWith('blob:')) {
      blobURL = entry.path;
    } else if (typeof storage_resolvePath === 'function' && entry.path) {
      const handle = await storage_resolvePath(entry.path);
      if (handle && typeof handle.getFile === 'function') {
        fileHandle = handle;
        const file = await handle.getFile();
        blobURL = URL.createObjectURL(file);
      }
    }

    if (!blobURL) return;

    if (isImage) {
      // Show image preview
      if (previewVideo) previewVideo.style.display = "none";
      if (previewImage) {
        previewImage.style.display = "block";
        if (previewLoadedImageQueue !== blobURL) {
          previewImage.src = blobURL;
          previewLoadedImageQueue = blobURL;
        }
      }
    } else {
      // Show video preview (for video files in queue)
      if (previewImage) previewImage.style.display = "none";
      if (previewVideo) {
        previewVideo.style.display = "block";
        if (previewLoadedSrc !== blobURL) {
          previewVideo.src = blobURL;
          previewLoadedSrc = blobURL;
          // Wait for video to be ready before seeking
          previewVideo.onloadedmetadata = () => {
            previewVideo.currentTime = 0;
          };
        } else {
          // Already loaded, just seek to beginning
          previewVideo.currentTime = 0;
        }
      }
    }

    // Show preview container
    videoPreview.style.display = "block";
    previewTime.textContent = `${targetIndex + 1}/${queue.length}`;

    // Position preview
    const containerRect = progressContainer.getBoundingClientRect();
    const previewWidth = 160;
    let left = xPos - previewWidth / 2;
    left = Math.max(0, Math.min(left, containerRect.width - previewWidth));
    videoPreview.style.left = left + "px";
  } catch (err) {
    console.warn('Failed to load preview:', err);
  }
}

function hideVideoPreview() {
  if (videoPreview) {
    videoPreview.style.display = "none";
  }
}

// Clear preview video/image resources
function clearVideoPreview() {
  if (previewVideo) {
    previewVideo.removeAttribute("src");
    previewVideo.load();
  }
  if (previewImage) {
    previewImage.removeAttribute("src");
  }
  previewLoadedSrc = null;
  previewLoadedImageQueue = null;
  hideVideoPreview();
}

// Track when user is actively dragging the progress bar (pointer down)
window.isDraggingProgressBar = false;
window.hasControlsPointerActivity = false;

// Common function to setup pointer events for a progress bar
function setupProgressBarPointerEvents(progressBarEl, containerEl) {
  if (!progressBarEl) return;

  const container = containerEl || progressBarEl.parentElement;

  // pointermove: show preview and update visual position
  container.addEventListener("pointermove", (e) => {
    // Check if image viewer is active - use image preview logic
    if (typeof window.isImageViewerActive === 'function' && window.isImageViewerActive()) {
      const pos = typeof window.getImageQueuePosition === 'function' ? window.getImageQueuePosition() : null;
      if (pos) {
        const rect = progressBarEl.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const percent = Math.max(0, Math.min(1, x / rect.width));
        const index = percent * (pos.total - 1);
        if (containerEl === progressContainer) {
          showImagePreview(index, x);
        }
      }
      return;
    }

    if (!hasActiveSource || !isFinite(video.duration)) return;

    // Show controls without auto-hide while hovering (only for main player)
    if (typeof showControls === 'function' && containerEl === progressContainer) {
      showControls(false);
    }

    const rect = progressBarEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percent = Math.max(0, Math.min(1, x / rect.width));
    const time = percent * video.duration;

    // Show video preview (only for main player progress bar)
    if (containerEl === progressContainer) {
      showVideoPreview(time, x);
    }
  });

  // pointerleave: hide preview
  container.addEventListener("pointerleave", () => {
    // Hide video preview (only for main player)
    if (containerEl === progressContainer) {
      hideVideoPreview();
    }
    // Restart auto-hide timer if playing (only for main player)
    if (containerEl === progressContainer && hasActiveSource && !video.paused) {
      showControls(true);
    }
  });

  // pointerdown: start dragging
  progressBarEl.addEventListener("pointerdown", (e) => {
    // Check if image viewer is active
    if (typeof window.isImageViewerActive === 'function' && window.isImageViewerActive()) {
      window.isDraggingProgressBar = true;
      window.hasControlsPointerActivity = true;
      return;
    }

    if (!hasActiveSource || !isFinite(video.duration)) return;

    window.isDraggingProgressBar = true;
    window.hasControlsPointerActivity = true;

    // Show controls without auto-hide while dragging (only for main player)
    if (typeof showControls === 'function' && containerEl === progressContainer) {
      showControls(false);
    }

    const rect = progressBarEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percent = Math.max(0, Math.min(1, x / rect.width));
    const time = percent * video.duration;

    // Show video preview (only for main player progress bar)
    if (containerEl === progressContainer) {
      showVideoPreview(time, x);
    }
  });

  // pointerup: end dragging
  progressBarEl.addEventListener("pointerup", () => {
    window.isDraggingProgressBar = false;
    window.hasControlsPointerActivity = false;
    // Restart auto-hide timer if playing (only for main player)
    if (containerEl === progressContainer && hasActiveSource && !video.paused) {
      showControls(true);
    }
  });

  // pointercancel: end dragging
  progressBarEl.addEventListener("pointercancel", () => {
    window.isDraggingProgressBar = false;
    window.hasControlsPointerActivity = false;
  });
}

// Setup pointer events for main player progress bar
if (progressContainer && progressBar) {
  setupProgressBarPointerEvents(progressBar, progressContainer);
}

// Setup pointer events for now playing progress bar
if (npProgressBar) {
  setupProgressBarPointerEvents(npProgressBar, null);
}

function showVideoTimeSeek(pendingSeekTarget,duration) {
  if (!videoStatusOverlay) return;
  videoStatusIcon.className = "";
  videoStatusIcon.textContent = "";

  let textcontent = isFinite(pendingSeekTarget)?formatTime(pendingSeekTarget):"";
  if(isFinite(pendingSeekTarget) && isFinite(duration) && duration > 0) {
    textcontent = `${textcontent} / ${formatTime(duration)}`;
  }
  videoStatusText.textContent = textcontent;
  videoStatusOverlay.classList.add("compact");
  videoStatusOverlay.classList.remove("hidden");
  syncGestureCue(textcontent);
}

let isKeyDown = false;
let isArrowKeyDown = false;

document.addEventListener("keydown", (e) => {
  // First check for open context menu - close it on Escape
  if (!isKeyDown)
  {
    if (e.code === "Escape") {
      const openMenu = document.querySelector(".context-menu");
      if (openMenu) {
        openMenu.remove();
        e.preventDefault();
        isKeyDown = true;
        return;
      }
    }

  }

  const activeView = getActiveView();
  const isSheet = activeView && activeView.classList.contains("side-sheet");

  if (activeView && !isSheet &&
      activeView != document.getElementById("nowPlayingView")) {
    return;
  }

  // A side sheet floats over the player — playback shortcuts still work;
  // Escape just dismisses the sheet. Keys aimed at a control inside the
  // sheet (e.g. typing in the IPTV search box) go to it instead.
  if (isSheet) {
    if (e.code === "Escape") {
      closeActiveView();
      isKeyDown = true;
      return;
    }
    const t = e.target;
    if (t && t !== document.body && activeView.contains(t) &&
        t.closest("button, input, select, textarea, a[href], [contenteditable]")) {
      return;
    }
  }

  if (activeView && !isSheet) {
    if (e.code === "Escape") {
      closeActiveView();
    }
    isKeyDown = false;
    return;
  }

  switch (e.code) {
    case "Enter":
    case "Space":
      togglePlayBtn();
      e.preventDefault(); // prevent scroll or default behavior
      break;
    case "ArrowRight":
    case "ArrowLeft":
      if (video.readyState >= 3 && hasActiveSource) {
        if (!isArrowKeyDown)
        {
          isArrowKeyDown = (e.code=="ArrowLeft"?-1:1);
          startSkip(isArrowKeyDown);
        }
        showVideoTimeSeek(window.pendingSeekTarget, getActiveDuration());
      }
      else
      {
        showVideoTimeSeek(0, 0);
      }
      break;
    case "KeyF":
      fullscreencallback();
      break;
    case "KeyM":
      volumeToggleBtnClick();
      break;
    case "KeyP":
      playPrevious();
      break;
    case "KeyN":
      playNext();
      break;
    // optional: Esc to exit fullscreen
    case "Escape":
      if (document.fullscreenElement) {
        document.exitFullscreen();
      }
      break;
  }
  isKeyDown = true;
});

document.addEventListener("keyup", (e) => {
  if (!isKeyDown)
  {
    return;
  }
  isKeyDown = false;
  if(e.code == "ArrowRight" || e.code == "ArrowLeft")
  {
    if (isArrowKeyDown && video.readyState >= 3 && hasActiveSource) {
      stopSkip();
    }
    hideVideoStatus();
    isArrowKeyDown = 0;
  }
});

let hideTimeout;

// Is the picture rotated by the rotate-view button?
function isVideoRotated() {
  return video.classList.contains("rot90") ||
         video.classList.contains("rot180") ||
         video.classList.contains("rot270");
}

// Subtitles are rendered by the browser and positioned in whole cue lines, so
// the dock has to be converted to a line count. Chrome sizes cue text from the
// video's smaller side (5% of it is the cue font size); using the font size
// itself as the line height underestimates the real line box a little, which
// makes the lift round up and keeps multi-line cues above the dock instead of
// hiding their last line under it.
const CUE_FONT_SIZE_RATIO = 0.05;
const SUBTITLE_DOCK_GAP = 16;

// Cues that are currently lifted, with the settings to restore when the dock
// hides. A WeakMap keeps this tied to the cue objects the track owns.
const liftedCues = new WeakMap();

function isSubtitleOrCaptionTrack(track) {
  return track.kind === 'subtitles' || track.kind === 'captions';
}

// Only cues sitting on the bottom (auto line) or below the target line are
// moved; a line the author placed higher than the dock stays where it is.
function cueNeedsLift(cue, liftLine) {
  if (cue.line === 'auto') {
    return true;
  }
  if (typeof cue.line !== 'number' || !cue.snapToLines) {
    // Percentage lines are measured from the top and are deliberate choices.
    return false;
  }
  return cue.line < 0 && cue.line > liftLine;
}

// Adjust subtitle position to avoid overlap with controls
function updateSubtitlePosition(controlsVisible) {
  // If an overlay view is active, treat as controls not visible (bottom position)
  const activeView = getActiveView();
  if (activeView) {
    controlsVisible = false;
  }

  // Lifting cues exists only to clear the dock that sits under them. Once the
  // view is rotated the cues turn with the video while the dock stays upright,
  // so "up" is no longer toward the controls and moving them would just push
  // them somewhere meaningless. Keep the default cue position instead.
  if (isVideoRotated()) {
    controlsVisible = false;
  }

  // line:-1 puts the cue on the bottom edge and every further line lifts it by
  // one line box, so turn the space the dock occupies into a line number.
  let liftLine = 0;
  if (controlsVisible) {
    const videoRect = video.getBoundingClientRect();
    const controlsRect = controls.getBoundingClientRect();
    const minSide = Math.min(videoRect.width, videoRect.height);
    if (controlsRect.height > 0 && minSide > 0) {
      const liftPx = videoRect.bottom - controlsRect.top + SUBTITLE_DOCK_GAP;
      if (liftPx > 0) {
        const lineHeight = minSide * CUE_FONT_SIZE_RATIO;
        liftLine = -(1 + Math.ceil(liftPx / lineHeight));
      }
    }
  }

  const tracks = video.textTracks;
  for (let i = 0; i != tracks.length; ++i) {
    const track = tracks[i];
    if (!isSubtitleOrCaptionTrack(track) || !track.cues) {
      continue;
    }
    for (let j = 0; j != track.cues.length; ++j) {
      const cue = track.cues[j];
      const saved = liftedCues.get(cue);

      if (liftLine !== 0 && (saved || cueNeedsLift(cue, liftLine))) {
        if (!saved) {
          liftedCues.set(cue, { line: cue.line, snapToLines: cue.snapToLines });
        }
        cue.snapToLines = true;
        if (cue.line !== liftLine) {
          // Chrome ignores the first line value written after 'auto' unless the
          // cue is nudged first (crbug.com/1308892).
          cue.line = 0;
          cue.line = liftLine;
        }
      } else if (saved) {
        // Put the cue back where it was once the dock is out of the way.
        cue.snapToLines = saved.snapToLines;
        cue.line = saved.line;
        liftedCues.delete(cue);
      }
    }
  }
}

// Show controls and optionally start auto-hide timer
function showControls(autoHide = true) {
    controls.classList.remove("hidden");
    playerWrapper.classList.remove("hide-cursor");
    updateSubtitlePosition(true);

    clearTimeout(hideTimeout);

    // Auto-hide after configured delay only when playing and no pointer activity in controls
    if (autoHide && hasActiveSource && !window.hasControlsPointerActivity) {
        const delay = parseInt(localStorage.getItem("controlsAutoHideDelay"), 10) || 10000;
        if (delay > 0) {
            hideTimeout = setTimeout(() => {
                // Check again before hiding - user might be interacting
                if (!window.hasControlsPointerActivity) {
                    controls.classList.add("hidden");
                    playerWrapper.classList.add("hide-cursor");
                    updateSubtitlePosition(false);
                }
            }, delay);
        }
    }
}

// Hide controls immediately
function hideControls() {
    clearTimeout(hideTimeout);
    controls.classList.add("hidden");
    playerWrapper.classList.add("hide-cursor");
    updateSubtitlePosition(false);
}

// Ensure controls are visible when nothing is playing
function ensureControlsVisibility() {
    if (!hasActiveSource) {
        showControls(false); // Show without auto-hide
    }
}

// Click on player wrapper to toggle controls
playerWrapper.addEventListener("click", (e) => {
    const target = e.target;
    const controlsHidden = controls.classList.contains("hidden");

    // If image viewer is active, handle image navigation zones using entire window
    if (typeof window.isImageViewerActive === 'function' && window.isImageViewerActive()) {
        const x = e.clientX;
        const y = e.clientY;
        // Use document.documentElement dimensions for better cross-platform compatibility
        const width = document.documentElement.clientWidth;
        const height = document.documentElement.clientHeight;

        // Bottom 20% = show controls
        if (y > height * 0.8) {
            if (typeof window.showImageControls === 'function') window.showImageControls();
            return;
        }

        // Left 30% = prev (hide controls)
        if (x < width * 0.3) {
            if (typeof window.hideImageControls === 'function') window.hideImageControls();
            if (typeof playPrevious === 'function') playPrevious();
            return;
        }

        // Right 30% = next (hide controls)
        if (x > width * 0.7) {
            if (typeof window.hideImageControls === 'function') window.hideImageControls();
            if (typeof window.handleNextWithLoopCheck === 'function') window.handleNextWithLoopCheck();
            return;
        }

        // Center = toggle controls
        if (controlsHidden) {
            if (typeof window.showImageControls === 'function') window.showImageControls();
        } else {
            if (typeof window.hideImageControls === 'function') window.hideImageControls();
        }
        return;
    }

    // Touch devices: taps in the left/right 40% zones participate in
    // double-tap seeking — defer the controls toggle so a second tap on the
    // same side cancels it and performs a seek instead. Center stays instant.
    if (isCoarsePointerDevice() && touchGesturesEnabled()) {
        if (touchGestureSuppressClick) {
            touchGestureSuppressClick = false;
            return;
        }
        const w = document.documentElement.clientWidth;
        const side = e.clientX < w * 0.4 ? -1 : (e.clientX > w * 0.6 ? 1 : 0);
        if (side !== 0) {
            const now = performance.now();
            if (now - lastTapTime < TOUCH_DOUBLE_TAP_MS && lastTapSide === side) {
                clearTimeout(tapToggleTimer);
                tapToggleTimer = null;
                lastTapTime = 0;
                doubleTapSeek(side);
                return;
            }
            lastTapTime = now;
            lastTapSide = side;
            tapToggleTimer = setTimeout(() => {
                tapToggleTimer = null;
                toggleControlsFromTap(target);
            }, TOUCH_DOUBLE_TAP_MS);
            return;
        }
    }

    toggleControlsFromTap(target);
});

function toggleControlsFromTap(target) {
    const controlsHidden = controls.classList.contains("hidden");
    if (controlsHidden) {
        // Show controls when clicking anywhere
        showControls(true);
    } else if (target && !controls.contains(target)) {
        // Clicking outside controls: hide if playing, otherwise do nothing
        if (hasActiveSource) {
            hideControls();
        }
    }
}

// =====================================================
// Mobile touch gestures on the video surface
// - long-press right side: hold for 2x playback speed
// - long-press left side:  hold to rewind at ~2x speed
// - double-tap left/right side: seek -/+10s
// Only for the built-in player — the embedded iframe and the image viewer
// have their own touch handling.
// =====================================================
const TOUCH_LONG_PRESS_MS = 350;
const TOUCH_MOVE_SLOP = 14;        // px before a press counts as a drag
const TOUCH_CANCEL_PX = 30;        // clear drift that kills a pending long-press
const SCRUB_START_PX = 36;         // stronger horizontal intent needed to scrub
const TOUCH_DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_SKIP_SECS = 10;
const REWIND_TICK_MS = 100;
const REWIND_STEP_SECS = 0.2;      // 0.2s per 100ms tick ≈ 2x rewind

let touchPressTimer = null;
let touchGestureActive = null;     // 'speed' | 'rewind'
let touchStartX = 0;
let touchStartY = 0;
let touchStartSide = 0;
let savedPlaybackRate = 1;
let savedPreservesPitch = true;
let rewindIntervalId = null;
let rewindTarget = 0;
let rewindWasPlaying = false;
let rewindSeekPending = false;
let gestureHintTimer = null;
let lastTapTime = 0;
let lastTapSide = 0;
let tapToggleTimer = null;
let touchGestureSuppressClick = false;
let touchActive = false;           // a candidate gesture touch is down
let scrubbing = false;             // horizontal swipe is scrubbing the timeline
let scrubBaseTime = 0;
let scrubBounds = null;

function isCoarsePointerDevice() {
    return window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
}

function touchGesturesEnabled() {
    if (localStorage.getItem("touchGestures") !== "true") return false;
    if (!hasActiveSource) return false;
    if (typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive()) return false;
    if (typeof window.isImageViewerActive === 'function' && window.isImageViewerActive()) return false;
    return true;
}

function showGestureHint(text) {
    if (!videoStatusOverlay) return;
    videoStatusIcon.className = "";
    videoStatusIcon.textContent = "";
    videoStatusText.textContent = text;
    videoStatusOverlay.classList.add("compact");
    videoStatusOverlay.classList.remove("hidden");
    syncGestureCue(text);
}

function doubleTapSeek(side) {
    const bounds = getSeekableBounds();
    if (!bounds) {
        toggleControlsFromTap(null);
        return;
    }
    const target = Math.max(bounds.start,
        Math.min(bounds.end, getActiveCurrentTime() + side * DOUBLE_TAP_SKIP_SECS));
    seekActivePlayerToTime(target);
    showVideoTimeSeek(target, bounds.end);
    clearTimeout(gestureHintTimer);
    gestureHintTimer = setTimeout(hideVideoStatus, 700);
}

function activateTouchGesture() {
    touchPressTimer = null;
    // A single-tap toggle may be pending from a preceding tap — cancel it so
    // the hold doesn't toggle controls mid-gesture.
    clearTimeout(tapToggleTimer);
    tapToggleTimer = null;
    lastTapTime = 0;
    // Some devices re-fire touchstart during a hold; a second activation must
    // not stack intervals — an orphaned rewind timer keeps seeking and
    // flickering the overlay forever after release.
    if (touchGestureActive) return;
    if (touchStartSide > 0) {
        if (video.readyState < 1) return;
        touchGestureActive = 'speed';
        savedPlaybackRate = video.playbackRate || 1;
        savedPreservesPitch = video.preservesPitch;
        video.playbackRate = 2;
        if ('preservesPitch' in video) video.preservesPitch = true;
        showGestureHint("2×");
    } else if (touchStartSide < 0) {
        const bounds = getSeekableBounds();
        if (!bounds) return;
        touchGestureActive = 'rewind';
        // Pause first: while playing, the element advances ~0.1s between
        // seeks so a -0.2s step only nets ~1x backward with forward jitter.
        // Paused stepping gives a clean 2x rewind.
        rewindWasPlaying = !video.paused && !video.ended;
        if (rewindWasPlaying) video.pause();
        // Track the target ourselves: video.currentTime reads back the old
        // value until the async seek lands, so decrementing off it would
        // repeatedly seek to nearly the same point and the display jitters.
        rewindTarget = video.currentTime;
        rewindSeekPending = false;
        clearInterval(rewindIntervalId);
        rewindIntervalId = setInterval(() => {
            // Accumulate the target every tick, but only issue a seek once the
            // previous one landed — on slow/network sources stacked seeks fire
            // canplay/seeked out of order and the overlay flickers.
            rewindTarget = Math.max(bounds.start, rewindTarget - REWIND_STEP_SECS);
            if (!rewindSeekPending) {
                rewindSeekPending = true;
                video.currentTime = rewindTarget;
            }
            showVideoTimeSeek(rewindTarget, bounds.end);
        }, REWIND_TICK_MS);
    }
    if (touchGestureActive) touchGestureSuppressClick = true;
}

function releaseTouchGesture() {
    if (touchGestureActive === 'speed') {
        video.playbackRate = savedPlaybackRate;
        if ('preservesPitch' in video && savedPreservesPitch !== undefined) {
            video.preservesPitch = savedPreservesPitch;
        }
        hideVideoStatus();
    } else if (touchGestureActive === 'rewind') {
        clearInterval(rewindIntervalId);
        rewindIntervalId = null;
        if (rewindWasPlaying) video.play().catch(() => {});
        gestureHintTimer = setTimeout(hideVideoStatus, 400);
    }
    touchGestureActive = null;
}

function cancelTouchPress() {
    clearTimeout(touchPressTimer);
    touchPressTimer = null;
    if (touchGestureActive) releaseTouchGesture();
}

// Map horizontal finger travel to a time delta. A full-width swipe covers
// ~10% of the seekable range (min 60s, capped by the range itself) so short
// clips stay precise and long videos still scrub usefully.
function updateScrub(dx) {
    if (!scrubBounds) return;
    const w = document.documentElement.clientWidth;
    const len = scrubBounds.end - scrubBounds.start;
    const range = Math.min(len, Math.max(60, len * 0.1));
    const target = Math.max(scrubBounds.start,
        Math.min(scrubBounds.end, scrubBaseTime + (dx / w) * range));
    window.pendingSeekTarget = target;
    progressBar.value = target;
    npProgressBar.value = target;
    updateTimeDisplay(`${formatTime(target)} / ${formatTime(scrubBounds.end)}`);
    showVideoTimeSeek(target, scrubBounds.end);
}

function endTouch() {
    touchActive = false;
    if (scrubbing) {
        scrubbing = false;
        const target = window.pendingSeekTarget;
        window.pendingSeekTarget = null;
        if (isFinite(target)) seekActivePlayerToTime(target);
        clearTimeout(gestureHintTimer);
        gestureHintTimer = setTimeout(hideVideoStatus, 400);
    }
    cancelTouchPress();
}

playerWrapper.addEventListener("touchstart", (e) => {
    // A leftover suppress flag belongs to the previous touch; this touch's
    // own long-press sets it again if needed.
    touchGestureSuppressClick = false;
    if (!touchGesturesEnabled() || e.touches.length !== 1) {
        endTouch();
        return;
    }
    const t = e.touches[0];
    touchActive = true;
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    const w = document.documentElement.clientWidth;
    touchStartSide = touchStartX < w * 0.4 ? -1 : (touchStartX > w * 0.6 ? 1 : 0);
    if (!touchStartSide) return;
    clearTimeout(touchPressTimer);
    touchPressTimer = setTimeout(activateTouchGesture, TOUCH_LONG_PRESS_MS);
}, { passive: true });

playerWrapper.addEventListener("touchmove", (e) => {
    if (!touchActive) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;
    if (scrubbing) {
        updateScrub(dx);
        return;
    }
    // Once a hold gesture is running, finger drift must not cancel it
    if (touchGestureActive) return;
    if (Math.abs(dx) <= TOUCH_MOVE_SLOP && Math.abs(dy) <= TOUCH_MOVE_SLOP) return;
    // Horizontal-dominant drag over a seekable source scrubs the timeline —
    // require clear horizontal intent so a jittery long-press isn't misread
    if (Math.abs(dx) > SCRUB_START_PX && Math.abs(dx) > Math.abs(dy) * 1.5) {
        const bounds = getSeekableBounds();
        if (bounds && isFinite(getActiveCurrentTime())) {
            clearTimeout(touchPressTimer);
            touchPressTimer = null;
            scrubbing = true;
            scrubBounds = bounds;
            scrubBaseTime = getActiveCurrentTime();
            touchGestureSuppressClick = true;
            updateScrub(dx);
            return;
        }
    }
    // Only a clear drag cancels a pending long-press — a finger held still
    // still drifts a few px and must not abort the hold.
    if (Math.abs(dx) > TOUCH_CANCEL_PX || Math.abs(dy) > TOUCH_CANCEL_PX) {
        cancelTouchPress();
    }
}, { passive: true });

playerWrapper.addEventListener("touchend", endTouch);
playerWrapper.addEventListener("touchcancel", endTouch);

// Keep Android's long-press context menu from popping during 2x/rewind holds
playerWrapper.addEventListener("contextmenu", (e) => {
    if (touchGestureActive || scrubbing || touchPressTimer || touchGestureSuppressClick) {
        e.preventDefault();
    }
});

// Prevent clicks on controls from bubbling to playerWrapper
controls.addEventListener("click", (e) => {
    e.stopPropagation();
    // Reset auto-hide timer when interacting with controls
    if (hasActiveSource) {
        showControls(true);
    }
});

// Initial state: show controls (nothing playing)
ensureControlsVisibility();

  function expandCollapseBurgerMenu(hide) {
      if (hide) {
          if (configOptions) configOptions.classList.add("hidden");
          if (fileWebRow) fileWebRow.classList.add("hidden");
      } else {
          if (configOptions) configOptions.classList.remove("hidden");
          if (fileWebRow) fileWebRow.classList.remove("hidden");
      }
      localStorage.setItem("burgerMenuHidden", hide ? "true" : "false");
  }

  if (burgerBtn) {
    burgerBtn.addEventListener("click", () => {
        const currentlyHidden = configOptions && configOptions.classList.contains("hidden");
        localStorage.setItem("burgerMenuUserSet", "true");
        expandCollapseBurgerMenu(!currentlyHidden);
    });
  }

  // Initialize: previous versions always saved burgerMenuHidden on load,
  // so the saved value alone can't tell a real user choice apart from the
  // old default — only trust it once the burger button was actually used.
  // Otherwise default to collapsed on small screens (full dock too tall).
  const savedHidden = localStorage.getItem("burgerMenuHidden");
  const burgerUserSet = localStorage.getItem("burgerMenuUserSet") === "true";
  if (!burgerUserSet && window.matchMedia("(max-width: 600px)").matches) {
    expandCollapseBurgerMenu(true);
  } else {
    expandCollapseBurgerMenu(savedHidden === "true");
  }

document.getElementById('storageBtn').addEventListener('click', () => {
  switchView("storageView");
});

document.getElementById('nowPlayingBtn').addEventListener('click', () => {
  switchView("nowPlayingView");
});

// Back button
document.getElementById("nowPlayingBackBtn").addEventListener("click", () => {
    closeActiveView();
});

// Store reconnect timer so we can cancel it if needed
let reconnectTimer = null;

// Triggered when the video element encounters a playback error during streaming
video.addEventListener("error", () => {
    // A glitchy seek step during a hold gesture isn't a dead source — don't
    // tear down and reload the stream out from under the user's finger.
    if (touchGestureActive || scrubbing) return;
    const retryDelay = typeof getRetryDelay === 'function' ? getRetryDelay() : 0;

    // Clear any previous reconnect attempts
    clearTimeout(reconnectTimer);

    // Try reconnecting after configured delay
    reconnectTimer = setTimeout(() => {
        if (hasActiveSource && video.src && !video.srcObject) {
            const oldSrc = video.src;

            // Force the browser to reload the stream
            video.src = "";      // Reset source to force refresh
            video.load();        // Reload the video element
            video.src = oldSrc;  // Restore the original stream URL

            // Try playing again
            video.play().catch(() => {});
        }
    }, retryDelay);
});

if ('launchQueue' in window) {
  launchQueue.setConsumer(async (launchParams) => {
    for (const fileHandle of launchParams.files) {
      const file = await fileHandle.getFile();
      // Check if it's an image file
      if (window.isImageFile && window.isImageFile(file.name)) {
        window.viewImage(file, file.name);
      } else {
        play_source(file);
      }
      return;
      // Route to appropriate player logic
    }
  });
}
