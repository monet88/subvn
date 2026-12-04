import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = vm.createContext({
  URL,
  URLSearchParams,
  console,
  Object,
  String,
  Number,
  Array,
  Boolean,
  Math,
  Map,
  Set,
  RegExp,
  JSON
});

function loadModule(path, exportName, importLines = []) {
  let source = fs.readFileSync(new URL(path, import.meta.url), "utf8");
  for (const line of importLines) {
    source = source.replace(`${line}\n`, "");
  }
  source = source.replace(`export const ${exportName} =`, `var ${exportName} =`);
  vm.runInContext(source, context, { filename: path });
  return context[exportName];
}

const model = loadModule("../../extension/src/background/media-asset-model.js", "FuguangMediaAssetModel");
loadModule("../../extension/src/shared/hls-url-helpers.js", "FuguangHlsUrlHelpers");
loadModule(
  "../../extension/src/background/hls-manifest-parser.js",
  "FuguangHlsManifestParser",
  ['import { FuguangHlsUrlHelpers } from "../shared/hls-url-helpers.js";']
);
loadModule("../../extension/src/shared/dash-manifest-parser.js", "FuguangDashManifestParser");
loadModule("../../extension/src/background/site-adapters/bilibili-media-adapter.js", "FuguangBilibiliMediaAdapter");
loadModule("../../extension/src/background/site-adapters/x-twitter-media-adapter.js", "FuguangXTwitterMediaAdapter");
loadModule("../../extension/src/background/site-adapters/youtube-media-adapter.js", "FuguangYoutubeMediaAdapter");
loadModule("../../extension/src/background/site-adapters/short-video-media-adapter.js", "FuguangShortVideoMediaAdapter");
const resolvers = loadModule(
  "../../extension/src/background/media-source-resolvers.js",
  "FuguangMediaSourceResolvers",
  [
    'import { FuguangMediaAssetModel } from "./media-asset-model.js";',
    'import { FuguangHlsManifestParser } from "./hls-manifest-parser.js";',
    'import { FuguangDashManifestParser } from "./dash-manifest-parser.js";',
    'import { FuguangBilibiliMediaAdapter } from "./site-adapters/bilibili-media-adapter.js";',
    'import { FuguangShortVideoMediaAdapter } from "./site-adapters/short-video-media-adapter.js";',
    'import { FuguangXTwitterMediaAdapter } from "./site-adapters/x-twitter-media-adapter.js";',
    'import { FuguangYoutubeMediaAdapter } from "./site-adapters/youtube-media-adapter.js";'
  ]
);

const shortVideoAdapter = context.FuguangShortVideoMediaAdapter;
const bilibiliAdapter = context.FuguangBilibiliMediaAdapter;

function fixture(name) {
  return fs.readFileSync(new URL(`../fixtures/media-sites/${name}`, import.meta.url), "utf8");
}

// --- International Bilibili ---

{
  const playinfo = JSON.parse(fixture("bilibili-playinfo-dash.json"));
  const plan = resolvers.resolveAudioSourcePlan({
    bilibiliPlayinfo: playinfo,
    candidates: [],
    // International page context must not change mainland playinfo resolution.
    pageUrl: "https://www.bilibili.tv/video/BV17DLP6UEPw"
  });
  assert.equal(plan.kind, "direct-audio");
  assert.match(plan.primaryAsset.url, /30232\.m4s$/);
  assert.equal(plan.primaryAsset.siteAdapter, "bilibili");
}

{
  // Overseas akamaized CDN m4s path resolves as bilibili audio.
  const candidates = [{
    url: "https://upos-hz-mirrorakam.akamaized.net/upgcxcode/00/11/389070477/389070477-1-30232.m4s?e=expiry&uip=1.2.3.4",
    kind: "media",
    ext: "m4s",
    contentType: "audio/mp4",
    source: "response"
  }];
  const plan = resolvers.resolveAudioSourcePlan({ candidates });
  assert.equal(plan.kind, "direct-audio");
  assert.equal(plan.primaryAsset.siteAdapter, "bilibili");
  assert.equal(plan.primaryAsset.role, "audio");
  assert.equal(bilibiliAdapter.resolveAudioPlan(candidates, {}, model).primaryAsset.siteAdapter, "bilibili");
}

{
  // bilibili.tv/b23.tv candidates count as bilibili media; unrelated akamaized assets do not.
  const bilibiliTvCandidates = [
    "https://www.bilibili.tv/video/BV17DLP6UEPw",
    "https://b23.tv/BV17DLP6UEPw"
  ].map(url => ({ url, kind: "media", source: "response" }));
  const plan = bilibiliAdapter.resolveAudioPlan(
    [...bilibiliTvCandidates, {
      url: "https://upos-hz-mirrorakam.akamaized.net/upgcxcode/00/11/389070477/389070477-1-30216.m4s",
      kind: "media",
      source: "response"
    }],
    {},
    model
  );
  assert.equal(plan.kind, "direct-audio");
  assert.equal(plan.primaryAsset.siteAdapter, "bilibili");

  const unrelated = bilibiliAdapter.resolveAudioPlan(
    [{ url: "https://media-akam.example.net/video/stream.m4s", kind: "media", source: "response" }],
    {},
    model
  );
  assert.equal(unrelated, null);
}

