importScripts("WasmMediaEncoder.min.js", "ambience.js");
// mp3: LAME compiled to WebAssembly, with the pure js encoder as a fallback
async function makeMp3(sr, kbps) {
  const out = [];
  let enc;
  try {
    const e = await WasmMediaEncoder.createEncoder("audio/mpeg", "mp3.wasm");
    e.configure({ sampleRate: sr, channels: 2, bitrate: kbps });
    enc = { encode: (L, R) => e.encode([L, R]).slice(), flush: () => e.finalize().slice() };
  } catch (err) {
    importScripts("lame.min.js");
    const e = new lamejs.Mp3Encoder(2, sr, kbps), L16 = new Int16Array(1152 * 64), R16 = new Int16Array(1152 * 64);
    enc = {
      encode: (L, R) => { for (let i = 0; i < L.length; i++) { L16[i] = L[i] * 32767; R16[i] = R[i] * 32767; } return new Uint8Array(e.encodeBuffer(L16.subarray(0, L.length), R16.subarray(0, R.length))); },
      flush: () => new Uint8Array(e.flush())
    };
  }
  return {
    push: async (L, R) => { const m = enc.encode(L, R); if (m.length) out.push(m); },
    finish: async () => { const m = enc.flush(); if (m.length) out.push(m); return new Blob(out, { type: "audio/mpeg" }); }
  };
}

// mp4: the cover image as video (h.264) plus aac audio, using the browser's own encoders.
// still = 1 frame per second. motion ("zoom", "rain" or "zoom+rain") draws every frame: a slow zoom at 6 frames per second, rain at 12
async function makeMp4(sr, kbps, cover, totalSamples, motion) {
  importScripts("mp4-muxer.js");
  const W = cover.width, H = cover.height;
  // prefer h.264 + aac (plays everywhere), fall back to vp9 + opus (youtube accepts both)
  const sup = async (E, c) => { try { return (await E.isConfigSupported(c)).supported; } catch (_) { return false; } };
  const still = !motion || motion === "still", rainOn = !still && motion.includes("rain"), zoomOn = !still && motion.includes("zoom");
  const fps = still ? 1 : rainOn ? 12 : 6, vbit = still ? 1_000_000 : rainOn ? 900_000 : 400_000;
  const V = (codec) => ({ codec, width: W, height: H, bitrate: vbit, framerate: fps });
  let cv = null, g = null, drops = [];
  if (!still) {
    cv = new OffscreenCanvas(W, H); g = cv.getContext("2d", { alpha: false });
    let s = 7; const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    if (rainOn) drops = Array.from({ length: 150 }, () => ({ x: r(), ph: r(), sp: .55 + r() * .5, len: .03 + r() * .05, a: .08 + r() * .16 }));
  }
  // frame i of the video. the zoom breathes between 102% and 110% over two minutes with a slight drift; rain is slanted streaks falling at their own speeds
  const frameAt = i => {
    if (still) return new VideoFrame(cover, { timestamp: i * 1e6, duration: 1e6 });
    const t = i / fps;
    if (zoomOn) { const sc = 1.06 - .04 * Math.cos(2 * Math.PI * t / 120), dx = Math.sin(2 * Math.PI * t / 170) * W * .008; g.drawImage(cover, (W - W * sc) / 2 + dx, (H - H * sc) / 2, W * sc, H * sc); }
    else g.drawImage(cover, 0, 0, W, H);
    if (rainOn) { g.lineWidth = 2; g.lineCap = "round";
      for (const d of drops) { const y = ((d.ph + t * d.sp) % 1.15 - .1) * H, x = (d.x * 1.2 - .05) * W - y * .12; g.strokeStyle = "rgba(225,235,255," + d.a + ")"; g.beginPath(); g.moveTo(x, y); g.lineTo(x - d.len * H * .12, y + d.len * H); g.stroke(); } }
    return new VideoFrame(cv, { timestamp: Math.round(i / fps * 1e6), duration: Math.round(1e6 / fps) });
  };
  let vcfg = null, vmux = "avc";
  for (const c of ["avc1.640028", "avc1.4d0028", "avc1.42002a"]) if (await sup(VideoEncoder, V(c))) { vcfg = V(c); break; }
  if (!vcfg && await sup(VideoEncoder, V("vp09.00.40.08"))) { vcfg = V("vp09.00.40.08"); vmux = "vp9"; }
  let acfg = { codec: "mp4a.40.2", sampleRate: sr, numberOfChannels: 2, bitrate: Math.min(kbps, 256) * 1000 }, amux = "aac";
  if (!await sup(AudioEncoder, acfg)) { acfg = { ...acfg, codec: "opus" }; amux = "opus"; if (!await sup(AudioEncoder, acfg)) acfg = null; }
  if (!vcfg || !acfg) throw new Error("this browser can't encode video. export mp3 instead.");

  const muxer = new Mp4Muxer.Muxer({
    target: new Mp4Muxer.ArrayBufferTarget(),
    video: { codec: vmux, width: W, height: H, frameRate: fps },
    audio: { codec: amux, numberOfChannels: 2, sampleRate: sr },
    fastStart: "in-memory", firstTimestampBehavior: "offset"
  });
  let failed = null;
  const ve = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => failed = e });
  const ae = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: e => failed = e });
  ve.configure(vcfg); ae.configure(acfg);
  let frames = 0, samples = 0;
  const wait = async () => { while (ve.encodeQueueSize > 8 || ae.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 0)); if (failed) throw failed; };
  const addFramesUntil = async (sec) => {
    while (frames / fps <= sec) {
      const f = frameAt(frames);
      ve.encode(f, { keyFrame: frames % (still ? 60 : fps * 4) === 0 }); f.close(); frames++;
      await wait();
    }
  };
  return {
    push: async (L, R) => {
      const n = L.length, buf = new Float32Array(n * 2); buf.set(L, 0); buf.set(R, n);
      await addFramesUntil(Math.floor((samples + n) / sr));
      const d = new AudioData({ format: "f32-planar", sampleRate: sr, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(samples / sr * 1e6), data: buf });
      ae.encode(d); d.close(); samples += n;
      await wait();
    },
    finish: async () => {
      await addFramesUntil(Math.ceil(totalSamples / sr) - 1);
      await ve.flush(); await ae.flush(); if (failed) throw failed;
      muxer.finalize();
      return new Blob([muxer.target.buffer], { type: "video/mp4" });
    }
  };
}

