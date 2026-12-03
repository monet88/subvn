// Pure soft-caption (platform caption) parsing and partitioning helpers.
// Chrome-free so both the service worker and Node tests can import it directly.
export const FuguangSoftCaptions = (() => {
  const OWN_TRACK_LABELS = new Set(["Liusheng Vietsub", "流声字幕"]);
  const PLATFORM_PRIORITY = new Map([["bilibili", 0], ["youtube", 1], ["html5", 2]]);
  const CJK_CHAR = /[぀-ヿ㐀-䶿一-鿿豈-﫿]/;
  const ROLLING_MERGE_GAP_SECONDS = 0.05;
  const ROLLING_TINY_TEXT_CHARS = 2;
  const DEFAULT_CHUNK_SECONDS = 15 * 60;

  function cleanSoftCaptionText(value) {
    return String(value || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  }

  function normalizeSoftCues(cues) {
    const cleaned = [];
    for (const cue of Array.isArray(cues) ? cues : []) {
      const start = Number(cue?.start);
      const end = Number(cue?.end);
      const text = cleanSoftCaptionText(cue?.text);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !text) {
        continue;
      }
      cleaned.push({ start, end, text });
    }
    cleaned.sort((left, right) => left.start - right.start || left.end - right.end);
    const merged = [];
    for (const cue of cleaned) {
      const previous = merged[merged.length - 1];
      if (previous && shouldMergeRollingCues(previous, cue)) {
        merged[merged.length - 1] = mergeRollingCues(previous, cue);
        continue;
      }
      merged.push(cue);
    }
    return merged;
  }

  // Rolling captions split one sentence across consecutive cues: the next cue starts
  // exactly where the previous ends and one side is nearly empty, or one text repeats
  // the other's beginning.
  function shouldMergeRollingCues(previous, next) {
    if (Math.abs(next.start - previous.end) > ROLLING_MERGE_GAP_SECONDS) {
      return false;
    }
    const tiny = previous.text.length <= ROLLING_TINY_TEXT_CHARS || next.text.length <= ROLLING_TINY_TEXT_CHARS;
    return tiny ||
      next.text.startsWith(previous.text) ||
      previous.text.startsWith(next.text);
  }

  function mergeRollingCues(previous, next) {
    let text;
    if (next.text.startsWith(previous.text)) {
      text = next.text;
    } else if (previous.text.startsWith(next.text)) {
      text = previous.text;
    } else {
      text = joinRollingText(previous.text, next.text);
    }
    return { start: previous.start, end: Math.max(previous.end, next.end), text };
  }

  function joinRollingText(left, right) {
    const noSpace = CJK_CHAR.test(left.slice(-1)) || CJK_CHAR.test(right.slice(0, 1));
    return noSpace ? left + right : `${left} ${right}`;
  }

  function probeSoftCaptionCues({ platform = "html5", payloads = [] } = {}) {
    const ordered = (Array.isArray(payloads) ? payloads : [])
      .map((payload, index) => ({ payload, rank: platformRank(payload?.platform, index) }))
      .sort((left, right) => left.rank - right.rank);
    for (const { payload } of ordered) {
      const cues = normalizeSoftCues(payload?.cues);
      if (cues.length) {
        return {
          ok: true,
          platform: payload.platform || platform || "html5",
          source: payload.source || "",
          language: payload.language || "",
          cues
        };
      }
    }
    return { ok: false, platform: platform || "html5", source: "", language: "", cues: [] };
  }

  function platformRank(platform, fallbackIndex) {
    const known = PLATFORM_PRIORITY.get(String(platform || "").toLowerCase());
    return known === undefined ? PLATFORM_PRIORITY.size + fallbackIndex : known;
  }

  function languageIsVietnamese(language) {
    return /^(vi(-[a-z]+)?|vie|vietnamese|tiếng việt)$/i.test(String(language || "").trim());
  }

  // A cue crossing a chunk boundary stays whole in the chunk it starts in, so chunk
  // spans can exceed chunkSeconds slightly but never split a sentence.
  function partitionCuesIntoChunks(cues, chunkSeconds) {
    const seconds = Number(chunkSeconds) > 0 ? Number(chunkSeconds) : DEFAULT_CHUNK_SECONDS;
    const chunks = [];
    for (const cue of normalizeSoftCues(cues)) {
      const current = chunks[chunks.length - 1];
      const boundaryCrossed = current && cue.start - current.start >= seconds;
      const afterGap = current && cue.start > current.end + ROLLING_MERGE_GAP_SECONDS;
      if (!current || boundaryCrossed || afterGap) {
        chunks.push({
          index: chunks.length,
          start: cue.start,
          end: cue.end,
          segments: [{ start: cue.start, end: cue.end, text: cue.text }]
        });
      } else {
        current.end = Math.max(current.end, cue.end);
        current.segments.push({ start: cue.start, end: cue.end, text: cue.text });
      }
    }
    return chunks;
  }

  function cuesFromBilibiliJson(json) {
    const body = findBilibiliSubtitleBody(json, 0, new WeakSet());
    return (Array.isArray(body) ? body : []).map(item => ({
      start: Number(item?.from),
      end: Number(item?.to),
      text: String(item?.content || "")
    }));
  }

  function findBilibiliSubtitleBody(value, depth = 0, seen = new WeakSet()) {
    if (!value || typeof value !== "object" || depth > 4 || seen.has(value)) {
      return null;
    }
    seen.add(value);
    const direct = bilibiliBodyFromArray(value);
    if (direct) {
      return direct;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = findBilibiliSubtitleBody(item, depth + 1, seen);
        if (found) {
          return found;
        }
      }
      return null;
    }
    for (const key of ["subtitles", "subtitle", "data"]) {
      const found = findBilibiliSubtitleBody(value[key], depth + 1, seen);
      if (found) {
        return found;
      }
    }
    return null;
  }

  function bilibiliBodyFromArray(value) {
    if (Array.isArray(value?.body)) {
      return isBilibiliBody(value.body) ? value.body : null;
    }
    if (Array.isArray(value?.subtitles)) {
      for (const item of value.subtitles) {
        if (Array.isArray(item?.body) && isBilibiliBody(item.body)) {
          return item.body;
        }
      }
    }
    return null;
  }

  function isBilibiliBody(list) {
    return list.some(item =>
      item && typeof item === "object" &&
      Number.isFinite(Number(item.from)) && Number.isFinite(Number(item.to)));
  }

  function cuesFromYoutubeEvents(events) {
    return (Array.isArray(events) ? events : []).map(event => {
      const startMs = Number(event?.tStartMs);
      const durationMs = Math.max(0, Number(event?.dDurationMs) || 0);
      return {
        start: Number.isFinite(startMs) ? startMs / 1000 : Number.NaN,
        end: Number.isFinite(startMs) ? (startMs + durationMs) / 1000 : Number.NaN,
        text: (Array.isArray(event?.segs) ? event.segs : []).map(seg => String(seg?.utf8 || "")).join("")
      };
    });
  }

  function cuesFromTextTracks(tracks) {
    const cues = [];
    for (const track of Array.isArray(tracks) ? tracks : []) {
      if (isOwnInjectedTrack(track)) {
        continue;
      }
      let cueList = [];
      try {
        cueList = Array.from(track?.cues || []);
      } catch {
        cueList = [];
      }
      for (const cue of cueList) {
        cues.push({
          start: Number(cue?.startTime),
          end: Number(cue?.endTime),
          text: String(cue?.text || "")
        });
      }
    }
    return cues;
  }

  function isOwnInjectedTrack(trackLike) {
    return OWN_TRACK_LABELS.has(String(trackLike?.label || "").trim());
  }

  return {
    cleanSoftCaptionText,
    normalizeSoftCues,
    probeSoftCaptionCues,
    languageIsVietnamese,
    partitionCuesIntoChunks,
    cuesFromBilibiliJson,
    cuesFromYoutubeEvents,
    cuesFromTextTracks,
    isOwnInjectedTrack
  };
})();
