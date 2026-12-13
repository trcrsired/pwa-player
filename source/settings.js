const settingsYearEl = document.getElementById("settingsYear");
settingsYearEl.textContent = `2025–${new Date().getFullYear()}`;

// Default network retry count (used across the project)
const DEFAULT_NETWORK_RETRY_COUNT = 256;
const DEFAULT_RETRY_DELAY = 0; // 0ms - retry immediately
const DEFAULT_RETRY_BEFORE_SRC_RESET = 8; // Reset src after this many retries

let settingsClickCount = 0;

// Startup view - switch to saved view on boot
function applyStartupView() {
  const startupView = localStorage.getItem("startupView") || "player";
  if (startupView !== "player") {
    const viewMap = {
      "nowPlaying": "nowPlayingView",
      "playlist": "playlistView",
      "storage": "storageView",
      "iptv": "iptvView",
      "settings": "settingsView"
    };
    const targetView = viewMap[startupView];
    if (targetView && document.getElementById(targetView)) {
      switchView(targetView);
    }
  }
}

// Apply startup view when DOM is ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", applyStartupView);
} else {
  applyStartupView();
}

settingsYearEl.addEventListener("click", () => {
    ++settingsClickCount;

    if (settingsClickCount >= 5) {
        settingsClickCount = 0;

        const enabled = localStorage.getItem("hiddenfeatures") === "true";

        if (enabled) {
            localStorage.removeItem("hiddenfeatures");
            showToast("Hidden features disabled");
        } else {
            localStorage.setItem("hiddenfeatures", "true");
            showToast("Hidden features enabled");
        }

        // Re-render IPTV channels to show/hide hidden features
        if (typeof renderIPTVList === 'function') {
            renderIPTVList();
        }
    }
});

document.getElementById("settingsBtn").addEventListener("click", () => {
    switchView("settingsView");
    setTimeout(updateSaveLocationsDisplay, 100);
});

document.getElementById("settingsCloseBtn").addEventListener("click", () => {
    closeActiveView();
});

// Language selection
const languageSelect = document.getElementById("languageSelect");

languageSelect.addEventListener("change", () => {
    const newLang = languageSelect.value;
    if (window.i18n && window.i18n.setLanguage(newLang)) {
        showToast(window.i18n.t('languageChanged') || "Language changed");
    }
});

// Subtitle in MediaSession toggle
const subtitleInMediaSessionCheckbox = document.getElementById("subtitleInMediaSession");

// Load saved preference (default: true)
subtitleInMediaSessionCheckbox.checked = localStorage.getItem("subtitleInMediaSession") !== "false";

subtitleInMediaSessionCheckbox.addEventListener("change", () => {
    localStorage.setItem("subtitleInMediaSession", subtitleInMediaSessionCheckbox.checked ? "true" : "false");
});

// Helper function to check if subtitle in MediaSession is enabled
function isSubtitleInMediaSessionEnabled() {
    return localStorage.getItem("subtitleInMediaSession") !== "false";
}

// Subtitle auto-load mode: off, plain (only .vtt), lang (only .<lang>.vtt), both (try lang first, fallback to plain)
const subtitleAutoLoadModeSelect = document.getElementById("subtitleAutoLoadMode");

subtitleAutoLoadModeSelect.value = localStorage.getItem("subtitleAutoLoadMode") || "both";

subtitleAutoLoadModeSelect.addEventListener("change", () => {
    localStorage.setItem("subtitleAutoLoadMode", subtitleAutoLoadModeSelect.value);
});

function getSubtitleAutoLoadMode() {
    return localStorage.getItem("subtitleAutoLoadMode") || "both";
}

function isAutoLoadSubtitleEnabled() {
    return getSubtitleAutoLoadMode() !== "off";
}

// Auto-load cover image toggle
const autoLoadCoverCheckbox = document.getElementById("autoLoadCover");

// Load saved preference (default: true)
autoLoadCoverCheckbox.checked = localStorage.getItem("autoLoadCover") !== "false";

autoLoadCoverCheckbox.addEventListener("change", () => {
    localStorage.setItem("autoLoadCover", autoLoadCoverCheckbox.checked ? "true" : "false");
});

// Helper function to check if auto-load cover is enabled
function isAutoLoadCoverEnabled() {
    return localStorage.getItem("autoLoadCover") !== "false";
}

// Subtitle language preference
const subtitleLanguageInput = document.getElementById("subtitleLanguage");

subtitleLanguageInput.value = localStorage.getItem("subtitleLanguage") || "en";

subtitleLanguageInput.addEventListener("change", () => {
    localStorage.setItem("subtitleLanguage", subtitleLanguageInput.value.trim());
});

function getSubtitleLanguage() {
    return (localStorage.getItem("subtitleLanguage") || "en").trim();
}

// Auto-hide panel toggle
const autoHidePanelCheckbox = document.getElementById("autoHidePanel");

// Load saved preference (default: false - don't hide panel by default)
autoHidePanelCheckbox.checked = localStorage.getItem("autoHidePanel") === "true";

autoHidePanelCheckbox.addEventListener("change", () => {
    localStorage.setItem("autoHidePanel", autoHidePanelCheckbox.checked ? "true" : "false");
});

// Helper function to check if auto-hide panel is enabled
function isAutoHidePanelEnabled() {
    return localStorage.getItem("autoHidePanel") === "true";
}

// Auto-resize window toggle
const autoResizeWindowCheckbox = document.getElementById("autoResizeWindow");

// Load saved preference (default: false)
autoResizeWindowCheckbox.checked = localStorage.getItem("autoResizeWindow") === "true";

autoResizeWindowCheckbox.addEventListener("change", () => {
    localStorage.setItem("autoResizeWindow", autoResizeWindowCheckbox.checked ? "true" : "false");
});

// Helper function to check if auto-resize window is enabled
function isAutoResizeWindowEnabled() {
    return localStorage.getItem("autoResizeWindow") === "true";
}

// Resize window to video dimensions
function resizeWindowToVideo(videoWidth, videoHeight) {
    if (!isAutoResizeWindowEnabled()) return;

    // Only works in PWA standalone mode or window.open() context
    if (window.matchMedia('(display-mode: standalone)').matches ||
        window.navigator.standalone ||
        document.referrer === '' ||
        window.opener) {

        // Use maximize if video has no dimensions (audio-only webm, etc.)
        const useDefault = !videoWidth || !videoHeight;

        try {
            if (useDefault) {
                // Maximize window for audio-only content
                window.resizeTo(screen.availWidth, screen.availHeight);
                window.moveTo(0, 0);
            } else {
                // Resize to video dimensions
                const chromeWidth = window.outerWidth - window.innerWidth;
                const chromeHeight = window.outerHeight - window.innerHeight;

                const maxWidth = screen.availWidth - 100;
                const maxHeight = screen.availHeight - 100;

                // Minimum 16:9 size to ensure controls are visible
                const minWidth = 640;
                const minHeight = 360;

                const finalWidth = Math.max(Math.min(videoWidth + chromeWidth, maxWidth), minWidth);
                const finalHeight = Math.max(Math.min(videoHeight + chromeHeight, maxHeight), minHeight);

                window.resizeTo(finalWidth, finalHeight);
                window.moveTo(
                    Math.floor((screen.availWidth - finalWidth) / 2),
                    Math.floor((screen.availHeight - finalHeight) / 2)
                );
            }
        } catch (err) {
            console.warn("Window resize failed:", err);
        }
    }
}

// Startup view selection
const startupViewSelect = document.getElementById("startupViewSelect");

// Load saved preference (default: player)
startupViewSelect.value = localStorage.getItem("startupView") || "player";

startupViewSelect.addEventListener("change", () => {
    localStorage.setItem("startupView", startupViewSelect.value);
});

// Disable rotate button toggle
const disableRotateBtnCheckbox = document.getElementById("disableRotateBtn");

// Load saved preference (default: false - rotate button enabled)
disableRotateBtnCheckbox.checked = localStorage.getItem("disableRotateBtn") === "true";

// Apply initial state
if (rotationBtn && disableRotateBtnCheckbox.checked) {
    rotationBtn.style.display = "none";
}

