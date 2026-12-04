// mse-tap.js - runs in the PAGE's main world at document_start (manifest
// "world": "MAIN"). Hooks URL.createObjectURL/addSourceBuffer/appendBuffer and
// always retains the audio fragments the player appends to MSE in a bounded
// window. The AudioSession (AudioDecoder -> downmix -> Resampler16k -> 1 s
// chunks) stays dormant until a { __fuguangMseTapCommand: "start" } message;
// then it decodes the audio ahead of the playhead (up to 90 s) and posts it as
// 16 kHz mono PCM chunks in video time. A seek outside what was decoded
// restarts at the new playhead.
//
// Ported from the TypeScript reference (mseTap.main.ts, trackRegistry.ts,
// fragmentPicker.ts, fmp4.ts, webm.ts, pcm.ts) - audio-only, single file.
(() => {
  if (window.__fuguangMseTapRevision) return;
  window.__fuguangMseTapRevision = '20261203-mse-tap';

  const RETAIN_BYTES = 48 * 1024 * 1024;
  const MAX_PENDING_BYTES = 16 * 1024 * 1024;
  const PAST_SECONDS = 5;
  const DISCONTINUITY_SECONDS = 0.5;
  /** Audio is decoded at most this far ahead of the playhead. */
  const AUDIO_MAX_LEAD_SECONDS = 90;
  /** PCM is posted in chunks of this many 16 kHz samples (1 s). */
  const AUDIO_CHUNK_SAMPLES = 16000;

  // Diagnostics, readable from the page.
  const stats = (window.__fuguangMseTapStats = {
    fragments: 0,
    decoded: 0,
    chunks: 0,
    resets: 0,
    errors: 0,
    nextTime: 0,
    sessions: 0,
    active: false,
    parseErrors: 0,
    appends: 0,
  });

  // ---------------------------------------------------------------------------
  // pcm.ts: decoded audio -> 16 kHz mono.
  // ---------------------------------------------------------------------------

  const TAPS = 63;
  const CUTOFF_HZ = 7000; // below Nyquist at 16 kHz (8 kHz), with room for the filter's transition
  const WHISPER_RATE = 16000;

  /** Averages channels into one. */
  function downmix(planes) {
    if (planes.length === 1) return planes[0];
    const out = new Float32Array(planes[0].length);
    for (const p of planes) for (let i = 0; i < out.length; i++) out[i] += p[i] / planes.length;
    return out;
  }

  function lowPass(inRate) {
    const h = new Float32Array(TAPS);
    const m = (TAPS - 1) / 2;
    const fc = CUTOFF_HZ / inRate;
    let sum = 0;
    for (let k = 0; k < TAPS; k++) {
      const x = k - m;
      const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
      const blackman = 0.42 - 0.5 * Math.cos((2 * Math.PI * k) / (TAPS - 1)) + 0.08 * Math.cos((4 * Math.PI * k) / (TAPS - 1));
      h[k] = sinc * blackman;
      sum += h[k];
    }
    for (let k = 0; k < TAPS; k++) h[k] /= sum;
    return h;
  }

  /**
   * Streaming resampler to 16 kHz: low-pass (so nothing above 8 kHz folds down),
   * then a fractional step with linear interpolation. State carries across
   * pushes, so chunk joins are seamless.
   */
  class Resampler16k {
    constructor(inRate) {
      this.h = lowPass(inRate);
      this.step = inRate / WHISPER_RATE;
      this.hist = new Float32Array(TAPS);
      this.pos = TAPS - 1; // the first output lines up with the first input sample
    }

    filtered(buf, j) {
      let y = 0;
      for (let k = 0; k < TAPS; k++) y += this.h[k] * buf[j - k];
      return y;
    }

    push(input) {
      const buf = new Float32Array(this.hist.length + input.length);
      buf.set(this.hist, 0);
      buf.set(input, this.hist.length);
      const out = [];
      while (Math.floor(this.pos) + 1 < buf.length) {
        const j = Math.floor(this.pos);
        const frac = this.pos - j;
        const a = this.filtered(buf, j);
        const b = frac ? this.filtered(buf, j + 1) : a;
        out.push(a + (b - a) * frac);
        this.pos += this.step;
      }
      const keepFrom = buf.length - TAPS;
      this.hist = buf.slice(keepFrom);
      this.pos -= keepFrom;
      return Float32Array.from(out);
    }
  }

  // ---------------------------------------------------------------------------
  // fmp4.ts: incremental demuxer for fragmented MP4 (audio track).
  // ---------------------------------------------------------------------------

  /** AudioSampleEntry: 8 bytes of SampleEntry + 20 of audio fields before its child boxes (esds). */
  const AUDIO_SAMPLE_ENTRY_FIELDS = 28;
  function descriptorSize(b, o) {
    let size = 0;
    let i = 0;
    for (; i < 4; i++) {
      const v = b[o + i];
      size = (size << 7) | (v & 0x7f);
      if (!(v & 0x80)) break;
    }
    return { size, next: o + i + 1 };
  }

  /** The AudioSpecificConfig inside an esds box (ES_Descriptor > DecoderConfigDescriptor > DecoderSpecificInfo). */
  function audioSpecificConfig(b, esds) {
    let o = esds.body + 4; // version + flags
    if (b[o] !== 0x03) return null;
    let d = descriptorSize(b, o + 1);
    o = d.next;
    const esFlags = b[o + 2];
    o += 3; // ES_ID, flags
    if (esFlags & 0x80) o += 2; // dependsOn_ES_ID
    if (esFlags & 0x40) o += 1 + b[o]; // URL
    if (esFlags & 0x20) o += 2; // OCR_ES_Id
    if (b[o] !== 0x04) return null;
    d = descriptorSize(b, o + 1);
    o = d.next + 13; // objectTypeIndication, streamType, bufferSize, maxBitrate, avgBitrate
    if (b[o] !== 0x05) return null;
    d = descriptorSize(b, o + 1);
    return d.next + d.size <= esds.end ? b.slice(d.next, d.next + d.size) : null;
  }

  function u32(b, o) {
    return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  }

  function u64(b, o) {
    return u32(b, o) * 2 ** 32 + u32(b, o + 4);
  }

  function* boxes(b, start, end) {
    let o = start;
    while (o + 8 <= end) {
      let size = u32(b, o);
      let header = 8;
      if (size === 1) {
        if (o + 16 > end) return;
        size = u64(b, o + 8);
        header = 16;
      } else if (size === 0) {
        size = end - o; // box extends to the end
      }
      if (size < header || o + size > end) return;
      yield { type: String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]), start: o, end: o + size, body: o + header };
      o += size;
    }
  }

  function child(b, parent, path) {
    let current = parent;
    let found = null;
    for (const type of path) {
      found = null;
      for (const box of boxes(b, current.body, current.end)) {
        if (box.type === type) {
          found = box;
          break;
        }
      }
      if (!found) return null;
      current = found;
    }
    return found;
  }

  /** 'audio': the stream's AAC track (YouTube's audio/mp4); every audio frame decodes on its own. */
  class Fmp4Parser {
    constructor() {
      this.pending = new Uint8Array(0);
      this.init = null;
    }

    reset() {
      this.pending = new Uint8Array(0);
    }

    /** Feed appended bytes; returns a newly seen init segment and any complete fragments. */
    push(bytes, timestampOffset = 0) {
      const b = new Uint8Array(this.pending.length + bytes.length);
      b.set(this.pending);
      b.set(bytes, this.pending.length);

      const fragments = [];
      let init;
      let consumed = 0;
      let moof = null;
      for (const box of boxes(b, 0, b.length)) {
        if (box.type === 'moov') {
          init = this.parseInit(b, box);
          this.init = init;
        } else if (box.type === 'moof') {
          moof = box;
          continue; // keep until its mdat is complete
        } else if (box.type === 'mdat' && moof) {
          if (this.init) {
            const fragment = this.parseFragment(b, moof, timestampOffset);
            if (fragment) fragments.push(fragment);
          }
          moof = null;
        }
        consumed = box.end;
      }
      this.pending = b.slice(moof ? moof.start : consumed);
      if (this.pending.length > MAX_PENDING_BYTES) {
        // Corrupt or desynced input (e.g. a garbage box size): drop it rather than
        // buffering forever; parsing resumes at the next clean segment boundary.
        this.pending = new Uint8Array(0);
      }
      return { init, fragments };
    }

    parseInit(b, moov) {
      const mdhd = child(b, moov, ['trak', 'mdia', 'mdhd']);
      const timescale = mdhd ? (b[mdhd.body] === 1 ? u32(b, mdhd.body + 20) : u32(b, mdhd.body + 12)) : 1;
      const stsd = child(b, moov, ['trak', 'mdia', 'minf', 'stbl', 'stsd']);
      let description = null;
      if (stsd) {
        const entry = boxes(b, stsd.body + 8, stsd.end).next().value;
        if (entry?.type === 'mp4a') {
          const channels = (b[entry.body + 16] << 8) | b[entry.body + 17];
          const sampleRate = u32(b, entry.body + 24) >>> 16;
          const esds = child(b, { body: entry.body + AUDIO_SAMPLE_ENTRY_FIELDS, end: entry.end }, ['esds']);
          const asc = esds ? audioSpecificConfig(b, esds) : null;
          if (asc) {
            let objectType = asc[0] >> 3;
            if (objectType === 31) objectType = 32 + (((asc[0] & 0x07) << 3) | (asc[1] >> 5));
            return { timescale, description: asc, audio: { codec: `mp4a.40.${objectType}`, sampleRate, channels } };
          }
        }
      }
      return { timescale, description };
    }

    parseFragment(b, moof, timestampOffset) {
      const timescale = this.init.timescale;
      const traf = child(b, moof, ['traf']);
      const tfhd = traf && child(b, traf, ['tfhd']);
      const trun = traf && child(b, traf, ['trun']);
      if (!traf || !tfhd || !trun) return null;
      const tfdt = child(b, traf, ['tfdt']);

      const tfFlags = u32(b, tfhd.body) & 0xffffff;
      let p = tfhd.body + 8;
      if (tfFlags & 0x1) p += 8; // explicit base_data_offset (not used by MSE streams)
      if (tfFlags & 0x2) p += 4;
      let defaultDuration = 0;
      let defaultSize = 0;
      let defaultFlags = 0;
      if (tfFlags & 0x8) {
        defaultDuration = u32(b, p);
        p += 4;
      }
      if (tfFlags & 0x10) {
        defaultSize = u32(b, p);
        p += 4;
      }
      if (tfFlags & 0x20) defaultFlags = u32(b, p);

      let decodeTime = tfdt ? (b[tfdt.body] === 1 ? u64(b, tfdt.body + 4) : u32(b, tfdt.body + 4)) : 0;
      const trFlags = u32(b, trun.body) & 0xffffff;
      const count = u32(b, trun.body + 4);
      let q = trun.body + 8;
      let dataOffset = 0;
      if (trFlags & 0x1) {
        dataOffset = u32(b, q) | 0;
        q += 4;
      }
      let firstFlags = null;
      if (trFlags & 0x4) {
        firstFlags = u32(b, q);
        q += 4;
      }

      // MSE fragments use moof-relative data offsets (default-base-is-moof or no explicit base).
      let offset = moof.start + dataOffset;
      const samples = [];
      for (let i = 0; i < count; i++) {
        let duration = defaultDuration;
        let size = defaultSize;
        let flags = defaultFlags;
        if (trFlags & 0x100) {
          duration = u32(b, q);
          q += 4;
        }
        if (trFlags & 0x200) {
          size = u32(b, q);
          q += 4;
        }
        if (trFlags & 0x400) {
          flags = u32(b, q);
          q += 4;
        }
        if (trFlags & 0x800) q += 4; // composition time offset (ignored: audio frames decode in order)
        if (i === 0 && firstFlags !== null) flags = firstFlags;
        if (offset + size > b.length) break;
        samples.push({
          time: decodeTime / timescale + timestampOffset,
          duration: duration / timescale,
          key: true, // every audio frame decodes on its own
          data: b.slice(offset, offset + size),
        });
        offset += size;
        decodeTime += duration;
      }
      return samples.length ? { start: samples[0].time, samples } : null;
    }
  }

  // ---------------------------------------------------------------------------
  // webm.ts: incremental demuxer for WebM/Matroska (audio track - YouTube's
  // Opus). Data comes from the page (untrusted): sizes are bounded and anything
  // malformed resets the parser.
  // ---------------------------------------------------------------------------

  const ID = {
    EBML: 0x1a45dfa3,
    Segment: 0x18538067,
    Info: 0x1549a966,
    TimecodeScale: 0x2ad7b1,
    Tracks: 0x1654ae6b,
    TrackEntry: 0xae,
    TrackNumber: 0xd7,
    TrackType: 0x83,
    CodecID: 0x86,
    CodecPrivate: 0x63a2,
    DefaultDuration: 0x23e383,
    Audio: 0xe1,
    SamplingFrequency: 0xb5,
    Channels: 0x9f,
    Cluster: 0x1f43b675,
    Timecode: 0xe7,
    SimpleBlock: 0xa3,
    BlockGroup: 0xa0,
    Block: 0xa1,
    ReferenceBlock: 0xfb,
  };

  /** Elements we read whole (Info, Tracks, blocks) are bounded; a larger one means garbage. */
  const MAX_ELEMENT_BYTES = 16 * 1024 * 1024;
  const UNKNOWN = -1;

  /** Reads an EBML element header at `o`, or null when more bytes are needed. Throws on invalid data. */
  function readHeader(b, o) {
    if (o >= b.length) return null;
    const first = b[o];
    let idLength = 1;
    while (idLength <= 4 && !(first & (0x80 >> (idLength - 1)))) idLength++;
    if (idLength > 4) throw new Error('bad element id');
    if (o + idLength >= b.length) return null;
    let id = 0;
    for (let i = 0; i < idLength; i++) id = id * 256 + b[o + i];
    const s0 = b[o + idLength];
    let sizeLength = 1;
    while (sizeLength <= 8 && !(s0 & (0x80 >> (sizeLength - 1)))) sizeLength++;
    if (sizeLength > 8) throw new Error('bad element size');
    if (o + idLength + sizeLength > b.length) return null;
    let size = s0 & (0xff >> sizeLength);
    let allOnes = size === (0xff >> sizeLength);
    for (let i = 1; i < sizeLength; i++) {
      const v = b[o + idLength + i];
      if (v !== 0xff) allOnes = false;
      size = size * 256 + v;
    }
    return { id, size: allOnes ? UNKNOWN : size, headerLength: idLength + sizeLength };
  }

  function readUint(b, start, end) {
    let v = 0;
    for (let i = start; i < end; i++) v = v * 256 + b[i];
    return v;
  }

  /** Children of a fully buffered master element. */
  function* children(b, start, end) {
    let o = start;
    while (o < end) {
      const h = readHeader(b, o);
      if (!h || h.size === UNKNOWN) throw new Error('bad child element');
      const body = o + h.headerLength;
      const childEnd = body + h.size;
      if (childEnd > end) throw new Error('child overruns parent');
      yield { id: h.id, body, end: childEnd };
      o = childEnd;
    }
  }

  /** Matroska CodecID -> WebCodecs audio codec string (decoders this tap can feed). */
  const AUDIO_CODECS = { A_OPUS: 'opus', A_VORBIS: 'vorbis' };

  function readFloat(b, start, end) {
    const view = new DataView(b.buffer, b.byteOffset + start, end - start);
    return end - start === 4 ? view.getFloat32(0) : end - start === 8 ? view.getFloat64(0) : 0;
  }

  class WebmParser {
    constructor() {
      this.buf = new Uint8Array(0);
      /** Bytes to skip of an element we don't need (may span appends). */
      this.skip = 0;
      this.timecodeScale = 1_000_000; // ns per tick (Matroska default)
      this.trackNumber = null;
      this.defaultDuration = null; // seconds
      this.clusterTimecode = null;
      /** Remaining bytes of the current known-size Cluster (UNKNOWN when unknown-size, null when outside one). */
      this.clusterRemaining = null;
      this.blocks = [];
    }

    reset() {
      this.buf = new Uint8Array(0);
      this.skip = 0;
      this.clusterTimecode = null;
      this.clusterRemaining = null;
      this.blocks = [];
    }

    push(bytes, timestampOffset = 0) {
      const fragments = [];
      let init;
      const joined = new Uint8Array(this.buf.length + bytes.length);
      joined.set(this.buf, 0);
      joined.set(bytes, this.buf.length);
      let o = 0;
      try {
        // Skip the rest of an element we started skipping in an earlier append.
        const skipped = Math.min(this.skip, joined.length);
        this.skip -= skipped;
        this.consume(skipped);
        o = skipped;
        for (;;) {
          if (this.clusterRemaining === 0) this.endCluster(fragments);
          const h = readHeader(joined, o);
          if (!h) break;
          // Masters we descend into without buffering them whole.
          if (h.id === ID.Segment || h.id === ID.Cluster) {
            o += h.headerLength;
            this.consume(h.headerLength);
            if (h.id === ID.Cluster) {
              this.endCluster(fragments);
              this.clusterTimecode = null;
              this.clusterRemaining = h.size === UNKNOWN ? UNKNOWN : h.size;
            }
            continue;
          }
          // Any other top-level element after a cluster of unknown size ends it.
          if (this.clusterRemaining === UNKNOWN && ![ID.Timecode, ID.SimpleBlock, ID.BlockGroup].includes(h.id)) {
            this.endCluster(fragments);
          }
          if (h.size === UNKNOWN) throw new Error('unknown-size element');
          const wanted = h.id === ID.Info || h.id === ID.Tracks || h.id === ID.Timecode || h.id === ID.SimpleBlock || h.id === ID.BlockGroup;
          const total = h.headerLength + h.size;
          if (!wanted) {
            // EBML header (0x1a45dfa3), SeekHead, Cues, Tags, Void...: skip without buffering.
            const available = joined.length - o;
            this.consume(Math.min(total, available));
            if (total > available) {
              this.skip = total - available;
              o = joined.length;
              break;
            }
            o += total;
            continue;
          }
          if (total > MAX_ELEMENT_BYTES) throw new Error('element too large');
          if (o + total > joined.length) break; // wait for the rest
          const body = o + h.headerLength;
          const end = o + total;
          if (h.id === ID.Info) this.readInfo(joined, body, end);
          else if (h.id === ID.Tracks) init = this.readTracks(joined, body, end) ?? init;
          else if (h.id === ID.Timecode) this.clusterTimecode = readUint(joined, body, end);
          else if (h.id === ID.SimpleBlock) this.readBlock(joined, body, end, null, timestampOffset);
          else this.readBlockGroup(joined, body, end, timestampOffset);
          o = end;
          this.consume(total);
        }
        if (this.clusterRemaining === 0) this.endCluster(fragments);
        this.buf = joined.slice(o);
        if (this.buf.length > MAX_PENDING_BYTES) throw new Error('desynced');
      } catch {
        this.reset();
        return { init, fragments };
      }
      return { init, fragments };
    }

    /** Counts bytes consumed inside a known-size cluster. */
    consume(n) {
      if (this.clusterRemaining !== null && this.clusterRemaining !== UNKNOWN) {
        this.clusterRemaining = Math.max(0, this.clusterRemaining - n);
      }
    }

    readInfo(b, start, end) {
      for (const c of children(b, start, end)) if (c.id === ID.TimecodeScale) this.timecodeScale = readUint(b, c.body, c.end) || 1_000_000;
    }

    readTracks(b, start, end) {
      for (const entry of children(b, start, end)) {
        if (entry.id !== ID.TrackEntry) continue;
        let number = 0;
        let type = 0;
        let codecId = '';
        let codecPrivate = null;
        let defaultDuration = 0;
        let sampleRate = 0;
        let channels = 1;
        for (const c of children(b, entry.body, entry.end)) {
          if (c.id === ID.TrackNumber) number = readUint(b, c.body, c.end);
          else if (c.id === ID.TrackType) type = readUint(b, c.body, c.end);
          else if (c.id === ID.CodecID) codecId = String.fromCharCode(...b.subarray(c.body, c.end));
          else if (c.id === ID.CodecPrivate) codecPrivate = b.slice(c.body, c.end);
          else if (c.id === ID.DefaultDuration) defaultDuration = readUint(b, c.body, c.end);
          else if (c.id === ID.Audio) {
            for (const a of children(b, c.body, c.end)) {
              if (a.id === ID.SamplingFrequency) sampleRate = readFloat(b, a.body, a.end);
              else if (a.id === ID.Channels) channels = readUint(b, a.body, a.end) || 1;
            }
          }
        }
        if (type !== 2 || !AUDIO_CODECS[codecId]) continue;
        this.trackNumber = number; // the one track this parser follows
        this.defaultDuration = defaultDuration ? defaultDuration / 1e9 : null;
        // Opus always decodes at 48 kHz, whatever the container says.
        const rate = codecId === 'A_OPUS' ? 48000 : Math.round(sampleRate) || 48000;
        return {
          timescale: 1e9 / this.timecodeScale,
          description: codecPrivate,
          audio: { codec: AUDIO_CODECS[codecId], sampleRate: rate, channels },
        };
      }
      return undefined;
    }

    readBlockGroup(b, start, end, offset) {
      let block = null;
      let referenced = false;
      for (const c of children(b, start, end)) {
        if (c.id === ID.Block) block = c;
        else if (c.id === ID.ReferenceBlock) referenced = true;
      }
      if (block) this.readBlock(b, block.body, block.end, !referenced, offset);
    }

    /** `key`: null for SimpleBlock (flag in the header), else from the BlockGroup. */
    readBlock(b, start, end, key, offset) {
      if (this.clusterTimecode === null) return;
      // The track number is a variable-length integer coded like an element size.
      const first = b[start];
      let len = 1;
      while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
      if (len > 8 || start + len + 3 > end) throw new Error('bad block');
      let track = first & (0xff >> len);
      for (let i = 1; i < len; i++) track = track * 256 + b[start + i];
      if (track !== this.trackNumber) return;
      const p = start + len;
      const relative = ((b[p] << 8) | b[p + 1]) << 16 >> 16; // int16
      const flags = b[p + 2];
      if (flags & 0x06) return; // laced blocks: not used by YouTube's Opus
      this.blocks.push({
        relative: this.clusterTimecode + relative,
        key: true, // every audio frame decodes on its own
        data: b.slice(p + 3, end),
        offset,
      });
    }

    endCluster(out) {
      this.clusterRemaining = null;
      if (!this.blocks.length) return;
      const scale = this.timecodeScale / 1e9;
      const blocks = [...this.blocks].sort((a, b) => a.relative - b.relative);
      this.blocks = [];
      const samples = blocks.map((blk, i) => {
        const next = blocks[i + 1];
        const prev = blocks[i - 1];
        const duration = next
          ? (next.relative - blk.relative) * scale
          : this.defaultDuration ?? (prev ? (blk.relative - prev.relative) * scale : 1 / 30);
        return { time: blk.relative * scale + blk.offset, duration, key: blk.key, data: blk.data };
      });
      out.push({ start: samples[0].time, samples });
    }
  }

  // ---------------------------------------------------------------------------
  // trackRegistry.ts (audio part) + fragmentPicker.ts.
  // ---------------------------------------------------------------------------

  /** Container of an audio SourceBuffer MIME type the tap reads, or null. */
  function audioContainer(mime) {
    return (mime.match(/^audio\/(mp4|webm)/i)?.[1].toLowerCase()) ?? null;
  }

  /** Which track a SourceBuffer MIME type is for this tap: audio, or none. */
  function tappedKind(mime) {
    return audioContainer(mime) ? 'audio' : null;
  }

  /** WebCodecs audio codec string from a SourceBuffer MIME type. */
  const audioCodecOf = (mime) => (mime.match(/codecs="?([^",]+)/i)?.[1] ?? '').trim().toLowerCase();

  /**
   * SourceBuffer.changeType(): the next segments may be another container and
   * codec. The parser follows the new container and what the old one parsed is
   * dropped (it can't be decoded with the new configuration).
   */
  function retypeTrack(track, mime) {
    track.parser = audioContainer(mime) === 'mp4' ? new Fmp4Parser() : new WebmParser();
    track.codec = audioCodecOf(mime);
    track.init = null;
    track.fragments = [];
    track.bytes = 0;
  }

  class TrackRegistry {
    constructor() {
      this.tracks = [];
      this.urls = new Map();
    }

    registerUrl(url, mediaSource) {
      this.urls.set(url, mediaSource);
    }

    /** URL.revokeObjectURL: players often revoke right after assigning src, so keep a URL still in use. */
    revokeUrl(url, inUse) {
      if (!inUse) this.urls.delete(url);
    }

    addTrack(mediaSource, codec, container = 'mp4') {
      const parser = container === 'mp4' ? new Fmp4Parser() : new WebmParser();
      const track = { mediaSource, kind: 'audio', codec, parser, init: null, fragments: [], bytes: 0 };
      this.tracks.push(track);
      return track;
    }

    removeTrack(track) {
      this.tracks = this.tracks.filter((t) => t !== track);
    }

    /** Puts back a track removed while its codec was unsupported (changeType made it decodable). */
    restoreTrack(mediaSource, track) {
      if (track.mediaSource === mediaSource && !this.tracks.includes(track)) this.tracks.push(track);
    }

    /** 'sourceclose': the MediaSource is detached for good. */
    closeMediaSource(mediaSource) {
      this.tracks = this.tracks.filter((t) => t.mediaSource !== mediaSource);
      for (const [url, m] of this.urls) if (m === mediaSource) this.urls.delete(url);
    }

    /** The newest initialised audio track of the MediaSource the video element plays. */
    activeAudio(videoSrc) {
      const ms = videoSrc ? this.urls.get(videoSrc) : undefined;
      if (!ms) return null;
      for (let i = this.tracks.length - 1; i >= 0; i--) {
        const t = this.tracks[i];
        if (t.mediaSource === ms && t.kind === 'audio' && t.init) return t;
      }
      return null;
    }

    /** Only the playing stream is read ahead; everything else drops what it stored. */
    releaseInactive(active) {
      for (const t of this.tracks) {
        if (t === active) continue;
        t.fragments = [];
        t.bytes = 0;
      }
    }
  }

  const end = (f) => {
    const last = f.samples[f.samples.length - 1];
    return last.time + last.duration;
  };

  /**
   * Fresh start (nextTime = -Infinity): the fragment holding the playhead.
   * Otherwise the first fragment starting where the previous one ended (a small
   * tolerance for rounding) that also ends after it: a fragment shorter than the
   * tolerance (a 3-frame WebM cluster) must not be picked again and fed forever.
   */
  function nextFragment(fragments, nextTime, now) {
    if (nextTime === -Infinity) return fragments.find((f) => end(f) > now - 0.5);
    return fragments.find((f) => f.start >= nextTime - 0.05 && end(f) > nextTime + 1e-6);
  }

  // ---------------------------------------------------------------------------
  // The tap: hooks (always on) + dormant AudioSession.
  // ---------------------------------------------------------------------------

  const registry = new TrackRegistry();
  window.__fuguangMseTapRegistry = registry; // diagnostics
  const sbTracks = new WeakMap();
  const disabled = new WeakSet();
  const watched = new WeakSet();

  function mainVideo() {
    return document.querySelector('video.html5-main-video') ?? document.querySelector('video');
  }

  function activeAudioTrack() {
    return registry.activeAudio(mainVideo()?.src);
  }

  function disable(track) {
    if (disabled.has(track)) return;
    disabled.add(track);
    registry.removeTrack(track);
  }

  /** (Re)checks that WebCodecs can decode the track's codec; turns read-ahead off or back on for it. */
  function checkSupport(ms, track) {
    if (typeof AudioDecoder === 'undefined' || !track.codec) {
      disable(track);
      return;
    }
    AudioDecoder.isConfigSupported({ codec: track.codec, sampleRate: 48000, numberOfChannels: 2 })
      .then((r) => {
        if (!r.supported) disable(track);
        else if (disabled.has(track)) {
          disabled.delete(track);
          registry.restoreTrack(ms, track);
        }
      })
      .catch(() => disable(track));
  }

  function trim(track) {
    const now = mainVideo()?.currentTime ?? 0;
    while (track.fragments.length > 1) {
      const first = track.fragments[0];
      const last = first.samples[first.samples.length - 1];
      if (track.bytes <= RETAIN_BYTES && last.time + last.duration >= now - PAST_SECONDS) break;
      track.bytes -= first.samples.reduce((n, s) => n + s.data.byteLength, 0);
      track.fragments.shift();
    }
  }

  const origCreateObjectURL = URL.createObjectURL;
  URL.createObjectURL = function (obj) {
    const url = origCreateObjectURL.call(URL, obj);
    try {
      if (obj instanceof MediaSource) registry.registerUrl(url, obj);
    } catch (error) {
      console.debug('[fuguang] mse tap register error', error);
    }
    return url;
  };

  const origRevokeObjectURL = URL.revokeObjectURL;
  URL.revokeObjectURL = function (url) {
    try {
      registry.revokeUrl(url, [...document.querySelectorAll('video')].some((v) => v.src === url));
    } catch (error) {
      console.debug('[fuguang] mse tap revoke error', error);
    }
    return origRevokeObjectURL.call(URL, url);
  };

  const origRemove = MediaSource.prototype.removeSourceBuffer;
  MediaSource.prototype.removeSourceBuffer = function (sb) {
    try {
      const track = sbTracks.get(sb);
      if (track) registry.removeTrack(track);
    } catch (error) {
      console.debug('[fuguang] mse tap remove error', error);
    }
    return origRemove.call(this, sb);
  };

  const origAdd = MediaSource.prototype.addSourceBuffer;
  MediaSource.prototype.addSourceBuffer = function (mime) {
    const sb = origAdd.call(this, mime);
    try {
      if (tappedKind(mime) !== 'audio') return sb;
      const container = audioContainer(mime) ?? 'webm';
      const codec = audioCodecOf(mime);
      const track = registry.addTrack(this, codec, container);
      sbTracks.set(sb, track);
      // A codec WebCodecs can't decode here leaves read-ahead off for this track
      // (the live path carries the experience); nothing is thrown into the page.
      checkSupport(this, track);
      if (!watched.has(this)) {
        watched.add(this);
        this.addEventListener('sourceclose', (event) => registry.closeMediaSource(event.target));
      }
      // abort()/changeType() reset the browser's segment parser; ours must follow
      // or a half-parsed segment desyncs every later append.
      const abort = sb.abort.bind(sb);
      sb.abort = () => {
        abort();
        track.parser.reset();
      };
      if (typeof sb.changeType === 'function') {
        const changeType = sb.changeType.bind(sb);
        sb.changeType = (type) => {
          changeType(type);
          // The next segments may be another container/codec: new parser, old data dropped, support re-checked.
          retypeTrack(track, type);
          if (tappedKind(type) !== track.kind) disable(track);
          else checkSupport(this, track);
        };
      }
      const append = sb.appendBuffer.bind(sb);
      sb.appendBuffer = (data) => {
        append(data);
        try {
          if (disabled.has(track)) return;
          stats.appends += 1;
          const view = ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : new Uint8Array(data);
          const { init, fragments } = track.parser.push(view, sb.timestampOffset);
          if (init) track.init = init;
          for (const f of fragments) {
            stats.fragments++;
            track.fragments.push(f);
            track.bytes += f.samples.reduce((n, s) => n + s.data.byteLength, 0);
          }
          trim(track);
          registry.releaseInactive(activeAudioTrack());
          if (fragments.length) void audioSession?.pump();
        } catch (error) {
          stats.parseErrors += 1;
          console.debug('[fuguang] mse tap parse error', error);
        }
      };
    } catch (error) {
      console.debug('[fuguang] mse tap addSourceBuffer error', error);
    }
    return sb;
  };

  /**
   * Decodes the playing stream's audio ahead of the playhead (up to 90 s) and
   * posts it as 16 kHz mono PCM chunks in video time. A seek outside what was
   * decoded restarts at the new playhead. Created only on the "start" command.
   */
  class AudioSession {
    constructor() {
      this.decoder = null;
      this.track = null;
      this.nextTime = -Infinity; // end of the last fragment fed
      this.decodedFrom = Infinity; // start of this run of decoding
      this.lastNow = null; // playhead at the previous pump (seek detection)
      this.resampler = null;
      this.inputEnd = -Infinity; // video time where the last decoded audio ended
      this.outTime = 0; // video time of the first pending sample
      this.pending = [];
      this.pendingLength = 0;
      this.pumping = false;
      this.stopped = false;
      // Playback moves on without new appends (the player's buffer is full): keep the lead topped up.
      this.timer = window.setInterval(() => void this.pump(), 1000);
    }

    configure(track) {
      try {
        this.decoder?.close();
      } catch {
        // already closed
      }
      this.track = track;
      this.nextTime = -Infinity;
      this.decodedFrom = Infinity;
      this.inputEnd = -Infinity;
      this.pending = [];
      this.pendingLength = 0;
      const audio = track.init.audio;
      this.decoder = new AudioDecoder({
        output: (d) => this.onData(d),
        error: (e) => {
          stats.errors++;
          console.debug('[fuguang] audio decoder error', e);
        },
      });
      this.decoder.configure({
        codec: audio.codec,
        sampleRate: audio.sampleRate,
        numberOfChannels: audio.channels,
        ...(track.init.description ? { description: track.init.description } : {}),
      });
      this.resampler = new Resampler16k(audio.sampleRate);
    }

    async pump() {
      if (this.pumping || this.stopped) return;
      this.pumping = true;
      try {
        for (;;) {
          if (this.stopped) return;
          const track = activeAudioTrack();
          if (!track?.init?.audio) return;
          const now = mainVideo()?.currentTime ?? 0;
          // A jump of the playhead (natural playback moves at most ~2 s between pumps, even at 2x).
          const jumped = this.lastNow !== null && Math.abs(now - this.lastNow) > 3;
          this.lastNow = now;
          if (track !== this.track || this.decoder?.state === 'closed') this.configure(track);
          else if (jumped && this.nextTime !== -Infinity && (now < this.decodedFrom - 1 || now > this.nextTime + 1)) {
            // A seek outside what was decoded: start again at the playhead.
            this.configure(track);
            stats.resets++;
            window.postMessage({ __fuguangMseTapReset: true, t: now }, '*');
          }
          const next = nextFragment(track.fragments, this.nextTime, now);
          if (!next || next.start > now + AUDIO_MAX_LEAD_SECONDS) return;
          if (this.nextTime !== -Infinity && next.start - this.nextTime > DISCONTINUITY_SECONDS) {
            this.configure(track);
            stats.resets++;
            window.postMessage({ __fuguangMseTapReset: true, t: next.start }, '*');
          }
          // A fresh start counts from the playhead (its first fragment may begin a little after it).
          this.decodedFrom = Math.min(this.decodedFrom, next.start, this.nextTime === -Infinity ? now : Infinity);
          for (const sample of next.samples) {
            while (this.decoder.decodeQueueSize > 32 && !this.stopped) {
              await new Promise((r) => this.decoder.addEventListener('dequeue', r, { once: true }));
            }
            if (this.stopped) return;
            this.decoder.decode(
              new EncodedAudioChunk({ type: 'key', timestamp: Math.round(sample.time * 1e6), duration: Math.round(sample.duration * 1e6), data: sample.data })
            );
          }
          const last = next.samples[next.samples.length - 1];
          this.nextTime = last.time + last.duration;
          stats.nextTime = this.nextTime;
        }
      } finally {
        this.pumping = false;
      }
    }

    onData(data) {
      try {
        if (this.stopped || !this.resampler) return;
        stats.decoded++;
        const t = data.timestamp / 1e6;
        const planes = [];
        for (let c = 0; c < data.numberOfChannels; c++) {
          const plane = new Float32Array(data.numberOfFrames);
          data.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
          planes.push(plane);
        }
        if (Math.abs(t - this.inputEnd) > 0.05) {
          // Not continuous with what came before: post what is pending and start a new run.
          this.flush();
          this.resampler = new Resampler16k(data.sampleRate);
          this.outTime = t;
        }
        this.inputEnd = t + data.numberOfFrames / data.sampleRate;
        const pcm = this.resampler.push(downmix(planes));
        this.pending.push(pcm);
        this.pendingLength += pcm.length;
        if (this.pendingLength >= AUDIO_CHUNK_SAMPLES) this.flush();
      } finally {
        data.close();
      }
    }

    flush() {
      if (!this.pendingLength) return;
      const pcm = new Float32Array(this.pendingLength);
      let o = 0;
      for (const p of this.pending) {
        pcm.set(p, o);
        o += p.length;
      }
      const t = this.outTime;
      this.outTime += pcm.length / WHISPER_RATE;
      this.pending = [];
      this.pendingLength = 0;
      const video = mainVideo();
      if (video?.closest('.html5-video-player')?.classList.contains('ad-showing')) return;
      stats.chunks++;
      window.postMessage({ __fuguangMseTapAudio: true, t, pcm }, '*', [pcm.buffer]);
    }

    stop() {
      this.stopped = true;
      window.clearInterval(this.timer);
      try {
        this.decoder?.close();
      } catch {
        // already closed
      }
    }
  }

  let audioSession = null;

  // Only the two commands are consumed; everything else (including the audio
  // chunks the relay sends) is the relay's business in another world.
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    try {
      if (msg.__fuguangMseTapCommand === 'start') {
        if (!audioSession) {
          audioSession = new AudioSession();
          stats.sessions++;
          stats.active = true;
        }
        void audioSession.pump();
      } else if (msg.__fuguangMseTapCommand === 'stop') {
        audioSession?.stop();
        audioSession = null;
        stats.active = false;
      }
    } catch (error) {
      console.debug('[fuguang] mse tap command error', error);
    }
  });
})();
