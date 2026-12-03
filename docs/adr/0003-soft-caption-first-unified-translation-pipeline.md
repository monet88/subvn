# Soft-Caption-First Acquisition Reusing the Chunked Translation Pipeline

When starting a **Subtitle Job**, we first probe for a usable **Soft Caption Track** (Bilibili CC, YouTube timedtext, or HTML5 `<track>`/`textTracks` excluding our own injected track) within a short timeout (~2.5s) and, when found, partition its cues into timed chunks and feed them into Liusheng's existing chunked LLM translation job pipeline (`sourceSegmentsByChunk`), skipping Web FFmpeg extraction and ASR completely. When no usable soft captions exist — or when the user explicitly triggers ASR rerun — the job falls back to the existing **Media Source** extraction and ASR pipeline.

## Considered Options

- **Separate real-time cue-by-cue translator for soft captions (TransVideo pattern)**: Lower time-to-first-cue for short clips, but duplicates translation orchestration, loses surrounding context needed for natural Vietnamese phrasing, and bypasses Liusheng's durable job cache, chunk retry, inline editing, and SRT export.
- **ASR-only (status quo)**: Uniform pipeline, but wastes ASR quota and extraction latency on Bilibili/YouTube videos that already ship clean timed captions.

## Consequences

- Both **Soft Caption Track** jobs and ASR jobs produce the exact same **Subtitle Track** format, cache entry, bilingual display, inline editor, and SRT/VTT/ASS export behavior.
- If auto-detected source language matches Vietnamese (`vi`), the extension skips redundant LLM translation and offers attaching the native Vietnamese track directly.
- Users retain an explicit "Chạy lại ASR" override in the **Management Hub** whenever platform auto-captions are inaccurate or out of sync.
