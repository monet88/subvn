import assert from "node:assert/strict";

import {
  FuguangSoftCaptions
} from "../../extension/src/background/soft-captions.js";

const {
  probeSoftCaptionCues,
  languageIsVietnamese,
  partitionCuesIntoChunks,
  cuesFromBilibiliJson,
  cuesFromYoutubeEvents,
  cuesFromTextTracks,
  isOwnInjectedTrack,
  normalizeSoftCues
} = FuguangSoftCaptions;

{
  const bilibiliPayload = {
    platform: "bilibili",
    kind: "subtitleBody",
    language: "",
    source: "page-state",
    cues: [{ start: 0, end: 2, text: "第一句" }]
  };
  const youtubePayload = {
    platform: "youtube",
    kind: "captionTracks",
    language: "en",
    source: "caption-track",
    cues: [{ start: 0, end: 3, text: "hello" }]
  };
  const html5Payload = {
    platform: "html5",
    kind: "textTracks",
    language: "",
    source: "dom-text-tracks",
    cues: [{ start: 1, end: 4, text: "embedded" }]
  };
  const winner = probeSoftCaptionCues({
    payloads: [html5Payload, youtubePayload, bilibiliPayload]
  });
  assert.equal(winner.ok, true);
  assert.equal(winner.platform, "bilibili");
  assert.equal(winner.cues[0].text, "第一句");

  const youtubeWins = probeSoftCaptionCues({ payloads: [html5Payload, youtubePayload] });
  assert.equal(youtubeWins.platform, "youtube");

  const empty = probeSoftCaptionCues({ payloads: [html5Payload] });
  assert.equal(empty.ok, true);

  const none = probeSoftCaptionCues({
    payloads: [{ ...html5Payload, cues: [] }, { ...html5Payload, cues: [{ start: 1, end: 1, text: "" }] }]
  });
  assert.equal(none.ok, false);
  assert.deepEqual(none.cues, []);

  const emptyList = probeSoftCaptionCues({ payloads: [] });
  assert.equal(emptyList.ok, false);
}

{
  const normalized = normalizeSoftCues([
    { start: 1, end: 2, text: "<b>Xin</b>   chào" },
    { start: 2, end: 2, text: "kết thúc = bắt đầu" },
    { start: 3, end: 1, text: "end before start" },
    { start: 4, end: 5, text: "   " },
    { start: 5.5, end: 6, text: "15斤30" },
    { start: 6, end: 6.5, text: "块" },
    { start: 8, end: 9, text: "b" }
  ]);
  assert.deepEqual(
    normalized.map(cue => `${cue.start}-${cue.end}:${cue.text}`),
    ["1-2:Xin chào", "5.5-6.5:15斤30块", "8-9:b"],
    JSON.stringify(normalized)
  );
}

{
  assert.equal(isOwnInjectedTrack({ label: "Liusheng Vietsub" }), true);
  assert.equal(isOwnInjectedTrack({ label: "流声字幕" }), true);
  assert.equal(isOwnInjectedTrack({ label: " English CC " }), false);
  assert.equal(isOwnInjectedTrack({ label: "" }), false);
  assert.equal(isOwnInjectedTrack(null), false);
}

{
  for (const language of ["vi", "vi-VN", "vie", "Vietnamese", "vietnamese", "tiếng việt"]) {
    assert.equal(languageIsVietnamese(language), true, language);
  }
  for (const language of ["zh", "en", "", "viet", "fr"]) {
    assert.equal(languageIsVietnamese(language), false, language || "(empty)");
  }
}

{
  const chunks = partitionCuesIntoChunks([
    { start: 0, end: 10, text: "khởi đầu câu" },
    { start: 10, end: 70, text: "vượt mốc ranh giới" },
    { start: 70, end: 80, text: "đoạn tiếp theo" },
    { start: 120, end: 150, text: "câu cuối cùng" }
  ], 60);
  assert.equal(chunks.length, 3, JSON.stringify(chunks));
  assert.deepEqual(chunks.map(chunk => chunk.index), [0, 1, 2]);
  assert.deepEqual(chunks.map(chunk => [chunk.start, chunk.end]), [[0, 70], [70, 80], [120, 150]]);
  assert.equal(chunks[0].segments.length, 2);
  assert.deepEqual(chunks[0].segments[1], { start: 10, end: 70, text: "vượt mốc ranh giới" });
  assert.deepEqual(chunks[1].segments[0], { start: 70, end: 80, text: "đoạn tiếp theo" });
}

{
  const top = cuesFromBilibiliJson({
    subtitles: [
      { body: [{ from: 0.5, to: 1.5, content: "你好" }, { from: 1.5, to: 2.5, content: "世界" }] }
    ]
  });
  assert.deepEqual(top, [
    { start: 0.5, end: 1.5, text: "你好" },
    { start: 1.5, end: 2.5, text: "世界" }
  ]);

  const wrapped = cuesFromBilibiliJson({
    data: {
      subtitle: { subtitles: [{ body: [{ from: 0, to: 1, content: "分包" }] }] }
    }
  });
  assert.deepEqual(wrapped, [{ start: 0, end: 1, text: "分包" }]);

  assert.deepEqual(cuesFromBilibiliJson({}), []);
}

{
  const cues = cuesFromYoutubeEvents([
    { tStartMs: 0, dDurationMs: 1500, segs: [{ utf8: "Hello " }, { utf8: "world" }] },
    { tStartMs: 2000, dDurationMs: 1000, segs: [{ utf8: "第二句" }] },
    { tStartMs: "bad", dDurationMs: 1000, segs: [] }
  ]);
  assert.deepEqual(cues, [
    { start: 0, end: 1.5, text: "Hello world" },
    { start: 2, end: 3, text: "第二句" },
    { start: Number.NaN, end: Number.NaN, text: "" }
  ]);
  assert.deepEqual(cuesFromYoutubeEvents(null), []);
}

{
  const cues = cuesFromTextTracks([
    {
      label: "English CC",
      cues: [
        { startTime: 0, endTime: 2, text: "<i>italic</i> line" },
        { startTime: 2.5, endTime: 4, text: "second" }
      ]
    },
    { label: "Liusheng Vietsub", cues: [{ startTime: 9, endTime: 10, text: "own output" }] },
    { label: "流声字幕", cues: [{ startTime: 11, endTime: 12, text: "own output too" }] },
    { label: " Throws", cues: null }
  ]);
  assert.deepEqual(cues, [
    { start: 0, end: 2, text: "<i>italic</i> line" },
    { start: 2.5, end: 4, text: "second" }
  ]);
}
