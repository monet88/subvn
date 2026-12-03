# Liusheng Vietsub — Viewing Experience, Site Allowlist & Soft-Caption Upgrade

Status: ready-for-agent

## Problem Statement

Watching foreign-language videos on platforms like Bilibili, Douyin, YouTube, TikTok, and Xiaohongshu with Liusheng Vietsub currently suffers from four everyday friction points:

1. **Unwanted activity on non-video tabs**: Because content scripts and network observers run across every webpage, unrelated work web apps (such as customer messaging dashboards) have scripts injected into them and stray notification sounds show up as selectable audio streams.
2. **Slow and wasteful ASR when captions already exist**: On YouTube, Bilibili, and HTML5 players that already publish timed captions, the extension still downloads full audio, runs browser audio extraction, and spends speech-recognition quota before translating.
3. **Missing short-video and regional platform support**: Users watching Douyin, TikTok, Xiaohongshu, or international Bilibili often fail to capture the currently playing video stream reliably, especially across auto-advancing feeds with short-lived signed URLs.
4. **Clunky viewing ergonomics**: Users must open the **Management Hub** just to toggle Vietsub, start a **Subtitle Job**, adjust subtitle readability, or dim bright video backgrounds; subtitle styling is limited to basic font size and opacity; and there is no floating window to keep synced Vietnamese subtitles visible while working in other tabs.

## Solution

Upgrade Liusheng Vietsub through a clean-room implementation layered directly onto its existing extension architecture:

1. **Dynamic Allowed Site boundary**: Replace blanket script injection with a user-controlled **Allowed Site** list (pre-enabled for major video platforms plus one-click custom domain enablement) so non-video work tabs receive zero injected scripts and zero background media inspection.
2. **Soft-Caption-First acquisition and expanded platform adapters**: When starting a **Subtitle Job**, probe for an existing **Soft Caption Track** first and feed its chunked cues directly into the existing chunked LLM translation pipeline (skipping audio extraction and ASR, and skipping translation altogether if the track is already Vietnamese). Fall back seamlessly to **Media Source** extraction and ASR when no usable soft captions exist or when the user forces an ASR rerun. Expand platform adapters to cover international Bilibili and short-video feeds (Douyin, TikTok, Xiaohongshu).
3. **Hybrid viewing surface**: Keep the Chrome Side Panel as the **Management Hub** for cue lists, inline editing, subtitle import/export, job recovery, and configuration, while adding an in-page viewing surface on every **Allowed Site**: a native-feeling **Player Control Anchor** inside the player control bar, a compact `Alt+T` **Quick Control Panel**, six legible **Subtitle Presets** with Vietnamese diacritic-safe line height and center lock, a **Cinema Dimmer**, and a synchronized **PiP Stage** floating window.

## User Stories

### Allowed Sites & Non-Interference

1. As a viewer who keeps work web apps open alongside video tabs, I want the extension to inject scripts and inspect network media only on an **Allowed Site**, so that unrelated tabs experience zero overhead and never pollute the **Media Source** list with stray notification audio.
2. As a viewer visiting Bilibili (`.com`, `.tv`, `b23.tv`), Douyin (`douyin.com`, `iesdouyin.com`), YouTube (`youtube.com`, `youtu.be`, `youtube-nocookie.com`), TikTok, Xiaohongshu/RedNote, or X, I want those platforms enabled by default as built-in **Allowed Sites**, so that Vietsub works immediately after installation.
3. As a viewer, I want to toggle each built-in **Allowed Site** on or off inside the **Management Hub**, so that I can silence the extension on platforms I do not want translated.
4. As a viewer watching a video on a niche website not in the built-in list, I want a one-click "Enable for this site" action in the **Management Hub**, so that the current domain is added to my **Allowed Site** list and activated on the tab immediately without manually editing settings.
5. As a viewer managing custom **Allowed Sites**, I want to paste either a bare domain or a full video URL into the **Management Hub** and have it validated and normalized locally into a clean domain rule (rejecting browser-internal or invalid schemes), so that I cannot break site matching with malformed input.
6. As a viewer, I want to toggle or remove custom **Allowed Sites** individually, so that temporary domains do not stay enabled forever.
7. As a user generating subtitles from a local video file inside the **Management Hub**, I want local-file workflows to continue working identically regardless of my **Allowed Site** list, so that offline videos are never blocked by website allowlist rules.

