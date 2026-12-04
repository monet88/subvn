import assert from "node:assert/strict";
import fs from "node:fs";

const files = {
  background: read("extension/src/background/service-worker.js"),
  sidepanel: read("extension/src/sidepanel/sidepanel.js"),
  offscreen: read("extension/src/offscreen/offscreen.js"),
  overlay: read("extension/src/content/subtitle-overlay.js"),
  mediaBridge: read("extension/src/content/media-bridge.js"),
  pageSniffer: read("extension/src/content/page-sniffer.js"),
  playerControls: read("extension/src/content/player-controls.js"),
  pipStage: read("extension/src/content/pip-stage.js")
};
const webFfmpeg = read("extension/web-ffmpeg/src/app.js");

const backgroundMessages = parseMessageObject(files.background);
const sidepanelMessages = parseMessageObject(files.sidepanel);
const offscreenMessages = parseMessageObject(files.offscreen);
const overlayMessages = parseMessageObject(files.overlay);

assert.deepEqual(sidepanelMessages, pick(backgroundMessages, Object.keys(sidepanelMessages)));
assert.deepEqual(offscreenMessages, pick(backgroundMessages, Object.keys(offscreenMessages)));
assert.deepEqual(
  overlayMessages,
  pick(backgroundMessages, ["DETACH_PRELOAD_VTT", "ATTACH_VTT", "GET_VIDEO_STATE", "SEEK_MEDIA"])
);

const backgroundHandled = messageKeysForPattern(files.background, /case MESSAGE\.([A-Z0-9_]+):/g);
// Every declared background message must be handled somewhere (handleMessage switch, an
// offscreen relay, or the side-panel status port), and every handled case must correspond
// to a declared key. These reverse invariants replace a hard-coded Set that every feature
// had to update by hand and that merge branches had to reconstruct as a union after diverging.
const backgroundDeclared = messageKeysForPattern(files.background, /\b([A-Z0-9_]+):\s*"FUGUANG_[A-Z0-9_]+"/g);
// Deliberately unhandled declarations:
// - ATTACH_VTT: sent to tabs; validated/rebound SW-side without a switch case.
// - OFFSCREEN_* / SIDEPANEL_SUBSCRIBE / SIDEPANEL_JOB_CHANGED: port + offscreen protocols.
const backgroundDeclaredWithoutSwitch = new Set([
  "ATTACH_VTT",
  "OFFSCREEN_WEB_FFMPEG_EXTRACT_AUDIO",
  "OFFSCREEN_WEB_FFMPEG_COLLECT_SPEECH_AUDIO",
  "OFFSCREEN_CANCEL_JOB",
  "OFFSCREEN_GET_ACTIVE_MEDIA_HEADER_LEASES",
  "SIDEPANEL_SUBSCRIBE",
  "SIDEPANEL_JOB_CHANGED",
  // MSE_TAP_CONTROL is consumed by the mse-tap-bridge content script.
  "MSE_TAP_CONTROL"
]);
for (const key of backgroundDeclaredWithoutSwitch) {
  assert.ok(backgroundDeclared.has(key), `${key} must stay declared (remove it from the exception list if the key is gone)`);
}
const switchExpected = new Set(
  [...backgroundDeclared].filter(key => !backgroundDeclaredWithoutSwitch.has(key))
);
assert.deepEqual(
  backgroundHandled,
  switchExpected,
  "every declared background message must have a handleMessage case (and vice versa; update the exception list when a new port/offscreen-relay message is added)"
);

const sidepanelSent = messageKeysForPattern(files.sidepanel, /type:\s*MESSAGE\.([A-Z0-9_]+)/g);
sidepanelSent.delete("SIDEPANEL_SUBSCRIBE");
assert.equal(hasSetDifference(sidepanelSent, backgroundHandled), false);
assert.ok(files.sidepanel.includes("MESSAGE.SIDEPANEL_JOB_CHANGED"));
assert.ok(files.background.includes("MESSAGE.SIDEPANEL_SUBSCRIBE"));

const offscreenHandled = messageKeysForPattern(files.offscreen, /message\?\.type === MESSAGE\.([A-Z0-9_]+)/g);
assert.deepEqual(offscreenHandled, new Set([
  "OFFSCREEN_WEB_FFMPEG_EXTRACT_AUDIO",
  "OFFSCREEN_WEB_FFMPEG_COLLECT_SPEECH_AUDIO",
  "OFFSCREEN_CANCEL_JOB",
  "OFFSCREEN_GET_ACTIVE_MEDIA_HEADER_LEASES"
]));

const offscreenSent = messageKeysForPattern(files.offscreen, /type:\s*MESSAGE\.([A-Z0-9_]+)/g);
assert.equal(hasSetDifference(offscreenSent, backgroundHandled), false);

