// front page demo: the screen in the hero makes a real beat with the studio's own generator (renderBeat in beat.js) and loops 8 bars of it
(() => {
  const el = id => document.getElementById(id), cv = el("dWave"), g = cv.getContext("2d");
  const pickFrom = a => a[Math.floor(Math.random() * a.length)];
  let actx = null, src = null, buf = null, peaks = null, o = null, t0 = 0, raf = 0, take = 0, busy = false;
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const LOOP_FROM = 10, LOOP_BARS = 8;                     // bars 10 to 18 of the made beat: its second 8 bar part

  function draw() {
    const W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
    if (!peaks) {                                          // nothing made yet: a quiet line with a ripple running along it, waiting
      g.fillStyle = "#8a7640";
      if (still || busy) { g.fillRect(0, H / 2, W, 2); return; }
      const t = performance.now() / 1000, c = (t * .22 % 1.3 - .15) * W;
      for (let x = 0; x < W; x += 4) { const d = (x - c) / 90, y = Math.sin(x * .06 - t * 6) * 16 * Math.exp(-d * d); g.fillRect(x, H / 2 + y, 3, 2); }
      raf = requestAnimationFrame(draw); return;
    }
    const bar = 240 / o.bpm, dur = buf.duration, px = s => s / dur * W, a = px(LOOP_FROM * bar), b = px((LOOP_FROM + LOOP_BARS) * bar);
    g.fillStyle = "rgba(233,196,106,.16)"; g.fillRect(a, 0, b - a, H);
    g.fillStyle = "#c9a85a"; for (let i = 0; i < W; i++) { const h = Math.max(2, peaks[i] * H * .92); g.fillRect(i, (H - h) / 2, 1, h); }
    g.fillStyle = "#e9c46a"; g.fillRect(a - 1, 0, 3, H); g.fillRect(b - 1, 0, 3, H);
    if (src) {
      const len = LOOP_BARS * bar, at = LOOP_FROM * bar + ((actx.currentTime - t0) % len);
      g.fillStyle = "#f4ecd8"; g.fillRect(px(at), 0, 3, H);
      raf = requestAnimationFrame(draw);
    }
  }

  // Stop also works while a beat is still being made: the beat is then shown but not played
  let wantSound = false;
  function stop() {
    wantSound = false;
    if (src) { try { src.stop(); } catch (_) { } src = null; }
    cancelAnimationFrame(raf); el("dStop").disabled = !busy; draw();
    if (busy) { el("dStop").disabled = true; el("dHint").textContent = "Stopped. The beat will show without playing."; }
  }

  async function make() {
    actx = actx || new AudioContext(); actx.resume();      // inside the click, so the browser lets it play
    stop(); busy = true; wantSound = true; el("dStop").disabled = false; el("dName").classList.remove("idle"); el("dGo").disabled = true; el("dGo").textContent = "Making…"; el("dName").textContent = "making a beat…";
    o = { bpm: 68 + Math.floor(Math.random() * 20), mood: pickFrom(["chill", "dreamy", "sad", "jazzy", "sunny"]), drums: pickFrom(["laid", "laid", "boom"]),
      keys: pickFrom(["rhodes", "rhodes", "piano", "pad"]), mel: pickFrom(["sparse", "busy"]), swing: pickFrom(["light", "light", "heavy"]), seed: (Math.random() * 2147483647) | 0 };
    try {
      buf = await renderBeat(o);
      const x = buf.getChannelData(0), W = cv.width, step = x.length / W; peaks = new Float32Array(W);
      for (let i = 0; i < W; i++) { let m = 0; for (let j = Math.floor(i * step), e = Math.floor((i + 1) * step); j < e; j += 16) { const v = Math.abs(x[j]); if (v > m) m = v; } peaks[i] = m; }
      const bar = 240 / o.bpm;
      el("dName").textContent = o.mood + " beat, take " + (++take); el("dBpm").textContent = o.bpm; el("dBars").textContent = LOOP_BARS;
      if (wantSound) {                                     // only if Stop wasn't pressed while it was being made
        src = actx.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = LOOP_FROM * bar; src.loopEnd = (LOOP_FROM + LOOP_BARS) * bar;
        src.connect(actx.destination); t0 = actx.currentTime; src.start(0, LOOP_FROM * bar);
        el("dStop").disabled = false; el("dHint").textContent = "Looping 8 bars. Open the studio to shape and bounce it.";
      } else el("dStop").disabled = true;
      busy = false; draw();
    } catch (e) {
      el("dName").textContent = "this browser could not make a beat. try Chrome or Edge.";
    }
    busy = false; el("dGo").disabled = false; el("dGo").textContent = "Make another";
  }

  el("dGo").onclick = make; el("dStop").onclick = stop;
  // the demo goes quiet when this tab is hidden (another tab, minimised), so it never plays on behind the studio
  document.addEventListener("visibilitychange", () => { if (document.hidden && (src || busy)) stop(); });
  draw();

  // ----- sign in, right on this page. the studio uses the same stored sign-in (same site), so it carries over both ways -----
  const api = (p, b) => fetch(LICENSE_API + "/api/" + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  const ls = { get: k => { try { return JSON.parse(localStorage.getItem("lls_" + k)); } catch (_) { return null; } }, set: (k, v) => { try { localStorage.setItem("lls_" + k, JSON.stringify(v)); } catch (_) { } } };
  function showAcct(pro) {
    const me = ls.get("me"), on = !!(me && ls.get("session"));
    el("lSignIn").hidden = on; el("lWho").hidden = !on; el("fSignIn").hidden = on;
    if (on) { LLAccount.wireProfile(el("lWho"), { onGetPro: () => { location.href = "studio.html#license"; } }); LLAccount.fillProfile(el("lWho"), me, !!pro); }
    document.body.classList.toggle("has-pro", on && !!pro);
  }
  async function refresh() {                               // is the stored sign-in still good, and does the account have pro
    const t = ls.get("session"); if (!t) { showAcct(false); return; }
    try { const r = await api("me", { token: t }); if (r.status === 401) { ls.set("session", null); ls.set("me", null); showAcct(false); return; }
      if (r.ok) { const d = await r.json(); ls.set("me", d.user); showAcct(d.pro); return; } } catch (_) { }
    showAcct(false);
  }
  // the sign-in window (google, or email and password) comes from account.js
  LLAccount.onLogin = async () => { await refresh(); };
  window.lSignedIn = c => LLAccount.google(c);
  async function signOut() { await LLAccount.signOut(); showAcct(false); }
  el("lSignIn").onclick = () => LLAccount.open(); el("fSignIn").onclick = () => LLAccount.open(); el("lSignOut").onclick = signOut;
  addEventListener("storage", e => { if (e.key === "lls_session" || e.key === "lls_me") refresh(); });
  showAcct(false); refresh();

  // page motion: sticky bar shadow, and sections that rise once as they scroll into view
  document.documentElement.classList.add("js");
  const top = document.querySelector(".top"), onScroll = () => top.classList.toggle("stuck", scrollY > 8);
  addEventListener("scroll", onScroll, { passive: true }); onScroll();
  const blocks = document.querySelectorAll(".band > .wrap, .last > .wrap, .dark-band > .wrap");
  if (still || !("IntersectionObserver" in window)) blocks.forEach(b => b.classList.add("in"));
  else {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: .12 });
    blocks.forEach(b => { b.classList.add("reveal"); io.observe(b); });
  }
})();