disableRotateBtnCheckbox.addEventListener("change", () => {
    localStorage.setItem("disableRotateBtn", disableRotateBtnCheckbox.checked ? "true" : "false");
    if (rotationBtn) {
        rotationBtn.style.display = disableRotateBtnCheckbox.checked ? "none" : "";
    }
});

// Helper function to check if rotate button is disabled
function isRotateBtnDisabled() {
    return localStorage.getItem("disableRotateBtn") === "true";
}

// Remember rotate direction toggle — keeps the direction picked with the
// rotate button for the next source (default: true)
const keepRotationCheckbox = document.getElementById("keepRotation");

if (keepRotationCheckbox) {
    keepRotationCheckbox.checked = localStorage.getItem("keepRotation") !== "false";

    keepRotationCheckbox.addEventListener("change", () => {
        localStorage.setItem("keepRotation", keepRotationCheckbox.checked ? "true" : "false");
        // Turning it off drops the stored direction, so the next source starts
        // upright; the current picture keeps whatever it already has.
        if (!keepRotationCheckbox.checked && typeof setVideoRotation === "function") {
            setVideoRotation(0);
        }
    });
}

// =====================================================
// Button Size Control
// =====================================================
const buttonSizeSelect = document.getElementById("buttonSizeSelect");
const controlsEl = document.getElementById("controls");
const npControlsEl = document.querySelector(".np-controls");

function applyButtonSize(size) {
    // Remove existing size classes
    document.body.classList.remove("controls-compact", "controls-normal", "controls-large");
    controlsEl.classList.remove("compact", "normal", "large");
    if (npControlsEl) {
        npControlsEl.classList.remove("compact", "normal", "large");
    }

    // Add new size class
    document.body.classList.add(`controls-${size}`);
    controlsEl.classList.add(size);
    if (npControlsEl) {
        npControlsEl.classList.add(size);
    }
}

// Load saved preference (default: compact on small screens, normal otherwise)
const defaultButtonSize = window.matchMedia("(max-width: 600px)").matches ? "compact" : "normal";
const savedButtonSize = localStorage.getItem("buttonSize") || defaultButtonSize;
buttonSizeSelect.value = savedButtonSize;
applyButtonSize(savedButtonSize);

buttonSizeSelect.addEventListener("change", () => {
    const size = buttonSizeSelect.value;
    localStorage.setItem("buttonSize", size);
    applyButtonSize(size);
});

function getButtonSize() {
    return localStorage.getItem("buttonSize") || defaultButtonSize;
}

// =====================================================
// Side Panel (floating rail) position: left | right | top | bottom | off
// =====================================================
const iconStyleSelect = document.getElementById("iconStyleSelect");

if (iconStyleSelect) {
    iconStyleSelect.value = typeof getIconStyle === "function" ? getIconStyle() : "svg";
    iconStyleSelect.addEventListener("change", () => {
        if (typeof setIconStyle === "function") setIconStyle(iconStyleSelect.value);
    });
}

const sidePanelPositionSelect = document.getElementById("sidePanelPosition");

function getSidePanelPosition() {
    return localStorage.getItem("sidePanelPosition") || "bottom";
}

if (sidePanelPositionSelect) {
    sidePanelPositionSelect.value = getSidePanelPosition();
    sidePanelPositionSelect.addEventListener("change", () => {
        localStorage.setItem("sidePanelPosition", sidePanelPositionSelect.value);
        if (typeof applySidePanelPosition === "function") applySidePanelPosition();
    });
}

// =====================================================
// Touch gestures on the video surface (default: off)
// =====================================================
const touchGesturesEnabledCheckbox = document.getElementById("touchGesturesEnabled");

if (touchGesturesEnabledCheckbox) {
    touchGesturesEnabledCheckbox.checked = localStorage.getItem("touchGestures") === "true";
    touchGesturesEnabledCheckbox.addEventListener("change", () => {
        localStorage.setItem("touchGestures", touchGesturesEnabledCheckbox.checked ? "true" : "false");
    });
}

// =====================================================
// Custom background for the control dock + side rail
// =====================================================
const controlsBgEnabledCheckbox = document.getElementById("controlsBgEnabled");
const controlsBgColorInput = document.getElementById("controlsBgColor");
const controlsBgColorTextInput = document.getElementById("controlsBgColorText");
const sideRailEl = document.getElementById("sideRail");

// Many OS pickers lack an alpha channel even with the alpha attribute —
// the #RRGGBBAA text field is the authoritative value since 8-digit hex
// works in CSS on every browser.
const colorPickerHasAlpha = (() => {
    const probe = document.createElement("input");
    probe.type = "color";
    probe.setAttribute("alpha", "");
    probe.value = "#1c1c20ff";
    return probe.value === "#1c1c20ff";
})();

function parseControlsBgColor(text) {
    const m = /^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec((text || "").trim());
    return m ? "#" + m[1].toLowerCase() : null;
}

function controlsBgPickerValue(color) {
    // A picker without alpha support can only display the rgb part
    if (colorPickerHasAlpha) return color.length === 9 ? color : color + "ff";
    return color.slice(0, 7);
}

function applyControlsBackground() {
    if (!controlsBgEnabledCheckbox || !controlsBgEnabledCheckbox.checked) {
        if (controlsEl) controlsEl.style.background = "";
        if (sideRailEl) sideRailEl.style.background = "";
        return;
    }
    const bg = (controlsBgColorTextInput && parseControlsBgColor(controlsBgColorTextInput.value))
        || controlsBgColorInput.value || "#1c1c20";
    if (controlsEl) controlsEl.style.background = bg;
    if (sideRailEl) sideRailEl.style.background = bg;
}

if (controlsBgEnabledCheckbox && controlsBgColorInput && controlsBgColorTextInput) {
    controlsBgEnabledCheckbox.checked = localStorage.getItem("controlsBgEnabled") === "true";
    let storedColor = parseControlsBgColor(localStorage.getItem("controlsBgColor")) || "#1c1c20";
    if (storedColor.length !== 9) {
        // Fold the old % opacity setting into the color's alpha channel
        const storedOpacity = localStorage.getItem("controlsBgOpacity") || "60";
        const alphaHex = Math.round(Math.min(100, Math.max(0, parseInt(storedOpacity, 10) || 0)) * 255 / 100)
            .toString(16).padStart(2, "0");
        storedColor += alphaHex;
        localStorage.setItem("controlsBgColor", storedColor);
    }
    controlsBgColorTextInput.value = storedColor;
    controlsBgColorInput.value = controlsBgPickerValue(storedColor);

    controlsBgEnabledCheckbox.addEventListener("change", () => {
        localStorage.setItem("controlsBgEnabled", controlsBgEnabledCheckbox.checked ? "true" : "false");
        applyControlsBackground();
    });
    controlsBgColorInput.addEventListener("input", () => {
        let color = controlsBgColorInput.value;
        // Keep the typed alpha when a non-alpha picker reports rgb only
        const prev = parseControlsBgColor(controlsBgColorTextInput.value);
        if (color.length === 7 && prev && prev.length === 9) color += prev.slice(7);
        controlsBgColorTextInput.value = color;
        localStorage.setItem("controlsBgColor", color);
        applyControlsBackground();
    });
    controlsBgColorTextInput.addEventListener("input", () => {
        const color = parseControlsBgColor(controlsBgColorTextInput.value);
        controlsBgColorTextInput.style.borderColor =
            color || controlsBgColorTextInput.value === "" ? "" : "var(--danger)";
        if (!color) return;
        controlsBgColorInput.value = controlsBgPickerValue(color);
        localStorage.setItem("controlsBgColor", color);
        applyControlsBackground();
    });
    applyControlsBackground();
}

// =====================================================
// Playback Speed Control
// =====================================================
const speedValue = document.getElementById("speedValue");
const speedDown = document.getElementById("speedDown");
const speedUp = document.getElementById("speedUp");
const speedReset = document.getElementById("speedReset");
const preservePitchCheckbox = document.getElementById("preservePitch");
const speedAudioOnlyCheckbox = document.getElementById("speedAudioOnly");
const speedStepInput = document.getElementById("speedStepInput");
const speedDownLabel = document.getElementById("speedDownLabel");
const speedUpLabel = document.getElementById("speedUpLabel");
const shortcutSpeedEnabled = document.getElementById("shortcutSpeedEnabled");
const shortcutLoopEnabled = document.getElementById("shortcutLoopEnabled");
const videoPreviewEnabledCheckbox = document.getElementById("videoPreviewEnabled");