const backgroundRuntimeSent = messageKeysForPattern(files.background, /chrome\.runtime\.sendMessage\(\{\s*type:\s*MESSAGE\.([A-Z0-9_]+)/g);
assert.deepEqual(backgroundRuntimeSent, new Set([
  "OFFSCREEN_WEB_FFMPEG_EXTRACT_AUDIO",
  "OFFSCREEN_WEB_FFMPEG_COLLECT_SPEECH_AUDIO",
  "OFFSCREEN_CANCEL_JOB",
  "OFFSCREEN_GET_ACTIVE_MEDIA_HEADER_LEASES"
]));
assert.equal(hasSetDifference(backgroundRuntimeSent, offscreenHandled), false);

const overlayHandled = messageKeysForPattern(files.overlay, /message\?\.type === MESSAGE\.([A-Z0-9_]+)/g);
// OPEN_PIP_STAGE and PIP_STAGE_NOTICE are consumed by the PiP Stage controller, not the overlay.
const pipStageHandled = new Set(["OPEN_PIP_STAGE", "PIP_STAGE_NOTICE"]);
// MSE_TAP_CONTROL is consumed by the mse-tap-bridge content script.
const mseTapHandled = new Set(["MSE_TAP_CONTROL"]);
const backgroundTabSent = messageKeysForPattern(files.background, /(?:broadcastMessageToFrames\([^,]+,\s*\{\s*type:\s*MESSAGE\.|chrome\.tabs\.sendMessage\([^,]+,\s*\{\s*type:\s*MESSAGE\.)([A-Z0-9_]+)/g);
assert.equal(hasSetDifference(backgroundTabSent, new Set([...overlayHandled, ...pipStageHandled, ...mseTapHandled])), false);
assert.ok(
  /case MESSAGE\.PIP_STAGE_NOTICE:[^]*?chrome\.tabs\.sendMessage\([^]*?PIP_STAGE_NOTICE/.test(files.background),
  "the SW relays PiP notices to the sender tab");

for (const messageKey of Object.keys(backgroundMessages)) {
  const occurrences = countMessageKeyOccurrences(files.background, messageKey);
  assert.ok(occurrences > 1, `background message ${messageKey} is defined but never used`);
}

assert.deepEqual(runtimeMessagesFromMediaBridge(), new Set([
  backgroundMessages.PAGE_MEDIA_FOUND,
  backgroundMessages.PAGE_CONTEXT_FOUND,
  backgroundMessages.PAGE_SOFT_CAPTIONS
]));
assert.ok(files.pageSniffer.includes("FUGUANG_PAGE_SNIFFER_MEDIA"));
assert.ok(files.pageSniffer.includes("FUGUANG_PAGE_SNIFFER_CONTEXT"));
assert.ok(files.pageSniffer.includes("FUGUANG_PAGE_SNIFFER_SOFT_CAPTIONS"));

const offscreenWebFfmpegRequests = new Set([
  ...files.offscreen.matchAll(/type:\s*"([^"]+)"/g)
].map(match => match[1]).filter(type => ["ping", "load", "extract-audio", "concat-audio", "collect-speech-audio"].includes(type)));
assert.deepEqual(offscreenWebFfmpegRequests, new Set(["ping", "load", "extract-audio", "concat-audio", "collect-speech-audio"]));

const webFfmpegHandledRequests = new Set([
  ...webFfmpeg.matchAll(/message\.type === "([^"]+)"/g)
].map(match => match[1]));
assert.deepEqual(webFfmpegHandledRequests, new Set(["ping", "load", "extract-audio", "concat-audio", "collect-speech-audio"]));

const webFfmpegReplies = new Set([
  ...webFfmpeg.matchAll(/type:\s*"([^"]+)"/g)
].map(match => match[1]).filter(type => ["ready", "loaded", "result", "progress", "error"].includes(type)));
assert.deepEqual(webFfmpegReplies, new Set(["ready", "loaded", "result", "progress", "error"]));
const offscreenHandledReplies = new Set([
  ...files.offscreen.matchAll(/message\.type === "([^"]+)"/g)
].map(match => match[1]).filter(type => ["ready", "loaded", "result", "progress", "error"].includes(type)));
assert.deepEqual(offscreenHandledReplies, new Set(["ready", "loaded", "result", "progress", "error"]));

for (const [name, source] of Object.entries(files)) {
  const rawRuntimeMessages = [...source.matchAll(/["'](FUGUANG_[A-Z0-9_]+)["']/g)].map(match => match[1]);
  const known = new Set([
    ...Object.values(backgroundMessages),
    "FUGUANG_PAGE_SNIFFER_MEDIA",
    "FUGUANG_PAGE_SNIFFER_CONTEXT",
    "FUGUANG_PAGE_SNIFFER_SOFT_CAPTIONS"
  ]);
  const unknown = rawRuntimeMessages.filter(value => !known.has(value));
  assert.deepEqual(unknown, [], `${name} contains unknown Fuguang message strings`);
}

function parseMessageObject(source) {
  const block = source.match(/const MESSAGE = \{([\s\S]*?)\n\s*};/)?.[1] || "";
  const entries = {};
  for (const match of block.matchAll(/\b([A-Z0-9_]+):\s*"([^"]+)"/g)) {
    entries[match[1]] = match[2];
  }
  return entries;
}

function pick(source, keys) {
  return Object.fromEntries(keys.map(key => [key, source[key]]));
}

function messageKeysForPattern(source, pattern) {
  return new Set([...source.matchAll(pattern)].map(match => match[1]));
}

function hasSetDifference(left, right) {
  return [...left].some(value => !right.has(value));
}

function countMessageKeyOccurrences(source, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (source.match(new RegExp(`\\b(?:${escaped}|MESSAGE\\.${escaped})\\b`, "g")) || []).length;
}

function runtimeMessagesFromMediaBridge() {
  const values = new Set();
  const constants = {};
  for (const match of files.mediaBridge.matchAll(/\b([A-Z0-9_]+)\s*=\s*"([^"]+)"/g)) {
    constants[match[1]] = match[2];
  }
  for (const match of files.mediaBridge.matchAll(/type:\s*([A-Z0-9_]+)/g)) {
    if (constants[match[1]]) {
      values.add(constants[match[1]]);
    }
  }
  return values;
}

function read(relativePath) {
  return fs.readFileSync(new URL(`../../${relativePath}`, import.meta.url), "utf8");
}
