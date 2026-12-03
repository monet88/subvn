# 03: Soft-Caption-First Subtitle Job (YouTube, Bilibili & HTML5)

**What to build:** Upgrade **Subtitle Job** startup so it probes for an existing **Soft Caption Track** (Bilibili `.com`/`.tv` CC, YouTube player captions/timedtext/DOM text tracks, or HTML5 `<track>`/`textTracks`) within a short timeout (~2.5s) before falling back to audio extraction and ASR (ADR-0003). When a usable **Soft Caption Track** is found, its cues are normalized, partitioned into timed chunks matching `chunkSeconds`, and fed straight into the existing chunked LLM translation pipeline (`sourceSegmentsByChunk`), skipping Web FFmpeg and ASR while preserving per-video caching, inline cue editing, bilingual display, chunk retry, and SRT/VTT/ASS export. Already-Vietnamese tracks skip redundant LLM translation when source language is auto, and the existing "Chạy lại ASR" action always bypasses soft captions.

**Blocked by:** None (can start immediately)

**Status:** claimed

- [ ] Starting a **Subtitle Job** probes the active tab for a **Soft Caption Track** in priority order (Bilibili `.com`/`.tv`, YouTube timedtext/player tracks/DOM tracks, generic HTML5 `<track>`/`textTracks`) within a short timeout (~2.5s) and reports a localized probing status (`VI | EN`).
- [ ] The HTML5/DOM caption probe strictly ignores tracks injected by Liusheng Vietsub itself so it never re-reads or re-translates its own rendered **Subtitle Track**.
- [ ] Extracted soft cues are normalized (cleaned text, valid timestamps, merged fragmented rolling lines) and partitioned into timed chunks using the user's configured `chunkSeconds` before entering the existing chunked LLM translation pipeline (`sourceSegmentsByChunk`), so long videos translate across parallel workers without overflowing context limits.
- [ ] When source language is set to auto and the detected **Soft Caption Track** language is already Vietnamese (`vi`), the job short-circuits redundant LLM translation and makes the native Vietnamese track immediately available to attach with a localized notice.
- [ ] A **Subtitle Track** produced from a **Soft Caption Track** supports identical **Management Hub** capabilities as an ASR job: per-video caching, click-to-seek cue list, inline editing, Vietnamese-only vs bilingual toggle, chunk retranslation, and SRT/VTT/ASS export.
- [ ] When no usable **Soft Caption Track** is found within the probe window, the **Subtitle Job** automatically continues into **Media Source** audio extraction, ASR, and translation without requiring a second user click.
- [ ] Triggering "Chạy lại ASR" in the **Management Hub** explicitly bypasses soft-caption probing and runs full audio extraction plus ASR.
- [ ] Seam 1 automated tests verify probing priority, exclusion of extension-owned tracks, same-language Vietnamese skip, multi-chunk soft-caption translation handoff, automatic ASR fallback, explicit ASR rerun bypass, message contract sync, and all existing tests pass (`npm test`).