// Default speed is 1.0
const DEFAULT_PLAYBACK_SPEED = 1.0;
const DEFAULT_SPEED_STEP = 0.05;

// Get speed step
function getSpeedStep() {
    const step = parseFloat(localStorage.getItem("speedStep")) || DEFAULT_SPEED_STEP;
    return Math.max(0.01, Math.min(1, step));
}

// Update step labels
function updateStepLabels() {
    const step = getSpeedStep();
    if (speedDownLabel) speedDownLabel.textContent = step.toFixed(2);
    if (speedUpLabel) speedUpLabel.textContent = step.toFixed(2);
}

// Get shortcut settings
function isShortcutSpeedEnabled() {
    return localStorage.getItem("shortcutSpeedEnabled") !== "false";
}

function isShortcutLoopEnabled() {
    return localStorage.getItem("shortcutLoopEnabled") !== "false";
}

function isVideoPreviewEnabled() {
    return localStorage.getItem("videoPreviewEnabled") !== "false";
}

// Get current playback speed
function getPlaybackSpeed() {
    const speed = parseFloat(localStorage.getItem("playbackSpeed")) || DEFAULT_PLAYBACK_SPEED;
    return Math.max(0.1, Math.min(16, speed));
}

// Get preserve pitch setting (default: false - pitch changes with speed)
function getPreservePitch() {
    return localStorage.getItem("preservePitch") === "true";
}

// Get speed audio only setting (default: false - speed applies to all media)
function isSpeedAudioOnly() {
    return localStorage.getItem("speedAudioOnly") === "true";
}

// Update speed display
function updateSpeedDisplay(speed) {
    speedValue.value = speed.toFixed(2);
}

// Apply speed to video element (only for non-live videos)
function applyPlaybackSpeed() {
    const video = document.getElementById("player");
    if (!video) return;

    // Skip for live streams (infinite duration)
    if (!isFinite(video.duration) || video.duration === Infinity) {
        return;
    }

    // Check if speed should only apply to audio
    if (isSpeedAudioOnly()) {
        // Check if current media is a video (has dimensions)
        if (video.videoWidth && video.videoHeight && video.videoWidth > 0 && video.videoHeight > 0) {
            // It's a video - reset to default speed
            video.playbackRate = 1.0;
            if ('preservesPitch' in video) {
                video.preservesPitch = true;
            }
            return;
        }
    }

    const speed = getPlaybackSpeed();
    const preservePitch = getPreservePitch();

    video.playbackRate = speed;

    // Set preservesPitch if supported
    if ('preservesPitch' in video) {
        video.preservesPitch = preservePitch;
    }
}

// Initialize speed controls
function initPlaybackSpeed() {
    const speed = getPlaybackSpeed();
    updateSpeedDisplay(speed);
    preservePitchCheckbox.checked = getPreservePitch();
    if (speedAudioOnlyCheckbox) speedAudioOnlyCheckbox.checked = isSpeedAudioOnly();
    speedStepInput.value = getSpeedStep();
    updateStepLabels();
    shortcutSpeedEnabled.checked = isShortcutSpeedEnabled();
    shortcutLoopEnabled.checked = isShortcutLoopEnabled();
    if (videoPreviewEnabledCheckbox) videoPreviewEnabledCheckbox.checked = isVideoPreviewEnabled();
}

// Save and apply speed
function setPlaybackSpeed(speed) {
    // Allow any reasonable speed (0.1 to 16)
    speed = Math.max(0.1, Math.min(16, speed));
    localStorage.setItem("playbackSpeed", speed.toString());
    updateSpeedDisplay(speed);
    applyPlaybackSpeed();
}

// Event listeners
speedValue.addEventListener("change", () => {
    let speed = parseFloat(speedValue.value);
    if (isNaN(speed) || speed <= 0) {
        speed = DEFAULT_PLAYBACK_SPEED;
    }
    setPlaybackSpeed(speed);
});

speedStepInput.addEventListener("change", () => {
    let step = parseFloat(speedStepInput.value);
    if (isNaN(step) || step <= 0) {
        step = DEFAULT_SPEED_STEP;
    }
    step = Math.max(0.01, Math.min(1, step));
    localStorage.setItem("speedStep", step.toString());
    speedStepInput.value = step;
    updateStepLabels();
});

speedDown.addEventListener("click", () => {
    const currentSpeed = getPlaybackSpeed();
    setPlaybackSpeed(currentSpeed - getSpeedStep());
});

speedUp.addEventListener("click", () => {
    const currentSpeed = getPlaybackSpeed();
    setPlaybackSpeed(currentSpeed + getSpeedStep());
});

speedReset.addEventListener("click", () => {
    const currentSpeed = getPlaybackSpeed();
    if (Math.abs(currentSpeed - DEFAULT_PLAYBACK_SPEED) < 0.001 && previousSpeedBeforeReset !== null) {
        // Currently at 1.0, restore previous speed
        setPlaybackSpeed(previousSpeedBeforeReset);
        previousSpeedBeforeReset = null;
    } else {
        // Store current speed and reset to 1.0
        previousSpeedBeforeReset = currentSpeed;
        setPlaybackSpeed(DEFAULT_PLAYBACK_SPEED);
    }
});

preservePitchCheckbox.addEventListener("change", () => {
    localStorage.setItem("preservePitch", preservePitchCheckbox.checked ? "true" : "false");
    applyPlaybackSpeed();
});

if (speedAudioOnlyCheckbox) {
    speedAudioOnlyCheckbox.addEventListener("change", () => {
        localStorage.setItem("speedAudioOnly", speedAudioOnlyCheckbox.checked ? "true" : "false");
        applyPlaybackSpeed();
    });
}

shortcutSpeedEnabled.addEventListener("change", () => {
    localStorage.setItem("shortcutSpeedEnabled", shortcutSpeedEnabled.checked ? "true" : "false");
});

shortcutLoopEnabled.addEventListener("change", () => {
    localStorage.setItem("shortcutLoopEnabled", shortcutLoopEnabled.checked ? "true" : "false");
});

if (videoPreviewEnabledCheckbox) {
    videoPreviewEnabledCheckbox.addEventListener("change", () => {
        localStorage.setItem("videoPreviewEnabled", videoPreviewEnabledCheckbox.checked ? "true" : "false");
    });
}

// Controls auto-hide delay (applies to both normal video and embedded player)
const controlsAutoHideDelayInput = document.getElementById("controlsAutoHideDelayInput");

if (controlsAutoHideDelayInput) {
    controlsAutoHideDelayInput.value = localStorage.getItem("controlsAutoHideDelay") || "10000";
    controlsAutoHideDelayInput.addEventListener("change", () => {
        const delay = parseInt(controlsAutoHideDelayInput.value, 10);
        if (delay >= 0) {
            localStorage.setItem("controlsAutoHideDelay", delay.toString());
        } else {
            localStorage.setItem("controlsAutoHideDelay", "10000");
            controlsAutoHideDelayInput.value = "10000";
        }
    });
}

// =====================================================
// Keyboard shortcuts for speed and A-B loop
// =====================================================

// A-B Loop state
let abLoopStart = null;
let abLoopEnd = null;
let abLoopActive = false;
let abLoopCheckInterval = null;
let abLoopState = 0; // 0: off, 1: A set, 2: AB active

// Show status overlay (reused from player.js)
function showStatusOverlay(message, duration = 1500) {
    const overlay = document.getElementById("videoStatusOverlay");
    const icon = document.getElementById("videoStatusIcon");
    const text = document.getElementById("videoStatusText");
    if (!overlay || !text) return;

    icon.className = "video-status-icon";
    icon.textContent = "";
    text.textContent = message;
    overlay.classList.remove("hidden");

    setTimeout(() => {
        overlay.classList.add("hidden");
    }, duration);
}

// Show speed status
function showSpeedStatus(speed) {
    showStatusOverlay(`Speed: ${speed.toFixed(2)}x`, 1200);
}