### Soft-Caption-First Acquisition & Platform Media Sources

8. As a viewer starting a **Subtitle Job** on YouTube, Bilibili (`.com` or `.tv`), or an HTML5 player with embedded captions, I want the extension to probe for a **Soft Caption Track** first (within a short timeout), so that I get Vietnamese subtitles in seconds without audio extraction or ASR cost.
9. As a viewer watching a video whose player already has Liusheng Vietsub's own rendered subtitle track attached, I want the **Soft Caption Track** probe to ignore our extension's own injected track, so that it never re-reads or re-translates its own output.
10. As a viewer watching a video whose detected **Soft Caption Track** is already in Vietnamese (when source language is set to auto), I want the extension to detect the same-language match, skip redundant LLM translation, and offer attaching the existing Vietnamese track directly, so that I do not waste model tokens.
11. As a viewer whose **Subtitle Job** uses a **Soft Caption Track** on a long video (30–60+ minutes), I want the extracted cues to be partitioned into timed chunks matching my configured chunk duration and processed through the same parallel LLM translation workers, so that large caption tracks never exceed model context limits and show granular chunk progress.
12. As a viewer whose **Subtitle Job** ran from a **Soft Caption Track**, I want the resulting **Subtitle Track** to be cached per video, editable inline, navigable by clicking cues, toggleable between Vietnamese-only and bilingual display, and exportable as SRT/VTT/ASS inside the **Management Hub**, so that soft-caption jobs feel indistinguishable from ASR jobs.
13. As a viewer watching a video that has no usable **Soft Caption Track**, I want the **Subtitle Job** to fall back automatically to discovering a **Media Source**, extracting audio, running ASR, and translating without requiring a second click, so that starting Vietsub is always a single action.
14. As a viewer who finds a platform's auto-generated **Soft Caption Track** inaccurate or poorly timed, I want the existing "Chạy lại ASR" action in the **Management Hub** to bypass soft captions and force full audio extraction plus ASR, so that I can always upgrade to higher-accuracy Whisper transcription.
15. As a viewer watching international Bilibili (`bilibili.tv` / `b23.tv`), I want the platform media resolver to recognize international Bilibili stream endpoints alongside mainland Bilibili and reuse the Range-request fallback when overseas CDNs reject full non-Range fetches, so that audio extraction succeeds reliably.
16. As a viewer scrolling through a Douyin, TikTok, or Xiaohongshu single-page feed where multiple videos are preloaded simultaneously, I want the **Media Source** resolver to identify the currently active video rather than an adjacent prefetched item, so that generated subtitles match the video I am actually watching.
17. As a viewer watching an auto-advancing Douyin or TikTok feed whose signed media URLs expire quickly (returning HTTP 403 or 410), I want the extension to re-query the active page for a fresh **Media Source** before failing the **Subtitle Job**, so that feed transitions do not break subtitle generation.

### In-Player Controls & Quick Control Panel

18. As a viewer on an **Allowed Site** (Bilibili, international Bilibili, Douyin, TikTok, Xiaohongshu, YouTube), I want a compact **Player Control Anchor** mounted inside the video player's native control bar without clipping or pushing native player buttons, so that Vietsub feels built into the player.
19. As a viewer on a custom **Allowed Site** whose video player does not match a known control-bar layout, I want the **Player Control Anchor** to fall back gracefully to an unobtrusive corner anchor on the video frame, so that in-page controls remain reachable on any enabled site.
20. As a viewer, I want clicking the **Player Control Anchor** to enable/toggle Vietsub (and start a **Subtitle Job** automatically if no **Subtitle Track** is active for the current video), while its menu trigger or the `Alt+T` keyboard shortcut opens the **Quick Control Panel**, so that common actions never require leaving the video.
21. As a viewer, I want the **Player Control Anchor** and **Quick Control Panel** to display concise live status feedback (probing captions, extracting audio, translating, ready, or actionable error), so that I know immediately what the active **Subtitle Job** is doing without opening the **Management Hub**.
22. As a viewer in full-screen video mode, I want the **Player Control Anchor**, **Quick Control Panel** (`Alt+T`), and subtitle layer to remain visible and interactive inside the full-screen container, so that I can adjust subtitle settings without exiting full screen.
23. As a viewer using the **Quick Control Panel**, I want a one-click shortcut to open the **Management Hub** (Side Panel), so that I can jump directly to full cue editing, chunk retry, or SRT export whenever needed.
24. As a viewer watching a page with aggressive site CSS resets or dark/light themes, I want the **Player Control Anchor** and **Quick Control Panel** isolated inside Shadow DOM, so that host page styles never corrupt extension controls and extension styles never leak into the video site.

