# 02: Six Subtitle Presets, Center Lock & Cinema Dimmer

**What to build:** Upgrade in-page subtitle rendering with six named **Subtitle Presets** (`outline`, `box_outline` default, `glass_box`, `cinema`, `cinema_outline`, `light_box`), center-locked dragging (`Khóa giữa`), and a non-destructive **Cinema Dimmer** (`0–60%`), backed by a single shared preset style resolver (ready for reuse by the **PiP Stage**) and synchronized viewing preferences in `chrome.storage.sync`. Users can adjust all new appearance controls live from the **Management Hub** (`VI | EN`) while keeping backward compatibility with existing font-size, opacity, overlay toggle, bilingual mode, and position settings.

**Blocked by:** None (can start immediately)

**Status:** claimed

- [ ] Shared viewing preferences in `chrome.storage.sync` add `subtitlePreset` (default `"box_outline"`), `subtitleLockCenter` (default `true`), and `cinemaDimPercent` (clamped `0..60`, default `0`) without breaking existing stored keys (`subtitleFontSize`, `subtitleBackgroundOpacity`, `subtitleOverlayEnabled`, `subtitleDisplayMode`, `captionPosition`).
- [ ] A single pure style-resolution helper maps `(subtitlePreset, subtitleBackgroundOpacity)` to background, border, shadow, blur, primary Vietnamese text styling, and secondary original-text styling for all six presets (`outline`, `box_outline`, `glass_box`, `cinema`, `cinema_outline`, `light_box`).
- [ ] Every **Subtitle Preset** preserves Vietnamese diacritic-safe line height (`1.38`), balanced wrapping within `72%` of the rendered video width, and clear visual contrast between primary Vietnamese cues and secondary source cues in bilingual mode.
- [ ] When `subtitleLockCenter` is enabled, dragging the subtitle layer moves vertically while clamping horizontal position to centered (`x = 50%`); toggling it off allows free 2D dragging and resetting position restores defaults cleanly.
- [ ] **Cinema Dimmer** dims only the active `<video>` surface proportionally from `0%` to `60%` and restores any pre-existing inline filter on the video element cleanly when set to `0%`, toggled off, or during overlay cleanup/unmount.
- [ ] **Management Hub** exposes live **Subtitle Preset**, center-lock, and **Cinema Dimmer** controls in `VI | EN` (zero stray Chinese strings) that propagate immediately to open tabs via `chrome.storage.onChanged`.
- [ ] Seam 2 automated tests verify all six **Subtitle Presets**, Vietnamese `line-height: 1.38`, storage synchronization, center-lock drag clamping, **Cinema Dimmer** filter application and restoration, and all existing tests pass (`npm test`).
