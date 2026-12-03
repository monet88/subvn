(() => {
  "use strict";

  if (typeof window.__fuguangPlayerControlsCleanup === "function") {
    try {
      window.__fuguangPlayerControlsCleanup();
    } catch {
      // A stale context after an extension reload may already be invalidated.
    }
  }

  const MESSAGE = {
    QUERY_PLAYER_STATE: "FUGUANG_QUERY_PLAYER_STATE",
    START_PRELOAD_AUTO: "FUGUANG_START_PRELOAD_AUTO",
    OPEN_MANAGEMENT_HUB: "FUGUANG_OPEN_MANAGEMENT_HUB",
    OPEN_PIP_STAGE: "FUGUANG_OPEN_PIP_STAGE",
    PIP_STAGE_NOTICE: "FUGUANG_PIP_STAGE_NOTICE"
  };

  const HOST_ID = "fuguang-player-controls-host";
  // HTML attribute name (dataset camelCase never matches the querySelector guard).
  const ANCHOR_ATTRIBUTE = "data-fuguang-anchor";
  const PANEL_DATA_KEY = "fuguangPanel";
  const STATUS_POLL_INTERVAL_MS = 2000;
  const MOUNT_POLL_INTERVAL_MS = 800;
  const MOUNT_POLL_TIMEOUT_MS = 5000;
  const SYNC_KEYS = {
    overlayEnabled: "subtitleOverlayEnabled",
    fontSize: "subtitleFontSize",
    bgOpacity: "subtitleBackgroundOpacity",
    preset: "subtitlePreset",
    displayMode: "subtitleDisplayMode",
    lockCenter: "subtitleLockCenter",
    dim: "cinemaDimPercent"
  };
  const PRESET_NAMES = ["outline", "box_outline", "glass_box", "cinema", "cinema_outline", "light_box"];
  const PRESET_LABELS = {
    outline: "Viền chữ",
    box_outline: "Khung + viền",
    glass_box: "Khung kính",
    cinema: "Rạp phim",
    cinema_outline: "Rạp + viền",
    light_box: "Khung sáng"
  };
  const UI_LOCALE_STORAGE_KEY = "fuguangUiLocale";
  const DEFAULT_LOCALE = "vi";
  const I18N = {
    vi: {
      vietsub: "Vietsub",
      statusIdle: "Chưa có phụ đề",
      statusProbing: "Đang dò phụ đề sẵn…",
      statusExtracting: "Đang tách âm thanh…",
      statusTranslating: "Đang dịch…",
      statusReady: "Sẵn sàng",
      statusError: "Lỗi — nhấn để thử lại",
      settings: "Bảng điều khiển nhanh",
      presetLabel: "Kiểu phụ đề",
      fontSizeLabel: "Cỡ chữ",
      opacityLabel: "Độ mờ nền (%)",
      modeBilingual: "Song ngữ",
      modeTranslated: "Chỉ Việt",
      lockCenter: "Khóa giữa",
      resetPosition: "Về vị trí mặc định",
      dimLabel: "Làm mờ video (%)",
      pipButton: "PiP Stage",
      pipNotice: "PiP sẽ có ở bản tiếp theo.",
      pipFailed: "Không thể mở PiP Stage.",
      hubButton: "Mở Hub quản lý"
    },
    en: {
      vietsub: "Vietsub",
      statusIdle: "No subtitles",
      statusProbing: "Probing soft captions…",
      statusExtracting: "Extracting audio…",
      statusTranslating: "Translating…",
      statusReady: "Ready",
      statusError: "Error — click to retry",
      settings: "Quick control panel",
      presetLabel: "Subtitle preset",
      fontSizeLabel: "Font size",
      opacityLabel: "Background opacity (%)",
      modeBilingual: "Bilingual",
      modeTranslated: "Vietnamese only",
      lockCenter: "Lock center",
      resetPosition: "Reset position",
      dimLabel: "Dim video (%)",
      pipButton: "PiP Stage",
      pipNotice: "PiP arrives in the next release.",
      pipFailed: "Could not open the PiP Stage.",
      hubButton: "Open Management Hub"
    }
  };

  let locale = DEFAULT_LOCALE;
  const test = typeof globalThis.__FUGUANG_PLAYER_CONTROLS_TEST__ === "object" && globalThis.__FUGUANG_PLAYER_CONTROLS_TEST__
    ? globalThis.__FUGUANG_PLAYER_CONTROLS_TEST__
    : null;
  if (test) {
    test.platformAnchorSelector = platformAnchorSelector;
    test.resolveAnchorMount = resolveAnchorMount;
    test.mapJobStageToStatusKey = mapJobStageToStatusKey;
    test.isEditableTarget = isEditableTarget;
  }
  let settings = {
    subtitleOverlayEnabled: true,
    subtitleFontSize: 28,
    subtitleBackgroundOpacity: 78,
    subtitlePreset: "box_outline",
    subtitleDisplayMode: "translated",
    subtitleLockCenter: true,
    cinemaDimPercent: 0
  };
  let lastPlayerState = { overlayEnabled: true, job: null };
  let panelOpen = false;
  let statusTimer = 0;
  let mountTimer = 0;
  let mountRoot = null;
  let mountObserver = null;
  const cleanupTrackedListeners = [];
  let host = null;
  let preFullscreenParent = null;
  let anchor = null;
  let panel = null;
  let pipNoticeTimer = 0;

  loadLocale();
  loadSettings();

  try {
    chrome.storage.onChanged.addListener(handleStorageChange);
    chrome.runtime.onMessage.addListener(handleRuntimeMessage);
    window.__fuguangPlayerControlsCleanup = cleanup;
  } catch {
    return;
  }
  document.addEventListener("fullscreenchange", handleFullscreenChange);
  cleanupTrackedListeners.push(["fullscreenchange", handleFullscreenChange]);
  document.addEventListener("keydown", handleKeyDown, true);
  cleanupTrackedListeners.push(["keydown", handleKeyDown, true]);

  ensureMount();
  mountTimer = window.setInterval(ensureMount, MOUNT_POLL_INTERVAL_MS);
  statusTimer = window.setInterval(pollPlayerState, STATUS_POLL_INTERVAL_MS);

  function t(key) {
    return (I18N[locale] || I18N[DEFAULT_LOCALE])[key] || I18N[DEFAULT_LOCALE][key] || key;
  }

  function platformAnchorSelector(hostname) {
    const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
    if (/(^|\.)bilibili\.com$/.test(host) || /(^|\.)bilibili\.tv$/.test(host)) {
      return [".bpx-player-control-bottom-right", ".squirtle-video-right"];
    }
    if (
      /(^|\.)douyin\.com$/.test(host) || /(^|\.)tiktok\.com$/.test(host) ||
      /(^|\.)xiaohongshu\.com$/.test(host) || /(^|\.)rednote\.com$/.test(host)
    ) {
      return [".xg-right-controls", ".xgplayer-controls"];
    }
    if (/(^|\.)youtube\.com$/.test(host)) {
      return [".ytp-right-controls"];
    }
    return [];
  }

  function resolveAnchorMount(hostname, doc) {
    const selectors = platformAnchorSelector(hostname);
    for (const selector of selectors) {
      const found = doc?.querySelector?.(selector);
      if (found) {
        return found;
      }
    }
    return null;
  }

  function mapJobStageToStatusKey(job) {
    if (!job) {
      return "idle";
    }
    switch (String(job.stage || job.status || "")) {
      case "queued":
        return "probing";
      case "extracting":
        return "extracting";
      case "asr":
      case "asr_inflight":
      case "translation":
      case "retrying":
      case "retry_translation":
        return "translating";
      case "completed":
      case "completed_with_warnings":
        return "ready";
      case "failed":
      case "interrupted":
      case "cancelled":
        return "error";
      default:
        return String(job?.error || "") ? "error" : "translating";
    }
  }

  function isEditableTarget(target) {
    const name = String(target?.tagName || "").toLowerCase();
    if (name === "input" || name === "textarea") {
      return true;
    }
    return Boolean(target?.isContentEditable);
  }

  function handleKeyDown(event) {
    if (event.isComposing || !event.altKey || event.code !== "KeyT" || isEditableTarget(event.target)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    togglePanel();
  }

  async function handleStorageChange(changes, areaName) {
    if (areaName !== "sync") {
      return;
    }
    const keys = Object.values(SYNC_KEYS);
    if (keys.some(key => changes[key])) {
      loadSettings();
      return;
    }
    if (changes[UI_LOCALE_STORAGE_KEY]) {
      locale = normalizeLocale(changes[UI_LOCALE_STORAGE_KEY].newValue);
      render();
    }
  }

  function normalizeLocale(value) {
    return value === "en" ? "en" : DEFAULT_LOCALE;
  }

  // PiP Stage failure notices arrive from the pip-stage content script via the SW relay.
  function handleRuntimeMessage(message) {
    if (message?.type === MESSAGE.PIP_STAGE_NOTICE && message.notice?.vi) {
      const text = locale === "en" ? (message.notice.en || message.notice.vi) : message.notice.vi;
      showPipNotice(text);
    }
    return false;
  }

  async function loadLocale() {
    try {
      const data = await chrome.storage.local.get(UI_LOCALE_STORAGE_KEY);
      locale = normalizeLocale(data[UI_LOCALE_STORAGE_KEY]);
    } catch {
      locale = DEFAULT_LOCALE;
    }
    render();
  }

  async function loadSettings() {
    try {
      const data = await chrome.storage.sync.get({
        [SYNC_KEYS.overlayEnabled]: true,
        [SYNC_KEYS.fontSize]: 28,
        [SYNC_KEYS.bgOpacity]: 78,
        [SYNC_KEYS.preset]: "box_outline",
        [SYNC_KEYS.displayMode]: "translated",
        [SYNC_KEYS.lockCenter]: true,
        [SYNC_KEYS.dim]: 0
      });
      settings = {
        subtitleOverlayEnabled: data[SYNC_KEYS.overlayEnabled] !== false,
        subtitleFontSize: clamp(Number(data[SYNC_KEYS.fontSize]), 18, 48),
        subtitleBackgroundOpacity: clamp(Number(data[SYNC_KEYS.bgOpacity]), 0, 95),
        subtitlePreset: PRESET_NAMES.includes(data[SYNC_KEYS.preset]) ? data[SYNC_KEYS.preset] : "box_outline",
        subtitleDisplayMode: ["translated", "bilingual"].includes(data[SYNC_KEYS.displayMode])
          ? data[SYNC_KEYS.displayMode]
          : "translated",
        subtitleLockCenter: data[SYNC_KEYS.lockCenter] !== false,
        cinemaDimPercent: clamp(Math.round(Number(data[SYNC_KEYS.dim]) || 0), 0, 60)
      };
    } catch {
      // Stale context after extension reload; keep the current in-memory values.
    }
    render();
  }

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) {
      return min;
    }
    return Math.min(max, Math.max(min, value));
  }

  function saveSetting(key, value) {
    try {
      chrome.storage.sync.set({ [key]: value }).catch(() => {});
    } catch {
      // Stale context after extension reload.
    }
  }

  function findPrimaryVideo() {
    const media = [...document.querySelectorAll("video")].filter(element =>
      element.isConnected && typeof element.currentTime === "number");
    let best = null;
    let bestScore = -1;
    for (const element of media) {
      const rect = element.getBoundingClientRect?.() || {};
      const width = Number(rect.width || element.clientWidth || 0);
      const height = Number(rect.height || element.clientHeight || 0);
      const visible = width > 4 && height > 4 &&
        Number(rect.bottom || 0) > 0 && Number(rect.right || 0) > 0 &&
        Number(rect.top || 0) < window.innerHeight && Number(rect.left || 0) < window.innerWidth;
      const playing = element.paused === false && element.ended !== true;
      const score = (visible ? 100_000_000 : 0) + (playing ? 500_000 : 0) +
        Math.max(0, width) * Math.max(0, height);
      if (score > bestScore) {
        bestScore = score;
        best = element;
      }
    }
    return best;
  }

  function cornerAnchorTarget() {
    const video = findPrimaryVideo();
    if (!video) {
      return null;
    }
    return { video, frame: video.parentElement || document.body };
  }

  function ensureMount() {
    if (document.querySelector(`[${ANCHOR_ATTRIBUTE}]`)) {
      return;
    }
    const hostRoot = resolveAnchorMount(location.hostname, document) || null;
    if (!hostRoot) {
      const fallback = cornerAnchorTarget();
      if (!fallback) {
        return; // No video and no control bar yet; the poll retries.
      }
    }
    mountRoot = hostRoot;
    mountPlayerControls();
    observeMountRoot(hostRoot);
  }

  function observeMountRoot(root) {
    if (!root) {
      return;
    }
    if (mountObserver && mountObserver.__root === root) {
      return;
    }
    mountObserver?.disconnect();
    mountObserver = new MutationObserver(() => ensureMount());
    mountObserver.__root = root;
    mountObserver.observe(root, { childList: true, subtree: true });
  }

  function mountPlayerControls() {
    host = document.createElement("div");
    host.setAttribute(ANCHOR_ATTRIBUTE, "true");
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        .fuguang-anchor {
          align-items: center;
          background: rgba(18, 18, 20, 0.82);
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 999px;
          box-sizing: border-box;
          color: #ffffff;
          cursor: pointer;
          display: inline-flex;
          font: 500 12px/1 system-ui, sans-serif;
          gap: 6px;
          height: 26px;
          padding: 0 10px;
          user-select: none;
        }
        .fuguang-anchor:hover {
          background: rgba(30, 30, 34, 0.94);
        }
        .fuguang-anchor.is-corner {
          position: absolute;
          right: 12px;
          top: 12px;
          z-index: 2147483646;
        }
        .fuguang-anchor .status-dot {
          border-radius: 999px;
          height: 8px;
          width: 8px;
        }
        .fuguang-anchor .status-dot[data-status="idle"] { background: rgba(255, 255, 255, 0.4); }
        .fuguang-anchor .status-dot[data-status="probing"],
        .fuguang-anchor .status-dot[data-status="extracting"],
        .fuguang-anchor .status-dot[data-status="translating"] { background: #f5a623; }
        .fuguang-anchor .status-dot[data-status="ready"] { background: #4cd964; }
        .fuguang-anchor .status-dot[data-status="error"] { background: #ff3b30; }
        .fuguang-panel {
          background: rgba(22, 22, 24, 0.96);
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 10px;
          box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5);
          box-sizing: border-box;
          color: #f2f2f2;
          display: none;
          font: 13px/1.4 system-ui, sans-serif;
          padding: 12px 14px;
          position: fixed;
          right: 16px;
          top: 16px;
          width: 280px;
          z-index: 2147483647;
        }
        .fuguang-panel.is-open {
          display: block;
        }
        .fuguang-panel label {
          display: block;
          margin: 8px 0 2px;
        }
        .fuguang-panel input[type="number"],
        .fuguang-panel input[type="range"],
        .fuguang-panel select {
          width: 100%;
        }
        .fuguang-panel .row {
          align-items: center;
          display: flex;
          gap: 8px;
          margin: 6px 0;
        }
        .fuguang-panel button {
          cursor: pointer;
        }
        .fuguang-panel .notice {
          color: #ffd60a;
          display: none;
          margin-top: 6px;
        }
        .fuguang-panel .notice.is-visible {
          display: block;
        }
      </style>
      <button class="fuguang-anchor" type="button">
        <span class="status-dot" data-status="idle"></span>
        <span class="label">Vietsub</span>
      </button>
      <div class="fuguang-panel" data-fuguang-panel>
        <div class="row">
          <button class="fuguang-toggle" type="button">Vietsub: on</button>
          <span class="status-line"></span>
        </div>
        <label data-fuguang-preset-label>Kiểu phụ đề</label>
        <select class="fuguang-preset" data-fuguang-preset></select>
        <label data-fuguang-font-label>Cỡ chữ</label>
        <input class="fuguang-font" data-fuguang-font type="number" min="18" max="48" step="1" />
        <label data-fuguang-opacity-label>Độ mờ nền (%)</label>
        <input class="fuguang-opacity" data-fuguang-opacity type="number" min="0" max="95" step="1" />
        <div class="row">
          <button class="fuguang-mode" type="button">Song ngữ</button>
        </div>
        <div class="row">
          <label><input class="fuguang-lock" data-fuguang-lock type="checkbox" /> Khóa giữa</label>
          <button class="fuguang-reset" type="button">Về vị trí mặc định</button>
        </div>
        <label data-fuguang-dim-label>Làm mờ video (%)</label>
        <input class="fuguang-dim" data-fuguang-dim type="range" min="0" max="60" step="1" />
        <div class="row">
          <button class="fuguang-pip" type="button">PiP Stage</button>
          <button class="fuguang-hub" type="button">Mở Hub quản lý</button>
        </div>
        <div class="notice" data-fuguang-notice></div>
      </div>
    `;
    anchor = shadow.querySelector(".fuguang-anchor");
    panel = shadow.querySelector(".fuguang-panel");
    bindAnchorEvents();
    bindPanelEvents();
    render();

    const fallback = !mountRoot;
    if (fallback) {
      const target = cornerAnchorTarget();
      if (target?.frame) {
        // Positioning context: only frame elements that already accept absolute children.
        target.frame.style.position = target.frame.style.position || "relative";
        target.frame.appendChild(host);
        anchor.classList.add("is-corner");
        return;
      }
      document.documentElement.appendChild(host);
      anchor.classList.add("is-corner");
      return;
    }
    mountRoot.appendChild(host);
  }

  function bindAnchorEvents() {
    anchor.addEventListener("click", event => {
      if (event.button === 2) {
        return;
      }
      toggleVietsub();
    });
    anchor.addEventListener("contextmenu", event => {
      event.preventDefault();
      event.stopPropagation();
      togglePanel();
    });
  }

  function bindPanelEvents() {
    const shadow = panel.getRootNode();
    shadow.querySelector(".fuguang-toggle").addEventListener("click", toggleVietsub);
    shadow.querySelector(".fuguang-preset").addEventListener("change", event =>
      saveSetting(SYNC_KEYS.preset, event.target.value));
    shadow.querySelector(".fuguang-font").addEventListener("change", event =>
      saveSetting(SYNC_KEYS.fontSize, clamp(Number(event.target.value), 18, 48)));
    shadow.querySelector(".fuguang-opacity").addEventListener("change", event =>
      saveSetting(SYNC_KEYS.bgOpacity, clamp(Number(event.target.value), 0, 95)));
    shadow.querySelector(".fuguang-mode").addEventListener("click", () =>
      saveSetting(SYNC_KEYS.displayMode,
        settings.subtitleDisplayMode === "bilingual" ? "translated" : "bilingual"));
    shadow.querySelector(".fuguang-lock").addEventListener("change", event =>
      saveSetting(SYNC_KEYS.lockCenter, event.target.checked));
    shadow.querySelector(".fuguang-reset").addEventListener("click", () => {
      try {
        chrome.storage.sync.remove("captionPosition").catch(() => {});
      } catch {
        // Stale context after extension reload.
      }
    });
    shadow.querySelector(".fuguang-dim").addEventListener("input", event =>
      saveSetting(SYNC_KEYS.dim, clamp(Math.round(Number(event.target.value) || 0), 0, 60)));
    shadow.querySelector(".fuguang-pip").addEventListener("click", async () => {
      try {
        await chrome.runtime.sendMessage({ type: MESSAGE.OPEN_PIP_STAGE });
      } catch {
        showPipNotice(t("pipFailed"));
      }
    });
    shadow.querySelector(".fuguang-hub").addEventListener("click", async () => {
      try {
        await chrome.runtime.sendMessage({ type: MESSAGE.OPEN_MANAGEMENT_HUB });
      } catch {
        // Opening the panel requires a user gesture; a failed call stays silent.
      }
    });
  }

  function showPipNotice(text) {
    const notice = panel?.querySelector("[data-fuguang-notice]");
    if (!notice) {
      return;
    }
    notice.textContent = text || t("pipNotice");
    notice.classList.add("is-visible");
    window.clearTimeout(pipNoticeTimer);
    pipNoticeTimer = window.setTimeout(() => notice.classList.remove("is-visible"), 4000);
  }

  async function toggleVietsub() {
    await refreshPlayerState();
    const jobStatusKey = mapJobStageToStatusKey(lastPlayerState.job);
    if (jobStatusKey === "error") {
      // The labels advertise "click to retry": a failed job restarts on click.
      await startPreloadForThisTab();
      return;
    }
    if (lastPlayerState.overlayEnabled) {
      saveSetting(SYNC_KEYS.overlayEnabled, false);
      return;
    }
    if (lastPlayerState.job) {
      saveSetting(SYNC_KEYS.overlayEnabled, true);
      return;
    }
    // No active job: ask the SW to start one for this tab; it also flips the overlay on.
    saveSetting(SYNC_KEYS.overlayEnabled, true);
    await startPreloadForThisTab();
  }

  async function startPreloadForThisTab() {
    // The SW resolves the sender tab itself; content scripts cannot call chrome.tabs.
    try {
      await chrome.runtime.sendMessage({ type: MESSAGE.START_PRELOAD_AUTO });
    } catch {
      // The SW may be starting up; the next status poll reflects the retry.
    }
  }

  async function pollPlayerState() {
    if (document.visibilityState === "hidden" || !host?.isConnected) {
      return;
    }
    await refreshPlayerState();
  }

  async function refreshPlayerState() {
    // No tabId: the SW resolves it from sender.tab (chrome.tabs is unavailable here).
    try {
      const response = await chrome.runtime.sendMessage({ type: MESSAGE.QUERY_PLAYER_STATE });
      if (response && typeof response === "object") {
        lastPlayerState = {
          overlayEnabled: response.overlayEnabled !== false,
          job: response.job && typeof response.job === "object" ? response.job : null
        };
      }
    } catch {
      // The SW may be restarting; keep the previous snapshot.
    }
    render();
  }

  function handleFullscreenChange() {
    if (!host) {
      return;
    }
    const fullscreenElement = document.fullscreenElement;
    if (fullscreenElement && !isMediaElement(fullscreenElement) && host.parentElement !== fullscreenElement) {
      preFullscreenParent = host.parentElement;
      fullscreenElement.appendChild(host);
    } else if (!fullscreenElement && host.parentElement !== document.documentElement) {
      // Fall back to the document root only when the original parent is gone.
      const restored = preFullscreenParent?.isConnected ? preFullscreenParent : document.documentElement;
      restored.appendChild(host);
    }
    if (!fullscreenElement) {
      preFullscreenParent = null;
    }
  }

  function isMediaElement(element) {
    const tagName = String(element?.tagName || "").toLowerCase();
    return tagName === "video" || tagName === "audio";
  }

  function togglePanel() {
    panelOpen = !panelOpen;
    render();
  }

  function render() {
    if (!host?.isConnected) {
      return;
    }
    const shadow = host.shadowRoot;
    if (!shadow) {
      return;
    }
    const anchorButton = shadow.querySelector(".fuguang-anchor");
    const statusKey = lastPlayerState.job ? mapJobStageToStatusKey(lastPlayerState.job) : "idle";
    const dot = anchorButton?.querySelector(".status-dot");
    if (dot) {
      dot.dataset.status = lastPlayerState.job ? statusKey : "idle";
    }
    const label = anchorButton?.querySelector(".label");
    if (label) {
      label.textContent = t("vietsub");
    }
    anchorButton?.setAttribute("title", `${t("vietsub")} — ${t(`status${statusKey.charAt(0).toUpperCase()}${statusKey.slice(1)}`)}`);

    if (!panel) {
      return;
    }
    panel.classList.toggle("is-open", panelOpen);
    const toggleButton = shadow.querySelector(".fuguang-toggle");
    if (toggleButton) {
      toggleButton.textContent = `${t("vietsub")}: ${settings.subtitleOverlayEnabled ? "on" : "off"}`;
    }
    const statusLine = shadow.querySelector(".status-line");
    if (statusLine) {
      statusLine.textContent = lastPlayerState.job ? t(`status${statusKey.charAt(0).toUpperCase()}${statusKey.slice(1)}`) : t("statusIdle");
    }
    const presetLabel = shadow.querySelector("[data-fuguang-preset-label]");
    if (presetLabel) {
      presetLabel.textContent = t("presetLabel");
    }
    const presetSelect = shadow.querySelector(".fuguang-preset");
    if (presetSelect && document.activeElement !== presetSelect) {
      if (!presetSelect.options.length) {
        for (const name of PRESET_NAMES) {
          const option = document.createElement("option");
          option.value = name;
          option.textContent = PRESET_LABELS[name] || name;
          presetSelect.appendChild(option);
        }
      }
      presetSelect.value = settings.subtitlePreset;
    }
    const fontLabel = shadow.querySelector("[data-fuguang-font-label]");
    if (fontLabel) {
      fontLabel.textContent = t("fontSizeLabel");
    }
    const fontInput = shadow.querySelector(".fuguang-font");
    if (fontInput && document.activeElement !== fontInput) {
      fontInput.value = String(settings.subtitleFontSize);
    }
    const opacityLabel = shadow.querySelector("[data-fuguang-opacity-label]");
    if (opacityLabel) {
      opacityLabel.textContent = t("opacityLabel");
    }
    const opacityInput = shadow.querySelector(".fuguang-opacity");
    if (opacityInput && document.activeElement !== opacityInput) {
      opacityInput.value = String(settings.subtitleBackgroundOpacity);
    }
    const modeButton = shadow.querySelector(".fuguang-mode");
    if (modeButton) {
      modeButton.textContent = settings.subtitleDisplayMode === "bilingual" ? t("modeBilingual") : t("modeTranslated");
    }
    const lockInput = shadow.querySelector(".fuguang-lock");
    if (lockInput && document.activeElement !== lockInput) {
      lockInput.checked = settings.subtitleLockCenter;
      const lockLabel = lockInput.parentElement;
      if (lockLabel) {
        lockLabel.childNodes.forEach(node => {
          if (node.nodeType === 3 && node.textContent.trim()) {
            node.textContent = ` ${t("lockCenter")}`;
          }
        });
      }
    }
    const resetButton = shadow.querySelector(".fuguang-reset");
    if (resetButton) {
      resetButton.textContent = t("resetPosition");
    }
    const dimLabel = shadow.querySelector("[data-fuguang-dim-label]");
    if (dimLabel) {
      dimLabel.textContent = t("dimLabel");
    }
    const dimInput = shadow.querySelector(".fuguang-dim");
    if (dimInput && document.activeElement !== dimInput) {
      dimInput.value = String(settings.cinemaDimPercent);
    }
    const pipButton = shadow.querySelector(".fuguang-pip");
    if (pipButton) {
      pipButton.textContent = t("pipButton");
    }
    const hubButton = shadow.querySelector(".fuguang-hub");
    if (hubButton) {
      hubButton.textContent = t("hubButton");
    }
  }

  function cleanup() {
    window.clearInterval(statusTimer);
    window.clearInterval(mountTimer);
    window.clearTimeout(pipNoticeTimer);
    statusTimer = 0;
    mountTimer = 0;
    mountObserver?.disconnect();
    mountObserver = null;
    for (const [type, listener, capture] of cleanupTrackedListeners) {
      document.removeEventListener(type, listener, capture);
    }
    cleanupTrackedListeners.length = 0;
    try {
      chrome.storage.onChanged.removeListener(handleStorageChange);
      chrome.runtime.onMessage.removeListener(handleRuntimeMessage);
    } catch {
      // A stale context after extension reload may already be invalidated.
    }
    host?.remove();
    host = null;
    preFullscreenParent = null;
    anchor = null;
    panel = null;
    mountRoot = null;
    if (window.__fuguangPlayerControlsCleanup === cleanup) {
      delete window.__fuguangPlayerControlsCleanup;
    }
  }
})();
