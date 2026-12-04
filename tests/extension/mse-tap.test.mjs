import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../../extension/src/content/mse-tap.js", import.meta.url), "utf8");

for (const supported of [true, false]) {
  const appended = [];
  const buffer = {
    appendBuffer(data) { appended.push(data); },
    abort() {},
    get timestampOffset() { throw new Error("tap cannot inspect this buffer"); }
  };
  class MediaSource {
    addSourceBuffer() { return buffer; }
    addEventListener() {}
  }
  const window = { addEventListener() {} };
  vm.runInNewContext(source, {
    window, URL: {}, MediaSource, console: { debug() {} },
    AudioDecoder: { isConfigSupported: async () => ({ supported }) }
  });

  const audio = new MediaSource().addSourceBuffer('audio/webm; codecs="opus"');
  await new Promise(resolve => setImmediate(resolve));
  const data = new Uint8Array([0, 1, 2, 3]).subarray(1, 3);
  audio.appendBuffer(data);
  assert.deepEqual(appended, [data], "native audio receives the original bytes even when the tap cannot inspect them");
}

{
  // Regression: MAX_PENDING_BYTES must be defined so Fmp4Parser.push and WebmParser.push do not throw ReferenceError.
  class MediaSource {
    addSourceBuffer() { return { appendBuffer() {}, abort() {}, timestampOffset: 0 }; }
    addEventListener() {}
  }
  const window = { addEventListener() {} };
  vm.runInNewContext(source, {
    window,
    URL: {},
    MediaSource,
    document: { querySelector: () => null },
    console: { debug() {} },
    AudioDecoder: { isConfigSupported: async () => ({ supported: true }) }
  });

  const mp4 = new MediaSource().addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
  const webm = new MediaSource().addSourceBuffer('audio/webm; codecs="opus"');
  await new Promise(resolve => setImmediate(resolve));
  mp4.appendBuffer(new Uint8Array([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70]));
  webm.appendBuffer(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01]));
  assert.equal(window.__fuguangMseTapStats.parseErrors, 0, "fMP4 and WebM parsers must not throw on push");
}

{
  // Regression: a >0.5s forward gap between fragments must advance past the gap instead of spinning forever.
  const listeners = [];
  const posted = [];
  const video = { src: "blob:https://www.youtube.com/1", currentTime: 0.5 };
  const window = {
    addEventListener: (_type, fn) => listeners.push(fn),
    postMessage: msg => posted.push(msg),
    setInterval: () => 1,
    clearInterval: () => {}
  };
  class AudioDecoder {
    constructor() { this.state = "configured"; this.decodeQueueSize = 0; }
    configure() {}
    decode() {}
    close() { this.state = "closed"; }
    addEventListener() {}
    static async isConfigSupported() { return { supported: true }; }
  }
  class EncodedAudioChunk { constructor(init) { this.init = init; } }
  class MediaSource { addSourceBuffer() { return { appendBuffer() {}, abort() {} }; } addEventListener() {} }

  vm.runInNewContext(source, {
    window,
    URL: { createObjectURL: () => "blob:https://www.youtube.com/1" },
    MediaSource,
    AudioDecoder,
    EncodedAudioChunk,
    document: { querySelector: () => video },
    console: { debug() {} }
  });

  const ms = new MediaSource();
  const track = {
    mediaSource: ms,
    kind: "audio",
    init: { audio: { codec: "opus", sampleRate: 48000, channels: 2 } },
    fragments: [
      { start: 0, samples: [{ time: 0, duration: 2, data: new Uint8Array(4) }] },
      { start: 5, samples: [{ time: 5, duration: 2, data: new Uint8Array(4) }] }
    ],
    bytes: 8
  };
  window.__fuguangMseTapRegistry.registerUrl(video.src, ms);
  window.__fuguangMseTapRegistry.tracks.push(track);

  for (const fn of listeners) {
    fn({ source: window, data: { __fuguangMseTapCommand: "start" } });
  }
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(window.__fuguangMseTapStats.resets, 1);
  assert.equal(window.__fuguangMseTapStats.nextTime, 7);
  assert.equal(posted.some(m => m.__fuguangMseTapReset === true && m.t === 5), true);
}
