// Isolated-world side of the MSE audio tap (see docs/mse-tap-youtube-design.md
// and content/mse-tap.js): validates the 16 kHz audio chunks the MAIN-world tap
// posts onto the page, then forwards them to the service worker.
//
// Chunks arrive over window.postMessage, which the page can also post to. The
// page is untrusted data, so every accepted second of audio costs real ASR
// work: chunks must sit from just behind the playhead to at most 100 s ahead,
// be 0.02-1.25 s long, never overlap accepted audio, and stay inside a token
// bucket of 120 s that refills at 4 s per second. Resets are throttled to one
// per 2 s.
(() => {
  if (window.__fuguangMseTapBridgeRevision === "20261203-mse-tap-bridge") {
    return;
  }
  window.__fuguangMseTapBridgeRevision = "20261203-mse-tap-bridge";

  const AUDIO_RATE = 16000;
  const MIN_CHUNK_SECONDS = 0.02;
  const MAX_CHUNK_SECONDS = 1.25;
  const MAX_AHEAD_SECONDS = 100;
  const BEHIND_SECONDS = 2;
  const BUCKET_SECONDS = 120;
  const REFILL_PER_SECOND = 4;
  const MIN_CHARGE_SECONDS = 0.25;
  const RESET_EVERY_MS = 2000;
  const CONTROL_TYPE = "FUGUANG_MSE_TAP_CONTROL";
  const AUDIO_TYPE = "FUGUANG_MSE_TAP_AUDIO";

  const state = {
    tokens: BUCKET_SECONDS,
    tokensAt: performance.now(),
    covered: [],
    lastResetAt: -Infinity,
    active: false
  };

  function reject(reason) {
    try {
      window.__fuguangMseTapBridgeStats[reason] += 1;
    } catch {
      // Stats are diagnostics only.
    }
  }

  window.__fuguangMseTapBridgeStats = {
    accepted: 0,
    invalid: 0,
    size: 0,
    outsideWindow: 0,
    overlap: 0,
    budget: 0,
    resets: 0,
    inactive: 0,
    forwarded: 0
  };

  function overlaps(t, end) {
    for (const [start, stop] of state.covered) {
      if (Math.min(stop, end) - Math.max(start, t) > 0.05) {
        return true;
      }
    }
    return false;
  }

  function videoTime() {
    const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
    return video ? video.currentTime : 0;
  }

  function takeTokens(now, seconds) {
    state.tokens = Math.min(
      BUCKET_SECONDS,
      state.tokens + ((now - state.tokensAt) / 1000) * REFILL_PER_SECOND
    );
    state.tokensAt = now;
    if (state.tokens < Math.max(seconds, MIN_CHARGE_SECONDS)) {
      return false;
    }
    state.tokens -= seconds;
    return true;
  }

  function int16FromFloat32(pcm) {
    const out = new Int16Array(pcm.length);
    for (let i = 0; i < pcm.length; i += 1) {
      const s = Math.max(-1, Math.min(1, pcm[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  function base64FromInt16(samples) {
    const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
    let binary = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(binary);
  }

  function forget() {
    state.covered = [];
  }

  window.addEventListener("message", event => {
    if (event.source !== window) {
      return;
    }
    const message = event.data;
    if (!message || typeof message !== "object") {
      return;
    }
    if (message.__fuguangMseTapReset === true) {
      const now = performance.now();
      if (now - state.lastResetAt < RESET_EVERY_MS) {
        return;
      }
      state.lastResetAt = now;
      forget();
      if (state.active) {
        chrome.runtime.sendMessage({
          type: AUDIO_TYPE,
          reset: true,
          t: typeof message.t === "number" ? message.t : 0,
          seconds: 0,
          pcmB64: ""
        }).catch(() => {});
      }
      return;
    }
    if (message.__fuguangMseTapAudio !== true) {
      return;
    }
    const t = message.t;
    const pcm = message.pcm;
    if (typeof t !== "number" || !Number.isFinite(t) || !(pcm instanceof Float32Array)) {
      reject("invalid");
      return;
    }
    if (!state.active) {
      reject("inactive");
      return;
    }
    const seconds = pcm.length / AUDIO_RATE;
    if (seconds < MIN_CHUNK_SECONDS || seconds > MAX_CHUNK_SECONDS) {
      reject("size");
      return;
    }
    if (t < videoTime() - BEHIND_SECONDS || t + seconds > videoTime() + MAX_AHEAD_SECONDS) {
      reject("outsideWindow");
      return;
    }
    const end = t + seconds;
    if (overlaps(t, end)) {
      reject("overlap");
      return;
    }
    if (!takeTokens(performance.now(), seconds)) {
      reject("budget");
      return;
    }
    state.covered.push([t, end]);
    // Keep the accepted-span list small and clean.
    state.covered.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const span of state.covered) {
      const last = merged[merged.length - 1];
      if (last && span[0] <= last[1] + 0.5) {
        last[1] = Math.max(last[1], span[1]);
      } else {
        merged.push(span.slice());
      }
    }
    state.covered = merged;
    try {
      window.__fuguangMseTapBridgeStats.accepted += 1;
    } catch {
      // Diagnostics only.
    }
    const samples = int16FromFloat32(pcm);
    chrome.runtime.sendMessage({
      type: AUDIO_TYPE,
      t,
      seconds,
      pcmB64: base64FromInt16(samples),
      reset: false
    }).then(() => {
      window.__fuguangMseTapBridgeStats.forwarded += 1;
    }).catch(() => {});
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== CONTROL_TYPE) {
      return false;
    }
    if (message.action === "start") {
      state.active = true;
      state.tokens = BUCKET_SECONDS;
      state.tokensAt = performance.now();
      state.covered = [];
      window.postMessage({ __fuguangMseTapCommand: "start" }, "*");
      sendResponse({ ok: true, active: true });
      return true;
    }
    if (message.action === "stop") {
      state.active = false;
      forget();
      window.postMessage({ __fuguangMseTapCommand: "stop" }, "*");
      sendResponse({ ok: true, active: false });
      return true;
    }
    if (message.action === "stats") {
      sendResponse({ ok: true, stats: window.__fuguangMseTapBridgeStats, covered: state.covered.length });
      return true;
    }
    sendResponse({ ok: false });
    return true;
  });
})();
