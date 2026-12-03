import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../../extension/src/content/pip-stage.js", import.meta.url), "utf8");
const swSource = fs.readFileSync(new URL("../../extension/src/background/service-worker.js", import.meta.url), "utf8");
const playerControlsSource = fs.readFileSync(new URL("../../extension/src/content/player-controls.js", import.meta.url), "utf8");
const resolverSource = fs.readFileSync(new URL("../../extension/src/content/subtitle-preset-resolver.js", import.meta.url), "utf8");

function loadTestNamespace() {
  const context = vm.createContext({
    globalThis: {},
    window: {},
    chrome: {}
  });
  vm.runInContext("globalThis.__FUGUANG_PIP_STAGE_TEST__ = {}", context, { filename: "test-hook.js" });
  vm.runInContext(resolverSource, context, { filename: "subtitle-preset-resolver.js" });
  vm.runInContext(source, context, { filename: "pip-stage.js" });
  const ns = context.globalThis.__FUGUANG_PIP_STAGE_TEST__;
  // Realm objects from a vm context fail cross-realm deepEqual against host literals;
  // round-trip results through JSON in the host realm before comparing.
  const realmToHost = value => JSON.parse(JSON.stringify(value));
  return {
    choosePipMode: ns.choosePipMode,
    cuesFromTranscript: (transcript, mode) => realmToHost(ns.cuesFromTranscript(transcript, mode)),
    parseVttCues: vtt => realmToHost(ns.parseVttCues(vtt)),
    activeCueAt: (cues, time) => {
      const found = ns.activeCueAt(cues, time);
      return found ? { start: found.start, end: found.end, text: found.text } : null;
    }
  };
}

test("choosePipMode picks document PiP only with both Document PiP and capture", () => {
  const ns = loadTestNamespace();
  assert.equal(ns.choosePipMode({ hasDocumentPiP: true, captureStreamOk: true, canvasDrawOk: false }), "document");
  assert.equal(ns.choosePipMode({ hasDocumentPiP: true, captureStreamOk: true, canvasDrawOk: true }), "document");
  assert.equal(ns.choosePipMode({ hasDocumentPiP: false, captureStreamOk: true, canvasDrawOk: false }), "canvas");
  assert.equal(ns.choosePipMode({ hasDocumentPiP: true, captureStreamOk: false, canvasDrawOk: true }), "canvas");
  assert.equal(ns.choosePipMode({ hasDocumentPiP: false, captureStreamOk: false, canvasDrawOk: true }), "canvas");
  assert.equal(ns.choosePipMode({ hasDocumentPiP: true, captureStreamOk: false, canvasDrawOk: false }), "unavailable");
  assert.equal(ns.choosePipMode({ hasDocumentPiP: false, captureStreamOk: false, canvasDrawOk: false }), "unavailable");
  // Non-taint captureStream failure is just "no capture": the canvas cases above
  // already cover reaching canvas PiP; taint is the only capture failure that
  // turns canvasDrawOk false (openStage maps SecurityError → canvasDrawOk: false).
});

test("parseVttCues parses standard WEBVTT and skips invalid blocks", () => {
  const ns = loadTestNamespace();
  const vtt = [
    "WEBVTT",
    "",
    "NOTE this is a comment block",
    "",
    "00:00:01.000 --> 00:00:02.500",
    "first cue",
    "",
    "2",
    "00:01:02,500 --> 00:01:04.000",
    "second cue line one",
    "second cue line two",
    "",
    "garbage block without timing",
    "",
    "not-a-timestamp --> also-bad",
    "unparseable cue",
    "",
    "00:00:03.000 --> 00:00:03.000",
    "zero-length cue",
    ""
  ].join("\n");
  assert.deepEqual(ns.parseVttCues(vtt), [
    { start: 1, end: 2.5, text: "first cue" },
    { start: 62.5, end: 64, text: "second cue line one\nsecond cue line two" }
  ]);
  assert.deepEqual(ns.parseVttCues(""), []);
  assert.deepEqual(ns.parseVttCues("WEBVTT\n"), []);
  // Style/region headers must not become cues even when text follows them.
  assert.deepEqual(ns.parseVttCues([
    "WEBVTT",
    "STYLE",
    "::cue { color: red }",
    "",
    "00:00:05.000 --> 00:00:06.000",
    "after style"
  ].join("\n")), [{ start: 5, end: 6, text: "after style" }]);
});

