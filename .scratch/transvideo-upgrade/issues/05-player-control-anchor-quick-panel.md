# 05: Player Control Anchor & Quick Control Panel (Alt+T)

**What to build:** Add the in-page viewing control surface on every **Allowed Site** while preserving the Chrome Side Panel as the **Management Hub** (ADR-0001). A Shadow-DOM **Player Control Anchor** mounts cleanly inside native control bars on Bilibili/Bilibili.tv, Douyin/TikTok/Xiaohongshu, and YouTube (falling back to an unobtrusive corner anchor only on custom **Allowed Sites** without a matched bar). Clicking toggles Vietsub or starts a **Subtitle Job** automatically with live status feedback; clicking its menu trigger or pressing `Alt+T` opens a Shadow-DOM **Quick Control Panel** for high-frequency viewing controls (even inside full screen) plus a one-click shortcut to open the **Management Hub**.

**Blocked by:** 01 (Dynamic Allowed Sites & Non-Interference), 02 (Six Subtitle Presets, Center Lock & Cinema Dimmer)

**Status:** ready-for-agent

- [ ] A Shadow-DOM **Player Control Anchor** mounts without clipping native buttons or duplicating nodes into control bars for Bilibili (`.com`/`.tv`), Douyin/TikTok/Xiaohongshu (`xgplayer`), and YouTube (standard & Shorts), surviving SPA navigation and player re-renders cleanly.
- [ ] On custom **Allowed Sites** where no known player control bar matches, the **Player Control Anchor** mounts as an unobtrusive corner anchor on the active video frame.
- [ ] Clicking the **Player Control Anchor** toggles the subtitle overlay when a **Subtitle Track** is already attached, or starts a **Subtitle Job** automatically for the active tab when none is active, showing concise live job status (probing, extracting, translating, ready, or actionable error).
- [ ] Pressing `Alt+T` (ignored when focus is inside text inputs, textareas, or contenteditable elements) or clicking the anchor menu opens/closes the Shadow-DOM **Quick Control Panel**, remaining visible and interactive inside full-screen video containers.
- [ ] The **Quick Control Panel** exposes live synchronized controls for Vietsub on/off + start/status, the six **Subtitle Presets**, font size, background opacity, bilingual vs Vietnamese-only mode, center lock (`Khóa giữa`) + position reset, **Cinema Dimmer** (`0–60%`), and a one-click "Open Management Hub" button that opens the Chrome Side Panel on user gesture.
- [ ] All labels, tooltips, and status text honor `VI | EN` locale switching (Vietnamese default, zero stray Chinese strings) and clean up all DOM nodes, observers, and listeners on unmount or extension reload.
- [ ] Seam 1 (message contract & background handlers) and Seam 2 (Shadow DOM anchor mounting per platform fixture, corner fallback, `Alt+T` shortcut & input-focus guard, live settings sync, full-screen mounting) automated tests pass along with all existing tests (`npm test`).
