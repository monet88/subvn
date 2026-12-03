# 01: Dynamic Allowed Sites & Non-Interference

**What to build:** Replace blanket all-website content script injection and network observation with a dynamic **Allowed Site** boundary (ADR-0002). Built-in video platforms (Bilibili `.com`/`.tv`/`b23.tv`, Douyin `douyin.com`/`iesdouyin.com`, YouTube `youtube.com`/`youtu.be`/`youtube-nocookie.com`, TikTok, Xiaohongshu/RedNote, and X) are enabled by default; non-allowed tabs such as work dashboards receive zero injected scripts and zero background **Media Source** capture. Users manage built-in toggles, paste/validate/toggle/delete custom domains, and enable the active tab's domain with one click inside the **Management Hub** (in `VI | EN`), while local-file subtitle workflows keep working unaffected.

**Blocked by:** None (can start immediately)

**Status:** claimed

- [ ] Static blanket `<all_urls>` content-script declarations are removed from the extension manifest and replaced with dynamic content-script registration synchronized from persisted **Allowed Site** settings (`allowedSiteIds` and `customAllowedSites` in local extension storage) on install, startup, and settings updates.
- [ ] Built-in **Allowed Sites** default to enabled for Bilibili (`bilibili.com`, `bilibili.tv`, `b23.tv`), Douyin (`douyin.com`, `iesdouyin.com`), YouTube (`youtube.com`, `youtu.be`, `youtube-nocookie.com`), TikTok (`tiktok.com`), Xiaohongshu/RedNote (`xiaohongshu.com`, `xhslink.com`, `rednote.com`), and X (`x.com`, `twitter.com`), matching exact hosts and subdomain suffixes.
- [ ] Background media-request observation and page activation ignore tabs whose host is not an enabled **Allowed Site**, ensuring unrelated web apps (such as customer messaging dashboards) accumulate zero **Media Sources** and execute zero page scripts.
- [ ] Custom site input parser validates and normalizes bare domains, full URLs, or pasted share text locally, rejecting empty input and non-HTTP/internal browser schemes (`chrome:`, `edge:`, `about:`, `file:`, `javascript:`, `data:`), and deduplicating against built-in platforms.
- [ ] **Management Hub** Settings includes an **Allowed Sites** section with built-in toggles, custom domain add/toggle/remove controls, and a one-click "Enable for this site" action when the active tab is not currently allowed that persists the domain, updates registered scripts, and injects immediately into the active tab.
- [ ] All new UI labels, notices, and validation errors support `VI | EN` with Vietnamese as default and zero stray Chinese strings.
- [ ] Local-file subtitle generation inside the **Management Hub** continues working regardless of **Allowed Site** rules.
- [ ] Seam 1 automated tests cover allowlist matching/normalization, dynamic script registration/update, one-click tab activation, `webRequest` suppression on non-allowed tabs, manifest/message contract integrity, and all existing tests pass (`npm test`).
