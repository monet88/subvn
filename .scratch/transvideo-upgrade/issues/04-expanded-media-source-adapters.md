# 04: Expanded Media Source Adapters (Bilibili.tv & Douyin/TikTok/Xiaohongshu)

**What to build:** Expand platform **Media Source** discovery and resolution to cover international Bilibili (`bilibili.tv`, `b23.tv`) and short-video single-page feeds (Douyin `douyin.com`/`iesdouyin.com`, TikTok `tiktok.com`, and Xiaohongshu `xiaohongshu.com`/`rednote.com`). On short-video feeds that preload multiple adjacent videos simultaneously, the resolver identifies the currently playing video rather than neighboring feed items and re-queries the active page once when short-lived signed URLs expire with HTTP 403 or 410.

**Blocked by:** None (can start immediately)

**Status:** ready-for-merge

- [x] The Bilibili media adapter recognizes international Bilibili (`bilibili.tv`, `b23.tv`, and international Bilibili CDN/playinfo shapes) alongside mainland Bilibili and produces valid audio-first **Media Source** plans compatible with the existing Range-request fetch fallback.
- [x] A new Short-Video Media Adapter plugged into the **Media Source** resolver chain supports Douyin (`douyin.com`, `iesdouyin.com`), TikTok (`tiktok.com`), and Xiaohongshu (`xiaohongshu.com`, `rednote.com`).
- [x] On multi-video SPA feeds, page context and sniffer discovery extract the active video identifier (from URL parameters/paths or active feed container attributes) and filter out prefetched candidates belonging to adjacent non-active videos so audio matches the video actually playing.
- [x] When fetching a resolved short-video **Media Source** fails with HTTP `403` or `410` (expired signed URL after SPA feed playback), the background pipeline drops stale URLs and triggers one fresh active-page re-query before failing the **Subtitle Job**.
- [x] Existing Bilibili, YouTube, X, HLS, DASH, and generic direct-media resolution behavior remains unchanged.
- [x] Seam 1 fixture-driven automated tests cover international Bilibili resolution, Douyin/TikTok/Xiaohongshu active-video disambiguation across multiple prefetched candidates, HTTP 403/410 fresh-query retry, and all existing tests pass (`npm test`).

## Comments

- International Bilibili: `isBilibiliCandidate` / `isLikelyBilibiliHostOrPath` gained `bilibili.tv` + `b23.tv` page hosts, `(?:^|\.)upos-hz-[a-z0-9-]+\.(?:akamaized\.net|bilivideo\.(?:com|cn))$` overseas CDN hosts, and a guarded `/upgcxcode/` m4s path-shape match (akamaized is never matched blind). `normalizeBilibiliBrowserPageIdentity` now accepts `bilibili.tv` `/video/<id>` pages too.
- Short-Video adapter (`short-video-media-adapter.js`) plugged into `resolveAudioSourcePlan` after the bilibili plan, before dash/fragment/direct. Disambiguation rule mirrors the X adapter: active ids come from `shortVideoActiveIdsFromUrls(pageUrl, currentSrc)` (douyin/tiktok `/video/<digits>`, xhs `/explore/<hex>` + CDN `/stream/<id>` / `sns-video-<id>` hosts); candidates matching exactly the active ids win, non-matching candidates are dropped when any match exists, single identity group still resolves without an active id, and multiple groups with no active id returns null (falls through to generic plans). Audio-role candidates first; muxed-video fallback plan otherwise.
- Active ids are threaded from SW tab state (`page.url` / `context.href` / `context.currentSrc`) through `getGroupedCandidatesForState` → `groupCandidatesForAsr` → `buildCandidateGroup` → resolver input `activeShortVideoIds`.
- 403/410 retry: pure decision helper `shouldRetryShortVideoAfterExpiry(error, candidate)` (status via `error.status` or `HTTP <code>` in the message, since offscreen wraps errors with localized wording); `failBrowserPreloadJob` guards it with `record.shortVideoRetried`, clears tab candidates, re-injects `page-sniffer.js` (MAIN world, all frames), polls fresh candidates up to 3×800 ms for the same media item id, and restarts the preload once. Job shows Vietnamese status "URL video đã hết hạn — đang lấy nguồn mới…" while re-querying.
- `media-header-rules` verified domain-agnostic (lease domains derive from source URLs only) — no change needed for bilibili.tv.
- No new `FUGUANG_*` messages; message-contract test untouched. Suite: 221 tests passing (220 existing + 1 new test file).

