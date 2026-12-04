# Design: YouTube audio via in-page MSE tap (read-ahead), replacing URL download

Status: proposal · 2026-12-03
Research basis: `docs/research-oss-realtime-sub-extensions.md` (repos ranked, techniques verified)
Reference implementation: `scratch/Auto_Subtitle_Translate_Extension` (read-only clone; source of the borrowed technique)

## Problem

SubVN downloads media by replaying sniffed CDN URLs (offscreen fetch + DNR Referer rules). This
works on Bilibili/Douyin but fails on YouTube: `googlevideo.com/videoplayback` URLs are
SABR/PO-token protected and single-use — replaying even a fresh captured URL from the page's own
context returns `403 text/plain` (verified 2026-12-03). Fixing this with yt-dlp/PO-token
infrastructure means adding a local server; the alternative is to stop re-fetching the audio at all.

## Borrowed technique (from Auto_Subtitle_Translate_Extension, verified in source)

A `world: "MAIN"` content script at `document_start` wraps the MSE plumbing:

1. `URL.createObjectURL` → map blob: URL → `MediaSource` (`mseTap.main.ts:39-44`).
2. `MediaSource.prototype.addSourceBuffer` → per-`SourceBuffer` track record: mime, container
   (fMP4/WebM), codec parsed from the mime string, init segment, appended fragments with
   demuxed sample times (`addSourceBuffer` hook, lines 90-149; `trackRegistry.ts`).
3. `SourceBuffer.prototype.appendBuffer` → capture each appended buffer, demux
   (`fragmentPicker.ts` + `fmp4.ts`/`webm.ts`), retain fragments in a bounded window
   (`RETAIN_BYTES` 48 MB, `PAST_SECONDS` 5).
4. Audio session: feeds retained encoded fragments to a WebCodecs `AudioDecoder`
   (`codec`, `sampleRate`, `numberOfChannels`, `description` from the init segment), resamples to
   16 kHz mono (`Resampler16k`), buffers exactly 1 s of samples, and posts
   `{ astAudio: true, t: <videoTime>, pcm }` to the page via `window.postMessage` with a
   transferable buffer (`AudioSession.onData/flush`, lines 389-438).
5. Isolated world (`audioReadAhead.ts`) validates every message before spending ASR work on it:
   - chunk length 0.02–1.25 s; `t` within `[currentTime - 2s, currentTime + 100s]`;
   - no overlap with already-accepted spans (>0.05 s intersection rejected);
   - token bucket: 120 s budget, refills 4 s-of-audio per real second, ≥0.25 s per message;
   - `event.source === window` plus reset throttling (≥2 s between resets).
6. Fallback: if accepted-audio lead drops below 1 s (`HEALTHY_DOWN_SECONDS`), hand over to
   `chrome.tabCapture` offscreen capture; resume tap at ≥3 s lead.

Measured on real YouTube (their ADR + E2E artifact): YouTube buffers 23–38 s ahead of
`currentTime`; the tap decoded 1,150 AV1 frames in the first 3 s — lead is bounded by YouTube's
player buffer, not by decoding. Zero extra network bytes, zero PO-token involvement, because the
bytes were fetched by YouTube's own authenticated player.

## How it slots into SubVN

SubVN's pipeline is: SW candidates → offscreen download → Web FFmpeg wasm (extract audio,
segment speech) → offscreen ASR per chunk → cues → sidepanel/cache.

Least-change integration: **replace the download step's data source, keep everything after it.**

```mermaid
flowchart LR
  tap[MAIN-world mseTap<br/>AudioDecoder + Resampler16k] -->|postMessage pcm chunks| iso[Isolated content script<br/>plausibility + token bucket]
  iso -->|runtime message| sw[Service worker<br/>PCM collector per job]
  sw -->|WAV buffer| ff[Offscreen Web FFmpeg<br/>existing extract + segment]
  ff --> asr[Offscreen ASR executor<br/>existing chunks -> cues]
```

- New content script `content/mse-tap.js` (MAIN world, `document_start`), YouTube-only at first
  (later any MSE site where URL download failed).
- New isolated-world relay (can live inside `page-sniffer.js` or a sibling) applying the same
  validation constants, forwarding chunks to the SW via the existing
  `FUGUANG_PAGE_SNIFFER_MEDIA` message channel.
- SW: a PCM collector keyed by job/tab, merging chunks in video-time order, gap-tolerant;
  when the job reaches the extract step and the source is `mse-tap`, hand the collector a
  synthesized WAV (16 kHz mono PCM16) as `file.buffer` to the existing
  `OFFSCREEN_WEB_FFMPEG_EXTRACT_AUDIO` flow instead of a downloaded URL.
- Seek handling: tap resets on seek outside decoded range and posts `astAudioReset`; collector
  marks a discontinuity. SubVN's preload starts at the playhead, matching its
  "Tiến độ phụ đề · đang chờ đoạn đầu tiên" flow — chunks from the playhead onward suffice.
- Ads: the reference skips appends while `.ad-showing`; copy that check.
- Keep the URL-download path untouched for non-MSE sites and as fallback; the tap is a new
  source kind on `media-asset-model` (e.g. `source: "mse-tap"`), so a failed tap can fall back
  to today's candidate list (and its Vietnamese 403 error).

## Differences from the reference worth deciding

| Point | Reference | Proposal for SubVN | Why |
|---|---|---|---|
| Output | PCM chunks straight into Whisper | PCM → WAV → existing Web FFmpeg segmentation | reuses SubVN's VAD-less chunker, cache store, cue format unchanged |
| Codec coverage | fMP4 + WebM/Opus, VP9-in-WebM left untapped | same, plus graceful fallback to URL path | YouTube serves opus webm or fmp4 depending on client; both demuxers exist in reference (`fmp4.ts`, `webm.ts`) |
| Trigger | subtitle mode toggle | activate on `startPreload` for YouTube jobs | SubVN is preload-driven; tap only needs to run while a job is active |
| Decoder queue | decodeQueueSize ≤ 32, dequeue backpressure | same | prevents unbounded memory on 2× speed |
| Message trust | token bucket + window + overlap | same constants | page scripts can spoof `postMessage`; SubVN already treats page data as untrusted (sniffer revision flag) |

## Risks

- **Codec drift**: YouTube can serve AV1-only or codecs the browser's WebCodecs cannot decode;
  the tap must detect unsupported codecs (`checkSupport`) and fall back to the URL path, whose
  current failure mode is a clear 403 message.
- **Ads/pre-roll**: appends during `.ad-showing` belong to the ad; skipping by DOM class works
  on YouTube today but is a selector that can rot — gate on `MediaSource` re-configuration
  (new init segment) as the primary signal, DOM class as secondary.
- **Live streams / premieres**: SABR live behaves differently; out of scope for v1 (same as
  reference).
- **MAIN-world injection**: SubVN currently avoids MAIN-world scripts; the tap must be
  idempotent (`window.__fuguangMseTap` revision guard, mirroring `page-sniffer.js`'s pattern)
  and isolated from page tampering by the isolated-world validation above.

## Alternatives rejected

- **yt-dlp + bgutil PO-token server** (`bgutil-ytdlp-pot-provider`, 932★): correct when a local
  server already exists (full-file download, offline dubbing). SubVN is pure-browser today;
  adding a companion process for preload subtitles contradicts its zero-install model.
- **`chrome.tabCapture` as primary**: universal but captures post-mix tab audio (background
  music, ducked system sounds) and needs the tab audible; weaker ASR input than the clean
  audio track the tap decodes. Kept as fallback only.
