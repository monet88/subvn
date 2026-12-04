import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { createHarness, FakeMedia } from "../helpers/subtitle-overlay.mjs";

const fsRead = url => fs.readFileSync(new URL(url, import.meta.url), "utf8");
const resolverSource = fsRead("../../extension/src/content/subtitle-preset-resolver.js");
const dimmerSource = fsRead("../../extension/src/content/cinema-dimmer.js");
const overlaySource = fsRead("../../extension/src/content/subtitle-overlay.js");
const sidepanelSource = fsRead("../../extension/src/sidepanel/sidepanel.js");
const sidepanelHtml = fsRead("../../extension/src/sidepanel/sidepanel.html");

function loadPureModules() {
  const context = vm.createContext({});
  vm.runInContext(resolverSource, context, { filename: "subtitle-preset-resolver.js" });
  vm.runInContext(dimmerSource, context, { filename: "cinema-dimmer.js" });
  return context;
}

function mediaElement(style = {}) {
  return { style };
}

const SAMPLE_VTT = `WEBVTT

00:00:00.500 --> 00:00:02.000
first cue
`;

test("all six presets resolve to distinct, non-empty style bundles", () => {
  const { FuguangSubtitlePresets } = loadPureModules();
  const names = ["outline", "box_outline", "glass_box", "cinema", "cinema_outline", "light_box"];
  assert.deepEqual([...FuguangSubtitlePresets.PRESET_NAMES], names);
  const resolved = names.map(name => FuguangSubtitlePresets.resolveSubtitlePresetStyle(name, 78));
  for (const style of resolved) {
    for (const key of ["background", "border", "boxShadow", "backdropBlur", "primaryColor", "primaryOutline", "secondaryColor", "secondaryOutline"]) {
      assert.equal(typeof style[key], "string", `${key} must be a string`);
    }
    assert.ok(style.background.length > 0);
    assert.ok(style.primaryColor.length > 0);
    assert.ok(style.secondaryColor.length > 0);
    assert.ok(style.primaryOutline.length > 0);
  }
  assert.deepEqual(
    new Set(resolved.map(style => JSON.stringify(style))).size,
    names.length,
    "each preset must produce a visually distinct bundle"
  );
  // outline is text-shadow only, no box; cinema is a full dark bar with no border.
  const [outline, , glassBox, cinema] = resolved;
  assert.equal(outline.background, "transparent");
  assert.match(outline.primaryOutline, /text|shadow|0 1px/);
  assert.match(glassBox.backdropBlur, /blur\(/);
  assert.match(glassBox.border, /1px solid/);
  assert.equal(cinema.border, "none");
  assert.match(cinema.background, /rgba\(12/);
  // box_outline keeps the historical overlay look.
  assert.equal(FuguangSubtitlePresets.resolveSubtitlePresetStyle("box_outline", 78).background, "rgba(22, 22, 24, 0.78)");
  // Hover backgrounds stay preset-aware: light_box stays light, cinema builds on its 0.92 floor.
  assert.equal(FuguangSubtitlePresets.resolveSubtitlePresetStyle("light_box", 78).hoverBackground, "rgba(248, 248, 246, 0.86)");
  assert.equal(FuguangSubtitlePresets.resolveSubtitlePresetStyle("cinema", 78).hoverBackground, "rgba(12, 12, 14, 0.96)");
  assert.equal(FuguangSubtitlePresets.resolveSubtitlePresetStyle("outline", 78).hoverBackground, "transparent");
});

test("box_outline is the default and unknown values fall back to it", () => {
  const { FuguangSubtitlePresets } = loadPureModules();
  assert.equal(FuguangSubtitlePresets.DEFAULT_PRESET, "box_outline");
  for (const value of ["", undefined, null, "neon", "BOX_OUTLINE", 42]) {
    assert.equal(FuguangSubtitlePresets.normalizeSubtitlePreset(value), "box_outline", String(value));
  }
  assert.deepEqual(
    FuguangSubtitlePresets.resolveSubtitlePresetStyle("unknown-preset", 78),
    FuguangSubtitlePresets.resolveSubtitlePresetStyle("box_outline", 78)
  );
});

test("opacity input clamps to 0..95 and tolerates non-numeric values", () => {
  const { FuguangSubtitlePresets } = loadPureModules();
  const backgrounds = percent =>
    FuguangSubtitlePresets.resolveSubtitlePresetStyle("box_outline", percent).background;
  assert.equal(backgrounds(-20), "rgba(22, 22, 24, 0)");
  assert.equal(backgrounds(200), "rgba(22, 22, 24, 0.95)");
  assert.equal(backgrounds(78), "rgba(22, 22, 24, 0.78)");
  assert.equal(backgrounds("abc"), "rgba(22, 22, 24, 0)");
  assert.equal(backgrounds(NaN), "rgba(22, 22, 24, 0)");
  assert.equal(backgrounds(undefined), "rgba(22, 22, 24, 0)");
});

test("overlay style regeneration keeps the Vietnamese line-height contract in both blocks", () => {
  // The overlay generates its overlay block and ::cue block from one template; both must
  // keep line-height: 1.38 for Vietnamese diacritics.
  assert.equal((overlaySource.match(/line-height: 1\.38/g) || []).length, 2);
  assert.match(overlaySource, /width: min\(72vw, 980px\)/);
  assert.match(overlaySource, /width: min\(72%, 980px\)/);
  assert.match(overlaySource, /max-width: calc\(100vw - 32px\)/);
  const styleTextMatch = overlaySource.match(/style\.textContent = buildOverlayStyleText\(/);
  assert.ok(styleTextMatch, "style element content must be generated from the preset resolver");
  assert.ok(sidepanelSource.includes("normalizeSubtitlePresetValue"), "sidepanel must normalize stored preset values");
  for (const key of ["subtitlePreset", "subtitleLockCenter", "cinemaDimPercent"]) {
    assert.ok(sidepanelSource.includes(`"${key}"`), `${key} must be in SUBTITLE_SYNC_KEYS`);
    assert.match(sidepanelHtml, new RegExp(`id="${key}"`));
  }
});

test("cinema dimmer applies, clamps, and restores idempotently", () => {
  const { FuguangCinemaDimmer } = loadPureModules();
  const element = mediaElement({ filter: "" });

  assert.equal(FuguangCinemaDimmer.applyCinemaDimmer(element, 40), true);
  assert.equal(element.style.filter, "brightness(0.6)");
  // Re-applying the same percent is idempotent.
  assert.equal(FuguangCinemaDimmer.applyCinemaDimmer(element, 40), true);
  assert.equal(element.style.filter, "brightness(0.6)");
  // Values clamp at 0..60.
  FuguangCinemaDimmer.applyCinemaDimmer(element, 120);
  assert.equal(element.style.filter, "brightness(0.4)");
  // 0% restores and clears the inline property.
  assert.equal(FuguangCinemaDimmer.restoreCinemaDimmer(element), true);
  assert.equal("filter" in element.style, false);
  // Restore without a prior apply is a safe no-op that also clears any stray filter.
  assert.equal(FuguangCinemaDimmer.restoreCinemaDimmer(element), false);
  assert.equal("filter" in element.style, false);
});

test("cinema dimmer saves and restores a pre-existing inline filter", () => {
  const { FuguangCinemaDimmer } = loadPureModules();
  const element = mediaElement({ filter: "contrast(1.2)" });

  FuguangCinemaDimmer.applyCinemaDimmer(element, 30);
  assert.equal(element.style.filter, "brightness(0.7)");
  FuguangCinemaDimmer.restoreCinemaDimmer(element);
  assert.equal(element.style.filter, "contrast(1.2)");
  // Restoring again without a new apply is a no-op that keeps the restored value.
  FuguangCinemaDimmer.restoreCinemaDimmer(element);
  assert.equal(element.style.filter, "contrast(1.2)");
  // Restore without a saved snapshot leaves an untouched inline filter alone.
  const stray = mediaElement({ filter: "saturate(2)" });
  FuguangCinemaDimmer.restoreCinemaDimmer(stray);
  assert.equal(stray.style.filter, "saturate(2)");
});

test("a drag always wins: x moves freely even while center lock stays on", async () => {
  const video = new FakeMedia({ currentTime: 1, paused: false });
  const harness = createHarness({ videos: [video], settings: { subtitleLockCenter: true } });
  await harness.ready();
  assert.equal((await harness.send({ type: "FUGUANG_ATTACH_VTT", vtt: SAMPLE_VTT })).ok, true);

  harness.overlay().dispatchEvent({
    type: "mousedown",
    clientX: 640,
    clientY: 520,
    preventDefault: () => {}
  });
  harness.context.document.dispatchEvent({ type: "mousemove", clientX: 20, clientY: 300 });
  harness.context.document.dispatchEvent({ type: "mouseup", clientX: 20, clientY: 300 });

  const overlay = harness.overlay();
  assert.equal(overlay.style.left, "240px", "horizontal drag must be free even with center lock on");
  assert.notEqual(overlay.style.top, "180px", "vertical drag must stay free");
});

test("center lock off restores free two-dimensional dragging", async () => {
  const video = new FakeMedia({ currentTime: 1, paused: false });
  const harness = createHarness({ videos: [video], settings: { subtitleLockCenter: false } });
  await harness.ready();
  assert.equal((await harness.send({ type: "FUGUANG_ATTACH_VTT", vtt: SAMPLE_VTT })).ok, true);

  harness.overlay().dispatchEvent({
    type: "mousedown",
    clientX: 640,
    clientY: 520,
    preventDefault: () => {}
  });
  harness.context.document.dispatchEvent({ type: "mousemove", clientX: 20, clientY: 300 });
  harness.context.document.dispatchEvent({ type: "mouseup", clientX: 20, clientY: 300 });

  const overlay = harness.overlay();
  assert.notEqual(overlay.style.left, "320px", "x must move off-center when unlocked");
});

test("cinema dimmer follows storage changes and media rebinding", async () => {
  const video = new FakeMedia({ currentTime: 1, paused: false });
  const harness = createHarness({ videos: [video], settings: { cinemaDimPercent: 30 } });
  await harness.ready();
  assert.equal((await harness.send({ type: "FUGUANG_ATTACH_VTT", vtt: SAMPLE_VTT })).ok, true);
  assert.equal(video.style.filter, "brightness(0.7)");

  // A storage change to 0% restores the video immediately.
  harness.emitStorage({ cinemaDimPercent: { newValue: 0 } });
  await harness.ready();
  assert.equal("filter" in video.style, false);

  // A storage change to a nonzero value re-applies to the bound video.
  harness.emitStorage({ cinemaDimPercent: { newValue: 60 } });
  await harness.ready();
  assert.equal(video.style.filter, "brightness(0.4)");

  // Detach restores even when the storage value is still nonzero.
  await harness.send({ type: "FUGUANG_DETACH_PRELOAD_VTT" });
  assert.equal("filter" in video.style, false);
});

test("toggling center lock on snaps a dragged x back to center", async () => {
  // resetCaptionPosition() is scoped inside the overlay IIFE, so the reset is covered via
  // the snap-on-lock path it shares: turning the lock on re-pins x at DEFAULT_POSITION.x.
  const video = new FakeMedia({ currentTime: 1, paused: false });
  const harness = createHarness({ videos: [video], settings: { subtitleLockCenter: false } });
  await harness.ready();
  assert.equal((await harness.send({ type: "FUGUANG_ATTACH_VTT", vtt: SAMPLE_VTT })).ok, true);

  // Drag off-center while unlocked.
  harness.overlay().dispatchEvent({
    type: "mousedown",
    clientX: 640,
    clientY: 520,
    preventDefault: () => {}
  });
  harness.context.document.dispatchEvent({ type: "mousemove", clientX: 20, clientY: 300 });
  harness.context.document.dispatchEvent({ type: "mouseup", clientX: 20, clientY: 300 });
  assert.notEqual(harness.overlay().style.left, "320px", "sanity: drag moved x off-center while unlocked");

  harness.emitStorage({ subtitleLockCenter: { newValue: true } });
  await harness.ready();

  assert.equal(harness.overlay().style.left, "320px", "enabling center lock must snap x back to center");
});

test("removing captionPosition (sidepanel reset) snaps the overlay back to default", async () => {
  const video = new FakeMedia({ currentTime: 1, paused: false });
  const harness = createHarness({ videos: [video], settings: { subtitleLockCenter: false } });
  await harness.ready();
  assert.equal((await harness.send({ type: "FUGUANG_ATTACH_VTT", vtt: SAMPLE_VTT })).ok, true);

  // Drag off-center while unlocked.
  harness.overlay().dispatchEvent({
    type: "mousedown",
    clientX: 640,
    clientY: 520,
    preventDefault: () => {}
  });
  harness.context.document.dispatchEvent({ type: "mousemove", clientX: 20, clientY: 300 });
  harness.context.document.dispatchEvent({ type: "mouseup", clientX: 20, clientY: 300 });
  assert.notEqual(harness.overlay().style.left, "320px", "sanity: drag moved x off-center while unlocked");

  // The sidepanel reset removes the key; a removal carries only oldValue.
  harness.emitStorage({ captionPosition: { oldValue: { x: 0.2, y: 0.5 } } });
  await harness.ready();

  assert.equal(harness.overlay().style.left, "320px", "position removal must reset x to the centered default");
  assert.equal(harness.overlay().style.top, "180px", "position removal must reset y to the default");
});

test("management hub exposes the six presets with vi/zh/en labels and no stray Chinese in new copy", () => {
  const presetSelectMatch = sidepanelHtml.match(/<select id="subtitlePreset">([\s\S]*?)<\/select>/);
  assert.ok(presetSelectMatch, "subtitle preset select missing");
  const values = [...presetSelectMatch[1].matchAll(/<option value="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(values, ["outline", "box_outline", "glass_box", "cinema", "cinema_outline", "light_box"]);
  for (const id of ["subtitleLockCenter", "cinemaDimPercent", "resetCaptionPosition"]) {
    assert.ok(sidepanelHtml.includes(`id="${id}"`), `${id} control missing`);
  }
  for (const key of [
    "subtitlePreset",
    "subtitlePresetOutline",
    "subtitlePresetBoxOutline",
    "subtitlePresetGlassBox",
    "subtitlePresetCinema",
    "subtitlePresetCinemaOutline",
    "subtitlePresetLightBox",
    "subtitleLockCenter",
    "cinemaDimPercent",
    "resetCaptionPosition",
    "captionPositionReset",
    "captionPositionResetFailed"
  ]) {
    assert.match(sidepanelSource, new RegExp(`${key}: "[^"]+"`, "g"));
  }
  const viBlock = sidepanelSource.slice(
    sidepanelSource.indexOf("subtitlePreset:"),
    sidepanelSource.indexOf("captionPositionResetFailed:", sidepanelSource.indexOf("subtitlePreset:"))
  );
  // The Vietnamese block is first; its new labels must not contain CJK characters.
  assert.equal(/[一-鿿]/.test(viBlock), false, "Vietnamese labels must be free of Chinese characters");
  const enBlock = sidepanelSource.slice(
    sidepanelSource.indexOf('subtitlePreset: "Subtitle Preset"'),
    sidepanelSource.indexOf('captionPositionResetFailed: "Failed')
  );
  assert.equal(/[一-鿿]/.test(enBlock), false, "English labels must be free of Chinese characters");
});

test("fresh install defaults player overlay y to 0.5 and transient small rects do not mutate saved position", async () => {
  const video = new FakeMedia({ currentTime: 1, paused: false });
  const harness = createHarness({ videos: [video] });
  await harness.ready();
  assert.equal((await harness.send({ type: "FUGUANG_ATTACH_VTT", vtt: SAMPLE_VTT })).ok, true);
  assert.equal(harness.overlay().style.top, "180px", "fresh install must default player y to 0.5, not legacy 0.72");

  // Transient collapsed rect should clamp rendered style without overwriting saved 0.5 ratio.
  video.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 20 });
  harness.videos[0].currentTime = 1.1;
  harness.videos[0].dispatchEvent({ type: "timeupdate" });
  video.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360 });
  assert.equal((await harness.send({ type: "FUGUANG_ATTACH_VTT", vtt: SAMPLE_VTT })).ok, true);
  assert.equal(harness.overlay().style.top, "180px", "restored rect must keep original saved 0.5 ratio");

  const legacyHarness = createHarness({ videos: [new FakeMedia({ currentTime: 1, paused: false })], settings: { captionTopRatio: 0.8 } });
  await legacyHarness.ready();
  assert.equal((await legacyHarness.send({ type: "FUGUANG_ATTACH_VTT", vtt: SAMPLE_VTT })).ok, true);
  assert.equal(legacyHarness.overlay().style.top, "288px", "explicit legacy captionTopRatio still migrates when captionPosition is absent");
});
