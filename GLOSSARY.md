# Liusheng Vietsub

A browser-based Vietnamese subtitle companion for online videos that acquires dialogue from platform captions or speech recognition, translates it with user-configured language models, and renders customizable subtitles inside the video player or a floating window.

## Language

### Acquisition & Translation

**Allowed Site**:
A website domain enabled by the user (built-in or custom) where the extension is permitted to inspect video playback, mount player controls, and capture media.
_Avoid_: Whitelisted tab, active domain, supported site

**Soft Caption Track**:
Timed dialogue text already published by the video platform or embedded in the video player, usable as direct translation input without speech recognition.
_Avoid_: CC, native subtitle, transcript, closed caption

**Media Source**:
A playable audio or video stream discovered on an **Allowed Site** that can be fetched for speech recognition when no usable **Soft Caption Track** exists.
_Avoid_: Candidate, stream URL, asset

**Subtitle Job**:
A single tracked run that turns either a **Soft Caption Track** or a **Media Source** into a timed Vietnamese **Subtitle Track**, partitioned into retryable chunks.
_Avoid_: Task, preload, pipeline run, translation session

**Subtitle Track**:
The sequence of timed original and Vietnamese dialogue cues produced by a **Subtitle Job** or imported by the user, cached per video for reuse, inline editing, and export.
_Avoid_: VTT, captions, cue list, transcript

### Viewing Surfaces & Styling

**Management Hub**:
The persistent side-panel workspace where the user configures speech and translation models, monitors a **Subtitle Job**, edits cues in a **Subtitle Track**, and imports or exports subtitle files. The **Allowed Site** list is enforced by the background service worker with its built-in defaults and has no side-panel UI.
_Avoid_: Settings page, options studio, popup, drawer

**Player Control Anchor**:
The compact toggle button mounted inside a video player's own control bar on an **Allowed Site** to enable Vietsub or open the **Quick Control Panel**.
_Avoid_: Injected icon, toolbar badge, corner launcher

**Quick Control Panel**:
The compact in-page popover opened from the **Player Control Anchor** or the `Alt+T` shortcut for high-frequency viewing adjustments without opening the **Management Hub**.
_Avoid_: Floating overlay menu, mini popup, dock

**Subtitle Preset**:
A named visual styling bundle (background, border, text color, and outline contrast) applied consistently across the in-page subtitle layer and the **PiP Stage**.
_Avoid_: Theme, skin, caption style, template

**Cinema Dimmer**:
A subtle brightness reduction applied to the underlying video surface to improve subtitle legibility during viewing.
_Avoid_: Dark mode, backdrop filter, theater mode

**PiP Stage**:
A floating Picture-in-Picture viewing window that mirrors the active video alongside synchronized cues from the active **Subtitle Track** styled with the selected **Subtitle Preset**.
_Avoid_: Popout player, mini-player, pinned video