// Show A-B loop status
function showABLoopStatus(message) {
    showStatusOverlay(message, 1500);
}

// Update AB button text
function updateABLoopButton() {
    const btn = document.getElementById("abLoopBtn");
    if (!btn) return;

    switch (abLoopState) {
        case 0:
            btn.textContent = "A";
            break;
        case 1:
            btn.textContent = "B";
            break;
        case 2:
            btn.textContent = "AB";
            break;
    }
}

// Reset AB loop to A state (keep start point, deactivate loop)
function resetABLoopToA() {
    stopABLoopCheck();
    abLoopEnd = null;
    abLoopActive = false;
    abLoopState = abLoopStart !== null ? 1 : 0;
    updateABLoopButton();
}

// Clear AB loop completely
function clearABLoop() {
    stopABLoopCheck();
    abLoopStart = null;
    abLoopEnd = null;
    abLoopActive = false;
    abLoopState = 0;
    updateABLoopButton();
}

// Handle AB button click (cycles: A -> B -> AB -> A)
function handleABLoopClick() {
    if (!isNonLiveVideo()) return;

    const currentTime = getActiveCurrentTime();

    switch (abLoopState) {
        case 0:
            // Set A point
            abLoopStart = currentTime;
            abLoopEnd = null;
            abLoopActive = false;
            abLoopState = 1;
            showABLoopStatus(`A: ${formatTime(abLoopStart)}`);
            break;

        case 1:
            // Set B point and activate
            abLoopEnd = currentTime;
            if (abLoopEnd > abLoopStart) {
                abLoopActive = true;
                abLoopState = 2;
                startABLoopCheck();
                showABLoopStatus(`A-B: ${formatTime(abLoopStart)} - ${formatTime(abLoopEnd)}`);
            } else {
                showABLoopStatus("B must be after A");
            }
            break;

        case 2:
            // Clear loop and start fresh (back to A state)
            clearABLoop();
            showABLoopStatus("Loop cleared");
            break;
    }

    updateABLoopButton();
}

// Initialize AB loop button
const abLoopBtn = document.getElementById("abLoopBtn");
if (abLoopBtn) {
    abLoopBtn.addEventListener("click", handleABLoopClick);
    updateABLoopButton();
}

// Auto-set B point when video ends (if A is set)
const videoForABLoop = document.getElementById("player");
if (videoForABLoop) {
    videoForABLoop.addEventListener("ended", () => {
        // If A point is set but not B, auto-set B to end and start loop
        if (abLoopState === 1 && abLoopStart !== null) {
            abLoopEnd = getActiveDuration();
            abLoopActive = true;
            abLoopState = 2;
            startABLoopCheck();
            updateABLoopButton();
            showABLoopStatus(`A-B: ${formatTime(abLoopStart)} - ${formatTime(abLoopEnd)}`);
            // Seek back to A and play
            seekActivePlayerToTime(abLoopStart);
            const video = document.getElementById("player");
            if (video && !isEmbeddedPlayerActive()) {
                video.play().catch(() => {});
            } else if (typeof playEmbeddedPlayer === 'function') {
                playEmbeddedPlayer();
            }
        }
    });

    // Reset AB loop completely when video source changes
    videoForABLoop.addEventListener("loadstart", () => {
        if (abLoopState !== 0) {
            clearABLoop();
        }
    });

    // Reset AB loop to A when video is paused/stopped for a while
    videoForABLoop.addEventListener("pause", () => {
        // Don't reset immediately on pause, only reset the loop check
        if (abLoopActive) {
            // Loop will resume when playing again
        }
    });
}

// Get active player current time (handles both video and embedded)
function getActiveCurrentTime() {
    if (window.pendingSeekTarget != null && isFinite(window.pendingSeekTarget)) {
      return window.pendingSeekTarget;
    }
    if (typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive()) {
        if (typeof getEmbeddedCurrentTime === 'function') {
            const time = getEmbeddedCurrentTime();
            // Handle Promise (Vimeo) or direct value (YouTube)
            if (time && typeof time.then === 'function') {
                return window._cachedEmbeddedCurrentTime || 0;
            }
            return isFinite(time) ? time : 0;
        }
        return 0;
    }
    const video = document.getElementById("player");
    return video && isFinite(video.currentTime) ? video.currentTime : 0;
}

// Check if video is non-live (handles both video and embedded)
function isNonLiveVideo() {
    if (typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive()) {
        const duration = getActiveDuration();
        return duration > 0 && isFinite(duration);
    }
    const video = document.getElementById("player");
    if (!video || !video.src) return false;
    return isFinite(video.duration) && video.duration !== Infinity;
}

// Format time helper
function formatTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) return "0:00";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
}

// Start A-B loop checking
function startABLoopCheck() {
    if (abLoopCheckInterval) return;

    abLoopCheckInterval = setInterval(() => {
        if (!abLoopActive) return;

        // Check if embedded player is paused
        if (typeof isEmbeddedPlayerActive === 'function' && isEmbeddedPlayerActive()) {
            // For embedded players, use cached time from progress updates
            const currentTime = window._cachedEmbeddedCurrentTime || 0;
            if (abLoopEnd !== null && currentTime >= abLoopEnd) {
                seekActivePlayerToTime(abLoopStart);
            }
        } else {
            const video = document.getElementById("player");
            if (!video || video.paused) return;

            if (abLoopEnd !== null && video.currentTime >= abLoopEnd) {
                video.currentTime = abLoopStart;
            }
        }
    }, 100);
}

// Stop A-B loop checking
function stopABLoopCheck() {
    if (abLoopCheckInterval) {
        clearInterval(abLoopCheckInterval);
        abLoopCheckInterval = null;
    }
}

// Keyboard event handler
let previousSpeedBeforeReset = null; // Store speed before reset for toggle

document.addEventListener("keydown", (e) => {
    // Ignore if typing in input/textarea
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;

    const video = document.getElementById("player");
    if (!video) return;

    const step = getSpeedStep();

    switch (e.key.toLowerCase()) {
        case "a":
            // A: Decrease speed
            if (isShortcutSpeedEnabled() && isNonLiveVideo()) {
                const newSpeed = getPlaybackSpeed() - step;
                setPlaybackSpeed(newSpeed);
                showSpeedStatus(getPlaybackSpeed());
            }
            break;

        case "d":
            // D: Increase speed
            if (isShortcutSpeedEnabled() && isNonLiveVideo()) {
                const newSpeed = getPlaybackSpeed() + step;
                setPlaybackSpeed(newSpeed);
                showSpeedStatus(getPlaybackSpeed());
            }
            break;

        case "s":
            // S: Toggle speed between 1.0x and previous value
            if (isShortcutSpeedEnabled() && isNonLiveVideo()) {
                const currentSpeed = getPlaybackSpeed();
                if (Math.abs(currentSpeed - 1.0) < 0.001 && previousSpeedBeforeReset !== null) {
                    // Currently at 1.0, restore previous speed
                    setPlaybackSpeed(previousSpeedBeforeReset);
                    showSpeedStatus(previousSpeedBeforeReset);
                    previousSpeedBeforeReset = null;
                } else {
                    // Store current speed and reset to 1.0
                    previousSpeedBeforeReset = currentSpeed;
                    setPlaybackSpeed(DEFAULT_PLAYBACK_SPEED);
                    showSpeedStatus(1.0);
                }
            }
            break;

        case "j":
            // J: Set A point
            if (isShortcutLoopEnabled() && isNonLiveVideo()) {
                abLoopStart = getActiveCurrentTime();
                abLoopEnd = null;
                abLoopActive = false;
                abLoopState = 1;
                updateABLoopButton();
                showABLoopStatus(`A: ${formatTime(abLoopStart)}`);
            }
            break;

        case "l":
            // L: Set B point and activate
            if (isShortcutLoopEnabled() && isNonLiveVideo() && abLoopState === 1) {
                abLoopEnd = getActiveCurrentTime();
                if (abLoopEnd > abLoopStart) {
                    abLoopActive = true;
                    abLoopState = 2;
                    startABLoopCheck();
                    updateABLoopButton();
                    showABLoopStatus(`A-B: ${formatTime(abLoopStart)} - ${formatTime(abLoopEnd)}`);
                } else {
                    showABLoopStatus("B must be after A");
                }
            }
            break;

        case "k":
            // K: Clear AB loop
            if (isShortcutLoopEnabled() && abLoopState !== 0) {
                clearABLoop();
                showABLoopStatus("Loop cleared");
            }
            break;
    }
});

