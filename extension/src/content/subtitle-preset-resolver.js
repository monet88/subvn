(() => {
  "use strict";

  const PRESET_NAMES = ["outline", "box_outline", "glass_box", "cinema", "cinema_outline", "light_box"];
  const DEFAULT_PRESET = "box_outline";
  const BASE_TEXT_OUTLINE = "0 1px 2px rgba(0, 0, 0, 0.75)";
  const STRONG_TEXT_OUTLINE = `${BASE_TEXT_OUTLINE}, 0 0 5px rgba(0, 0, 0, 0.55)`;
  const PRIMARY_COLOR = "#ffffff";
  const SECONDARY_COLOR = "rgba(255, 255, 255, 0.82)";

  function normalizeSubtitlePreset(value) {
    const name = String(value === null || value === undefined ? "" : value).trim();
    return PRESET_NAMES.includes(name) ? name : DEFAULT_PRESET;
  }

  function clampOpacityPercent(value) {
    const percent = Number(value);
    if (!Number.isFinite(percent)) {
      return 0;
    }
    return Math.min(95, Math.max(0, percent));
  }

  function rgba(red, green, blue, opacity) {
    const alpha = Math.round(opacity * 1000) / 1000;
    return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
  }

  // Pure preset -> CSS bundle mapping shared by the subtitle overlay, ::cue rules,
  // and later by the PiP Stage. Opacity input is a percent (0..95).
  function resolveSubtitlePresetStyle(preset, backgroundOpacityPercent) {
    const opacity = clampOpacityPercent(backgroundOpacityPercent) / 100;
    const hoverOpacity = Math.min(0.96, opacity + 0.08);
    // Cinema presets floor their base opacity at 0.92, so hover must build on that floor.
    const cinemaHoverOpacity = Math.min(0.96, Math.max(opacity, 0.92) + 0.04);
    switch (normalizeSubtitlePreset(preset)) {
      case "outline":
        return {
          background: "transparent",
          hoverBackground: "transparent",
          border: "none",
          boxShadow: "none",
          backdropBlur: "",
          primaryColor: PRIMARY_COLOR,
          primaryOutline: BASE_TEXT_OUTLINE,
          secondaryColor: SECONDARY_COLOR,
          secondaryOutline: BASE_TEXT_OUTLINE
        };
      case "glass_box":
        return {
          background: rgba(30, 32, 38, opacity),
          hoverBackground: rgba(30, 32, 38, hoverOpacity),
          border: "1px solid rgba(255, 255, 255, 0.14)",
          boxShadow: "0 4px 18px rgba(0, 0, 0, 0.35)",
          backdropBlur: "blur(6px)",
          primaryColor: PRIMARY_COLOR,
          primaryOutline: BASE_TEXT_OUTLINE,
          secondaryColor: SECONDARY_COLOR,
          secondaryOutline: BASE_TEXT_OUTLINE
        };
      case "cinema":
        return {
          background: rgba(12, 12, 14, Math.max(opacity, 0.92)),
          hoverBackground: rgba(12, 12, 14, cinemaHoverOpacity),
          border: "none",
          boxShadow: "none",
          backdropBlur: "",
          primaryColor: PRIMARY_COLOR,
          primaryOutline: "none",
          secondaryColor: SECONDARY_COLOR,
          secondaryOutline: "none"
        };
      case "cinema_outline":
        return {
          background: rgba(12, 12, 14, Math.max(opacity, 0.92)),
          hoverBackground: rgba(12, 12, 14, cinemaHoverOpacity),
          border: "none",
          boxShadow: "none",
          backdropBlur: "",
          primaryColor: PRIMARY_COLOR,
          primaryOutline: STRONG_TEXT_OUTLINE,
          secondaryColor: SECONDARY_COLOR,
          secondaryOutline: STRONG_TEXT_OUTLINE
        };
      case "light_box":
        return {
          background: rgba(248, 248, 246, opacity),
          hoverBackground: rgba(248, 248, 246, hoverOpacity),
          border: "1px solid rgba(0, 0, 0, 0.12)",
          boxShadow: "0 2px 10px rgba(0, 0, 0, 0.25)",
          backdropBlur: "",
          primaryColor: "#16161a",
          primaryOutline: "0 1px 2px rgba(255, 255, 255, 0.6)",
          secondaryColor: "rgba(30, 30, 34, 0.82)",
          secondaryOutline: "0 1px 2px rgba(255, 255, 255, 0.6)"
        };
      default:
        // box_outline keeps the historical overlay look exactly.
        return {
          background: rgba(22, 22, 24, opacity),
          hoverBackground: rgba(22, 22, 24, hoverOpacity),
          border: "none",
          boxShadow: "none",
          backdropBlur: "",
          primaryColor: PRIMARY_COLOR,
          primaryOutline: BASE_TEXT_OUTLINE,
          secondaryColor: SECONDARY_COLOR,
          secondaryOutline: BASE_TEXT_OUTLINE
        };
    }
  }

  globalThis.FuguangSubtitlePresets = {
    DEFAULT_PRESET,
    PRESET_NAMES,
    normalizeSubtitlePreset,
    resolveSubtitlePresetStyle
  };
})();