onmessage = async e => {
  const { bufs, parts, kbps, fin, fout, wind, txf, amb, ambLvl, format, cover, motion } = e.data, sr = 44100;
  const CH = 1152 * 64, X = Math.round(txf * sr);

  // where each track starts on the final timeline (tracks overlap by X for the crossfade)
  let t = 0;
  parts.forEach((p, i) => {
    p.start = t; t += p.len - (i < parts.length - 1 ? X : 0);
    let c = 0; for (const s of p.segs) { s.off = c; c += s.b - s.a; }
  });
  const total = t;

  // read n samples of track p's own timeline from offset o, add into mix with gain fn
  function addTrack(p, o, n, mL, mR, first, last) {
    const B = bufs[p.buf], L = B.L, R = B.R, segs = p.segs; let si = 0;
    while (si < segs.length - 1 && segs[si + 1].off <= o) si++;
    for (let i = 0; i < n; i++) {
      const q = o + i; if (q < 0 || q >= p.len) continue;
      while (si < segs.length - 1 && segs[si + 1].off <= q) si++;
      const s = segs[si], k = q - s.off, j = s.a + k;
      let l = L[j], r = R[j];
      // seam blend: straight mix when jumping back into the same loop (the two sides line up), equal power when moving to a different loop
      if (k < s.x && s.from >= 0 && s.from + k < L.length) {
        const w = k / s.x, wi = s.eq ? Math.sin(w * Math.PI / 2) : w, wo = s.eq ? Math.cos(w * Math.PI / 2) : 1 - w;
        l = l * wi + L[s.from + k] * wo; r = r * wi + R[s.from + k] * wo;
      }
      let g = s.g;
      if (!first && q < X) g *= Math.sin(q / X * Math.PI / 2);
      if (!last && q >= p.len - X) g *= Math.cos((q - (p.len - X)) / X * Math.PI / 2);
      mL[i] += l * g; mR[i] += r * g;
    }
  }

  // ambience: one 127 s block (a length that never lines up with the music), made once and reused. amb is a mix like { rain: 1, vinyl: .5 }, or null
  const AN = sr * 127, A = amb ? makeAmbience(amb, ambLvl, sr, 127) : null;
  // with ambience on, the whole mix is turned down just enough that music and ambience together can't clip
  let ambPeak = 0; if (A) for (let i = 0; i < AN - sr; i += 3) { const v = Math.max(Math.abs(A.L[i]), Math.abs(A.R[i])); if (v > ambPeak) ambPeak = v; }
  const HEAD = Math.min(1, 1 / (.9 + ambPeak));
  function ambience(g, mL, mR, n) { for (let i = 0; i < n; i++) { const j = (g + i) % (AN - sr); mL[i] += A.L[j]; mR[i] += A.R[j]; } }

  let enc;
  try { enc = format === "mp4" ? await makeMp4(sr, kbps, cover, total, motion) : await makeMp3(sr, kbps); }
  catch (err) { postMessage({ error: err.message || String(err) }); return; }
  const mL = new Float32Array(CH), mR = new Float32Array(CH), F32L = new Float32Array(CH), F32R = new Float32Array(CH);
  // wind down: over the last WD samples the mix slowly drops to 40% level while a low pass closes from wide open to about 500 hz.
  // the filter is retuned once per block (under 2 s), which is far too fine a step to hear over minutes
  const WD = Math.min(Math.round((wind || 0) * sr), total >> 1);
  let wdA = 1, wdL = 0, wdR = 0, wdOn = false;
  let lastPct = -1;
  for (let g = 0; g < total; g += CH) {
    const n = Math.min(CH, total - g); mL.fill(0); mR.fill(0);
    parts.forEach((p, i) => { if (g + n > p.start && g < p.start + p.len) addTrack(p, g - p.start, n, mL, mR, i === 0, i === parts.length - 1); });
    if (A) ambience(g, mL, mR, n);
    if (WD && total - g - n < WD) wdA = 1 - Math.exp(-2 * Math.PI * 18000 * Math.pow(500 / 18000, Math.max(0, Math.min(1, 1 - (total - g) / WD))) / sr);
    for (let i = 0; i < n; i++) {
      const pos = g + i; let k = HEAD;
      if (WD && total - pos <= WD) {
        if (!wdOn) { wdOn = true; wdL = mL[i]; wdR = mR[i]; }
        wdL += (mL[i] - wdL) * wdA; wdR += (mR[i] - wdR) * wdA; mL[i] = wdL; mR[i] = wdR; k = HEAD * (1 - .6 * (1 - (total - pos) / WD));
      }
      if (pos < fin * sr) { const x = pos / (fin * sr); k *= x * x; }
      const left = total - pos; if (left < fout * sr) { const x = left / (fout * sr); k = Math.min(k, HEAD * x * x); }
      let l = mL[i] * k, r = mR[i] * k; l = l > 1 ? 1 : l < -1 ? -1 : l; r = r > 1 ? 1 : r < -1 ? -1 : r;
      F32L[i] = l; F32R[i] = r;
    }
    try { await enc.push(F32L.slice(0, n), F32R.slice(0, n)); } catch (err) { postMessage({ error: "encoding failed: " + (err.message || err) }); return; }
    const pct = Math.floor((g + n) / total * 1000); if (pct !== lastPct) { lastPct = pct; postMessage({ p: (g + n) / total }); }
  }
  try { postMessage({ done: await enc.finish() }); }
  catch (err) { postMessage({ error: "encoding failed: " + (err.message || err) }); }
};
