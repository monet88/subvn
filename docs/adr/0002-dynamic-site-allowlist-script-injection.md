# Dynamic Site Allowlist via Registered Content Scripts

We replace static `<all_urls>` content-script injection with dynamic content-script registration driven by the **Allowed Site** list, and gate background media-request observation with the same allowlist. Built-in defaults cover Bilibili (`bilibili.com`, `bilibili.tv`, `b23.tv`), Douyin (`douyin.com`, `iesdouyin.com`), YouTube (`youtube.com`, `youtu.be`, `youtube-nocookie.com`), TikTok (`tiktok.com`), Xiaohongshu/RedNote (`xiaohongshu.com`, `xhslink.com`, `rednote.com`), and X (`x.com`, `twitter.com`). The list lives in background storage and has no side-panel UI; user-added custom domains remain supported through the allowlist API only.

## Considered Options

- **Keep static `<all_urls>` content scripts with a runtime check**: Simpler manifest, but still executes `MAIN`-world sniffer scripts on every tab and iframe at `document_start` before storage resolves, risking interference on work/web-app tabs (such as capturing stray audio from `Pancake.vn`).
- **Site allowlist + global "enable everywhere" toggle**: Adds a second mental model when one-click "Add current site" already covers ad-hoc domains cleanly.

## Consequences

- Non-video work tabs receive zero injected scripts and zero background media sniffing.
- Adding a custom domain from the **Management Hub** updates registered scripts and immediately injects into the active tab without requiring a manual page reload where possible.
- Local file (`file://`) subtitle generation stays unaffected because it operates inside the **Management Hub** and offscreen worker rather than tab sniffing.