test("activeCueAt uses start-inclusive, end-exclusive boundaries", () => {
  const ns = loadTestNamespace();
  const cues = [
    { start: 1, end: 2, text: "a" },
    { start: 3, end: 4, text: "b" }
  ];
  assert.deepEqual(ns.activeCueAt(cues, 1), cues[0], "start boundary is inclusive");
  assert.deepEqual(ns.activeCueAt(cues, 1.999), cues[0]);
  assert.equal(ns.activeCueAt(cues, 2), null, "end boundary is exclusive");
  assert.deepEqual(ns.activeCueAt(cues, 3), cues[1]);
  assert.equal(ns.activeCueAt(cues, 4), null, "end boundary is exclusive");
  assert.equal(ns.activeCueAt(cues, 0.5), null, "between cues yields null");
  assert.equal(ns.activeCueAt(cues, 9), null);
  assert.equal(ns.activeCueAt([], 1), null);
  assert.equal(ns.activeCueAt(null, 1), null);
  assert.equal(ns.activeCueAt(cues, Number.NaN), null);
});

test("cuesFromTranscript builds mode-aware cues with source line above translation", () => {
  const ns = loadTestNamespace();
  const transcript = {
    source: [
      { start: 1, end: 2, text: "hello", chunkIndex: 0, segmentIndex: 0 },
      { start: 3, end: 4, text: "world", chunkIndex: 0, segmentIndex: 1 }
    ],
    translated: [
      { start: 1, end: 2, text: "xin chào", chunkIndex: 0, segmentIndex: 0 },
      { start: 3, end: 4, text: "thế giới", chunkIndex: 0, segmentIndex: 1 }
    ]
  };
  assert.deepEqual(ns.cuesFromTranscript(transcript, "translated"), [
    { start: 1, end: 2, text: "xin chào" },
    { start: 3, end: 4, text: "thế giới" }
  ]);
  assert.deepEqual(ns.cuesFromTranscript(transcript, "source"), [
    { start: 1, end: 2, text: "hello" },
    { start: 3, end: 4, text: "world" }
  ]);
  assert.deepEqual(ns.cuesFromTranscript(transcript, "bilingual"), [
    { start: 1, end: 2, text: "hello\nxin chào" },
    { start: 3, end: 4, text: "world\nthế giới" }
  ]);
  // Same-language Vietnamese short-circuit: identical lines collapse to one line.
  const vietnameseOnly = {
    source: [{ start: 1, end: 2, text: "xin chào" }],
    translated: [{ start: 1, end: 2, text: "xin chào" }]
  };
  assert.deepEqual(ns.cuesFromTranscript(vietnameseOnly, "bilingual"), [
    { start: 1, end: 2, text: "xin chào" }
  ]);
  // Segments with identity keys fall back by index when only one side exists.
  assert.deepEqual(ns.cuesFromTranscript({ source: [], translated: [
    { start: 5, end: 6, text: "chỉ có bản dịch", chunkIndex: 1, segmentIndex: 2 }
  ] }, "bilingual"), [{ start: 5, end: 6, text: "chỉ có bản dịch" }]);
});

