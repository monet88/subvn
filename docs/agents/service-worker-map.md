# service-worker.js map

`extension/src/background/service-worker.js` is ~10k lines and every feature touches it.
Line numbers drift; re-locate with a quick grep of the anchor names below before editing.

## Anchors (approximate line, grep the name)

| Region | Anchor | Line |
|--------|--------|------|
| Message enum | `const MESSAGE = {` | 180 |
| Message listener + dispatch | `chrome.runtime.onMessage.addListener` / `handleMessage` | 701 / 730 |
| Status read path | `getStatus` | 858 |
| Immediate injection (activate + enable-site) | `activatePage` | 915 |
| Job start | `startPreload` → `startBestPreload` → `startBrowserPreload` | 1008 / 1063 / 1072 |
| Soft-caption probe + job creation | `startSoftCaptionPreload` / `readCurrentSoftCaptionProbe` / `createVietnameseSoftCaptionJob` / `createSoftCaptionTranslationJob` | 1162–1290 |
| Job failure + short-video expiry retry | `failBrowserPreloadJob` / `maybeRetryShortVideoAfterExpiry` | 1366 / 1391 |
| Main ASR job loop | `runBrowserPreloadJob` | 1736 |
| ASR / translation chunk processors | `processBrowserAsrChunk` / `processBrowserTranslationChunk` | 2959 / 3059 |
| Subtitle projection + VTT attach | `refreshBrowserSubtitleProjection` / `segmentsToVtt` / `attachBrowserJobVttIfReady` | 3360 / 3578 / 3592 |
| Job publish + mirror | `publishBrowserPreloadJob` | 3883 |
| Offscreen durable runtime handlers | `getOffscreenBrowserJobWork` / `getOffscreenBrowserJobExecutionInput` / `finalizeOffscreenBrowserJob` | 5142 / 5197 / 5912 |
| Rerun / retry entry points | `rerunAsrPreload` / `retryBrowserTranslationOnly` | 6537 / 7085 |
| Allowlist | `syncAllowedSiteContentScripts` / `mediaEventHostIsAllowed` / `getAllowedSites` | 9432 / 9722 / 9482 |
| PiP Stage handler | `openPipStage` | 9410 |
| Probe storage + page media intake | `updateTabSoftCaptionProbe` / `addPageMediaCandidate` | 10183 / 10216 |

## Rules for tickets touching this file

- New message actions go in THREE places: `MESSAGE` enum, `handleMessage` switch, and the
  sidepanel `MESSAGE` map; `tests/extension/message-contract.test.mjs` enforces the
  declared↔handled correspondence automatically (no hand-maintained Set anymore).
- Pure, chrome-free logic goes in its own `extension/src/background/*.js` module
  (see `soft-captions.js`, `site-allowlist.js`, `site-adapters/*`); the SW only wires it in.
- When this file passes ~12k lines, split the job pipeline (start/run/finalize) into its
  own module before adding anything else.