// Arrow key hold tracking for exponential acceleration
let arrowKeyHoldStartTime = 0;
let arrowKeyHoldDirection = 0;
let arrowKeyHoldIntervalId = null;
const ARROW_KEY_HOLD_DELAY = 500; // ms before acceleration starts
const ARROW_KEY_FAST_INTERVAL = 100; // ms between visual updates

let arrowKeyHoldStarted = false; // track if hold/acceleration started

document.addEventListener("keydown", (e) => {
    // Ignore if typing in input/textarea
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;

    // Handle arrow key hold start
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.repeat) {
        arrowKeyHoldDirection = e.key === "ArrowLeft" ? -1 : 1;
        arrowKeyHoldStartTime = Date.now();
        arrowKeyHoldStarted = false;

        // Initial visual update (no seek yet)
        if (typeof performSkip === 'function') {
            performSkip(arrowKeyHoldDirection, 0);
        }

        // Start visual acceleration after delay
        arrowKeyHoldIntervalId = setTimeout(() => {
            arrowKeyHoldStarted = true; // mark that hold/acceleration started
            arrowKeyHoldIntervalId = setInterval(() => {
                if (arrowKeyHoldDirection !== 0 && typeof performSkip === 'function') {
                    const pressDuration = Date.now() - arrowKeyHoldStartTime - ARROW_KEY_HOLD_DELAY;
                    performSkip(arrowKeyHoldDirection, pressDuration); // visual updates only
                }
            }, ARROW_KEY_FAST_INTERVAL);
        }, ARROW_KEY_HOLD_DELAY);
    }
});

document.addEventListener("keyup", (e) => {
    // Stop arrow key acceleration and perform final seek
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (arrowKeyHoldIntervalId) {
            clearTimeout(arrowKeyHoldIntervalId);
            clearInterval(arrowKeyHoldIntervalId);
            arrowKeyHoldIntervalId = null;
        }
        // Perform final actual seek
        if (arrowKeyHoldDirection !== 0 && window.pendingSeekTarget !== null && typeof seekActivePlayerToTime === 'function') {
            seekActivePlayerToTime(window.pendingSeekTarget);
            window.pendingSeekTarget = null;
        }
        arrowKeyHoldDirection = 0;
        arrowKeyHoldStartTime = 0;
        arrowKeyHoldStarted = false;
    }
});

// Initialize on load
initPlaybackSpeed();

// Apply speed when video loads/plays
const videoForSpeed = document.getElementById("player");
if (videoForSpeed) {
    videoForSpeed.addEventListener("loadedmetadata", applyPlaybackSpeed);
    videoForSpeed.addEventListener("durationchange", applyPlaybackSpeed);
    videoForSpeed.addEventListener("canplay", applyPlaybackSpeed);
    videoForSpeed.addEventListener("play", applyPlaybackSpeed);
}

// CORS Bypass Server setting
const corsBypassUrlInput = document.getElementById("corsBypassUrl");

if (corsBypassUrlInput) {
    corsBypassUrlInput.value = localStorage.getItem("corsBypassUrl") || "";
    corsBypassUrlInput.addEventListener("change", () => {
        const url = corsBypassUrlInput.value.trim();
        if (url) {
            localStorage.setItem("corsBypassUrl", url);
        } else {
            localStorage.removeItem("corsBypassUrl");
        }
    });
}

// Helper function to get CORS bypass URL (for playlist fetching only)
function getCorsBypassUrl() {
    return localStorage.getItem("corsBypassUrl") || "";
}

// Helper function to get CORS bypass URL
function getCorsBypassUrl() {
    return localStorage.getItem("corsBypassUrl") || "";
}

// Helper function to apply CORS bypass to a URL
// corsBypass param: true = enable CORS bypass, false/null/undefined = disable
function applyCorsBypass(url, corsBypass) {
    if (!url || typeof url !== 'string') return url;
    if (!corsBypass) return url;

    const bypassUrl = getCorsBypassUrl();
    if (!bypassUrl) return url;

    // Only apply to http/https URLs
    if (url.startsWith('http://') || url.startsWith('https://')) {
        return bypassUrl + url;
    }
    return url;
}

// Network retry count setting
const networkRetryInput = document.getElementById("networkRetryCount");

if (networkRetryInput) {
    networkRetryInput.value = localStorage.getItem("networkRetryCount") || DEFAULT_NETWORK_RETRY_COUNT.toString();
    networkRetryInput.addEventListener("change", () => {
        const count = parseInt(networkRetryInput.value, 10);
        if (count >= 0) {
            localStorage.setItem("networkRetryCount", count.toString());
        } else {
            localStorage.setItem("networkRetryCount", DEFAULT_NETWORK_RETRY_COUNT.toString());
            networkRetryInput.value = DEFAULT_NETWORK_RETRY_COUNT.toString();
        }
    });
}

// Helper function to get network retry count
function getNetworkRetryCount() {
    const count = parseInt(localStorage.getItem("networkRetryCount"), 10) || DEFAULT_NETWORK_RETRY_COUNT;
    return Math.max(0, count);
}

// Default IPTV source retry count (when multiple URLs exist)
const DEFAULT_IPTV_SOURCE_RETRY_COUNT = 8;

// Network retry count setting for IPTV sources (when multiple URLs)
const iptvSourceRetryInput = document.getElementById("iptvSourceRetryCount");

if (iptvSourceRetryInput) {
    iptvSourceRetryInput.value = localStorage.getItem("iptvSourceRetryCount") || DEFAULT_IPTV_SOURCE_RETRY_COUNT.toString();
    iptvSourceRetryInput.addEventListener("change", () => {
        const count = parseInt(iptvSourceRetryInput.value, 10);
        if (count >= 0) {
            localStorage.setItem("iptvSourceRetryCount", count.toString());
        } else {
            localStorage.setItem("iptvSourceRetryCount", DEFAULT_IPTV_SOURCE_RETRY_COUNT.toString());
            iptvSourceRetryInput.value = DEFAULT_IPTV_SOURCE_RETRY_COUNT.toString();
        }
    });
}

// Helper function to get IPTV source retry count
function getIptvSourceRetryCount() {
    const count = parseInt(localStorage.getItem("iptvSourceRetryCount"), 10) || DEFAULT_IPTV_SOURCE_RETRY_COUNT;
    return Math.max(0, count);
}

// Default number of IPTV channels rendered per page (0 = no paging)
const DEFAULT_IPTV_CHANNELS_PER_PAGE = 50;

// IPTV channels per page setting — rendering happens in pwaplayer.wasm
const iptvChannelsPerPageInput = document.getElementById("iptvChannelsPerPage");

if (iptvChannelsPerPageInput) {
    const savedPerPage = localStorage.getItem("iptvChannelsPerPage");
    iptvChannelsPerPageInput.value = savedPerPage !== null
        ? savedPerPage
        : DEFAULT_IPTV_CHANNELS_PER_PAGE.toString();

    iptvChannelsPerPageInput.addEventListener("change", () => {
        let value = parseInt(iptvChannelsPerPageInput.value, 10);
        if (!Number.isFinite(value) || value < 0) {
            value = DEFAULT_IPTV_CHANNELS_PER_PAGE;
        }
        if (value > 100000) {
            value = 100000;
        }
        iptvChannelsPerPageInput.value = value.toString();
        localStorage.setItem("iptvChannelsPerPage", value.toString());
        if (typeof renderIPTVList === 'function') renderIPTVList();
    });
}

// Retry delay setting (ms between retries)
const retryDelayInput = document.getElementById("retryDelay");