test("pip-stage.js source wires Document PiP, canvas fallback and full teardown", () => {
  assert.ok(source.includes("documentPictureInPicture"), "Document PiP is the primary mode");
  assert.ok(source.includes("requestWindow"), "Document PiP opens through requestWindow");
  assert.ok(source.includes("captureStream"), "the video is mirrored via captureStream");
  assert.ok(source.includes("requestPictureInPicture"), "the canvas fallback uses standard video PiP");
  assert.ok(source.includes("__fuguangPipStageCleanup"), "a full teardown function is exposed");
  assert.ok(source.includes("resolveSubtitlePresetStyle"), "cues render through the shared preset resolver");
  assert.ok(source.includes("FuguangSubtitlePresets"), "the resolver global is consumed");
  assert.ok(source.includes("FUGUANG_QUERY_PLAYER_STATE"), "cues resolve the active job through the player state");
  assert.ok(source.includes("FUGUANG_GET_PRELOAD_TRANSCRIPT"), "cues prefer the mode-aware transcript");
  assert.ok(source.includes("FUGUANG_GET_PRELOAD_VTT"), "the raw VTT is the fallback cue source");
  assert.ok(source.includes("FUGUANG_PIP_STAGE_NOTICE"), "failures surface a notice message");
  assert.ok(source.includes("onStorageChange"), "the Document PiP subscribes to storage changes");
  assert.ok(source.includes("getTracks"), "mirrored media tracks are stopped on teardown");
  assert.ok(source.includes("clearInterval"), "timers are cleared on teardown");
  assert.ok(source.includes("cancelAnimationFrame"), "animation frames are cancelled on teardown");
  assert.ok(source.includes("pagehide"), "navigation away tears the stage down");
  assert.ok(source.includes("leavepictureinpicture"), "video PiP exit tears the canvas stage down");
  assert.ok(source.includes("SecurityError"), "canvas taint errors are handled explicitly");
  assert.ok(source.includes("NotAllowedError"), "a denied Document PiP falls back to canvas PiP");
  assert.ok(source.includes("captureTainted"), "only a SecurityError from captureStream blocks the canvas fallback");
  assert.ok(/choosePipMode\(\{/.test(source), "openStage picks the mode through the choosePipMode helper");
  assert.ok(source.includes("lineHeight") || source.includes("1.38"), "Vietnamese line-height 1.38 is preserved");
  assert.ok(source.includes("0.72"), "the 72% width constraint is preserved");
  assert.ok(!source.includes("zh:"), "no stray Chinese locale block in this module");
});

test("SW injects pip-stage on demand and no longer stubs the reply", () => {
  assert.ok(!swSource.includes("pip-not-implemented"), "the stub reply is gone");
  assert.ok(
    /case MESSAGE\.OPEN_PIP_STAGE:\s*\n\s*return openPipStage\(resolveSenderTabId\(message, sender\)\);/.test(swSource),
    "OPEN_PIP_STAGE resolves the sender tab and delegates to openPipStage");
  assert.ok(swSource.includes("function openPipStage"), "the openPipStage handler exists");
  assert.ok(
    /src\/content\/subtitle-preset-resolver\.js",\s*"src\/content\/pip-stage\.js/.test(swSource),
    "the resolver is injected before the controller so the shared style global exists");
  assert.ok(swSource.includes('files: ["src/content/subtitle-preset-resolver.js", "src/content/pip-stage.js"]'),
    "the injection uses executeScript files on demand");
});

test("player-controls shows PiP failure notices in the panel", () => {
  assert.ok(playerControlsSource.includes("FUGUANG_PIP_STAGE_NOTICE"), "the panel listens for PiP notices");
  assert.ok(playerControlsSource.includes("handleRuntimeMessage"), "a runtime message handler renders the notice");
  assert.ok(!playerControlsSource.includes("pip-not-implemented"), "the stub notice check is gone");
});

test("pip-stage opens only via the SW trigger, not on injection", () => {
  // Module load runs before the SW's follow-up message; a top-level open would race it.
  const afterListener = source.indexOf("chrome.runtime.onMessage.addListener(handleOpenMessage)");
  assert.ok(!/\bopenStage\(\)/.test(source.slice(afterListener, afterListener + 200)),
    "no top-level openStage call next to the listener");
  assert.ok(source.includes("if (stage || opening)"), "an open-in-flight guard is checked first");
  assert.ok(source.includes("opening = true"), "the in-flight flag is set before the async open");
});