### Subtitle Presets, Layout & Cinema Dimmer

25. As a viewer, I want to choose among six named **Subtitle Presets** — `outline`, `box_outline` (default), `glass_box`, `cinema`, `cinema_outline`, and `light_box` — from either the **Quick Control Panel** or **Management Hub**, so that subtitles stay crisp across bright anime, dark films, and cluttered vertical feeds.
26. As a Vietnamese viewer, I want every **Subtitle Preset** to preserve diacritic-safe line spacing (`line-height: 1.38`), balanced wrapping within `72%` of the rendered video width, and clear visual hierarchy between Vietnamese text and secondary original text in bilingual mode, so that stacked Vietnamese accents never clip or collide.
27. As a viewer adjusting subtitle appearance in the **Quick Control Panel**, I want live controls for **Subtitle Preset**, font size, background opacity, bilingual vs Vietnamese-only mode, center lock (`Khóa giữa`), and position reset that sync immediately with the **Management Hub** and persist across tabs and reloads.
28. As a viewer dragging subtitles vertically to avoid hardcoded Chinese captions, I want a center-lock toggle (`Khóa giữa`) that keeps subtitles horizontally centered (`x = 50%`) while allowing vertical repositioning, so that dragging never leaves subtitles crooked.
29. As a viewer watching bright or busy video scenes, I want a **Cinema Dimmer** slider (`0–60%`) in the **Quick Control Panel** that dims the video surface underneath the subtitles and restores the original video brightness cleanly when toggled off, set to `0%`, or when leaving the page.

### PiP Stage (Floating Synchronized Player)

