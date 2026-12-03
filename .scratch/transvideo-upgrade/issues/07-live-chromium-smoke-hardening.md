# 07: Live Chromium Smoke Verification & Hardening

**What to build:** Perform end-to-end live verification of the complete upgraded extension in real Chromium (via ShardBrowser) against a real Bilibili video, a real Douyin feed, and a non-allowed webpage, validating the browser behaviors that Node VM harnesses cannot guarantee (real Shadow DOM player-bar placement, Douyin SPA feed active-video switching and URL lifetime handling, and real Document PiP + `captureStream()` / Canvas fallback), fixing any discovered live edge cases, and confirming the entire automated test suite stays green.

**Blocked by:** 01 (Dynamic Allowed Sites & Non-Interference), 03 (Soft-Caption-First Subtitle Job (YouTube, Bilibili & HTML5)), 04 (Expanded Media Source Adapters (Bilibili.tv & Douyin/TikTok/Xiaohongshu)), 05 (Player Control Anchor & Quick Control Panel (Alt+T)), 06 (PiP Stage (Document PiP & Canvas Fallback))

**Status:** ready-for-agent

- [ ] On a non-allowed webpage in live Chromium, zero extension content scripts mount, zero **Player Control Anchor** nodes appear, and zero **Media Sources** are recorded until the user clicks "Enable for this site" in the **Management Hub**.
- [ ] On a real Bilibili video, the **Player Control Anchor** mounts cleanly in the native right control bar without clipping buttons, `Alt+T` toggles the **Quick Control Panel** (including in full screen), **Soft Caption Track** or ASR fallback generates synced Vietnamese subtitles rendered across **Subtitle Presets** with `line-height: 1.38`, **Cinema Dimmer** dims/restores cleanly, and **PiP Stage** opens/closes without breaking Bilibili playback.
- [ ] On a real Douyin feed, the **Player Control Anchor** mounts cleanly in the `xgplayer` bar, scrolling between feed videos resolves the currently active video's **Media Source** (handling expired signed URLs gracefully), and Vietnamese subtitles sync cleanly to the active video.
- [ ] Any live selector, CORS-fallback, or SPA transition defect uncovered during smoke testing is fixed cleanly with a corresponding regression test in Seam 1 or Seam 2.
- [ ] Full automated test suite (`npm test`) passes 100% with zero regressions and zero leftover Chinese UI strings in `VI | EN` modes.
