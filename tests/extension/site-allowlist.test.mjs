import assert from "node:assert/strict";

import { FuguangSiteAllowlist } from "../../extension/src/background/site-allowlist.js";

const allowlist = FuguangSiteAllowlist;

assert.deepEqual(
  allowlist.BUILTIN_SITES.map(site => site.id),
  ["bilibili", "douyin", "youtube", "tiktok", "xiaohongshu", "x-twitter"]
);

// Default settings: every built-in id enabled, no custom entries.
const defaults = allowlist.defaultSettings();
assert.deepEqual(
  defaults.allowedSiteIds,
  ["bilibili", "douyin", "youtube", "tiktok", "xiaohongshu", "x-twitter"]
);
assert.deepEqual(defaults.customAllowedSites, []);

// Built-in matching: exact host, subdomain suffix, and non-match.
for (const [host, domain, expected] of [
  ["bilibili.com", "bilibili.com", true],
  ["www.bilibili.com", "bilibili.com", true],
  ["manga.bilibili.com", "bilibili.com", true],
  ["bilibili.tv", "bilibili.tv", true],
  ["www.bilibili.tv", "bilibili.tv", true],
  ["b23.tv", "b23.tv", true],
  ["evil-bilibili.com", "bilibili.com", false],
  ["bilibili.com.evil.test", "bilibili.com", false],
  ["notbilibili.com", "bilibili.com", false],
  ["x.com", "twitter.com", false],
  ["twitter.com", "twitter.com", true],
  ["api.twitter.com", "twitter.com", true],
  ["youtu.be", "youtu.be", true],
  ["youtube-nocookie.com", "youtube-nocookie.com", true]
]) {
  assert.equal(allowlist.hostMatchesRule(host, domain), expected, `${host} vs ${domain}`);
}

// Default-enabled hosts pass isHostAllowed with default settings.
for (const host of ["www.bilibili.com", "b23.tv", "www.douyin.com", "v.iesdouyin.com", "www.youtube.com",
  "youtu.be", "www.tiktok.com", "www.xiaohongshu.com", "xhslink.com", "www.rednote.com", "x.com", "twitter.com"]) {
  assert.equal(allowlist.isHostAllowed(host, defaults), true, `${host} should be allowed by default`);
}
assert.equal(allowlist.isHostAllowed("example.test", defaults), false);
assert.equal(allowlist.isHostAllowed("", defaults), false);
assert.equal(allowlist.isHostAllowed("bilibili.com", { allowedSiteIds: [], customAllowedSites: [] }), false);

// Toggling a built-in off removes it from matching.
const withoutX = { ...defaults, allowedSiteIds: defaults.allowedSiteIds.filter(id => id !== "x-twitter") };
assert.equal(allowlist.isHostAllowed("x.com", withoutX), false);
assert.equal(allowlist.isHostAllowed("www.bilibili.com", withoutX), true);

// Custom entries: enabled ones match their domain and subdomains, disabled ones do not.
const customSettings = allowlist.normalizeSettings({
  allowedSiteIds: [],
  customAllowedSites: [
    { id: "c1", domain: "example.test", enabled: true },
    { id: "c2", domain: "off.test", enabled: false }
  ]
});
assert.equal(allowlist.isHostAllowed("example.test", customSettings), true);
assert.equal(allowlist.isHostAllowed("www.example.test", customSettings), true);
assert.equal(allowlist.isHostAllowed("off.test", customSettings), false);

// normalizeSettings drops unknown built-in ids and junk custom entries.
const cleaned = allowlist.normalizeSettings({
  allowedSiteIds: ["bilibili", "unknown-site"],
  customAllowedSites: [
    { id: "ok", domain: "OK.TEST", enabled: false },
    null,
    { domain: "   " }
  ]
});
assert.deepEqual(cleaned.allowedSiteIds, ["bilibili"]);
assert.deepEqual(cleaned.customAllowedSites, [{ id: "ok", domain: "ok.test", enabled: false }]);

// parseCustomSiteInput: bare domains, full URLs, share text with scheme.
assert.deepEqual(allowlist.parseCustomSiteInput("example.test"), { ok: true, domain: "example.test" });
assert.deepEqual(allowlist.parseCustomSiteInput("  example.test  "), { ok: true, domain: "example.test" });
assert.deepEqual(allowlist.parseCustomSiteInput("https://example.test"), { ok: true, domain: "example.test" });
assert.deepEqual(allowlist.parseCustomSiteInput("http://Example.TEST/watch?v=1"), { ok: true, domain: "example.test" });
assert.deepEqual(
  allowlist.parseCustomSiteInput("https://www.example.test/video/42?utm=share#top"),
  { ok: true, domain: "www.example.test" }
);
assert.deepEqual(
  allowlist.parseCustomSiteInput("Check this https://media.example.test/clip/99 out"),
  { ok: true, domain: "media.example.test" }
);

