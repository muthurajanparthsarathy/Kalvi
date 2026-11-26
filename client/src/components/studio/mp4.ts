/**
 * Chrome and Edge record MP4 in pieces ("fragmented": an empty sample table up front, then moof + mdat pairs as the
 * recording goes) and leave its length unset or wrong — players then show a few seconds, can't seek, and show a blank
 * frame where they land. This rewrites such a file as an ordinary MP4: the header first, holding every track's full
 * sample table and the real length, then the coded samples exactly as recorded (nothing is decoded or re-encoded).
 * Anything else — a file that's already ordinary, or one not read here — comes back null, to be used as recorded.
 */

type Box = { type: string; at: number; end: number; body: number };
type Sample = { off: number; size: number; dur: number; sync: boolean; cto: number };
type Track = {
  id: number;
  timescale: number;
  trak: Box;
  tkhd: Box;
  mdhd: Box;
  hdlr: Box;
  minf: Box;
  stsd: Box;
  edts?: Box;
  def: { sdi: number; dur: number; size: number; flags: number };
  samples: Sample[];
  startDts: number | null;
  nextDts: number;
};
type Chunk = { tr: Track; from: number; count: number; sdi: number; pos: number };

function boxesIn(v: DataView, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = v.getUint32(at);
    const type = String.fromCharCode(v.getUint8(at + 4), v.getUint8(at + 5), v.getUint8(at + 6), v.getUint8(at + 7));
    let body = at + 8;
    if (size === 1) {
      size = Number(v.getBigUint64(at + 8));
      body = at + 16;
    } else if (size === 0) size = to - at;
    if (size < body - at || at + size > to) throw new Error(`Unreadable ${type} box`);
    out.push({ type, at, end: at + size, body });
    at += size;
  }
  return out;
}

function need<T>(x: T | undefined, what: string): T {
  if (x === undefined) throw new Error(`No ${what}`);
  return x;
}

// ── Writing.
function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const size = 8 + parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  let at = 8;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const fullBox = (type: string, version: number, flags: number, body: Uint8Array) => box(type, Uint8Array.of(version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255), body);
function u32s(values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  const dv = new DataView(out.buffer);
  values.forEach((x, i) => dv.setUint32(i * 4, x >>> 0));
  return out;
}
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** Runs of equal values: [count, value, count, value, …]. */
function runs(values: number[]): number[] {
  const out: number[] = [];
  for (const x of values) {
    if (out.length && out[out.length - 1] === x) out[out.length - 2] = out[out.length - 2]! + 1;
    else out.push(1, x);
  }
  return out;
}

