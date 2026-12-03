# 04: Expanded Media Source Adapters (Bilibili.tv & Douyin/TikTok/Xiaohongshu)

**What to build:** Expand platform **Media Source** discovery and resolution to cover international Bilibili (`bilibili.tv`, `b23.tv`) and short-video single-page feeds (Douyin `douyin.com`/`iesdouyin.com`, TikTok `tiktok.com`, and Xiaohongshu `xiaohongshu.com`/`rednote.com`). On short-video feeds that preload multiple adjacent videos simultaneously, the resolver identifies the currently playing video rather than neighboring feed items and re-queries the active page once when short-lived signed URLs expire with HTTP 403 or 410.

**Blocked by:** None (can start immediately)

**Status:** claimed

- [ ] The Bilibili media adapter recognizes international Bilibili (`bilibili.tv`, `b23.tv`, and international Bilibili CDN/playinfo shapes) alongside mainland Bilibili and produces valid audio-first **Media Source** plans compatible with the existing Range-request fetch fallback.
- [ ] A new Short-Video Media Adapter plugged into the **Media Source** resolver chain supports Douyin (`douyin.com`, `iesdouyin.com`), TikTok (`tiktok.com`), and Xiaohongshu (`xiaohongshu.com`, `rednote.com`).
- [ ] On multi-video SPA feeds, page context and sniffer discovery extract the active video identifier (from URL parameters/paths or active feed container attributes) and filter out prefetched candidates belonging to adjacent non-active videos so audio matches the video actually playing.
- [ ] When fetching a resolved short-video **Media Source** fails with HTTP `403` or `410` (expired signed URL after SPA feed playback), the background pipeline drops stale URLs and triggers one fresh active-page re-query before failing the **Subtitle Job**.
- [ ] Existing Bilibili, YouTube, X, HLS, DASH, and generic direct-media resolution behavior remains unchanged.
- [ ] Seam 1 fixture-driven automated tests cover international Bilibili resolution, Douyin/TikTok/Xiaohongshu active-video disambiguation across multiple prefetched candidates, HTTP 403/410 fresh-query retry, and all existing tests pass (`npm test`).