if (retryDelayInput) {
    retryDelayInput.value = localStorage.getItem("retryDelay") || DEFAULT_RETRY_DELAY.toString();
    retryDelayInput.addEventListener("change", () => {
        const delay = parseInt(retryDelayInput.value, 10);
        if (delay >= 100) { // Minimum 100ms
            localStorage.setItem("retryDelay", delay.toString());
        } else {
            localStorage.setItem("retryDelay", DEFAULT_RETRY_DELAY.toString());
            retryDelayInput.value = DEFAULT_RETRY_DELAY.toString();
        }
    });
}

// Helper function to get retry delay
function getRetryDelay() {
    const delay = parseInt(localStorage.getItem("retryDelay"), 10) || DEFAULT_RETRY_DELAY;
    return Math.max(100, delay); // Minimum 100ms
}

// Retry before src reset setting
const retryBeforeSrcResetInput = document.getElementById("retryBeforeSrcReset");

if (retryBeforeSrcResetInput) {
    retryBeforeSrcResetInput.value = localStorage.getItem("retryBeforeSrcReset") || DEFAULT_RETRY_BEFORE_SRC_RESET.toString();
    retryBeforeSrcResetInput.addEventListener("change", () => {
        const count = parseInt(retryBeforeSrcResetInput.value, 10);
        if (count >= 0) {
            localStorage.setItem("retryBeforeSrcReset", count.toString());
        } else {
            localStorage.setItem("retryBeforeSrcReset", DEFAULT_RETRY_BEFORE_SRC_RESET.toString());
            retryBeforeSrcResetInput.value = DEFAULT_RETRY_BEFORE_SRC_RESET.toString();
        }
    });
}

// Helper function to get retry before src reset count
function getRetryBeforeSrcReset() {
    const count = parseInt(localStorage.getItem("retryBeforeSrcReset"), 10) || DEFAULT_RETRY_BEFORE_SRC_RESET;
    return Math.max(0, count);
}

// =====================================================
// Profile Management
// =====================================================
const PROFILES_KEY = "profiles";
const CURRENT_PROFILE_KEY = "currentProfile";
const DEFAULT_PROFILE_NAME = "Default";

// Get all profiles
function getProfiles() {
    const profiles = localStorage.getItem(PROFILES_KEY);
    if (profiles) {
        try {
            return JSON.parse(profiles);
        } catch (e) {
            return { [DEFAULT_PROFILE_NAME]: {} };
        }
    }
    return { [DEFAULT_PROFILE_NAME]: {} };
}

// Save all profiles
function saveProfiles(profiles) {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
}

// Get current profile name
function getCurrentProfileName() {
    return localStorage.getItem(CURRENT_PROFILE_KEY) || DEFAULT_PROFILE_NAME;
}

// Set current profile name
function setCurrentProfileName(name) {
    localStorage.setItem(CURRENT_PROFILE_KEY, name);
}

// Get settings keys that should be saved in profile
function getProfileSettingsKeys() {
    return [
        "language",
        "startupView",
        "subtitleInMediaSession",
        "subtitleAutoLoadMode",
        "autoLoadCover",
        "subtitleLanguage",
        "autoHidePanel",
        "autoResizeWindow",
        "disableRotateBtn",
        "keepRotation",
        "playbackSpeed",
        "preservePitch",
        "speedStep",
        "speedAudioOnly",
        "shortcutSpeedEnabled",
        "shortcutLoopEnabled",
        "videoPreviewEnabled",
        "embeddedEndBehavior",
        "useUrlPlaylist",
        "corsBypassUrl",
        "networkRetryCount",
        "iptvSourceRetryCount",
        "iptvChannelsPerPage",
        "iptvChannelKind",
        "retryDelay",
        "retryBeforeSrcReset",
        "defaultPlaylist"
    ];
}

// Export current profile data
function exportCurrentProfileData() {
    const profileData = {
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: {},
        playlists: null,
        customIptvChannels: null
    };

    // Save settings
    const keys = getProfileSettingsKeys();
    for (const key of keys) {
        const value = localStorage.getItem(key);
        if (value !== null) {
            profileData.settings[key] = value;
        }
    }

    return profileData;
}

// Create default profile data (for new profiles)
function createDefaultProfileData() {
    return {
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: {
            language: "en",
            startupView: "player",
            subtitleInMediaSession: "true",
            subtitleAutoLoadMode: "both",
            autoLoadCover: "true",
            autoHidePanel: "false",
            autoResizeWindow: "false",
            disableRotateBtn: "false",
            keepRotation: "true",
            playbackSpeed: "1",
            preservePitch: "false",
            speedStep: "0.05",
            speedAudioOnly: "false",
            shortcutSpeedEnabled: "true",
            shortcutLoopEnabled: "true",
            videoPreviewEnabled: "true",
            embeddedEndBehavior: "pause",
            useUrlPlaylist: "false",
            corsBypassUrl: "",
            networkRetryCount: DEFAULT_NETWORK_RETRY_COUNT.toString(),
            iptvSourceRetryCount: DEFAULT_IPTV_SOURCE_RETRY_COUNT.toString(),
            iptvChannelsPerPage: DEFAULT_IPTV_CHANNELS_PER_PAGE.toString(),
            iptvChannelKind: "tv",
            retryDelay: DEFAULT_RETRY_DELAY.toString(),
            retryBeforeSrcReset: DEFAULT_RETRY_BEFORE_SRC_RESET.toString()
        },
        playlists: { "Default": [] },
        customIptvChannels: []
    };
}

// Import profile data (async to get playlists and IPTV channels)
async function importProfileData(profileData) {
    // Load playlists from IndexedDB
    try {
        const playlists = await playlists_load();
        profileData.playlists = playlists;
    } catch (e) {
        profileData.playlists = {};
    }

    // Load custom IPTV channels from IndexedDB
    try {
        const channels = await kv_get("customIptvChannels");
        profileData.customIptvChannels = channels || [];
    } catch (e) {
        profileData.customIptvChannels = [];
    }

    return profileData;
}

// Apply profile data to current session
async function applyProfileData(profileData) {
    // Apply settings
    if (profileData.settings) {
        for (const [key, value] of Object.entries(profileData.settings)) {
            localStorage.setItem(key, value);
        }
    }

    // Apply playlists
    if (profileData.playlists) {
        await playlists_save(profileData.playlists);
        if (typeof playlist_renderTree === 'function') playlist_renderTree();
    }

    // Apply custom IPTV channels
    if (profileData.customIptvChannels !== undefined) {
        await kv_set("customIptvChannels", profileData.customIptvChannels);
        if (typeof renderIPTVList === 'function') renderIPTVList();
    }

    // Refresh UI
    if (typeof initPlaybackSpeed === 'function') initPlaybackSpeed();
    if (typeof applyPlaybackSpeed === 'function') applyPlaybackSpeed();
    if (typeof applyStartupView === 'function') applyStartupView();
    if (typeof loadPlayMode === 'function') loadPlayMode();

    // Apply language setting and update UI
    const savedLang = localStorage.getItem("language") || "en";
    if (window.i18n && typeof window.i18n.setLanguage === 'function') {
        window.i18n.setLanguage(savedLang);
    }

    // Reload settings UI elements
    const languageSelect = document.getElementById("languageSelect");
    if (languageSelect) {
        languageSelect.value = window.i18n && typeof window.i18n.getCurrentLang === 'function'
            ? window.i18n.getCurrentLang()
            : savedLang;
    }

    const startupViewSelect = document.getElementById("startupViewSelect");
    if (startupViewSelect) startupViewSelect.value = localStorage.getItem("startupView") || "player";

    const subtitleAutoLoadMode = document.getElementById("subtitleAutoLoadMode");
    if (subtitleAutoLoadMode) subtitleAutoLoadMode.value = localStorage.getItem("subtitleAutoLoadMode") || "both";

    const subtitleInMediaSession = document.getElementById("subtitleInMediaSession");
    if (subtitleInMediaSession) subtitleInMediaSession.checked = localStorage.getItem("subtitleInMediaSession") !== "false";

    const autoHidePanel = document.getElementById("autoHidePanel");
    if (autoHidePanel) autoHidePanel.checked = localStorage.getItem("autoHidePanel") === "true";

    const autoResizeWindow = document.getElementById("autoResizeWindow");
    if (autoResizeWindow) autoResizeWindow.checked = localStorage.getItem("autoResizeWindow") === "true";

    const disableRotateBtn = document.getElementById("disableRotateBtn");
    if (disableRotateBtn) disableRotateBtn.checked = localStorage.getItem("disableRotateBtn") === "true";

    const keepRotation = document.getElementById("keepRotation");
    if (keepRotation) keepRotation.checked = localStorage.getItem("keepRotation") !== "false";

    const corsBypassUrl = document.getElementById("corsBypassUrl");
    if (corsBypassUrl) corsBypassUrl.value = localStorage.getItem("corsBypassUrl") || "";

    const networkRetryInput = document.getElementById("networkRetryCount");
    if (networkRetryInput) networkRetryInput.value = localStorage.getItem("networkRetryCount") || DEFAULT_NETWORK_RETRY_COUNT.toString();

    const iptvSourceRetryInput = document.getElementById("iptvSourceRetryCount");
    if (iptvSourceRetryInput) iptvSourceRetryInput.value = localStorage.getItem("iptvSourceRetryCount") || DEFAULT_IPTV_SOURCE_RETRY_COUNT.toString();

    const iptvChannelsPerPage = document.getElementById("iptvChannelsPerPage");
    if (iptvChannelsPerPage) iptvChannelsPerPage.value = localStorage.getItem("iptvChannelsPerPage") || DEFAULT_IPTV_CHANNELS_PER_PAGE.toString();

    const retryDelayInput = document.getElementById("retryDelay");
    if (retryDelayInput) retryDelayInput.value = localStorage.getItem("retryDelay") || DEFAULT_RETRY_DELAY.toString();

    const retryBeforeSrcResetInput = document.getElementById("retryBeforeSrcReset");
    if (retryBeforeSrcResetInput) retryBeforeSrcResetInput.value = localStorage.getItem("retryBeforeSrcReset") || DEFAULT_RETRY_BEFORE_SRC_RESET.toString();

    const embeddedEndBehaviorSelect = document.getElementById("embeddedEndBehavior");
    if (embeddedEndBehaviorSelect) embeddedEndBehaviorSelect.value = localStorage.getItem("embeddedEndBehavior") || "pause";

    const useUrlPlaylistCheckbox = document.getElementById("useUrlPlaylist");
    if (useUrlPlaylistCheckbox) useUrlPlaylistCheckbox.checked = localStorage.getItem("useUrlPlaylist") === "true";

    showToast(t('profileLoaded', 'Profile loaded'));
}