export function toProgressiveMp4(src: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const v = new DataView(src.buffer, src.byteOffset, src.byteLength);
  let top: Box[];
  try {
    top = boxesIn(v, 0, src.length);
  } catch {
    return null;
  }
  const moov = top.find((b) => b.type === 'moov');
  const moofs = top.filter((b) => b.type === 'moof');
  if (!moov || !moofs.length) return null;

  try {
    const kids = boxesIn(v, moov.body, moov.end);
    const mvhd = need(kids.find((b) => b.type === 'mvhd'), 'mvhd');
    const movieScale = v.getUint8(mvhd.body) === 1 ? v.getUint32(mvhd.body + 20) : v.getUint32(mvhd.body + 12);
    const trex = new Map<number, Track['def']>();
    const mvex = kids.find((b) => b.type === 'mvex');
    for (const t of mvex ? boxesIn(v, mvex.body, mvex.end).filter((b) => b.type === 'trex') : [])
      trex.set(v.getUint32(t.body + 4), { sdi: v.getUint32(t.body + 8), dur: v.getUint32(t.body + 12), size: v.getUint32(t.body + 16), flags: v.getUint32(t.body + 20) });

    // The tracks, as the header describes them.
    const tracks = new Map<number, Track>();
    for (const trak of kids.filter((b) => b.type === 'trak')) {
      const tk = boxesIn(v, trak.body, trak.end);
      const tkhd = need(tk.find((b) => b.type === 'tkhd'), 'tkhd');
      const id = v.getUint8(tkhd.body) === 1 ? v.getUint32(tkhd.body + 20) : v.getUint32(tkhd.body + 12);
      const mdia = need(tk.find((b) => b.type === 'mdia'), 'mdia');
      const md = boxesIn(v, mdia.body, mdia.end);
      const mdhd = need(md.find((b) => b.type === 'mdhd'), 'mdhd');
      const minf = need(md.find((b) => b.type === 'minf'), 'minf');
      const stbl = need(boxesIn(v, minf.body, minf.end).find((b) => b.type === 'stbl'), 'stbl');
      tracks.set(id, {
        id,
        timescale: v.getUint8(mdhd.body) === 1 ? v.getUint32(mdhd.body + 20) : v.getUint32(mdhd.body + 12),
        trak,
        tkhd,
        mdhd,
        hdlr: need(md.find((b) => b.type === 'hdlr'), 'hdlr'),
        minf,
        stsd: need(boxesIn(v, stbl.body, stbl.end).find((b) => b.type === 'stsd'), 'stsd'),
        edts: tk.find((b) => b.type === 'edts'),
        def: trex.get(id) ?? { sdi: 1, dur: 0, size: 0, flags: 0 },
        samples: [],
        startDts: null,
        nextDts: 0,
      });
    }

    // Every piece, in order: where each sample is, how long it lasts, whether it's a key frame.
    const chunks: Chunk[] = [];
    for (const moof of moofs) {
      let prevEnd = moof.at;
      for (const traf of boxesIn(v, moof.body, moof.end).filter((b) => b.type === 'traf')) {
        const tb = boxesIn(v, traf.body, traf.end);
        const tfhd = need(tb.find((b) => b.type === 'tfhd'), 'tfhd');
        const tf = v.getUint32(tfhd.body) & 0xffffff;
        const tr = need(tracks.get(v.getUint32(tfhd.body + 4)), 'track');
        let p = tfhd.body + 8;
        let base = tf & 0x20000 ? moof.at : prevEnd;
        if (tf & 0x1) {
          base = Number(v.getBigUint64(p));
          p += 8;
        }
        let { sdi, dur: dDur, size: dSize, flags: dFlags } = tr.def;
        if (tf & 0x2) (sdi = v.getUint32(p)), (p += 4);
        if (tf & 0x8) (dDur = v.getUint32(p)), (p += 4);
        if (tf & 0x10) (dSize = v.getUint32(p)), (p += 4);
        if (tf & 0x20) (dFlags = v.getUint32(p)), (p += 4);

        const tfdt = tb.find((b) => b.type === 'tfdt');
        if (tfdt) {
          const t = v.getUint8(tfdt.body) === 1 ? Number(v.getBigUint64(tfdt.body + 4)) : v.getUint32(tfdt.body + 4);
          if (tr.startDts === null) tr.startDts = tr.nextDts = t;
          else if (t > tr.nextDts && tr.samples.length) {
            // A gap: the sample before it lasts until this piece starts.
            tr.samples[tr.samples.length - 1]!.dur += t - tr.nextDts;
            tr.nextDts = t;
          }
        }
        tr.startDts ??= 0;

        let ptr = base;
        for (const trun of tb.filter((b) => b.type === 'trun')) {
          const version = v.getUint8(trun.body);
          const f = v.getUint32(trun.body) & 0xffffff;
          const n = v.getUint32(trun.body + 4);
          let q = trun.body + 8;
          if (f & 0x1) (ptr = base + v.getInt32(q)), (q += 4);
          let first: number | null = null;
          if (f & 0x4) (first = v.getUint32(q)), (q += 4);
          const per = [0x100, 0x200, 0x400, 0x800].filter((b) => f & b).length * 4;
          if (q + per * n > trun.end) throw new Error('Short trun');
          const from = tr.samples.length;
          for (let i = 0; i < n; i++) {
            const dur = f & 0x100 ? v.getUint32(q) : dDur;
            if (f & 0x100) q += 4;
            const size = f & 0x200 ? v.getUint32(q) : dSize;
            if (f & 0x200) q += 4;
            let flags = f & 0x400 ? v.getUint32(q) : dFlags;
            if (f & 0x400) q += 4;
            if (i === 0 && first !== null) flags = first;
            const cto = f & 0x800 ? (version === 1 ? v.getInt32(q) : v.getUint32(q)) : 0;
            if (f & 0x800) q += 4;
            if (ptr + size > src.length) throw new Error('Sample past the end');
            tr.samples.push({ off: ptr, size, dur, sync: (flags & 0x10000) === 0, cto });
            tr.nextDts += dur;
            ptr += size;
          }
          if (n) chunks.push({ tr, from, count: n, sdi, pos: 0 });
        }
        prevEnd = ptr;
      }
    }
    const used = [...tracks.values()].filter((t) => t.samples.length);
    if (!used.length) return null;

    // Where each piece goes in the new media box.
    let dataLen = 0;
    for (const c of chunks) {
      c.pos = dataLen;
      for (let i = c.from; i < c.from + c.count; i++) dataLen += c.tr.samples[i]!.size;
    }
    if (dataLen > 0xffffffff - 8) return null;

    const toMovie = (t: Track, x: number) => Math.round((x * movieScale) / t.timescale);
    const mediaDur = (t: Track) => t.samples.reduce((n, s) => n + s.dur, 0);
    const movieDur = Math.max(...used.map((t) => toMovie(t, (t.startDts ?? 0) + mediaDur(t))));

    // A copy of a header box with its length written in (version 1: 64-bit, else 32-bit).
    function withDuration(b: Box, v1At: number, v0At: number, value: number) {
      const out = src.slice(b.at, b.end);
      const dv = new DataView(out.buffer);
      const rel = b.body - b.at;
      if (out[rel] === 1) dv.setBigUint64(rel + v1At, BigInt(value));
      else dv.setUint32(rel + v0At, Math.min(value, 0xffffffff));
      return out;
    }

    function trak(t: Track, mdatData: number): Uint8Array {
      const s = t.samples;
      const tables: Uint8Array[] = [src.slice(t.stsd.at, t.stsd.end)];
      const stts = runs(s.map((x) => x.dur));
      tables.push(fullBox('stts', 0, 0, u32s([stts.length / 2, ...stts])));
      if (s.some((x) => x.cto !== 0)) {
        const ctts = runs(s.map((x) => x.cto));
        tables.push(fullBox('ctts', s.some((x) => x.cto < 0) ? 1 : 0, 0, u32s([ctts.length / 2, ...ctts])));
      }
      if (s.some((x) => !x.sync)) {
        const keys = s.flatMap((x, i) => (x.sync ? [i + 1] : []));
        tables.push(fullBox('stss', 0, 0, u32s([keys.length, ...keys])));
      }
      const mine = chunks.filter((c) => c.tr === t);
      const stsc: number[] = [];
      mine.forEach((c, i) => {
        const n = stsc.length;
        if (!n || stsc[n - 2] !== c.count || stsc[n - 1] !== c.sdi) stsc.push(i + 1, c.count, c.sdi);
      });
      tables.push(fullBox('stsc', 0, 0, u32s([stsc.length / 3, ...stsc])));
      tables.push(fullBox('stsz', 0, 0, u32s([0, s.length, ...s.map((x) => x.size)])));
      tables.push(fullBox('stco', 0, 0, u32s([mine.length, ...mine.map((c) => mdatData + c.pos)])));

      const minfKids = boxesIn(v, t.minf.body, t.minf.end).filter((b) => b.type !== 'stbl').map((b) => src.slice(b.at, b.end));
      const md = mediaDur(t);
      const mdia = box('mdia', withDuration(t.mdhd, 24, 16, md), src.slice(t.hdlr.at, t.hdlr.end), box('minf', ...minfKids, box('stbl', ...tables)));
      const total = toMovie(t, (t.startDts ?? 0) + md);

      // The edit list: the recorder's own (lengths filled in), or a delay when the track starts late.
      let edts: Uint8Array | null = null;
      if (t.edts) {
        const elst = boxesIn(v, t.edts.body, t.edts.end).find((b) => b.type === 'elst');
        if (elst) {
          const out = src.slice(t.edts.at, t.edts.end);
          const dv = new DataView(out.buffer);
          const rel = elst.body - t.edts.at;
          const v1 = out[rel] === 1;
          const count = dv.getUint32(rel + 4);
          for (let i = 0, e = rel + 8; i < count; i++, e += v1 ? 20 : 12) {
            const seg = v1 ? Number(dv.getBigUint64(e)) : dv.getUint32(e);
            const mt = v1 ? Number(dv.getBigInt64(e + 8)) : dv.getInt32(e + 4);
            if (seg === 0 && mt >= 0) {
              const len = toMovie(t, Math.max(0, md - mt));
              if (v1) dv.setBigUint64(e, BigInt(len));
              else dv.setUint32(e, len);
            }
          }
          edts = out;
        }
      } else if ((t.startDts ?? 0) > 0) {
        edts = box('edts', fullBox('elst', 0, 0, u32s([2, toMovie(t, t.startDts!), 0xffffffff, 0x00010000, toMovie(t, md), 0, 0x00010000])));
      }
      return box('trak', withDuration(t.tkhd, 28, 20, total), ...(edts ? [edts] : []), mdia);
    }

    // Anything else the header carries (user data …) is kept; the fragment description isn't needed any more.
    const extra = kids.filter((b) => !['mvhd', 'trak', 'mvex'].includes(b.type)).map((b) => src.slice(b.at, b.end));
    const ftyp = box('ftyp', ascii('isom'), u32s([0x200]), ascii('isomiso2avc1mp41'));
    const build = (mdatData: number) => box('moov', withDuration(mvhd, 24, 16, movieDur), ...used.map((t) => trak(t, mdatData)), ...extra);
    const size = build(0).length;
    const moovOut = build(ftyp.length + size + 8);

    const out = new Uint8Array(ftyp.length + moovOut.length + 8 + dataLen);
    out.set(ftyp, 0);
    out.set(moovOut, ftyp.length);
    let at = ftyp.length + moovOut.length;
    new DataView(out.buffer).setUint32(at, 8 + dataLen);
    out.set(ascii('mdat'), at + 4);
    at += 8;
    for (const c of chunks)
      for (let i = c.from; i < c.from + c.count; i++) {
        const smp = c.tr.samples[i]!;
        out.set(src.subarray(smp.off, smp.off + smp.size), at);
        at += smp.size;
      }
    return out;
  } catch {
    return null;
  }
}
