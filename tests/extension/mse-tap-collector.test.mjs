import assert from "node:assert/strict";
import { FuguangMseTapCollector as tap } from "../../extension/src/background/mse-tap-collector.js";

// helper: encode N seconds of a constant PCM16 value as the bridge does (base64 LE)
function pcmB64(seconds, value) {
  const samples = new Int16Array(Math.round(tap.SAMPLE_RATE * seconds));
  samples.fill(value);
  const bytes = new Uint8Array(samples.buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

{
  // Chunks merge into a gapless WAV in video-time order.
  const collector = tap.createCollector();
  // Post out of order on purpose: 1s at t=1, then 1s at t=0.
  assert.deepEqual(tap.collectorAppendChunk(collector, { t: 1, seconds: 1, pcmB64: pcmB64(1, 222) }), { accepted: true });
  assert.deepEqual(tap.collectorAppendChunk(collector, { t: 0, seconds: 1, pcmB64: pcmB64(1, 111) }), { accepted: true });
  const wav = tap.pcm16ToWav(collector);
  assert.ok(wav instanceof ArrayBuffer);
  const view = new DataView(wav);
  // RIFF header: mono 16 kHz 16-bit, data covers 2 s.
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), tap.SAMPLE_RATE);
  assert.equal(view.getUint32(40, true), 2 * tap.SAMPLE_RATE * 2);
  const pcm = new Int16Array(wav, 44);
  assert.equal(pcm[0], 111);
  assert.equal(pcm[tap.SAMPLE_RATE], 222);
  // Covered spans merged into one.
  assert.deepEqual(collector.spans, [[0, 2]]);
  assert.equal(tap.coveredSeconds(collector), 2);
}

{
  // A seek-sized gap is silenced but keeps video-time alignment.
  const collector = tap.createCollector();
  tap.collectorAppendChunk(collector, { t: 0, seconds: 1, pcmB64: pcmB64(1, 300) });
  tap.collectorAppendChunk(collector, { t: 3, seconds: 1, pcmB64: pcmB64(1, 500) });
  const wav = tap.pcm16ToWav(collector);
  const pcm = new Int16Array(wav, 44);
  assert.equal(pcm[0], 300);
  assert.equal(pcm[tap.SAMPLE_RATE], 0);
  assert.equal(pcm[3 * tap.SAMPLE_RATE], 500);
}

{
  // Overlapping and malformed chunks are rejected; the page is untrusted data.
  const collector = tap.createCollector();
  tap.collectorAppendChunk(collector, { t: 0, seconds: 2, pcmB64: pcmB64(2, 100) });
  assert.deepEqual(tap.collectorAppendChunk(collector, { t: 1, seconds: 2, pcmB64: pcmB64(2, 100) }),
    { accepted: false, reason: "overlap" });
  assert.deepEqual(tap.collectorAppendChunk(collector, { t: -1, seconds: 1, pcmB64: pcmB64(1, 100) }),
    { accepted: false, reason: "invalid" });
  assert.deepEqual(tap.collectorAppendChunk(collector, { t: 5, seconds: 0, pcmB64: "" }),
    { accepted: false, reason: "invalid" });
  // Length far from the declared seconds.
  assert.deepEqual(tap.collectorAppendChunk(collector, { t: 5, seconds: 1, pcmB64: pcmB64(0.1, 100) }),
    { accepted: false, reason: "size" });
  assert.equal(collector.chunks.length, 1);
  assert.equal(collector.duplicated, 1);
}

{
  // Near-adjacent chunks (sub-gap jitter) stay at their video time.
  const collector = tap.createCollector();
  tap.collectorAppendChunk(collector, { t: 0, seconds: 1, pcmB64: pcmB64(1, 700) });
  tap.collectorAppendChunk(collector, { t: 1.02, seconds: 1, pcmB64: pcmB64(1, 800) });
  const wav = tap.pcm16ToWav(collector);
  const pcm = new Int16Array(wav, 44);
  assert.equal(pcm[Math.round(1.02 * tap.SAMPLE_RATE)], 800);
  assert.ok(tap.coveredSeconds(collector) > 1.9);
}

{
  // An empty collector yields no WAV.
  assert.equal(tap.pcm16ToWav(tap.createCollector()), null);
}

{
  // Mid-video start (chunks[0].t > 0) keeps video-time alignment without throwing RangeError.
  const collector = tap.createCollector();
  assert.deepEqual(tap.collectorAppendChunk(collector, { t: 10, seconds: 1, pcmB64: pcmB64(1, 444) }), { accepted: true });
  const wav = tap.pcm16ToWav(collector);
  assert.ok(wav instanceof ArrayBuffer);
  const pcm = new Int16Array(wav, 44);
  assert.equal(pcm.length, 11 * tap.SAMPLE_RATE);
  assert.equal(pcm[0], 0);
  assert.equal(pcm[10 * tap.SAMPLE_RATE], 444);
}

{
  // Reset signals are counted even with seconds=0 and empty pcmB64; malformed base64 returns invalid cleanly.
  const collector = tap.createCollector();
  assert.deepEqual(
    tap.collectorAppendChunk(collector, { reset: true, t: 12, seconds: 0, pcmB64: "" }),
    { accepted: true, reset: true }
  );
  assert.equal(collector.resets, 1);
  assert.deepEqual(
    tap.collectorAppendChunk(collector, { t: 0, seconds: 1, pcmB64: "!!!not-base64!!!" }),
    { accepted: false, reason: "invalid" }
  );
}
