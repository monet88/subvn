// PiP Stage: pops the active video into a floating window with synced Vietsub cues.
// Primary mode: Document Picture-in-Picture with stream mirroring (captureStream); the host
// player DOM is never detached or reparented. Fallback: canvas-composited video
// Picture-in-Picture. Cross-origin (tainted) media blocks both paths and surfaces a notice.
(() => {
  "use strict";

  if (typeof window.__fuguangPipStageCleanup === "function") {
    try {
      window.__fuguangPipStageCleanup();
    } catch {
      // A stale context after an extension reload may already be invalidated.
    }
  }

  const MESSAGE = {
    OPEN_PIP: "FUGUANG_OPEN_PIP_STAGE",
    PIP_STAGE_NOTICE: "FUGUANG_PIP_STAGE_NOTICE",
    QUERY_PLAYER_STATE: "FUGUANG_QUERY_PLAYER_STATE",
    GET_PRELOAD_TRANSCRIPT: "FUGUANG_GET_PRELOAD_TRANSCRIPT",
    GET_PRELOAD_VTT: "FUGUANG_GET_PRELOAD_VTT"
  };

  const UI_TEXT = {
    vi: { playPause: "Phát / Tạm dừng", mute: "Bật / Tắt tiếng", close: "Đóng PiP Stage", noSubtitles: "Chưa có phụ đề" },
    en: { playPause: "Play / Pause", mute: "Mute / Unmute", close: "Close PiP Stage", noSubtitles: "No subtitles" }
  };

  const NOTICES = {
    noVideo: { vi: "Không tìm thấy video nào để mở PiP Stage.", en: "No video found to open the PiP Stage." },
    cors: {
      vi: "Không thể mở PiP: video này chặn truy cập nội dung (cross-origin).",
      en: "Cannot open PiP: this video blocks content access (cross-origin)."
    },
    openFailed: { vi: "Không thể mở PiP Stage.", en: "Could not open the PiP Stage." }
  };

  // Feedback-loop guards live here; the stage object owns all per-open state.
  let stage = null;
  let opening = false;

  // ---- Pure helpers (exposed for the Node test suite) -----------------------

  // PiP mode from availability facts: Document PiP only when its window API and a live
  // captureStream both exist; canvas PiP whenever canvas drawing is not blocked by taint
  // — including when captureStream itself failed for a non-taint reason.
  function choosePipMode({ hasDocumentPiP, captureStreamOk, canvasDrawOk }) {
    if (hasDocumentPiP && captureStreamOk) {
      return "document";
    }
    if (captureStreamOk || canvasDrawOk) {
      return "canvas";
    }
    return "unavailable";
  }

  // duplicated: must stay in MAIN world (module imports unavailable); keep in sync with subtitle-overlay.js
  function parseTimestamp(value) {
    const parts = String(value || "").replace(",", ".").split(":");
    if (parts.length < 2 || parts.length > 3) {
      return Number.NaN;
    }
    const seconds = Number(parts.pop());
    const minutes = Number(parts.pop());
    const hours = parts.length ? Number(parts.pop()) : 0;
    return hours * 3600 + minutes * 60 + seconds;
  }

  // duplicated: must stay in MAIN world (module imports unavailable); keep in sync with subtitle-overlay.js
  function parseVttCues(vtt) {
    const lines = String(vtt || "").replace(/\r/g, "").split("\n");
    const cues = [];
    for (let index = 0; index < lines.length; index += 1) {
      let line = lines[index].trim();
      if (!line || line === "WEBVTT" || line.startsWith("NOTE") || line.startsWith("STYLE") || line.startsWith("REGION")) {
        continue;
      }
      if (!line.includes("-->") && lines[index + 1]?.includes("-->")) {
        index += 1;
        line = lines[index].trim();
      }
      if (!line.includes("-->")) {
        continue;
      }
      const [startText, endText] = line.split("-->").map(value => value.trim().split(/\s+/)[0]);
      const start = parseTimestamp(startText);
      const end = parseTimestamp(endText);
      const textLines = [];
      while (lines[index + 1] && lines[index + 1].trim()) {
        index += 1;
        textLines.push(lines[index].trim());
      }
      const text = textLines.join("\n").replace(/<[^>]+>/g, "").trim();
      if (Number.isFinite(start) && Number.isFinite(end) && end > start && text) {
        cues.push({ start, end, text });
      }
    }
    return cues;
  }

  function activeCueAt(cues, time) {
    const current = Number(time);
    if (!Number.isFinite(current) || !Array.isArray(cues)) {
      return null;
    }
    for (const cue of cues) {
      if (cue.start <= current && current < cue.end) {
        return cue;
      }
    }
    return null;
  }

  function segmentIdentityKey(segment, fallbackIndex) {
    const chunkIndex = Number(segment?.chunkIndex);
    const segmentIndex = Number(segment?.segmentIndex);
    if (Number.isFinite(chunkIndex) && Number.isFinite(segmentIndex)) {
      return `${chunkIndex}:${segmentIndex}`;
    }
    return Number.isInteger(fallbackIndex) ? `fallback:${fallbackIndex}` : "";
  }

  function firstFiniteNumber(left, right) {
    const value = Number(left);
    if (Number.isFinite(value)) {
      return value;
    }
    const fallback = Number(right);
    return Number.isFinite(fallback) ? fallback : Number.NaN;
  }

  function cleanCueText(value) {
    return String(value || "").replace(/<[^>]+>/g, "").trim();
  }

  function cueTextForMode(sourceSegment, translatedSegment, mode) {
    const sourceText = cleanCueText(sourceSegment?.text);
    const translatedText = cleanCueText(translatedSegment?.text);
    if (mode === "source") {
      return sourceText;
    }
    if (mode === "bilingual") {
      // The SW's bilingual VTT also puts the source line above the translated line.
      if (sourceText && translatedText && sourceText !== translatedText) {
        return `${sourceText}\n${translatedText}`;
      }
      return translatedText || sourceText;
    }
    return translatedText || sourceText;
  }

  function cuesFromTranscript(transcript, mode) {
    const source = Array.isArray(transcript?.source) ? transcript.source : [];
    const translated = Array.isArray(transcript?.translated) ? transcript.translated : [];
    const translatedByKey = new Map();
    translated.forEach((segment, index) => {
      const key = segmentIdentityKey(segment, index);
      if (key) {
        translatedByKey.set(key, segment);
      }
    });
    const usedKeys = new Set();
    const pairs = source.map((segment, index) => {
      const key = segmentIdentityKey(segment, index);
      const translatedSegment = key ? translatedByKey.get(key) : translated[index];
      if (key && translatedSegment) {
        usedKeys.add(key);
      }
      return { sourceSegment: segment, translatedSegment: translatedSegment || null };
    });
    translated.forEach((segment, index) => {
      const key = segmentIdentityKey(segment, index);
      if (key && usedKeys.has(key)) {
        return;
      }
      if (!key && index < source.length) {
        return;
      }
      pairs.push({ sourceSegment: null, translatedSegment: segment });
    });
    const cues = [];
    for (const { sourceSegment, translatedSegment } of pairs) {
      const start = firstFiniteNumber(translatedSegment?.start, sourceSegment?.start);
      const end = firstFiniteNumber(translatedSegment?.end, sourceSegment?.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        continue;
      }
      const text = cueTextForMode(sourceSegment, translatedSegment, mode);
      if (text) {
        cues.push({ start, end, text });
      }
    }
    return cues.sort((left, right) => left.start - right.start || left.end - right.end);
  }

  const testHook = globalThis.__FUGUANG_PIP_STAGE_TEST__;
  if (testHook && typeof testHook === "object") {
    testHook.choosePipMode = choosePipMode;
    testHook.parseVttCues = parseVttCues;
    testHook.activeCueAt = activeCueAt;
    testHook.cuesFromTranscript = cuesFromTranscript;
  }

  // ---- Shared plumbing ------------------------------------------------------

  window.__fuguangPipStageCleanup = cleanup;

  const domReady = typeof document !== "undefined" && typeof document.createElement === "function";
  const chromeReady = typeof chrome !== "undefined" && typeof chrome?.runtime?.sendMessage === "function";
  if (!domReady || !chromeReady) {
    return; // Non-DOM/test context: only the pure helpers above are exercised.
  }
  if (!globalThis.FuguangSubtitlePresets?.resolveSubtitlePresetStyle) {
    // The SW injects subtitle-preset-resolver.js right before this script; its absence
    // means the injection order broke, so the styled cues cannot be rendered.
    sendPipNotice("openFailed");
    return;
  }

  const { normalizeSubtitlePreset, resolveSubtitlePresetStyle } = globalThis.FuguangSubtitlePresets;
  // Injected on demand: the SW runs this script, then sends the open trigger — that
  // message is the only trigger (a top-level open here would race it into a double open).
  chrome.runtime.onMessage.addListener(handleOpenMessage);

  // ---- Open flow ------------------------------------------------------------

  function handleOpenMessage(message, _sender, sendResponse) {
    if (message?.type !== MESSAGE.OPEN_PIP) {
      return false;
    }
    if (stage || opening) {
      sendResponse({ ok: true, alreadyOpen: true });
      return false;
    }
    opening = true;
    openStage().finally(() => { opening = false; });
    sendResponse({ ok: true });
    return false;
  }

  async function openStage() {
    try {
      const video = findPrimaryVideo();
      if (!video) {
        sendPipNotice("noVideo");
        return;
      }
      // Tainted cross-origin media throws SecurityError here and also defeats the
      // canvas fallback (a tainted canvas cannot captureStream), so that is the only
      // captureStream failure treated as unavailable; anything else still allows the
      // canvas-composited PiP path below (ticket 06: fallback when capture fails).
      let stream = null;
      let captureTainted = false;
      try {
        stream = video.captureStream();
      } catch (error) {
        stream = null;
        captureTainted = error?.name === "SecurityError";
      }
      const captureStreamOk = Boolean(stream && stream.getVideoTracks().length > 0);
      const locale = await readUiLocale();
      const hasDocumentPiP = typeof window.documentPictureInPicture?.requestWindow === "function";
      const mode = choosePipMode({
        hasDocumentPiP,
        captureStreamOk,
        canvasDrawOk: !captureTainted
      });
      if (mode === "unavailable") {
        sendPipNotice("cors");
        return;
      }
      if (mode === "document") {
        try {
          await openDocumentStage(video, stream, locale);
          return;
        } catch (error) {
          cleanup();
          if (!isNotAllowedError(error)) {
            sendPipNotice("openFailed");
            return;
          }
          // No transient activation: fall through to the canvas PiP attempt.
        }
      }
      try {
        await openCanvasStage(video, locale);
      } catch (error) {
        cleanup();
        sendPipNotice(error?.name === "SecurityError" ? "cors" : "openFailed");
      }
    } catch {
      sendPipNotice("openFailed");
      cleanup();
    }
  }

  async function readUiLocale() {
    try {
      return (await chrome.storage.local.get("fuguangUiLocale")).fuguangUiLocale === "en" ? "en" : "vi";
    } catch {
      return "vi";
    }
  }

  function createStage(video, stream, locale) {
    stage = {
      mode: "translated",
      locale,
      video,
      stream,
      cues: [],
      listeners: [],
      cueTimer: 0,
      raf: 0,
      rvfc: 0,
      seeking: false,
      noteShown: false,
      loadingCues: false,
      lastPipPaused: false,
      canvas: null,
      canvasStream: null,
      pipVideo: null,
      pipWindow: null,
      mirror: null,
      subtitleBox: null,
      subtitleText: null,
      settings: null
    };
    return stage;
  }

  async function openDocumentStage(video, stream, locale) {
    const s = createStage(video, stream, locale);
    // requestWindow needs transient activation; the click that triggered the SW
    // injection is normally still fresh. NotAllowedError falls back to canvas PiP.
    const pipWindow = await window.documentPictureInPicture.requestWindow({ width: 480, height: 270 });
    s.pipWindow = pipWindow;
    buildPipDocument(pipWindow, s);
    wireTransport(pipWindow, s);
    trackListener(s, pipWindow, "pagehide", cleanup);
    trackListener(s, window, "pagehide", cleanup);
    await startCueSync(s);
    refreshTransportUi(s);
  }

  // ---- Document PiP window --------------------------------------------------

  function buildPipDocument(pipWindow, s) {
    const doc = pipWindow.document;
    doc.title = "Liusheng Vietsub — PiP Stage";
    const style = doc.createElement("style");
    style.textContent = `
      html, body { background: #000; height: 100%; margin: 0; }
      .fuguang-pip-stage { background: #000; height: 100%; inset: 0; position: fixed; }
      .fuguang-pip-mirror { display: block; height: 100%; object-fit: contain; width: 100%; }
      .fuguang-pip-subtitle {
        align-items: center;
        bottom: 10%;
        display: flex;
        justify-content: center;
        left: 50%;
        max-width: 72%;
        position: absolute;
        text-align: center;
        transform: translateX(-50%);
      }
      .fuguang-pip-subtitle[data-empty="true"] { display: none; }
      .fuguang-pip-subtitle-text {
        border-radius: 5px;
        display: block;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        font-weight: 400;
        line-height: 1.38;
        overflow-wrap: break-word;
        padding: 6px 14px 8px;
        white-space: pre-wrap;
        word-break: normal;
      }
      .fuguang-pip-controls {
        align-items: center;
        background: rgba(0, 0, 0, 0.55);
        bottom: 0;
        box-sizing: border-box;
        display: flex;
        gap: 8px;
        left: 0;
        padding: 8px 12px;
        position: absolute;
        right: 0;
      }
      .fuguang-pip-controls button {
        background: transparent;
        border: 0;
        color: #fff;
        cursor: pointer;
        font-size: 15px;
        padding: 2px 6px;
      }
      .fuguang-pip-seek { flex: 1 1 auto; }
      .fuguang-pip-volume { width: 70px; }
      .fuguang-pip-time { color: rgba(255, 255, 255, 0.8); font: 11px/1 system-ui, sans-serif; }
    `;
    doc.head.append(style);
    doc.body.innerHTML = `
      <div class="fuguang-pip-stage">
        <video class="fuguang-pip-mirror" muted autoplay playsinline></video>
        <div class="fuguang-pip-subtitle" data-empty="true">
          <span class="fuguang-pip-subtitle-text"></span>
        </div>
        <div class="fuguang-pip-controls">
          <button class="fuguang-pip-play" type="button"></button>
          <input class="fuguang-pip-seek" type="range" min="0" max="1000" step="1" value="0" />
          <span class="fuguang-pip-time"></span>
          <button class="fuguang-pip-mute" type="button"></button>
          <input class="fuguang-pip-volume" type="range" min="0" max="100" step="1" value="100" />
          <button class="fuguang-pip-close" type="button"></button>
        </div>
      </div>
    `;
    const ui = UI_TEXT[s.locale] || UI_TEXT.vi;
    doc.querySelector(".fuguang-pip-play").title = ui.playPause;
    doc.querySelector(".fuguang-pip-mute").title = ui.mute;
    doc.querySelector(".fuguang-pip-close").title = ui.close;
    doc.querySelector(".fuguang-pip-close").textContent = "✕";
    s.mirror = doc.querySelector(".fuguang-pip-mirror");
    s.subtitleBox = doc.querySelector(".fuguang-pip-subtitle");
    s.subtitleText = doc.querySelector(".fuguang-pip-subtitle-text");
    s.mirror.srcObject = s.stream;
    s.mirror.play?.().catch(() => {});
  }

  function wireTransport(pipWindow, s) {
    const doc = pipWindow.document;
    const video = s.video;
    const playButton = doc.querySelector(".fuguang-pip-play");
    const seekInput = doc.querySelector(".fuguang-pip-seek");
    const timeLabel = doc.querySelector(".fuguang-pip-time");
    const muteButton = doc.querySelector(".fuguang-pip-mute");
    const volumeInput = doc.querySelector(".fuguang-pip-volume");
    const closeButton = doc.querySelector(".fuguang-pip-close");

    trackListener(s, playButton, "click", () => {
      if (video.paused) {
        video.play?.().catch(() => {});
      } else {
        video.pause();
      }
    });
    trackListener(s, seekInput, "input", () => {
      const duration = Number(video.duration);
      if (Number.isFinite(duration) && duration > 0) {
        video.currentTime = (Number(seekInput.value) / 1000) * duration;
      }
    });
    trackListener(s, seekInput, "pointerdown", () => { s.seeking = true; });
    trackListener(s, seekInput, "change", () => { s.seeking = false; });
    trackListener(s, muteButton, "click", () => { video.muted = !video.muted; });
    trackListener(s, volumeInput, "input", () => {
      video.muted = false;
      video.volume = Math.min(1, Math.max(0, Number(volumeInput.value) / 100));
    });
    trackListener(s, closeButton, "click", cleanup);

    trackListener(s, video, "play", () => refreshTransportUi(s));
    trackListener(s, video, "pause", () => refreshTransportUi(s));
    trackListener(s, video, "timeupdate", () => {
      if (!s.seeking) {
        const duration = Number(video.duration);
        seekInput.value = Number.isFinite(duration) && duration > 0
          ? String(Math.round((video.currentTime / duration) * 1000))
          : "0";
      }
      timeLabel.textContent = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
    });
    trackListener(s, video, "durationchange", () => refreshTransportUi(s));
    trackListener(s, video, "volumechange", () => {
      const silent = video.muted || video.volume === 0;
      muteButton.textContent = silent ? "🔇" : "🔊";
      if (doc.activeElement !== volumeInput) {
        volumeInput.value = String(Math.round((silent ? 0 : video.volume) * 100));
      }
    });
  }

  function refreshTransportUi(s) {
    const doc = s.pipWindow?.document;
    if (!doc) {
      return;
    }
    const video = s.video;
    doc.querySelector(".fuguang-pip-play").textContent = video.paused ? "▶" : "⏸";
    const silent = video.muted || video.volume === 0;
    doc.querySelector(".fuguang-pip-mute").textContent = silent ? "🔇" : "🔊";
    const volumeInput = doc.querySelector(".fuguang-pip-volume");
    if (doc.activeElement !== volumeInput) {
      volumeInput.value = String(Math.round((silent ? 0 : video.volume) * 100));
    }
    const duration = Number(video.duration);
    const seekInput = doc.querySelector(".fuguang-pip-seek");
    if (!s.seeking) {
      seekInput.value = Number.isFinite(duration) && duration > 0
        ? String(Math.round((video.currentTime / duration) * 1000))
        : "0";
    }
    doc.querySelector(".fuguang-pip-time").textContent =
      `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
  }

  // ---- Cue + settings sync --------------------------------------------------

  async function startCueSync(s) {
    const settings = await readSettings();
    s.mode = settings.displayMode;
    applySubtitleStyle(s, settings);
    try {
      chrome.storage.onChanged.addListener(onStorageChange);
    } catch {
      // A stale context after extension reload; the next open re-subscribes.
    }
    await loadCues(s);
    // Timer lives in the PiP window: opener tabs are throttled when backgrounded,
    // the always-on-top PiP window is not.
    s.cueTimer = s.pipWindow.setInterval(() => {
      if (!s.video.isConnected) {
        cleanup();
        return;
      }
      renderActiveCue(s);
    }, 250);
  }

  function onStorageChange(changes, areaName) {
    if (areaName !== "sync" || !stage || !STORAGE_KEYS_AFFECT_CUES(changes)) {
      return;
    }
    refreshLiveSettings(stage).catch(() => {});
  }

  function STORAGE_KEYS_AFFECT_CUES(changes) {
    return Object.keys(changes).some(key =>
      key === "subtitlePreset" || key === "subtitleFontSize" ||
      key === "subtitleBackgroundOpacity" || key === "subtitleDisplayMode");
  }

  async function refreshLiveSettings(s) {
    const settings = await readSettings();
    applySubtitleStyle(s, settings);
    if (settings.displayMode !== s.mode && !s.loadingCues) {
      s.mode = settings.displayMode;
      await loadCues(s);
    }
  }

  async function readSettings() {
    const defaults = {
      subtitlePreset: "box_outline",
      subtitleFontSize: 28,
      subtitleBackgroundOpacity: 78,
      subtitleDisplayMode: "translated"
    };
    let data = defaults;
    try {
      data = await chrome.storage.sync.get(defaults);
    } catch {
      // Stale context after extension reload; keep the defaults.
    }
    return {
      preset: normalizeSubtitlePreset(data.subtitlePreset),
      fontSize: clampNumber(Number(data.subtitleFontSize), 18, 48, 28),
      backgroundOpacity: clampNumber(Number(data.subtitleBackgroundOpacity), 0, 95, 78),
      displayMode: ["translated", "source", "bilingual"].includes(data.subtitleDisplayMode)
        ? data.subtitleDisplayMode
        : "translated"
    };
  }

  function applySubtitleStyle(s, settings) {
    s.settings = settings; // The canvas fallback reads this every frame.
    const target = s.subtitleText;
    if (!target) {
      return;
    }
    const style = resolveSubtitlePresetStyle(settings.preset, settings.backgroundOpacity);
    target.style.background = style.background;
    target.style.border = style.border;
    target.style.boxShadow = style.boxShadow;
    target.style.backdropFilter = style.backdropBlur || "none";
    target.style.color = style.primaryColor;
    target.style.textShadow = style.primaryOutline === "none" ? "none" : style.primaryOutline;
    target.style.fontSize = `${settings.fontSize}px`;
  }

  async function loadCues(s) {
    s.loadingCues = true;
    try {
      const playerState = await chrome.runtime.sendMessage({ type: MESSAGE.QUERY_PLAYER_STATE }).catch(() => null);
      const jobId = String(playerState?.job?.id || "");
      if (jobId) {
        // The transcript is mode-aware (translated/source/bilingual); raw VTT is the
        // display fallback when the transcript is no longer available.
        const transcriptResponse = await chrome.runtime
          .sendMessage({ type: MESSAGE.GET_PRELOAD_TRANSCRIPT, jobId }).catch(() => null);
        const cues = transcriptResponse?.transcript ? cuesFromTranscript(transcriptResponse.transcript, s.mode) : [];
        if (cues.length) {
          s.cues = cues;
          s.noteShown = false;
          renderActiveCue(s);
          return;
        }
        const vttResponse = await chrome.runtime
          .sendMessage({ type: MESSAGE.GET_PRELOAD_VTT, jobId }).catch(() => null);
        const vttCues = vttResponse?.vtt ? parseVttCues(vttResponse.vtt) : [];
        if (vttCues.length) {
          s.cues = vttCues;
          s.noteShown = false;
          renderActiveCue(s);
          return;
        }
      }
      s.cues = [];
      renderActiveCue(s);
    } catch {
      s.cues = [];
      renderActiveCue(s);
    } finally {
      s.loadingCues = false;
    }
  }

  function renderActiveCue(s) {
    let text;
    if (!s.cues.length) {
      text = s.noteShown ? "" : (UI_TEXT[s.locale] || UI_TEXT.vi).noSubtitles;
      s.noteShown = true;
    } else {
      text = activeCueAt(s.cues, s.video.currentTime)?.text || "";
    }
    if (s.subtitleText && s.subtitleText.__fuguangText !== text) {
      s.subtitleText.__fuguangText = text;
      s.subtitleText.textContent = text;
    }
    if (s.subtitleBox) {
      s.subtitleBox.dataset.empty = text ? "false" : "true";
    }
  }

  // ---- Canvas fallback ------------------------------------------------------

  async function openCanvasStage(video, locale) {
    const s = createStage(video, null, locale);
    const canvas = document.createElement("canvas");
    const sourceWidth = Number(video.videoWidth) || 640;
    const sourceHeight = Number(video.videoHeight) || 360;
    const scale = Math.min(1, 1280 / sourceWidth);
    canvas.width = Math.max(2, Math.round(sourceWidth * scale));
    canvas.height = Math.max(2, Math.round(sourceHeight * scale));
    const ctx = canvas.getContext("2d");
    s.canvas = canvas;
    // Throws SecurityError while the canvas is tainted by cross-origin frames.
    s.canvasStream = canvas.captureStream(30);
    const pipVideo = document.createElement("video");
    pipVideo.muted = true;
    pipVideo.autoplay = true;
    pipVideo.setAttribute("playsinline", "");
    // Hidden but attached: requestPictureInPicture needs an in-document element.
    pipVideo.style.cssText = "height:2px;left:-99999px;opacity:0;pointer-events:none;position:fixed;top:0;width:2px";
    pipVideo.srcObject = s.canvasStream;
    (document.body || document.documentElement).append(pipVideo);
    s.pipVideo = pipVideo;
    await pipVideo.play().catch(() => {});
    await pipVideo.requestPictureInPicture();
    trackListener(s, window, "pagehide", cleanup);
    trackListener(s, pipVideo, "leavepictureinpicture", cleanup);
    trackListener(s, pipVideo, "play", () => syncCanvasPlayback(s));
    trackListener(s, pipVideo, "pause", () => syncCanvasPlayback(s));
    startCanvasDrawing(s, ctx);
    const settings = await readSettings();
    s.mode = settings.displayMode;
    s.settings = settings;
    // Canvas video PiP has no DOM to hold a storage listener of its own; poll from
    // the opener context so preset/font/opacity/mode changes stay live (spec item 32).
    s.cueTimer = window.setInterval(() => {
      if (!s.video.isConnected || document.pictureInPictureElement !== s.pipVideo) {
        cleanup();
        return;
      }
      refreshLiveSettings(s).catch(() => {});
    }, 1000);
    await loadCues(s);
  }

  // Only propagate pauses made from the native PiP controls; never hijack pauses
  // made on the host page (pipVideo keeps playing a live stream there).
  function syncCanvasPlayback(s) {
    const pipVideo = s.pipVideo;
    if (!pipVideo || pipVideo.paused === s.lastPipPaused) {
      return;
    }
    s.lastPipPaused = pipVideo.paused;
    if (pipVideo.paused === s.video.paused) {
      return;
    }
    if (pipVideo.paused) {
      s.video.pause();
    } else {
      s.video.play?.().catch(() => {});
    }
  }

  function startCanvasDrawing(s, ctx) {
    // rAF stops in hidden tabs; drive draws from the video's own frame callback so
    // the composited PiP keeps updating while the opener tab is backgrounded.
    if (typeof s.video.requestVideoFrameCallback === "function") {
      const drawOnFrame = () => {
        if (!stage || stage !== s) {
          return;
        }
        drawCanvasSafely(s, ctx);
        s.rvfc = s.video.requestVideoFrameCallback(drawOnFrame);
      };
      s.rvfc = s.video.requestVideoFrameCallback(drawOnFrame);
      return;
    }
    let lastDraw = 0;
    const draw = now => {
      if (!stage || stage !== s) {
        return;
      }
      if (now - lastDraw >= 33) {
        lastDraw = now;
        drawCanvasSafely(s, ctx);
      }
      s.raf = window.requestAnimationFrame(draw);
    };
    s.raf = window.requestAnimationFrame(draw);
  }

  function drawCanvasSafely(s, ctx) {
    try {
      drawCanvasFrame(s, ctx);
    } catch (error) {
      if (error?.name === "SecurityError") {
        sendPipNotice("cors");
        cleanup();
      }
      // Other draw errors are transient (media reloading); keep the loop alive.
    }
  }

  function drawCanvasFrame(s, ctx) {
    const canvas = ctx.canvas;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const videoWidth = Number(s.video.videoWidth) || canvas.width;
    const videoHeight = Number(s.video.videoHeight) || canvas.height;
    const scale = Math.min(canvas.width / videoWidth, canvas.height / videoHeight);
    const drawWidth = videoWidth * scale;
    const drawHeight = videoHeight * scale;
    ctx.drawImage(s.video, (canvas.width - drawWidth) / 2, (canvas.height - drawHeight) / 2, drawWidth, drawHeight);
    drawCanvasSubtitle(s, ctx);
  }

  function drawCanvasSubtitle(s, ctx) {
    let text;
    if (!s.cues.length) {
      if (s.noteShown) {
        return;
      }
      s.noteShown = true;
      text = (UI_TEXT[s.locale] || UI_TEXT.vi).noSubtitles;
    } else {
      text = activeCueAt(s.cues, s.video.currentTime)?.text || "";
      if (!text) {
        return;
      }
    }
    const settings = s.settings || { preset: "box_outline", fontSize: 28, backgroundOpacity: 78 };
    const style = resolveSubtitlePresetStyle(settings.preset, settings.backgroundOpacity);
    const canvas = ctx.canvas;
    const maxWidth = canvas.width * 0.72;
    const fontSize = Math.max(12, Math.round(canvas.height * 0.055 * (settings.fontSize / 28)));
    const lineHeight = fontSize * 1.38;
    const lines = wrapCanvasText(ctx, text, maxWidth, fontSize);
    ctx.font = `${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (style.background !== "transparent") {
      let widest = 0;
      for (const line of lines) {
        widest = Math.max(widest, ctx.measureText(line).width);
      }
      ctx.fillStyle = style.background;
      ctx.fillRect(
        (canvas.width - widest) / 2 - fontSize * 0.5,
        canvas.height - lines.length * lineHeight - canvas.height * 0.1 - fontSize * 0.4,
        widest + fontSize,
        lines.length * lineHeight + fontSize * 0.8
      );
    }
    const hasOutline = style.primaryOutline !== "none";
    const bottom = canvas.height - canvas.height * 0.1 - (lines.length - 0.5) * lineHeight;
    lines.forEach((line, index) => {
      // Bilingual cues list the source line first; render it in the secondary color.
      const isSourceLine = lines.length > 1 && index === 0 && text.includes("\n");
      ctx.fillStyle = isSourceLine ? style.secondaryColor : style.primaryColor;
      if (hasOutline) {
        ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
        ctx.shadowBlur = 4;
        ctx.shadowOffsetY = 2;
      } else {
        ctx.shadowColor = "transparent";
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      }
      ctx.fillText(line, canvas.width / 2, bottom + index * lineHeight);
    });
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  }

  function wrapCanvasText(ctx, text, maxWidth, fontSize) {
    ctx.font = `${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
    const lines = [];
    for (const rawLine of String(text).split("\n")) {
      const words = rawLine.split(/\s+/).filter(Boolean);
      if (!words.length) {
        continue;
      }
      let current = words[0];
      for (let index = 1; index < words.length; index += 1) {
        const candidate = `${current} ${words[index]}`;
        if (ctx.measureText(candidate).width <= maxWidth) {
          current = candidate;
        } else {
          lines.push(current);
          current = words[index];
        }
      }
      lines.push(current);
    }
    return lines;
  }

  // ---- Teardown & misc ------------------------------------------------------

  function cleanup() {
    const s = stage;
    stage = null;
    if (!s) {
      return;
    }
    window.clearInterval(s.cueTimer);
    try {
      s.pipWindow?.clearInterval?.(s.cueTimer);
    } catch {
      // The PiP window is already closed; its timers died with it.
    }
    window.cancelAnimationFrame?.(s.raf);
    try {
      s.video?.cancelVideoFrameCallback?.(s.rvfc);
    } catch {
      // Older Chromium builds without the frame callback.
    }
    for (const [target, type, listener] of s.listeners) {
      try {
        target.removeEventListener(type, listener);
      } catch {
        // A target from a closed window can no longer remove listeners.
      }
    }
    s.listeners.length = 0;
    try {
      chrome.runtime.onMessage.removeListener(handleOpenMessage);
      chrome.storage.onChanged.removeListener(onStorageChange);
    } catch {
      // A stale context after extension reload may already be invalidated.
    }
    try {
      s.stream?.getTracks?.().forEach(track => track.stop());
      s.canvasStream?.getTracks?.().forEach(track => track.stop());
    } catch {
      // Tracks may already be stopped.
    }
    try {
      s.pipVideo?.remove(); // Leaving video PiP closes the floating window with it.
      s.pipWindow?.close();
    } catch {
      // Windows can already be gone.
    }
    // The source video was never detached: host playback is left exactly as it is.
  }

  function trackListener(s, target, type, listener) {
    target.addEventListener(type, listener);
    s.listeners.push([target, type, listener]);
  }

  function findPrimaryVideo() {
    const media = [...document.querySelectorAll("video")]
      .filter(element => element.isConnected && typeof element.currentTime === "number" &&
        element.disablePictureInPicture !== true);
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

  function formatTime(seconds) {
    if (!Number.isFinite(seconds)) {
      return "--:--";
    }
    const total = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const parts = Math.floor(total % 60);
    return hours
      ? `${hours}:${String(minutes).padStart(2, "0")}:${String(parts).padStart(2, "0")}`
      : `${minutes}:${String(parts).padStart(2, "0")}`;
  }

  function clampNumber(value, min, max, fallback) {
    if (!Number.isFinite(value)) {
      return fallback;
    }
    return Math.min(max, Math.max(min, value));
  }

  function isNotAllowedError(error) {
    return error?.name === "NotAllowedError";
  }

  function sendPipNotice(key) {
    try {
      chrome.runtime.sendMessage({ type: MESSAGE.PIP_STAGE_NOTICE, notice: NOTICES[key] || NOTICES.openFailed })
        .catch(() => {});
    } catch {
      // Stale context after extension reload.
    }
  }
})();
