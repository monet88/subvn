# 06: PiP Stage (Document PiP & Canvas Fallback)

**What to build:** Wire a **PiP Stage** action into the **Quick Control Panel** so viewers can pop the active video out into a floating always-on-top window with synchronized Vietnamese or bilingual subtitles styled with their active **Subtitle Preset**. Primary mode uses Document Picture-in-Picture with stream mirroring (`captureStream()`) to avoid disturbing host SPA player DOMs on Bilibili and Douyin; when unsupported or blocked, it falls back cleanly to canvas-composited Picture-in-Picture and surfaces a clear localized notice if cross-origin restrictions prevent canvas readback.

**Blocked by:** 02 (Six Subtitle Presets, Center Lock & Cinema Dimmer), 05 (Player Control Anchor & Quick Control Panel (Alt+T))

**Status:** ready-for-agent

- [ ] Clicking the **PiP Stage** button in the **Quick Control Panel** opens a Document Picture-in-Picture window when available, mirroring the active video via `captureStream()` without detaching or reparenting the host site's `<video>` node.
- [ ] The **PiP Stage** renders synchronized active cues from the current **Subtitle Track** using the shared **Subtitle Preset** style resolver and reflects live changes to **Subtitle Preset**, font size, opacity, and bilingual mode without closing or reopening PiP.
- [ ] The **PiP Stage** provides play/pause, seek bar, volume/mute, and close controls synchronized bidirectionally with the source video so closing PiP leaves host playback intact.
- [ ] When Document Picture-in-Picture or direct `captureStream()` mirroring is unavailable or fails, the controller falls back cleanly to a canvas-composited Picture-in-Picture stream painting video frames and styled subtitles; if cross-origin canvas readback throws a security error, it cleans up without disrupting main playback and shows a clear `VI | EN` notice in the **Quick Control Panel**.
- [ ] Closing the **PiP Stage**, navigating away, or reloading the extension stops all mirrored media tracks, animation frames, and event listeners cleanly.
- [ ] Seam 2 automated tests cover Document PiP open/cue-sync/preset-live-update/transport-sync/teardown, fallback to Canvas PiP, CORS-taint error recovery, and all existing tests pass (`npm test`).