// Save current state to profile
async function saveCurrentProfile() {
    const profileName = getCurrentProfileName();
    const profiles = getProfiles();
    profiles[profileName] = await importProfileData(exportCurrentProfileData());
    saveProfiles(profiles);
}

// Update profile select dropdown
function updateProfileSelect() {
    const select = document.getElementById("profileSelect");
    if (!select) return;

    const profiles = getProfiles();
    const currentName = getCurrentProfileName();

    select.innerHTML = "";
    for (const name of Object.keys(profiles).sort()) {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        if (name === currentName) option.selected = true;
        select.appendChild(option);
    }
}

// Initialize profile management
function initProfiles() {
    const select = document.getElementById("profileSelect");
    const newBtn = document.getElementById("newProfileBtn");
    const duplicateBtn = document.getElementById("duplicateProfileBtn");
    const renameBtn = document.getElementById("renameProfileBtn");
    const resetBtn = document.getElementById("resetProfileBtn");
    const deleteBtn = document.getElementById("deleteProfileBtn");
    const exportBtn = document.getElementById("exportProfileBtn");
    const importBtn = document.getElementById("importProfileBtn");
    const fileInput = document.getElementById("profileFileInput");

    if (!select) return;

    // Populate select
    updateProfileSelect();

    // Switch profile
    select.addEventListener("change", async () => {
        const newName = select.value;
        const profiles = getProfiles();

        // Save current profile first
        await saveCurrentProfile();

        // Load new profile
        setCurrentProfileName(newName);
        const profileData = profiles[newName];
        if (profileData && Object.keys(profileData).length > 0) {
            await applyProfileData(profileData);
        }

        updateProfileSelect();
    });

    // New profile
    if (newBtn) {
        newBtn.addEventListener("click", async () => {
            const name = await glassPrompt(t('newProfileName', 'New profile name:'));
            if (!name || !name.trim()) return;

            const profiles = getProfiles();
            if (profiles[name]) {
                alert(t('profileExists', 'Profile already exists'));
                return;
            }

            // Save current profile first
            await saveCurrentProfile();

            // Create new profile with default settings
            profiles[name] = createDefaultProfileData();
            saveProfiles(profiles);
            setCurrentProfileName(name);
            await applyProfileData(profiles[name]);
            updateProfileSelect();
            showToast(t('profileCreated', 'Profile created'));
        });
    }

    // Duplicate profile (copy current settings)
    if (duplicateBtn) {
        duplicateBtn.addEventListener("click", async () => {
            const name = await glassPrompt(t('newProfileName', 'New profile name:'));
            if (!name || !name.trim()) return;

            const profiles = getProfiles();
            if (profiles[name]) {
                alert(t('profileExists', 'Profile already exists'));
                return;
            }

            // Save current profile first
            await saveCurrentProfile();

            // Create new profile with current settings (duplicate)
            profiles[name] = await importProfileData(exportCurrentProfileData());
            saveProfiles(profiles);
            setCurrentProfileName(name);
            await applyProfileData(profiles[name]);
            updateProfileSelect();
            showToast(t('profileCreated', 'Profile created'));
        });
    }

    // Rename profile
    if (renameBtn) {
        renameBtn.addEventListener("click", async () => {
            const oldName = getCurrentProfileName();
            if (oldName === DEFAULT_PROFILE_NAME) {
                alert(t('cannotRenameDefault', 'Cannot rename default profile'));
                return;
            }

            const newName = await glassPrompt(t('newProfileName', 'New profile name:'), oldName);
            if (!newName || !newName.trim() || newName === oldName) return;

            const profiles = getProfiles();
            if (profiles[newName]) {
                alert(t('profileExists', 'Profile already exists'));
                return;
            }

            profiles[newName] = profiles[oldName];
            delete profiles[oldName];
            saveProfiles(profiles);
            setCurrentProfileName(newName);
            updateProfileSelect();
            showToast(t('profileRenamed', 'Profile renamed'));
        });
    }

    // Reset profile
    if (resetBtn) {
        resetBtn.addEventListener("click", async () => {
            if (!await glassConfirm(t('confirmResetProfile', 'Reset this profile to default settings?'))) return;

            const name = getCurrentProfileName();
            const profiles = getProfiles();
            profiles[name] = createDefaultProfileData();
            saveProfiles(profiles);
            await applyProfileData(profiles[name]);
            updateProfileSelect();
            showToast(t('profileReset', 'Profile reset'));
        });
    }

    // Delete profile
    if (deleteBtn) {
        deleteBtn.addEventListener("click", async () => {
            const name = getCurrentProfileName();
            if (name === DEFAULT_PROFILE_NAME) {
                alert(t('cannotDeleteDefault', 'Cannot delete default profile'));
                return;
            }

            if (!await glassConfirm(t('confirmDeleteProfile', 'Delete this profile?'))) return;

            const profiles = getProfiles();
            delete profiles[name];
            saveProfiles(profiles);
            setCurrentProfileName(DEFAULT_PROFILE_NAME);
            updateProfileSelect();
            showToast(t('profileDeleted', 'Profile deleted'));
        });
    }

    // Export profile
    if (exportBtn) {
        exportBtn.addEventListener("click", async () => {
            const profileData = await importProfileData(exportCurrentProfileData());
            profileData.profileName = getCurrentProfileName();

            const json = JSON.stringify(profileData, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);

            const a = document.createElement('a');
            a.href = url;
            a.download = `pwa-player-profile-${Date.now()}.json`;
            a.click();
            URL.revokeObjectURL(url);
        });
    }

    // Import profile
    if (importBtn && fileInput) {
        importBtn.addEventListener("click", () => fileInput.click());

        fileInput.addEventListener("change", async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            try {
                const text = await file.text();
                const profileData = JSON.parse(text);

                if (!profileData.version || !profileData.settings) {
                    alert(t('invalidProfile', 'Invalid profile file'));
                    return;
                }

                // Ask for profile name
                const defaultName = profileData.profileName || t('importedProfile', 'Imported');
                const name = await glassPrompt(t('newProfileName', 'New profile name:'), defaultName);
                if (!name || !name.trim()) return;

                const profiles = getProfiles();
                profiles[name] = profileData;
                saveProfiles(profiles);

                // Ask if user wants to switch to imported profile
                if (await glassConfirm(t('switchToImportedProfile', 'Switch to imported profile?'))) {
                    setCurrentProfileName(name);
                    await applyProfileData(profileData);
                }

                updateProfileSelect();
            } catch (err) {
                alert(t('importFailed', 'Failed to import: ') + err.message);
            }

            fileInput.value = '';
        });
    }
}

