import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../../extension/src/content/player-controls.js", import.meta.url), "utf8");

function loadTestNamespace() {
  const context = vm.createContext({
    globalThis: {},
    window: {},
    document: {},
    chrome: {},
    location: { hostname: "example.test" }
  });
  vm.runInContext("globalThis.__FUGUANG_PLAYER_CONTROLS_TEST__ = {}", context, { filename: "test-hook.js" });
  vm.runInContext(source, context, { filename: "player-controls.js" });
  return context.globalThis.__FUGUANG_PLAYER_CONTROLS_TEST__;
}

test("platform selector table", () => {
  const ns = loadTestNamespace();
  assert.deepEqual([...ns.platformAnchorSelector("www.bilibili.com")],
    [".bpx-player-control-bottom-right", ".squirtle-video-right"]);
  assert.deepEqual([...ns.platformAnchorSelector("bilibili.tv")],
    [".bpx-player-control-bottom-right", ".squirtle-video-right"]);
  assert.deepEqual([...ns.platformAnchorSelector("www.bilibili.tv")],
    [".bpx-player-control-bottom-right", ".squirtle-video-right"]);
  assert.deepEqual([...ns.platformAnchorSelector("douyin.com")], [".xg-right-controls", ".xgplayer-controls"]);
  assert.deepEqual([...ns.platformAnchorSelector("www.tiktok.com")], [".xg-right-controls", ".xgplayer-controls"]);
  assert.deepEqual([...ns.platformAnchorSelector("www.xiaohongshu.com")], [".xg-right-controls", ".xgplayer-controls"]);
  assert.deepEqual([...ns.platformAnchorSelector("www.youtube.com")], [".ytp-right-controls"]);
  assert.deepEqual([...ns.platformAnchorSelector("music.youtube.com")], [".ytp-right-controls"]);
  // Custom allowed hosts: empty list means the corner fallback anchor.
  assert.deepEqual([...ns.platformAnchorSelector("niche-videos.test")], []);
  assert.deepEqual([...ns.platformAnchorSelector("")], []);
});

test("resolveAnchorMount picks the first matching control bar", () => {
  const ns = loadTestNamespace();
  const bar = { tag: "bilibili-right" };
  const doc = {
    querySelector: selector => selector === ".bpx-player-control-bottom-right" ? bar : null
  };
  assert.equal(ns.resolveAnchorMount("www.bilibili.com", doc), bar);
  assert.equal(ns.resolveAnchorMount("douyin.com", doc), null, "no xgplayer bar present");
  assert.equal(ns.resolveAnchorMount("douyin.com", { querySelector: () => null }), null);
  assert.equal(ns.resolveAnchorMount("douyin.com", null), null);
});

test("job stage mapping table", () => {
  const ns = loadTestNamespace();
  assert.equal(ns.mapJobStageToStatusKey(null), "idle");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "queued" }), "probing");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "extracting" }), "extracting");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "asr" }), "translating");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "asr_inflight" }), "translating");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "translation" }), "translating");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "retry_translation" }), "translating");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "retrying" }), "translating");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "completed" }), "ready");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "completed_with_warnings" }), "ready");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "failed" }), "error");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "interrupted" }), "error");
  assert.equal(ns.mapJobStageToStatusKey({ stage: "cancelled" }), "error");
  assert.equal(ns.mapJobStageToStatusKey({}), "translating", "an unknown live stage maps to translating");
  assert.equal(ns.mapJobStageToStatusKey({ error: "boom" }), "error", "an unknown stage with an error message maps to error");
});

test("Alt+T editable-target guard", () => {
  const ns = loadTestNamespace();
  assert.equal(ns.isEditableTarget({ tagName: "INPUT" }), true);
  assert.equal(ns.isEditableTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(ns.isEditableTarget({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(ns.isEditableTarget({ tagName: "DIV", isContentEditable: false }), false);
  assert.equal(ns.isEditableTarget({ tagName: "DIV" }), false);
  assert.equal(ns.isEditableTarget(null), false);
});

test("Shadow DOM isolation and mount protocol markers are present in the source", () => {
  assert.ok(source.includes("attachShadow"), "the anchor and panel live inside one Shadow DOM host");
  assert.ok(source.includes("data-fuguang-anchor"), "the anchor marks its mount with a queryable attribute");
  assert.ok(!source.includes("[data-fuguangAnchor]"), "the duplicate guard never queries the camelCase dataset name");
  assert.ok(!source.includes("chrome.tabs.query"), "content scripts cannot resolve tabs; the SW uses sender.tab");
  assert.ok(source.includes('event.code !== "KeyT"'), "Alt+T checks the KeyT key code");
  assert.ok(source.includes("event.altKey"), "Alt+T requires the Alt modifier");
  assert.ok(source.includes("isComposing"), "IME composition keystrokes are ignored");
  assert.ok(source.includes("__fuguangPlayerControlsCleanup"), "a full teardown function is exposed");
  assert.ok(source.includes("FUGUANG_QUERY_PLAYER_STATE"), "the anchor polls the SW player state");
  assert.ok(source.includes("FUGUANG_OPEN_PIP_STAGE"), "the panel wires the PiP Stage message for ticket 06");
  assert.ok(source.includes("FUGUANG_OPEN_MANAGEMENT_HUB"), "the panel opens the Management Hub");
  assert.ok(source.includes("fullscreenchange"), "the host moves into fullscreen elements");
  assert.ok(source.includes("chrome.storage.onChanged.addListener"), "the panel reflects storage changes made elsewhere");
  assert.ok(source.includes("fuguangUiLocale"), "the locale follows the shared UI locale key");
  assert.ok(!source.includes("zh:"), "no stray Chinese locale block in this module");
});

test("SW resolves the sender tab for anchor messages", () => {
  const swSource = fs.readFileSync(
    new URL("../../extension/src/background/service-worker.js", import.meta.url), "utf8");
  assert.ok(swSource.includes("resolveSenderTabId"), "the SW resolves the sender's tab for anchor messages");
  assert.ok(
    /case MESSAGE\.QUERY_PLAYER_STATE:[^]*?resolveSenderTabId\(message, sender\)/.test(swSource),
    "QUERY_PLAYER_STATE falls back to sender.tab.id");
  assert.ok(
    /case MESSAGE\.START_PRELOAD_AUTO:[^]*?resolveStartPreloadTabId\(message, sender\)/.test(swSource),
    "START_PRELOAD_AUTO falls back to sender.tab.id");
});

// Regression (live smoke ticket 07): bindPanelEvents/render look these controls up by class,
// so every class selector the code binds to must exist in the shadow template. A missing one
// threw at mount time and the anchor never appeared.
test("every class bound in bindPanelEvents/render exists in the shadow template", () => {
  const templateMatch = source.match(/shadow\.innerHTML = `([\s\S]*?)`;/);
  assert.ok(templateMatch, "the shadow template is present");
  const template = templateMatch[1];
  const bound = [...source.matchAll(/querySelector\("(\.[a-z-]+)"\)/g)].map(m => m[1]);
  assert.ok(bound.length >= 10, "the code binds several panel controls by class");
  for (const selector of bound) {
    assert.ok(
      template.includes(selector.slice(1)),
      `class ${selector} referenced in code must exist in the template markup`);
  }
});
