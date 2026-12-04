# Open-Source Real-Time Video Subtitle/Dubbing Extensions & Media Resolution Research

Research benchmark for **SubVN** comparing open-source browser extensions, extension+server pipelines, and YouTube SABR/PO-token resolvers, ranked by GitHub stars (verified via GitHub REST API on 2026-12-03).

---

## 1. Ranked Comparison Table

| Rank | Repository | Stars | Last Commit (`pushed_at`) | Stack | How It Gets Media (One-Liner) |
|---:|---|---:|---|---|---|
| 1 | [FluentRead/FluentRead](https://github.com/FluentRead/FluentRead) | 11,299 | 2026-12-03 | TypeScript (WXT, MV3) | `MAIN`-world Bilibili `player.getManifest()` bridge for native captions; `tabCapture` PCM16 WAV POST to local ASR. |
| 2 | [asbplayer/asbplayer](https://github.com/asbplayer/asbplayer) | 1,550 | 2026-12-03 | TypeScript (MV3) | `chrome.tabCapture.getMediaStreamId` in offscreen document (or `captureStream()` fallback) directly from the playing tab. |
| 3 | [Brainicism/bgutil-ytdlp-pot-provider](https://github.com/Brainicism/bgutil-ytdlp-pot-provider) | 932 | 2026-12-03 | TypeScript, Python | Local HTTP server (port 4416) running BotGuard VM to mint YouTube GVS PO tokens for `yt-dlp`. |
| 4 | [imsyy/yt-dlp-gui](https://github.com/imsyy/yt-dlp-gui) | 789 | 2026-10-24 | Rust, Vue (Tauri) | Local `yt-dlp` sidecar resolving YouTube, Bilibili, and TikTok streams on desktop. |
| 5 | [EllyVR/VRCVideoCacher](https://github.com/EllyVR/VRCVideoCacher) | 328 | 2026-12-03 | C#, Deno | `yt-dlp -J` extracts `_sabr_config` + `bgutil` PO token, then a first-party C# SABR POST loop restreams seekable HLS. |
| 6 | [biuworks/bilibili-digest](https://github.com/biuworks/bilibili-digest) | 188 | 2026-11-21 | JavaScript (MV3) | Reads Bilibili player subtitle tracks/APIs in-browser for bilingual display and AI chaptering. |
| 7 | [msmahdinejad/avorythm](https://github.com/msmahdinejad/avorythm) | 90 | 2026-12-02 | JavaScript, Python | Captures live browser/desktop audio and streams to local/cloud speech-to-speech & captioning pipeline. |
| 8 | [jim60105/bgutil-ytdlp-pot-provider-rs](https://github.com/jim60105/bgutil-ytdlp-pot-provider-rs) | 83 | 2026-07-31 | Rust | Rust port of `bgutil-ytdlp-pot-provider` generating YouTube GVS PO tokens for `yt-dlp`. |
| 9 | [coletdjnz/yt-dlp-getpot-wpc](https://github.com/coletdjnz/yt-dlp-getpot-wpc) | 80 | 2026-11-13 | Python | Launches Chromium via `nodriver` on `youtube.com` and invokes `WebPoClient` in-page to mint GVS PO tokens. |
| 10 | [kangchainx/video-text-chrome-extension](https://github.com/kangchainx/video-text-chrome-extension) | 63 | 2026-08-23 | TypeScript, Python | MV3 extension (`cookies` + `nativeMessaging`) sending URLs to local `faster-whisper` Python host. |
| 11 | [anpc849/real-time-video-subs](https://github.com/anpc849/real-time-video-subs) | 23 | 2026-10-19 | Python, JavaScript | YouTube watch URL → FastAPI `yt-dlp`; MSE `blob:` sites → 128-byte `fetch`/`XHR`/`appendBuffer` fingerprinting + `ffmpeg` with `Referer`. |
| 12 | [FriansTom/SubLingo](https://github.com/FriansTom/SubLingo) | 9 | 2026-12-01 | JavaScript (MV3) | Reads native site captions (YouTube/Bilibili/Douyin/Twitch) or falls back to `tabCapture` + in-browser Transformers.js Whisper. |
| 13 | [xignoe/videoTranslatorExtenstion](https://github.com/xignoe/videoTranslatorExtenstion) | 9 | 2026-11-09 | JavaScript (MV3) | `tabCapture` → offscreen `AudioWorklet` (16 kHz mono + speaker passthrough) → WebGPU/WASM Whisper Worker. |
| 14 | [madebyhappy/happysubs](https://github.com/madebyhappy/happysubs) | 2 | 2026-11-21 | JavaScript (MV3) | Extracts platform caption tracks (YouTube, Bilibili, Vimeo, Zoom) with local AI audio recognition fallback. |
| 15 | [ElvisOkereke/Auto_Subtitle_Translate_Extension](https://github.com/ElvisOkereke/Auto_Subtitle_Translate_Extension) | 0 | 2026-11-24 | TypeScript (MV3) | `MAIN`-world `SourceBuffer.appendBuffer` tap on YouTube for 23–38s read-ahead demuxing + `tabCapture` offscreen Whisper fallback. |

---

## 2. Deep-Dive: Media Resolution & Download Techniques

### 2.1 FluentRead/FluentRead (11,299 ★) — Read-Only Bilibili Player Identity Bridge + Loopback ASR

FluentRead avoids `fetch`/`XHR` monkey-patching and CDN downloading altogether by separating **platform identity extraction** from **audio capture**:

- **Bilibili (`MAIN` world read-only bridge):**
  - [entrypoints/bilibiliCaptionBridge.content.ts](https://raw.githubusercontent.com/FluentRead/FluentRead/main/entrypoints/bilibiliCaptionBridge.content.ts) injects `startBilibiliCaptionBridgeApp` at `document_start` in `world: 'MAIN'`.
  - [src/features/video-subtitle/content/bilibiliCaptionBridge.ts](https://raw.githubusercontent.com/FluentRead/FluentRead/main/src/features/video-subtitle/content/bilibiliCaptionBridge.ts) listens for `window.postMessage` (`fluent-read:bilibili-caption-manifest:request`), reads `window.player?.getManifest?.()` to extract `bvid`, `aid`, `cid`, `epId`, and `seasonId`, validates `event.source === page` and `event.origin === page.location.origin`, and returns `cid` to the isolated world. The isolated world then fetches caption JSON directly with valid session context—no `Referer` spoofing or media-segment downloading needed.
- **Fallback ASR (`tabCapture` → local HTTP WAV):**
  - When no native captions exist, [src/features/video-subtitle/background/nativeTranscription.ts](https://raw.githubusercontent.com/FluentRead/FluentRead/main/src/features/video-subtitle/background/nativeTranscription.ts) encodes 16 kHz mono PCM16 into an in-memory RIFF/WAV `Blob` (`pcmWav`, capped at 30s) and `POST`s it to a strictly loopback vLLM/Qwen-ASR endpoint (`http://127.0.0.1.../v1/audio/transcriptions`) with `credentials: 'omit'`, `redirect: 'error'`, and `Retry-After` backoff.

### 2.2 asbplayer/asbplayer (1,550 ★) — Dual `tabCapture` Offscreen & `captureStream` Audio Capture

Rather than resolving YouTube SABR URLs or Bilibili DASH segments, `asbplayer` treats the browser's already-authenticated `<video>` playback as the media source:

- **Offscreen `tabCapture` path:** [extension/src/services/audio-recorder-delegate.ts](https://raw.githubusercontent.com/asbplayer/asbplayer/main/extension/src/services/audio-recorder-delegate.ts) defines `OffscreenAudioRecorder`, which calls `browser.tabCapture.getMediaStreamId({ targetTabId: tabId })` and forwards the `streamId` to an offscreen document (`ensureOffscreenAudioServiceDocument()`). Because Chrome's tab audio pipeline already decrypted/decoded the MSE/SABR/Bilibili stream, YouTube 403s and `Referer` checks never apply.
- **Fallback `captureStream` path:** In the same file, `CaptureStreamAudioRecorder` delegates recording directly to the content script (`extension-to-video` message `start-recording-audio`), useful when `activeTab` permission isn't granted, though subject to CORS tainting on cross-origin `<video>` elements.
- **State/concurrency guard:** [extension/src/services/audio-recorder-service.ts](https://raw.githubusercontent.com/asbplayer/asbplayer/main/extension/src/services/audio-recorder-service.ts) tracks `currentRecordRequestId` and explicitly surfaces `StartRecordingErrorCode.noActiveTabPermission` (prompting the user) and `StartRecordingErrorCode.drmProtected`.

### 2.3 Brainicism/bgutil-ytdlp-pot-provider (932 ★) & coletdjnz/yt-dlp-getpot-wpc (80 ★) — YouTube PO-Token Generation

YouTube's `web` client enforces **Proof-of-Origin (PO) Tokens** for GVS/SABR streams; without a valid token, `googlevideo.com` URLs return HTTP 403. Two OSS patterns exist:

1. **BotGuard VM HTTP Server (`bgutil-ytdlp-pot-provider`):**
   - [server/src/main.ts](https://raw.githubusercontent.com/Brainicism/bgutil-ytdlp-pot-provider/master/server/src/main.ts) runs an Express server (default port `4416`) that explicitly blocks browser-originated requests (`Origin` header or `Sec-Fetch-Site: cross-site` → HTTP 403).
   - [plugin/yt_dlp_plugins/extractor/getpot_bgutil_http.py](https://raw.githubusercontent.com/Brainicism/bgutil-ytdlp-pot-provider/master/plugin/yt_dlp_plugins/extractor/getpot_bgutil_http.py) (`BgUtilHTTPPTP`) extracts the BotGuard challenge from `request.video_webpage`, computes `get_webpo_content_binding(request)[0]`, and `POST`s `{ challenge, content_binding, innertube_context, proxy }` to `/get_pot`, returning `PoTokenResponse(po_token=...)`.
2. **Real-Browser `WebPoClient` Minting (`yt-dlp-getpot-wpc`):**
   - [yt_dlp_plugins/extractor/getpot_wpc.py](https://raw.githubusercontent.com/coletdjnz/yt-dlp-getpot-wpc/main/yt_dlp_plugins/extractor/getpot_wpc.py) launches a real Chromium instance via `nodriver` (`launch_browser`), navigates to `youtube.com`, and executes `mint_po_token(tab=self._browser.main_tab, content_binding=...)` using YouTube's own `WebPoClient` in the browser. Slower (`preference = -100`), but immune to BotGuard VM emulation drift.

### 2.4 EllyVR/VRCVideoCacher (328 ★) — First-Party SABR Client + Managed `bgutil` + Seekable HLS Restream

`VRCVideoCacher` is the cleanest reference for **owning the YouTube SABR protocol** in a local companion process:

- **One-shot `yt-dlp -J` extraction:** [VRCVideoCacher/Services/Sabr/SabrExtractor.cs](https://raw.githubusercontent.com/EllyVR/VRCVideoCacher/main/VRCVideoCacher/Services/Sabr/SabrExtractor.cs) runs `yt-dlp -J` once purely as a link extractor, filtering `formats` where `protocol == "sabr"` and client is `web`. It reads `_sabr_config` (`video_playback_ustreamer_config`, `client_info`, `po_token`, `live_status`, `target_duration_sec`).
- **Auto-provisioned `bgutil` + Premium bypass:** [VRCVideoCacher/Services/Sabr/BgUtilPotProvider.cs](https://raw.githubusercontent.com/EllyVR/VRCVideoCacher/main/VRCVideoCacher/Services/Sabr/BgUtilPotProvider.cs) bundles and supervises the `bgutil` server under Deno. Crucially, `SabrExtractor.cs` checks `IsPremiumStream(streamingUrl)` (`ctier` tag) and latches `_accountIsPremium = true` so subsequent extractions skip `bgutil` completely (per YouTube's `not_required_for_premium` rule).
- **Direct SABR POST loop → Seekable HLS VOD:** [VRCVideoCacher/Services/Sabr/SabrClient.cs](https://raw.githubusercontent.com/EllyVR/VRCVideoCacher/main/VRCVideoCacher/Services/Sabr/SabrClient.cs) implements YouTube's protobuf-over-POST SABR loop (`DownloadCoreAsync`), handling `RELOAD_PLAYER_RESPONSE`, VOD ad backoffs (`_sabrContextUpdates` / `_pendingBackoffMs`), and `sidx`/Cues parsing (`SegmentIndexAsync`) so [SabrRestreamService.cs](https://raw.githubusercontent.com/EllyVR/VRCVideoCacher/main/VRCVideoCacher/Services/Sabr/SabrRestreamService.cs) can publish a complete HLS playlist with `#EXT-X-ENDLIST` after a single round-trip and restart fetches at arbitrary seek offsets.

### 2.5 ElvisOkereke/Auto_Subtitle_Translate_Extension (0 ★) & anpc849/real-time-video-subs (23 ★) — MSE `SourceBuffer.appendBuffer` Interception

Two contrasting ways to defeat `blob:` MSE URLs without `yt-dlp`:

- **Network-URL Fingerprinting (`anpc849/real-time-video-subs`):**
  - [extension/page_hook.js](https://raw.githubusercontent.com/anpc849/real-time-video-subs/main/extension/page_hook.js) runs at `document_start` in `MAIN` world, wrapping `URL.createObjectURL` (`msByBlob`), `MediaSource.prototype.addSourceBuffer` (`buffersOf`), `SourceBuffer.prototype.appendBuffer`, `window.fetch`, and `XMLHttpRequest.prototype.open`.
  - It computes a 128-byte FNV-1a + 4-byte prefix fingerprint (`fp = h + ":" + u8[0..3]`) on both incoming `fetch`/`XHR` media responses and `appendBuffer` payloads, resolving `blob:` → exact audio/video CDN URLs, then hands URLs + `Referer` to [server/rtsubs/server.py](https://raw.githubusercontent.com/anpc849/real-time-video-subs/main/server/rtsubs/server.py) (`ffmpeg -headers "Referer: ..."`). For YouTube, it skips MSE fingerprinting and passes the watch URL to `yt-dlp` (`"format": "ba/b"`).
- **In-Page MSE Read-Ahead Demuxing (`Auto_Subtitle_Translate_Extension`):**
  - [manifest.json](https://raw.githubusercontent.com/ElvisOkereke/Auto_Subtitle_Translate_Extension/main/manifest.json) injects `mseTap.js` at `document_start` in `world: "MAIN"` on `*://*.youtube.com/*`. Per [docs/superpowers/decisions/2026-11-12-read-ahead.md](https://raw.githubusercontent.com/ElvisOkereke/Auto_Subtitle_Translate_Extension/main/docs/superpowers/decisions/2026-11-12-read-ahead.md), wrapping `SourceBuffer.prototype.appendBuffer` captures YouTube's buffered media **23–38 seconds ahead of `currentTime`** with zero extra network requests and zero PO-token issues.
  - [src/audio/readAhead/audioReadAhead.ts](https://raw.githubusercontent.com/ElvisOkereke/Auto_Subtitle_Translate_Extension/main/src/audio/readAhead/audioReadAhead.ts) receives 16 kHz PCM chunks via `window.postMessage` in the isolated world, enforces a token-bucket rate limit (`BUCKET_SECONDS = 120`, `MAX_AHEAD_SECONDS = 100`, overlap rejection) against spoofed page messages, and automatically falls back to [src/offscreen.ts](https://raw.githubusercontent.com/ElvisOkereke/Auto_Subtitle_Translate_Extension/main/src/offscreen.ts) (`chrome.tabCapture` + 16 kHz `AudioContext` + VAD) whenever read-ahead lead drops below `HEALTHY_DOWN_SECONDS = 1`.

---

## 3. What to Steal for SubVN (Ranked by Fit)

1. **In-Page MSE `SourceBuffer.appendBuffer` Audio Tap (from `Auto_Subtitle_Translate_Extension`) — Highest Fit for Pure-Browser YouTube/Bilibili**
   - SubVN currently fails on YouTube because offscreen `fetch()` triggers SABR/PO-token 403s. Tapping `SourceBuffer.prototype.appendBuffer` in `world: "MAIN"` captures the exact audio bytes YouTube's own player already authenticated and buffered (20–38s ahead of playback), requiring **no `yt-dlp`, no PO-token server, and no duplicate bandwidth**.
   - Steal `AudioReadAhead`'s token-bucket + overlap validation on `window.postMessage` and its automatic `tabCapture` fallback when a player uses an unsupported codec or DRM.
2. **Dual `tabCapture` Offscreen + `AudioContext` Resampling (from `asbplayer` & `videoTranslatorExtenstion`) — Highest Fit for Universal Fallback**
   - For DRM sites, live streams, or non-MSE players, `chrome.tabCapture.getMediaStreamId` → offscreen `AudioContext` (native playback passthrough + 16 kHz mono analysis) works across 100% of tabs without touching CDN URLs or `Referer` headers.
3. **`MAIN`-World Read-Only Player Identity Bridge (from `FluentRead`) — Best Fit for Bilibili Native Captions**
   - Before downloading or transcribing Bilibili audio, query `window.player.getManifest()` via a `world: "MAIN"` `postMessage` bridge (origin-checked) to grab `bvid`/`cid` and check for existing AI/CC tracks in milliseconds.
4. **Companion `bgutil` PO-Token + `yt-dlp -J` SABR Extractor (from `VRCVideoCacher` & `bgutil-ytdlp-pot-provider`) — Best Fit If SubVN Keeps Server-Side Full-File Download**
   - If SubVN needs full ahead-of-time audio download (for Demucs/FunASR batching or offline dubbing) rather than streaming playback-rate capture, offscreen `fetch()` will remain brittle on YouTube. Pair a local companion server with `yt-dlp` + `bgutil-ytdlp-pot-provider` (plus `IsPremiumStream` bypass and `UnavailableVideoCache` to avoid bot-check loops).
5. **128-Byte FNV-1a `appendBuffer` ↔ `fetch`/`XHR` Fingerprinting (from `anpc849/real-time-video-subs`) — Best Fit for Douyin/Bilibili Companion Downloads**
   - When passing a CDN URL to a local `ffmpeg`/HTTP downloader on non-YouTube MSE sites, `page_hook.js`'s 128-byte fingerprint reliably maps `blob:` `<video>` elements back to the exact audio-bearing DASH/MP4 URL without guessing from page-wide network logs.

---

**Skipped / Unverified:** `Auto_Subtitle_Translate_Extension`'s `mseTap.js` behavior was verified from `manifest.json`, `audioReadAhead.ts`, and `docs/superpowers/decisions/2026-11-12-read-ahead.md` (raw `src/mseTap.main.ts` returned 404). Risk: star counts and `pushed_at` timestamps reflect GitHub API state on 2026-12-03 and will drift over time.