// parseCustomSiteInput rejects empty and browser-internal schemes.
for (const [input, reason] of [
  ["", "empty"],
  ["   ", "empty"],
  ["chrome://settings", "unsupported-scheme"],
  ["edge://extensions", "unsupported-scheme"],
  ["about:blank", "unsupported-scheme"],
  ["file:///C:/Videos/a.mp4", "unsupported-scheme"],
  ["javascript:void(0)", "unsupported-scheme"],
  ["data:text/html,hi", "unsupported-scheme"],
  ["blob:https://example.test/x", "unsupported-scheme"],
  ["chrome-extension://abc/main.js", "unsupported-scheme"],
  ["http://localhost", "invalid-domain"],
  ["not a url at all ://", "invalid"]
]) {
  const parsed = allowlist.parseCustomSiteInput(input);
  assert.equal(parsed.ok, false, `${input} should be rejected`);
  assert.equal(parsed.reason, reason, `${input} rejected with ${reason}`);
}

// Dedupe against built-ins: pasting a built-in URL resolves to that site, not a custom entry.
const bilibiliPaste = allowlist.parseCustomSiteInput("https://www.bilibili.com/video/BV1xx");
assert.deepEqual(bilibiliPaste, { ok: true, domain: "www.bilibili.com", builtinSiteId: "bilibili" });
assert.deepEqual(
  allowlist.parseCustomSiteInput("b23.tv/av123"),
  { ok: true, domain: "b23.tv", builtinSiteId: "bilibili" }
);
assert.deepEqual(
  allowlist.parseCustomSiteInput("x.com/someone/status/1"),
  { ok: true, domain: "x.com", builtinSiteId: "x-twitter" }
);

// dedupeCustomDomain: builtin hit, existing custom hit (both directions), or null.
assert.deepEqual(
  allowlist.dedupeCustomDomain(defaults, "bilibili.com"),
  { kind: "builtin", siteId: "bilibili" }
);
assert.deepEqual(
  allowlist.dedupeCustomDomain(customSettings, "www.example.test"),
  { kind: "existing", siteId: "c1" }
);
assert.deepEqual(
  allowlist.dedupeCustomDomain(customSettings, "example.test"),
  { kind: "existing", siteId: "c1" }
);
assert.equal(allowlist.dedupeCustomDomain(defaults, "other.test"), null);

// toMatchPatterns: enabled built-ins plus enabled custom domains, both schemes and wildcard forms.
const mixedSettings = allowlist.normalizeSettings({
  allowedSiteIds: ["bilibili", "youtube"],
  customAllowedSites: [
    { id: "c1", domain: "example.test", enabled: true },
    { id: "c2", domain: "off.test", enabled: false }
  ]
});
assert.deepEqual(allowlist.toMatchPatterns(mixedSettings), [
  "https://*.bilibili.com/*",
  "http://*.bilibili.com/*",
  "https://bilibili.com/*",
  "http://bilibili.com/*",
  "https://*.bilibili.tv/*",
  "http://*.bilibili.tv/*",
  "https://bilibili.tv/*",
  "http://bilibili.tv/*",
  "https://*.b23.tv/*",
  "http://*.b23.tv/*",
  "https://b23.tv/*",
  "http://b23.tv/*",
  "https://*.youtube.com/*",
  "http://*.youtube.com/*",
  "https://youtube.com/*",
  "http://youtube.com/*",
  "https://*.youtu.be/*",
  "http://*.youtu.be/*",
  "https://youtu.be/*",
  "http://youtu.be/*",
  "https://*.youtube-nocookie.com/*",
  "http://*.youtube-nocookie.com/*",
  "https://youtube-nocookie.com/*",
  "http://youtube-nocookie.com/*",
  "https://*.example.test/*",
  "http://*.example.test/*",
  "https://example.test/*",
  "http://example.test/*"
]);
assert.deepEqual(allowlist.toMatchPatterns({ allowedSiteIds: [], customAllowedSites: [] }), []);
assert.deepEqual(allowlist.toMatchPatterns(withoutX).includes("https://*.x.com/*"), false);