// Initialize on load
initProfiles();

// =====================================================
// Save Locations Display
// =====================================================
function updateSaveLocationsDisplay() {
    const screenInput = document.getElementById("screenRecordingLocationInput");
    const videoInput = document.getElementById("videoRecordingLocationInput");
    const screenshotInput = document.getElementById("screenshotLocationInput");

    if (!screenInput || !videoInput || !screenshotInput) return;

    const getCfg = (type) => {
        const val = localStorage.getItem(`saveLocation_${type}`);
        return val ? JSON.parse(val) : null;
    };

    const format = (cfg) => {
        if (!cfg) return "";
        return `${cfg.schema}://${cfg.rootName}/${cfg.path}`;
    };

    screenInput.value = format(getCfg('screenRecording'));
    videoInput.value = format(getCfg('videoRecording'));
    screenshotInput.value = format(getCfg('screenshot'));
}

function initSaveLocationClearHandlers() {
    const screenInput = document.getElementById("screenRecordingLocationInput");
    const videoInput = document.getElementById("videoRecordingLocationInput");
    const screenshotInput = document.getElementById("screenshotLocationInput");

    const clearHandler = async (type) => {
        if (!localStorage.getItem(`saveLocation_${type}`)) return;
        if (await glassConfirm("Clear this save location?")) {
            localStorage.removeItem(`saveLocation_${type}`);
            updateSaveLocationsDisplay();
            showToast("Save location cleared.");
        }
    };

    screenInput?.addEventListener("click", () => clearHandler('screenRecording'));
    videoInput?.addEventListener("click", () => clearHandler('videoRecording'));
    screenshotInput?.addEventListener("click", () => clearHandler('screenshot'));
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
        updateSaveLocationsDisplay();
        initSaveLocationClearHandlers();
    });
} else {
    updateSaveLocationsDisplay();
    initSaveLocationClearHandlers();
}

window.updateSaveLocationsDisplay = updateSaveLocationsDisplay;

// =====================================================
// Slideshow Interval Setting
// =====================================================
const slideshowIntervalInput = document.getElementById("slideshowIntervalInput");

// Load saved slideshow interval (default: 5000ms)
if (slideshowIntervalInput) {
    slideshowIntervalInput.value = localStorage.getItem("slideshowInterval") || "5000";

    slideshowIntervalInput.addEventListener("change", () => {
        const value = parseInt(slideshowIntervalInput.value, 10);
        if (value >= 100 && value <= 60000) {
            localStorage.setItem("slideshowInterval", value.toString());
            showToast("Slideshow interval saved.");
        } else {
            slideshowIntervalInput.value = "5000";
            localStorage.setItem("slideshowInterval", "5000");
            showToast("Invalid value. Reset to 5000ms.");
        }
    });
}

// =====================================================
// Disable Image to Playlist/Now Playing Setting
// =====================================================
const disableImageToPlaylistInput = document.getElementById("disableImageToPlaylistInput");

// Load saved setting (default: false - images can be added)
if (disableImageToPlaylistInput) {
    disableImageToPlaylistInput.checked = localStorage.getItem("disableImageToPlaylist") === "true";

    disableImageToPlaylistInput.addEventListener("change", () => {
        localStorage.setItem("disableImageToPlaylist", disableImageToPlaylistInput.checked.toString());
    });
}

// Helper function to check if images are disabled from being added to playlist/now playing
function isImageToPlaylistDisabled() {
    return localStorage.getItem("disableImageToPlaylist") === "true";
}
window.isImageToPlaylistDisabled = isImageToPlaylistDisabled;

// =====================================================
// Enable Image Preview Setting
// =====================================================
const enableImagePreviewInput = document.getElementById("enableImagePreviewInput");

// Load saved setting (default: false - disabled by default due to performance)
if (enableImagePreviewInput) {
    enableImagePreviewInput.checked = localStorage.getItem("enableImagePreview") === "true";

    enableImagePreviewInput.addEventListener("change", () => {
        localStorage.setItem("enableImagePreview", enableImagePreviewInput.checked.toString());
    });
}

// Helper function to check if image preview is enabled
function isImagePreviewEnabled() {
    return localStorage.getItem("enableImagePreview") === "true";
}
window.isImagePreviewEnabled = isImagePreviewEnabled;

// =====================================================
// Share PWA Player URL Setting
// =====================================================
const sharePwaPlayerUrlCheckbox = document.getElementById("sharePwaPlayerUrl");

// Load saved preference (default: true - include PWA Player URL by default)
if (sharePwaPlayerUrlCheckbox) {
    sharePwaPlayerUrlCheckbox.checked = localStorage.getItem("sharePwaPlayerUrl") !== "false";

    sharePwaPlayerUrlCheckbox.addEventListener("change", () => {
        localStorage.setItem("sharePwaPlayerUrl", sharePwaPlayerUrlCheckbox.checked ? "true" : "false");
    });
}

// Helper function to check if sharing PWA Player URL is enabled
function isSharePwaPlayerUrlEnabled() {
    return localStorage.getItem("sharePwaPlayerUrl") !== "false";
}

// Get PWA Player URL (the app's own URL)
function getPwaPlayerUrl() {
    return window.location.href;
}

// =====================================================
// Skip Iframes in Background Setting
// =====================================================
const skipIframesInBackgroundCheckbox = document.getElementById("skipIframesInBackground");

// Load saved preference (default: true - skip iframes when tab is hidden)
if (skipIframesInBackgroundCheckbox) {
    skipIframesInBackgroundCheckbox.checked = localStorage.getItem("skipIframesInBackground") !== "false";

    skipIframesInBackgroundCheckbox.addEventListener("change", () => {
        localStorage.setItem("skipIframesInBackground", skipIframesInBackgroundCheckbox.checked ? "true" : "false");
    });
}

// Helper function to check if skipping iframes in background is enabled
function isSkipIframesInBackgroundEnabled() {
    return localStorage.getItem("skipIframesInBackground") !== "false";
}

// =====================================================
// Embedded End Behavior Setting
// =====================================================
const embeddedEndBehaviorSelect = document.getElementById("embeddedEndBehavior");

if (embeddedEndBehaviorSelect) {
    embeddedEndBehaviorSelect.value = localStorage.getItem("embeddedEndBehavior") || "pause";

    embeddedEndBehaviorSelect.addEventListener("change", () => {
        localStorage.setItem("embeddedEndBehavior", embeddedEndBehaviorSelect.value);
    });
}

// 'pause' = stop when an embedded/network entry finishes;
// 'next' = advance to the next entry in our playlist
function getEmbeddedEndBehavior() {
    return localStorage.getItem("embeddedEndBehavior") || "pause";
}

// =====================================================
// URL Playlist Setting
// =====================================================
const useUrlPlaylistCheckbox = document.getElementById("useUrlPlaylist");

if (useUrlPlaylistCheckbox) {
    useUrlPlaylistCheckbox.checked = localStorage.getItem("useUrlPlaylist") === "true";

    useUrlPlaylistCheckbox.addEventListener("change", () => {
        localStorage.setItem("useUrlPlaylist", useUrlPlaylistCheckbox.checked ? "true" : "false");
    });
}

// Whether a URL that carries its own playlist (e.g. YouTube list=) may
// let the remote site advance through that playlist
function isUrlPlaylistEnabled() {
    return localStorage.getItem("useUrlPlaylist") === "true";
}