// --- Short-video active-video disambiguation ---

function douyinCandidate(itemId, role = "media") {
  return {
    url: `https://v26-web.douyinvod.com/video/${itemId}/tos/tos-cn-ve-15c887-bigsec-alinc2/1111.mp4?a=1&i=0`,
    kind: role === "audio" ? "audio" : "media",
    ext: role === "audio" ? "mp4a" : "mp4",
    role,
    contentType: role === "audio" ? "audio/mp4" : "video/mp4",
    bitrate: role === "audio" ? 128000 : 900000,
    source: "response"
  };
}

{
  const candidates = [douyinCandidate(111), douyinCandidate(222), douyinCandidate(333)];
  const plan = resolvers.resolveAudioSourcePlan({ candidates, activeShortVideoIds: ["222"] });
  assert.ok(plan, "active douyin feed item must resolve to a plan");
  assert.match(plan.primaryAsset.url, /\/video\/222\//);
  assert.equal(plan.kind, "muxed-media");
  assert.equal(plan.primaryAsset.siteAdapter, "short-video");
  assert.equal(plan.companionAssets.length, 0,
    "non-active feed items are excluded from the plan entirely");
}

{
  // Audio-role douyin candidates win over muxed video when both match the active item.
  const candidates = [douyinCandidate(222), douyinCandidate(222, "audio")];
  const plan = resolvers.resolveAudioSourcePlan({ candidates, activeShortVideoIds: ["222"] });
  assert.equal(plan.kind, "direct-audio");
  assert.match(plan.primaryAsset.url, /\/video\/222\//);
  assert.equal(plan.primaryAsset.role, "audio");
}

{
  // Active id unknown but a single identity group exists: still resolves.
  const candidates = [douyinCandidate(777), douyinCandidate(777, "audio")];
  const plan = resolvers.resolveAudioSourcePlan({ candidates, activeShortVideoIds: [] });
  assert.ok(plan, "single-group feeds resolve without an active id");
  assert.match(plan.primaryAsset.url, /\/video\/777\//);
}

{
  // Multiple distinct identities and no active id: fall through to generic plans.
  const candidates = [douyinCandidate(111), douyinCandidate(222), douyinCandidate(333)];
  const plan = shortVideoAdapter.resolveAudioPlan(candidates, {}, model);
  assert.equal(plan, null, "unambiguous-less multi-item feeds must not be guessed");
}

// --- TikTok + Xiaohongshu host recognition ---

{
  const tiktokCandidates = [
    {
      url: "https://v16-webapp.tiktok.com/video/456/tos/tos-alik2-avc-0015/2222.mp4?a=1",
      kind: "media",
      ext: "mp4",
      contentType: "video/mp4",
      bitrate: 800000,
      source: "response"
    },
    {
      url: "https://v16-webapp.tiktok.com/video/456/tos/tos-alik2-avc-0015/audio.mp4",
      kind: "audio",
      ext: "mp4",
      role: "audio",
      contentType: "audio/mp4",
      bitrate: 96000,
      source: "response"
    }
  ];
  const plan = resolvers.resolveAudioSourcePlan({ candidates: tiktokCandidates, activeShortVideoIds: ["456"] });
  assert.equal(plan.kind, "direct-audio");
  assert.match(plan.primaryAsset.url, /\/video\/456\//);
}

{
  const xhsCandidates = [
    {
      url: "https://sns-video-abc123def4.xhscdn.com/stream/abc123def4/0.mp4",
      kind: "media",
      ext: "mp4",
      contentType: "video/mp4",
      bitrate: 1200000,
      source: "response"
    }
  ];
  const plan = resolvers.resolveAudioSourcePlan({
    candidates: xhsCandidates,
    activeShortVideoIds: ["abc123def4"]
  });
  assert.ok(plan, "xiaohongshu stream candidates resolve with the explore id");
  assert.equal(plan.kind, "muxed-media");
  assert.equal(plan.primaryAsset.siteAdapter, "short-video");
}

{
  // CDN hosts only, no ids anywhere: single group still resolves.
  const candidates = [{
    url: "https://www.aweme.snssdk.com/aweme/v1/play/?video_id=v0d00fg10000",
    kind: "media",
    ext: "mp4",
    contentType: "video/mp4",
    source: "response"
  }];
  const plan = shortVideoAdapter.resolveAudioPlan(candidates, {}, model);
  assert.equal(plan?.kind, "muxed-media");
}

// --- Host recognition helpers ---

{
  const yes = [
    "https://www.douyin.com/video/1111",
    "https://v26-web.douyinvod.com/video/111/x.mp4",
    "https://lf3-aweme.bytecdn.cn/aweme/v1/play/",
    "https://www.iesdouyin.com/share/video/1111",
    "https://www.tiktok.com/@user/video/2222",
    "https://v16-webapp.tiktokcdn.com/video/222/x.mp4",
    "https://v16-webapp.tiktokcdn-us.com/video/222/x.mp4",
    "https://www.xiaohongshu.com/explore/abc123",
    "https://sns-video-abc123def4.xhscdn.com/stream/abc123def4/0.mp4",
    "https://www.rednote.com/explore/abc123",
    "https://www.zjcdn.com/aweme/x.mp4",
    "https://www.byteoversea.com/x.mp4",
    "https://www.muscdn.com/x.mp4"
  ];
  for (const url of yes) {
    assert.equal(shortVideoAdapter.isShortVideoHost(url), true, url);
  }
  const no = [
    "https://www.youtube.com/watch?v=x",
    "https://www.googlevideo.com/videoplayback",
    "https://www.bilibili.com/video/BV1",
    "https://example.com/video/123"
  ];
  for (const url of no) {
    assert.equal(shortVideoAdapter.isShortVideoHost(url), false, url);
  }
}

// --- 403/410 retry decision ---

{
  const douyin = douyinCandidate(222);
  assert.equal(
    shortVideoAdapter.shouldRetryShortVideoAfterExpiry(new Error("HTTP 403"), douyin),
    true,
    "403 on a short-video source retries once"
  );
  assert.equal(
    shortVideoAdapter.shouldRetryShortVideoAfterExpiry({ status: 410, message: "HTTP 410" }, douyin),
    true,
    "410 on a short-video source retries once"
  );
  assert.equal(
    shortVideoAdapter.shouldRetryShortVideoAfterExpiry(new Error("HTTP 403"), { url: "https://www.googlevideo.com/videoplayback" }),
    false,
    "youtube sources never enter the short-video retry"
  );
  assert.equal(
    shortVideoAdapter.shouldRetryShortVideoAfterExpiry(new Error("HTTP 500"), douyin),
    false,
    "500 stays with the generic retry path"
  );
  assert.equal(
    shortVideoAdapter.shouldRetryShortVideoAfterExpiry(new Error("Tải file media thất bại: HTTP 410"), douyin),
    true,
    "localized offscreen error wording still carries the HTTP status"
  );
}

// --- Active id extraction from page URLs ---

{
  // Values cross a vm context boundary, so compare as strings rather than by prototype.
  const ids = (...values) => JSON.stringify(values.map(String));
  assert.equal(
    ids(...shortVideoAdapter.shortVideoActiveIdsFromUrls("https://www.douyin.com/video/123?prev=1", "")),
    ids("123")
  );
  assert.equal(
    ids(...shortVideoAdapter.shortVideoActiveIdsFromUrls("https://www.tiktok.com/@someone/video/456", "")),
    ids("456")
  );
  assert.equal(
    ids(...shortVideoAdapter.shortVideoActiveIdsFromUrls("https://www.xiaohongshu.com/explore/ABC123DEF4", "")),
    ids("abc123def4")
  );
  // currentSrc on an SPA feed page can supply the id the URL lacks.
  assert.equal(
    ids(...shortVideoAdapter.shortVideoActiveIdsFromUrls(
      "https://www.douyin.com/discover?tab=hot",
      "https://v26-web.douyinvod.com/video/789/tos/x.mp4"
    )),
    ids("789")
  );
  assert.deepEqual(
    [...shortVideoAdapter.shortVideoActiveIdsFromUrls("https://www.youtube.com/watch?v=x", "https://rr3---sn-x.googlevideo.com/videoplayback")],
    [],
    "unrelated pages contribute no ids"
  );
  assert.deepEqual([...shortVideoAdapter.shortVideoActiveIdsFromUrls("", "")], []);
}

// --- Resolver stays out of other platforms ---

{
  const youtube = resolvers.youtubeAssetsFromPlayerResponse(JSON.parse(fixture("youtube-player-response.json")));
  assert.equal(shortVideoAdapter.resolveAudioPlan(youtube, {}, model), null,
    "youtube candidates never enter the short-video plan");
  const mainlandBilibili = [{
    url: "https://upos-sz-mirror.bilivideo.com/upgcxcode/00/11/389070477/389070477-1-30232.m4s",
    kind: "media",
    ext: "m4s",
    contentType: "audio/mp4",
    source: "response"
  }];
  const plan = resolvers.resolveAudioSourcePlan({ candidates: mainlandBilibili });
  assert.equal(plan.primaryAsset.siteAdapter, "bilibili",
    "mainland bilibili assets still resolve through the bilibili adapter");
}
