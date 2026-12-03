# Liusheng Vietsub

## Agent skills

### Issue tracker

Local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical default triage roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### service-worker.js map

Before touching `extension/src/background/service-worker.js` (~10k lines), read `docs/agents/service-worker-map.md` for region anchors and the rules for new message actions.

## Environment notes

- **Remotes**: `origin` is the user's fork (`monet88/subvn`, renamed from `liusheng-subtitles`) — push here. `upstream` (`Liu-Bot24/liusheng-subtitles`) is READ-only for this account; never push to it, fork instead.
- **Extension smoke tests**: Google Chrome branded silently ignores `--load-extension` ("not allowed in Google Chrome, ignoring"). Use Playwright's Chromium build (`chromium.launchPersistentContext` with `--load-extension` + `--disable-extensions-except`).
