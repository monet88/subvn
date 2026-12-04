// Collects 16 kHz mono PCM16 chunks posted by the in-page MSE tap (see
// content/mse-tap.js and docs/mse-tap-youtube-design.md) and turns them into a
// single WAV buffer once a job's extract step runs. Chunks arrive in video
// time; the collector merges them into covered spans so the WAV has no gaps
// wider than the tap's reset threshold and no duplicated audio.
export const FuguangMseTapCollector = (() => {
  const SAMPLE_RATE = 16_000;
  // Gaps above this are real discontinuities (seek/ad break): silence them.
  const MAX_GAP_SECONDS = 0.5;
  // The collector buffers raw PCM in the service worker; cap it at ~2 h of audio.
  const MAX_SECONDS = 2 * 60 * 60;

  function createCollector() {
    return {
      // Sorted, non-overlapping [start, end) spans in video seconds.
      spans: [],
      // Sorted by start time: { t, samples: Int16Array }.
      chunks: [],
      received: 0,
      duplicated: 0,
      resets: 0
    };
  }

  function base64ToInt16Array(base64) {
    try {
      const binary = atob(String(base64 || ""));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const aligned = bytes.length - (bytes.length % 2);
      return new Int16Array(bytes.buffer, 0, aligned / 2);
    } catch {
      return null;
    }
  }

  function collectorAppendChunk(collector, chunk) {
    if (chunk?.reset === true) {
      collector.resets += 1;
      if (!chunk.pcmB64) {
        return { accepted: true, reset: true };
      }
    }
    const t = Number(chunk?.t);
    const seconds = Number(chunk?.seconds);
    if (!Number.isFinite(t) || !Number.isFinite(seconds) || seconds <= 0 || t < 0) {
      return { accepted: false, reason: "invalid" };
    }
    const end = t + seconds;
    if (end > MAX_SECONDS) {
      return { accepted: false, reason: "limit" };
    }
    // Overlap check against covered spans (the relay pre-filters, the page is
    // still untrusted data): reject anything overlapping more than 50 ms.
    for (const [start, stop] of collector.spans) {
      if (Math.min(stop, end) - Math.max(start, t) > 0.05) {
        collector.duplicated += 1;
        return { accepted: false, reason: "overlap" };
      }
    }
    const samples = base64ToInt16Array(chunk.pcmB64);
    if (!samples) {
      return { accepted: false, reason: "invalid" };
    }
    if (samples.length === 0) {
      return { accepted: false, reason: "empty" };
    }
    const expected = Math.round(seconds * SAMPLE_RATE);
    if (Math.abs(samples.length - expected) > SAMPLE_RATE * 0.1) {
      return { accepted: false, reason: "size" };
    }
    collector.chunks.push({ t, samples });
    collector.chunks.sort((a, b) => a.t - b.t);
    collector.spans = mergeSpans(collector.spans.concat([[t, end]]));
    collector.received += samples.length / SAMPLE_RATE;
    return { accepted: true };
  }

  function mergeSpans(spans) {
    const sorted = spans.slice().sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const span of sorted) {
      const last = merged[merged.length - 1];
      if (last && span[0] <= last[1] + MAX_GAP_SECONDS) {
        last[1] = Math.max(last[1], span[1]);
      } else {
        merged.push(span.slice());
      }
    }
    return merged;
  }

  function coveredSeconds(collector) {
    return collector.spans.reduce((total, [start, end]) => total + (end - start), 0);
  }

  function coveredUntil(collector) {
    return collector.spans.length ? collector.spans[collector.spans.length - 1][1] : 0;
  }

  function pcm16ToWav(collector) {
    if (!collector.chunks.length) {
      return null;
    }
    // Lay chunks end to start with silence over gaps wider than the tap's own
    // discontinuity threshold; overlapping tails (none survive the append
    // check) would be summed, not duplicated.
    let totalSamples = 0;
    for (const chunk of collector.chunks) {
      const endSample = Math.round(chunk.t * SAMPLE_RATE) + chunk.samples.length;
      if (endSample > totalSamples) {
        totalSamples = endSample;
      }
    }
    if (totalSamples <= 0) {
      return null;
    }
    const dataBytes = totalSamples * 2;
    const buffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buffer);
    writeWavHeader(view, 1, 1, SAMPLE_RATE, 16, dataBytes);
    const pcm = new Int16Array(buffer, 44);
    let offset = Math.round(collector.chunks[0].t * SAMPLE_RATE);
    let previousEnd = offset;
    for (const chunk of collector.chunks) {
      const start = Math.round(chunk.t * SAMPLE_RATE);
      if (start > previousEnd + MAX_GAP_SECONDS * SAMPLE_RATE) {
        // Discontinuity: keep video-time alignment, silence the gap.
        offset = start;
      } else if (start < offset) {
        // Tiny overlap between consecutive chunks: keep the later chunk's
        // samples from `offset` on.
        const skip = offset - start;
        if (skip >= chunk.samples.length) {
          continue;
        }
        pcm.set(chunk.samples.subarray(skip), offset);
        offset += chunk.samples.length - skip;
        previousEnd = offset;
        continue;
      } else {
        offset = start;
      }
      pcm.set(chunk.samples, offset);
      offset += chunk.samples.length;
      previousEnd = offset;
    }
    return buffer;
  }

  function writeWavHeader(view, format, channels, sampleRate, bitsPerSample, dataBytes) {
    const blockAlign = (channels * bitsPerSample) / 8;
    const byteRate = sampleRate * blockAlign;
    const ascii = (offset, text) => {
      for (let i = 0; i < text.length; i += 1) {
        view.setUint8(offset + i, text.charCodeAt(i));
      }
    };
    ascii(0, "RIFF");
    view.setUint32(4, 36 + dataBytes, true);
    ascii(8, "WAVE");
    ascii(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, format, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    ascii(36, "data");
    view.setUint32(40, dataBytes, true);
  }

  return {
    SAMPLE_RATE,
    MAX_GAP_SECONDS,
    createCollector,
    collectorAppendChunk,
    coveredSeconds,
    coveredUntil,
    pcm16ToWav
  };
})();
