export const FuguangSiteAllowlist = (() => {
  const STORAGE_KEY = "fuguangAllowedSites";
  const BUILTIN_SITES = [
    { id: "bilibili", domains: ["bilibili.com", "bilibili.tv", "b23.tv"] },
    { id: "douyin", domains: ["douyin.com", "iesdouyin.com"] },
    { id: "youtube", domains: ["youtube.com", "youtu.be", "youtube-nocookie.com"] },
    { id: "tiktok", domains: ["tiktok.com"] },
    { id: "xiaohongshu", domains: ["xiaohongshu.com", "xhslink.com", "rednote.com"] },
    { id: "x-twitter", domains: ["x.com", "twitter.com"] }
  ];
  const BUILTIN_IDS = new Set(BUILTIN_SITES.map(site => site.id));
  const DEFAULT_SETTINGS = {
    allowedSiteIds: BUILTIN_SITES.map(site => site.id),
    customAllowedSites: []
  };

  function defaultSettings() {
    return {
      allowedSiteIds: [...DEFAULT_SETTINGS.allowedSiteIds],
      customAllowedSites: []
    };
  }

  function normalizeSettings(raw) {
    const settings = defaultSettings();
    if (Array.isArray(raw?.allowedSiteIds)) {
      settings.allowedSiteIds = DEFAULT_SETTINGS.allowedSiteIds.filter(id => raw.allowedSiteIds.includes(id));
    }
    if (Array.isArray(raw?.customAllowedSites)) {
      settings.customAllowedSites = raw.customAllowedSites
        .filter(entry => entry && typeof entry.domain === "string" && entry.domain.trim())
        .map(entry => ({
          id: String(entry.id || `custom:${entry.domain.trim().toLowerCase()}`),
          domain: entry.domain.trim().toLowerCase(),
          enabled: entry.enabled !== false
        }));
    }
    return settings;
  }

  function hostMatchesRule(hostname, domainRule) {
    const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
    const rule = String(domainRule || "").toLowerCase().replace(/\.$/, "");
    if (!host || !rule) {
      return false;
    }
    return host === rule || host.endsWith(`.${rule}`);
  }

  function isHostAllowed(hostname, settings) {
    const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
    if (!host) {
      return false;
    }
    const normalized = normalizeSettings(settings);
    for (const site of BUILTIN_SITES) {
      if (!normalized.allowedSiteIds.includes(site.id)) {
        continue;
      }
      if (site.domains.some(domain => hostMatchesRule(host, domain))) {
        return true;
      }
    }
    for (const entry of normalized.customAllowedSites) {
      if (entry.enabled && hostMatchesRule(host, entry.domain)) {
        return true;
      }
    }
    return false;
  }

  // Rejects browser-internal schemes; anything that survives URL parsing but is not a website is not allowable.
  function isForbiddenScheme(scheme) {
    return ["chrome", "edge", "about", "file", "javascript", "data", "blob", "view-source", "chrome-extension"].includes(scheme);
  }

  function parseCustomSiteInput(rawText) {
    const text = String(rawText || "").trim();
    if (!text) {
      return { ok: false, reason: "empty" };
    }
    // A pasted blob:/data:/… URL is not a website even though it can embed an https link.
    const leadingScheme = text.match(/^([a-z][a-z0-9+.-]*):/i);
    if (leadingScheme && isForbiddenScheme(leadingScheme[1].toLowerCase())) {
      return { ok: false, reason: "unsupported-scheme" };
    }
    // Pasted share text may carry prose around the link; extract the first URL-looking token.
    const urlMatch = text.match(/https?:\/\/[^\s"'<>]+/i);
    let withScheme;
    if (urlMatch?.[0]) {
      withScheme = urlMatch[0];
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      // Any pasted non-http scheme (chrome:, edge:, about:, file:, javascript:, data:, blob:…) is not a website.
      if (!/^https?:/i.test(text)) {
        return { ok: false, reason: "unsupported-scheme" };
      }
      withScheme = text;
    } else {
      withScheme = `https://${text}`;
    }
    let url;
    try {
      url = new URL(withScheme);
    } catch {
      return { ok: false, reason: "invalid" };
    }
    if (isForbiddenScheme(url.protocol.replace(":", ""))) {
      return { ok: false, reason: "unsupported-scheme" };
    }
    const domain = url.hostname.toLowerCase().replace(/\.$/, "");
    if (!domain || !domain.includes(".")) {
      return { ok: false, reason: "invalid-domain" };
    }
    // Pasting a URL from a built-in site is the built-in site, not a custom rule.
    for (const site of BUILTIN_SITES) {
      if (site.domains.some(rule => hostMatchesRule(domain, rule))) {
        return { ok: true, domain, builtinSiteId: site.id };
      }
    }
    return { ok: true, domain };
  }

  function dedupeCustomDomain(settings, domain) {
    const normalized = normalizeSettings(settings);
    for (const site of BUILTIN_SITES) {
      if (site.domains.some(rule => hostMatchesRule(domain, rule))) {
        return { kind: "builtin", siteId: site.id };
      }
    }
    // Only an entry whose rule already covers the requested domain counts as the same identity.
    // The other direction (requested domain broader than an entry) would silently keep the broader
    // host blocked, so it must become its own entry.
    const existing = normalized.customAllowedSites.find(entry => hostMatchesRule(domain, entry.domain));
    if (existing) {
      return { kind: "existing", siteId: existing.id };
    }
    return null;
  }

  function toMatchPatterns(settings) {
    const normalized = normalizeSettings(settings);
    const domains = new Set();
    for (const site of BUILTIN_SITES) {
      if (!normalized.allowedSiteIds.includes(site.id)) {
        continue;
      }
      for (const domain of site.domains) {
        domains.add(domain);
      }
    }
    for (const entry of normalized.customAllowedSites) {
      if (entry.enabled) {
        domains.add(entry.domain);
      }
    }
    const patterns = [];
    for (const domain of domains) {
      patterns.push(`https://*.${domain}/*`, `http://*.${domain}/*`, `https://${domain}/*`, `http://${domain}/*`);
    }
    return patterns;
  }

  async function loadSettings() {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    return normalizeSettings(stored?.[STORAGE_KEY]);
  }

  async function saveSettings(settings) {
    const normalized = normalizeSettings(settings);
    await chrome.storage.local.set({ [STORAGE_KEY]: { allowedSiteIds: normalized.allowedSiteIds, customAllowedSites: normalized.customAllowedSites } });
    return normalized;
  }

  return {
    STORAGE_KEY,
    BUILTIN_SITES,
    isBuiltinSiteId: siteId => BUILTIN_IDS.has(siteId),
    defaultSettings,
    normalizeSettings,
    hostMatchesRule,
    isHostAllowed,
    parseCustomSiteInput,
    dedupeCustomDomain,
    toMatchPatterns,
    loadSettings,
    saveSettings
  };
})();