30. As a multitasking viewer, I want a **PiP Stage** button in the **Quick Control Panel** that pops the active video into a floating always-on-top window with synchronized Vietnamese or bilingual cues rendered using my current **Subtitle Preset**, so that I can keep watching while working in other tabs or apps.
31. As a viewer using the **PiP Stage**, I want basic transport controls (play/pause, seek bar, volume/mute, close) inside the floating window while keeping the original host player stable (preferring stream mirroring rather than ripping the host player's DOM node out of SPA frameworks), so that closing PiP returns playback seamlessly to Bilibili or Douyin.
32. As a viewer changing my **Subtitle Preset**, font size, opacity, or bilingual mode while the **PiP Stage** is open, I want those changes reflected live inside the floating window without closing and reopening it.
33. As a viewer on a browser environment or video stream where Document Picture-in-Picture or direct video stream mirroring is unavailable or blocked, I want the **PiP Stage** to fall back cleanly to a canvas-composited Picture-in-Picture stream (and display a clear Vietnamese notice if cross-origin media restrictions block canvas readback), so that failures degrade predictably instead of breaking playback.

### Interface Language Consistency

34. As a Vietnamese or English user, I want all new UI copy across the **Management Hub**, **Player Control Anchor**, **Quick Control Panel**, **PiP Stage**, and status notices to honor the active `VI | EN` locale toggle with Vietnamese as default and zero stray Chinese strings.

## Implementation Decisions

### Architectural Alignment

- **ADR-0001 (Hybrid Side Panel + In-Player Surface)**: Preserve the Chrome Side Panel as the **Management Hub** and mount the in-page viewing surface (**Player Control Anchor**, **Quick Control Panel**, enhanced subtitle layer, **Cinema Dimmer**, **PiP Stage**) on **Allowed Sites**. Do not add an action popup or separate Options page.
- **ADR-0002 (Dynamic Site Allowlist)**: Remove static blanket `<all_urls>` content-script declarations from the extension manifest and register/unregister content scripts dynamically via the Chrome Scripting API based on the active **Allowed Site** rules. Gate background `webRequest` media capture and `webNavigation` activation with the same allowlist matcher so non-allowed tabs never accumulate **Media Source** entries or execute main-world sniffing.
- **ADR-0003 (Soft-Caption-First Unified Pipeline)**: Introduce a `soft-caption` job pipeline mode alongside existing browser ASR jobs so normalized cues from a **Soft Caption Track** are partitioned into timed chunks (using the configured `chunkSeconds`) and executed through the existing chunked LLM translation pipeline (`sourceSegmentsByChunk`), sharing job status reporting, subtitle caching, bilingual rendering, inline editing, chunk retry, and SRT/VTT/ASS export.
- **Clean-room engineering**: Re-implement all inspired capabilities cleanly on Liusheng's existing module conventions and message protocol; zero copied code and zero external service endpoints from any third-party commercial extension.

### Modules Built or Modified

- **Site Allowlist module (new shared module)**:
  - Owns built-in **Allowed Site** definitions (`bilibili`, `douyin`, `youtube`, `tiktok`, `xiaohongshu`, `x-twitter`), hostname rule matching (exact host and subdomain suffix), local URL/domain extraction and validation (rejecting non-HTTP/internal schemes, stripping paths/queries/share text, deduplicating built-ins), and Chrome match-pattern generation.
  - Persists `allowedSiteIds` and `customAllowedSites` in `chrome.storage.local`.
- **Background Service Worker (modified)**:
  - Synchronizes dynamic registered content scripts on startup, install/update, and whenever **Allowed Site** settings change; provides an explicit message action to enable the active tab's domain (updates allowlist, refreshes dynamic script registration, and injects immediately into the active tab).
  - Gates `webRequest` media capture and page activation against the **Allowed Site** matcher; preserves local-file jobs unconditionally.
  - Extends **Subtitle Job** orchestration with a **Soft Caption Track** first step (configurable timeout ~2.5s, bypassed when the user triggers explicit ASR rerun): queries the active tab for platform soft captions, applies same-language `vi` short-circuit detection, chunks cues into `sourceSegmentsByChunk`, and dispatches directly into existing translation-only chunk execution; automatically falls back to **Media Source** extraction + ASR when probing returns no usable captions.
  - Handles new runtime messages from the **Player Control Anchor** and **Quick Control Panel** (toggle/start job for active tab, query lightweight job/overlay status, open **Management Hub** side panel on user gesture) and keeps the strict cross-context message contract synchronized.
- **Soft Caption Prober & Main-World Page Sniffer (modified/extended)**:
  - Adds platform-specific **Soft Caption Track** discovery for Bilibili (`.com`/`.tv` subtitle track metadata and JSON cue payload), YouTube (player response caption tracks, timedtext capture, and DOM text tracks), and generic HTML5 `<track>`/`textTracks` while strictly ignoring tracks marked with Liusheng's own native-cue class/label.
  - Normalizes cue timestamps, strips formatting artifacts, merges fragmented rolling cues cleanly, and reports detected source language metadata back to the Background Service Worker.
- **Platform Media Adapters & Resolver (modified/new)**:
  - Extends the Bilibili media adapter to recognize `bilibili.tv`, `b23.tv`, and international Bilibili CDN/playinfo structures alongside mainland Bilibili, continuing to rely on the offscreen Range-request fallback.
  - Adds a Short-Video Media Adapter covering Douyin (`douyin.com`, `iesdouyin.com`), TikTok (`tiktok.com`), and Xiaohongshu (`xiaohongshu.com`, `rednote.com`) plugged into the existing **Media Source** resolver chain: extracts the active video identifier from URL or active feed container attributes, filters out non-matching prefetched feed items, prioritizes audio/direct VOD streams, and triggers one fresh page re-query when media fetches return HTTP 403 or 410 due to expired signed URLs.
- **Viewing Preferences Storage Contract (extended)**:
  - Extends existing viewing settings in `chrome.storage.sync` (keeping existing keys `subtitleFontSize`, `subtitleBackgroundOpacity`, `subtitleOverlayEnabled`, `subtitleDisplayMode`, `captionPosition` unchanged for backward compatibility) with:
    - `subtitlePreset`: `"outline" | "box_outline" | "glass_box" | "cinema" | "cinema_outline" | "light_box"` (default `"box_outline"`)
    - `subtitleLockCenter`: boolean (default `true`)
    - `cinemaDimPercent`: integer clamped `0..60` (default `0`)
  - All viewing surfaces subscribe to `chrome.storage.onChanged` so updates from either the **Quick Control Panel** or **Management Hub** apply instantaneously to the in-page overlay and open **PiP Stage**.
- **Subtitle Overlay & Cinema Dimmer (modified)**:
  - Implements a single pure style-resolution helper mapping `(subtitlePreset, subtitleBackgroundOpacity)` to background, border, shadow, blur, primary Vietnamese text color/outline, and secondary original-text color/outline, shared between the in-page subtitle overlay and the **PiP Stage**.
  - Enforces Vietnamese `line-height: 1.38`, `<= 72%` frame width constraint, center-lock clamping (`x = 0.5` when `subtitleLockCenter` is enabled), and safe non-destructive **Cinema Dimmer** brightness adjustment on the active `<video>` element (saving and restoring any pre-existing inline filter on disable/cleanup).
- **Player Control Anchor & Quick Control Panel (new content modules)**:
  - Renders inside isolated Shadow DOM containers to prevent CSS bleed.
  - Platform selector table targets native right-control bars for Bilibili (`.com`/`.tv`), Douyin/TikTok/Xiaohongshu (`xgplayer` controls), and YouTube (standard & Shorts), with a minimal corner fallback rendered only when no dedicated bar matches on a custom **Allowed Site**.
  - Uses lightweight `MutationObserver` + resize/fullscreen syncing to survive SPA route transitions without leaking listeners or duplicating buttons.
  - Registers the `Alt+T` keyboard shortcut (ignoring keystrokes inside editable inputs/textareas/contenteditable elements) to toggle the **Quick Control Panel**.
  - Displays only high-frequency viewing controls (Vietsub toggle/start + status badge, 6 **Subtitle Presets**, font size, background opacity, bilingual toggle, center lock + reset position, **Cinema Dimmer**, **PiP Stage** button, and "Open Management Hub" button).
- **PiP Stage Controller (new content module)**:
  - Primary mode: opens a Document Picture-in-Picture window when supported, mirrors the active `<video>` via `captureStream()` (avoiding destructive DOM reparenting of host SPA players), synchronizes play/pause/seek/volume state bidirectionally with the source video, and renders active cues using the shared **Subtitle Preset** resolver.
  - Fallback mode: if Document Picture-in-Picture is unsupported or stream mirroring fails, falls back to a canvas-composited Picture-in-Picture stream painting video frames and styled subtitles; if cross-origin canvas readback throws a security error, cleans up gracefully and surfaces a localized Vietnamese/English notice in the **Quick Control Panel**.
  - Guarantees full teardown (stopping mirrored tracks/timers, closing PiP listeners, restoring host state) when the user closes the PiP window, navigates away, or reloads the extension.
- **Management Hub UI (modified)**:
  - Adds a compact **Allowed Sites** section in Settings (built-in toggles, one-click "Enable current site" action when viewing a non-allowed site, custom domain input + list with per-domain toggle/delete) and exposes the **Subtitle Preset**, center-lock, and **Cinema Dimmer** controls alongside existing font-size/opacity controls, fully localized for `VI | EN` only.

## Testing Decisions

### What Makes a Good Test

- Tests assert **external observable behavior** across module boundaries (inputs/messages/storage/DOM events -> resulting jobs, registered scripts, resolved media plans, rendered cues, applied styles, and PiP state transitions) rather than internal helper names or private variables.
- Every new non-trivial branch (allowlist matching & validation, soft-caption chunking & fallback, short-video active-item filtering & 403 refresh, preset paint resolution, center-lock clamping, dimmer filter restoration, PiP fallback/cleanup) is covered by deterministic Node tests with zero live network calls.
- All 220 existing automated extension tests continue passing with zero regressions.

### Agreed Testing Seams & Modules Covered

1. **Seam 1 — Background Service Worker & Contract Harness** (extending existing Service Worker lifecycle/candidate VM harness, Media Source resolver fixture suite, cross-context message contract suite, and manifest/locale consistency tests):
   - **Site Allowlist & dynamic script lifecycle**: verifies built-in matching, custom URL normalization/rejection, dynamic `chrome.scripting.registerContentScripts` updates, one-click current-site activation, and `webRequest` suppression on non-allowed tabs (confirming zero captured **Media Sources** for unrelated work tabs).
   - **Soft-Caption-First Subtitle Job lifecycle**: verifies probing order (Bilibili CC, YouTube timedtext, HTML5 `<track>`), exclusion of extension-owned tracks, same-language Vietnamese short-circuit, chunked handoff into `sourceSegmentsByChunk` translation pipeline, automatic fallback to ASR when no soft captions exist, and explicit ASR rerun bypass.
   - **Platform Media Adapters**: fixture-driven tests for international Bilibili (`bilibili.tv`) and Douyin/TikTok/Xiaohongshu active-video filtering plus 403/410 fresh-query retry.
   - **Message & Manifest Contracts**: verifies all new `FUGUANG_*` message types match strictly between senders and handlers, manifest contains no static `<all_urls>` content scripts, and all new UI strings exist cleanly in `vi` and `en` locales with no leftover Chinese strings.
2. **Seam 2 — Content Viewing Surface Harness** (extending the existing Content Subtitle Overlay VM DOM harness and property tests):
   - **Subtitle Presets, Layout & Cinema Dimmer**: verifies all six **Subtitle Presets**, Vietnamese `line-height: 1.38`, `chrome.storage.sync` live synchronization, center-lock (`x = 50%`) drag clamping, and **Cinema Dimmer** brightness application plus original filter restoration on disable/unmount.
   - **Player Control Anchor & Quick Control Panel**: verifies mounting inside mocked Bilibili/Douyin/YouTube control bars without duplicating nodes, corner fallback on unmatched custom hosts, `Alt+T` toggle behavior (and suppression inside text inputs), and status/action messaging.
   - **PiP Stage**: verifies Document PiP open/cue-sync/preset-update/teardown flow, fallback transition to Canvas PiP when Document PiP or stream capture is unavailable, and graceful CORS-taint error recovery.
3. **Real Chromium Smoke Verification** (outside Node VM unit seams, extending existing live browser verification practice):
   - Verify live on real Chromium (via ShardBrowser) against one real Bilibili video and one real Douyin video to prove real Shadow DOM player-bar placement, SPA feed video switching, and live Document PiP + `captureStream()` behavior that fake DOM tests cannot guarantee.

## Out of Scope

- **TTS voice dubbing**: Edge/Google TTS speech synthesis, timeline dubbing scheduler, audio ducking, and pronunciation dictionary (explicitly deferred; Vietsub-only).
- **Free no-key machine translators**: Google GTX, Edge Translate, Bing, Yandex, MyMemory, and Chrome built-in translator fallback (users rely on BYOK LLM translation).
- **Live / DRM tab audio capture**: `chrome.tabCapture`, offscreen PCM AudioWorklet, and real-time VAD streaming for livestreams or DRM-encrypted streams (deferred to a future phase if needed).
- **In-page Video Pinner**: Secondary in-tab corner mini-player (redundant with **PiP Stage**).
- **Popup + Options Studio rewrite**: Replacing the Chrome Side Panel **Management Hub** with a browser-action popup and separate Options Studio page.
- **Commercial third-party integration**: Copying proprietary source code, licensing checks, or connecting to `selltool.vn` endpoints.
- **Moving the repository**: Relocating the workspace out of the current local repository before implementation.

## Further Notes

- **Highest technical risks to validate early**:
  1. **Douyin SPA feed disambiguation & URL TTL**: Douyin feeds preload several adjacent `<video>` elements simultaneously and sign stream URLs with short lifetimes; real-browser verification on an active Douyin feed is essential when implementing the Short-Video Media Adapter.
  2. **Document PiP `captureStream()` cross-origin tainting**: Some video hosts serve media without CORS headers, which can block `captureStream()` or canvas readback; the **PiP Stage** must detect failures deterministically and surface a clear localized message without disrupting main video playback.
- **Domain terminology**: All subsequent tickets, tests, and code reviews must follow the canonical terms in `GLOSSARY.md` and respect ADRs 0001–0003.
