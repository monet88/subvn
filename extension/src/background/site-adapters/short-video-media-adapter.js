export const FuguangShortVideoMediaAdapter = (() => {
  // Page hosts where the SPA feed preloads adjacent videos; CDN hosts where their media lives.
  const PAGE_HOST_PATTERNS = [
    /(?:^|\.)douyin\.com$/i,
    /(?:^|\.)iesdouyin\.com$/i,
    /(?:^|\.)tiktok\.com$/i,
    /(?:^|\.)xiaohongshu\.com$/i,
    /(?:^|\.)rednote\.com$/i
  ];
  const CDN_HOST_PATTERNS = [
    /(?:^|\.)douyinvod\.com$/i,
    /(?:^|\.)bytecdn\.(?:cn|com)$/i,
    /(?:^|\.)snssdk\.com$/i,
    /(?:^|\.)zjcdn\.com$/i,
    /(?:^|\.)tiktokcdn\.com$/i,
    /(?:^|\.)tiktokcdn-us\.com$/i,
    /(?:^|\.)muscdn\.com$/i,
    /(?:^|\.)byteoversea\.com$/i,
    /(?:^|\.)xhscdn\.com$/i
  ];

  function isShortVideoHost(rawUrl) {
    const hostname = safeHostname(rawUrl);
    return Boolean(hostname) && PAGE_HOST_PATTERNS.concat(CDN_HOST_PATTERNS).some(pattern => pattern.test(hostname));
  }

  function isShortVideoCandidate(candidate) {
    return isShortVideoHost(candidate?.url || "");
  }

  // Douyin/TikTok pages and CDNs embed the numeric item id as /video/<digits>/;
  // Xiaohongshu uses /stream/<hex id>/ paths (sns-video-* host prefixes carry region codes,
  // so only long hex-like tokens are treated as item ids).
  function shortVideoItemIdsFromUrl(rawUrl) {
    try {
      const url = new URL(rawUrl);
      const ids = [];
      for (const match of url.pathname.matchAll(/\/video\/(\d{3,})(?=\/|$)/gi)) {
        ids.push(match[1]);
      }
      const stream = url.pathname.match(/\/stream\/([0-9a-f]{8,})(?:\/|$)/i);
      if (stream) {
        ids.push(stream[1].toLowerCase());
      }
      const sns = url.hostname.match(/sns-video-([0-9a-z]{8,})\./i);
      if (sns) {
        ids.push(sns[1].toLowerCase());
      }
      return [...new Set(ids)];
    } catch {
      return [];
    }
  }

  function shortVideoItemIdsForCandidate(candidate) {
    return shortVideoItemIdsFromUrl(candidate?.url || "");
  }

  function shortVideoActiveIdsFromUrls(pageUrl, currentSrc) {
    const ids = [];
    try {
      const page = new URL(pageUrl || "").pathname;
      const video = page.match(/\/video\/(\d{3,})(?:\/|$)/i);
      if (video) {
        ids.push(video[1]);
      }
      const explore = page.match(/\/explore\/([0-9a-f]{8,})(?:\/|$)/i);
      if (explore) {
        ids.push(explore[1].toLowerCase());
      }
    } catch {
      // Unrelated or malformed page URL: only the media element source can contribute ids.
    }
    ids.push(...shortVideoItemIdsFromUrl(currentSrc || ""));
    return [...new Set(ids.filter(Boolean))];
  }

  function resolveAudioPlan(candidates = [], options = {}, model) {
    const media = (Array.isArray(candidates) ? candidates : [])
      .filter(candidate => isShortVideoCandidate(candidate) && !isManifestCandidate(candidate))
      .map(candidate => ({ candidate, ids: shortVideoItemIdsFromUrl(candidate.url) }));
    if (!media.length || !model) {
      return null;
    }
    const activeIds = (Array.isArray(options.activeShortVideoIds) ? options.activeShortVideoIds : [])
      .map(id => String(id || "").trim())
      .filter(Boolean);
    const selection = selectActiveCandidates(media, activeIds);
    if (!selection.items.length) {
      return null;
    }
    return buildPlan(selection.items, model, selection.reason);
  }

  // Feed preloading puts neighbors in the candidate list. Known active ids filter them;
  // with no disambiguation at all and several distinct item ids present, stay out of the way.
  function selectActiveCandidates(media, activeIds) {
    if (activeIds.length) {
      const matched = media.filter(item => item.ids.some(id => activeIds.includes(id)));
      if (matched.length) {
        return { items: matched, reason: "matched the active video id" };
      }
    }
    const groups = new Set(media.flatMap(item => item.ids));
    if (groups.size <= 1) {
      return { items: media, reason: groups.size ? "only one video id among candidates" : "candidates without video ids" };
    }
    return { items: [], reason: "" };
  }

  function buildPlan(items, model, reason) {
    const audio = items.filter(isAudioItem).sort(compareAudioForAsr);
    if (audio.length) {
      const primary = audio[0];
      const primaryAsset = createAsset(primary, "audio", model);
      return model.createAudioSourcePlan({
        kind: "direct-audio",
        primaryAsset,
        companionAssets: companionAssets(items, primary, model),
        reason: `selected short-video audio for ASR (${reason})`,
        confidence: 0.86,
        ffmpegInput: { type: "direct", url: primaryAsset.url, credentials: "include" },
        expectedAudio: { codec: primaryAsset.codecs[0] || "aac", duration: primaryAsset.duration || 0 }
      });
    }
    const muxed = items
      .filter(isMuxedVideoItem)
      .sort((a, b) => Math.abs((a.candidate.bitrate || a.candidate.bandwidth || 512000) - 512000) -
        Math.abs((b.candidate.bitrate || b.candidate.bandwidth || 512000) - 512000))[0];
    if (muxed) {
      const primaryAsset = createAsset(muxed, "muxed", model);
      return model.createAudioSourcePlan({
        kind: "muxed-media",
        primaryAsset,
        companionAssets: companionAssets(items, muxed, model),
        reason: `selected short-video muxed media for audio extraction (${reason})`,
        confidence: 0.6,
        executable: true,
        ffmpegInput: { type: "direct", url: primaryAsset.url, credentials: "include" },
        normalizeStrategy: { type: "muxed-media-file", action: "extract-audio-track", requiresAssembly: false },
        expectedAudio: { codec: "", duration: primaryAsset.duration || 0 }
      });
    }
    return null;
  }

  function companionAssets(items, primary, model) {
    return items
      .filter(item => item.candidate.url !== primary.candidate.url)
      .map(item => createAsset(item, itemRole(item), model));
  }

  function itemRole(item) {
    return isAudioItem(item) ? "audio" : isMuxedVideoItem(item) ? "muxed" : "unknown";
  }

  function isAudioItem(item) {
    const candidate = item.candidate;
    if (candidate.kind === "audio" || candidate.role === "audio") {
      return true;
    }
    const contentType = String(candidate.contentType || candidate.mime || "").toLowerCase();
    if (contentType.startsWith("audio/")) {
      return true;
    }
    return /\/audio\//i.test(String(candidate.url || ""));
  }

  function isMuxedVideoItem(item) {
    const candidate = item.candidate;
    if (isAudioItem(item)) {
      return false;
    }
    const ext = String(candidate.ext || extensionFromUrl(candidate.url) || "").toLowerCase();
    if (["m4s", "ts", "cmfa", "cmfv", "cmf", "m3u8", "mpd"].includes(ext)) {
      return false;
    }
    const contentType = String(candidate.contentType || candidate.mime || "").toLowerCase();
    return ["mp4", "webm", "mov", "m4v", "mkv"].includes(ext) ||
      contentType.startsWith("video/") ||
      ["video", "media"].includes(String(candidate.role || "")) ||
      ["video", "media"].includes(String(candidate.kind || ""));
  }

  function isManifestCandidate(candidate) {
    const kind = String(candidate.kind || "").toLowerCase();
    return kind === "hls" || kind === "dash" || /\.(?:m3u8|mpd)(?:$|[?#])/i.test(String(candidate.url || ""));
  }

  function compareAudioForAsr(a, b) {
    return Math.abs((a.candidate.bitrate || a.candidate.bandwidth || 128000) - 128000) -
      Math.abs((b.candidate.bitrate || b.candidate.bandwidth || 128000) - 128000);
  }

  function createAsset(item, role, model) {
    const candidate = item.candidate;
    const duration = Number(candidate.duration || 0) || 0;
    return model.createMediaAsset({
      url: candidate.url,
      kind: model.ASSET_KIND.DIRECT,
      role,
      container: containerOf(candidate),
      codecs: candidate.codecs || candidate.contentType || candidate.mime || "",
      bitrate: candidate.bitrate || candidate.bandwidth || 0,
      duration,
      durationEvidence: duration ? model.createDurationEvidence(model.DURATION_EVIDENCE_SOURCE.INFERRED, duration) : null,
      siteAdapter: "short-video",
      evidence: [{ source: candidate.source || "candidate", strength: 70, detail: item.ids.join(",") || "short-video" }]
    });
  }

  function containerOf(candidate) {
    if (candidate.ext) {
      return String(candidate.ext);
    }
    const mime = String(candidate.contentType || candidate.mime || "").toLowerCase();
    if (mime.includes("mp4")) {
      return "mp4";
    }
    if (mime.includes("webm")) {
      return "webm";
    }
    if (mime.includes("mpeg")) {
      return "mp3";
    }
    return "";
  }

  function extensionFromUrl(rawUrl) {
    try {
      return (new URL(rawUrl).pathname.split(".").pop() || "").toLowerCase();
    } catch {
      return "";
    }
  }

  function safeHostname(rawUrl) {
    try {
      return new URL(rawUrl).hostname;
    } catch {
      return "";
    }
  }

  // Expired signed feed URLs surface as HTTP 403/410; the status may travel only inside
  // the message text when the error crosses the offscreen messaging boundary.
  function shouldRetryShortVideoAfterExpiry(error, candidate) {
    const status = Number(error?.status || 0) ||
      Number(String(error?.message || error || "").match(/HTTP\s+(\d{3})/i)?.[1] || 0);
    return (status === 403 || status === 410) && isShortVideoCandidate(candidate);
  }

  return {
    isShortVideoCandidate,
    isShortVideoHost,
    shortVideoActiveIdsFromUrls,
    shortVideoItemIdsForCandidate,
    shortVideoItemIdsFromUrl,
    shouldRetryShortVideoAfterExpiry,
    resolveAudioPlan
  };
})();
