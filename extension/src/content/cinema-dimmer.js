(() => {
  "use strict";

  const MAX_DIM_PERCENT = 60;
  // Saved per media element so a pre-existing inline filter survives dim/restore cycles.
  const savedFilters = new WeakMap();

  function clampDimPercent(percent) {
    const value = Number(percent);
    if (!Number.isFinite(value)) {
      return 0;
    }
    return Math.min(MAX_DIM_PERCENT, Math.max(0, Math.round(value)));
  }

  function applyCinemaDimmer(videoElement, percent) {
    if (!videoElement || typeof videoElement.style !== "object") {
      return false;
    }
    const dimPercent = clampDimPercent(percent);
    if (dimPercent <= 0) {
      restoreCinemaDimmer(videoElement);
      return false;
    }
    if (!savedFilters.has(videoElement)) {
      savedFilters.set(videoElement, videoElement.style.filter || "");
    }
    const brightness = 1 - dimPercent / 100;
    videoElement.style.filter = `brightness(${Math.round(brightness * 1000) / 1000})`;
    return true;
  }

  function restoreCinemaDimmer(videoElement) {
    if (!videoElement || typeof videoElement.style !== "object") {
      return false;
    }
    // Without a saved snapshot this dimmer never touched the element; leave any
    // existing inline filter alone so repeated restores stay non-destructive.
    if (!savedFilters.has(videoElement)) {
      return false;
    }
    const saved = savedFilters.get(videoElement) || "";
    if (saved) {
      videoElement.style.filter = saved;
    } else {
      delete videoElement.style.filter;
    }
    savedFilters.delete(videoElement);
    return true;
  }

  globalThis.FuguangCinemaDimmer = {
    MAX_DIM_PERCENT,
    clampDimPercent,
    applyCinemaDimmer,
    restoreCinemaDimmer
  };
})();
