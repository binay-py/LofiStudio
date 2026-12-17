// ambience layers, all generated from noise (nothing is downloaded). shared by the encoder (worker.js) and the loop preview (app.js).
// layers: any of rain, thunder, vinyl, fire, ocean, wind, night, brown, hiss. given either as a list of names (each at full strength)
// or as a mix { name: strength } where 1 is the normal strength. level: 1 low, 2 medium, 3 high.
// returns one seamless block: play samples 0 .. n-sr-1 on repeat (the first second is blended with the last one)
const AMB_LAYERS = ["rain", "thunder", "vinyl", "fire", "ocean", "wind", "night", "brown", "hiss"];
function makeAmbience(layers, level, sr, secs) {
  const n = Math.round(sr * secs), L = new Float32Array(n), R = new Float32Array(n), TAU = 2 * Math.PI;
  const on = k => Array.isArray(layers) ? (layers.includes(k) ? 1 : 0) : Math.max(0, +layers[k] || 0);
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const gain = [0, .5, 1, 2][level] || 1;      // low, medium, high: 6 dB apart
  const per = k => secs / Math.max(1, Math.round(secs / k));      // a slow cycle of about k seconds that fits the block a whole number of times
  const rain = on("rain"), thunder = on("thunder"), vinyl = on("vinyl"), fire = on("fire"), ocean = on("ocean"), wind = on("wind"), night = on("night"), brown = on("brown"), hiss = on("hiss");
  const pRain1 = per(42.333), pRain2 = per(127), pFire1 = per(3.4), pFire2 = per(25), pOc1 = per(9), pOc2 = per(11.5), pW1 = per(13), pW2 = per(31), pW3 = per(21);
  let lp1 = 0, hp = 0, hpPrev = 0, lpR = 0, cr = 0, th1 = 0, th2 = 0, thG = 0, thA = 0, fr = 0, fpL = 0, fpR = 0,
      o1 = 0, o2 = 0, o3 = 0, o4 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, hL = 0, hR = 0, bL = 0, bR = 0;
  for (let pos = 0; pos < n; pos++) {
    const t = pos / sr; let a = 0, b = 0;
    if (rain) {      // filtered noise with slow swells and single drops
      const w = rnd() * 2 - 1; lp1 += (w - lp1) * .35; hp = lp1 - hpPrev; hpPrev += hp * .02;
      const sw = .75 + .25 * Math.sin(TAU * t / pRain1) * Math.sin(TAU * t / pRain2);
      let v = hp * .07 * sw; if (rnd() < .0006) v += (rnd() - .5) * .08; a += v * rain; b += (v * .9 + (rnd() - .5) * .006 * sw) * rain;
    }
    if (vinyl) {     // quiet hiss plus sparse crackles
      lpR += ((rnd() * 2 - 1) - lpR) * .08; let v = lpR * .012;
      if (rnd() < .00025) cr = .12 * rnd(); v += cr * (rnd() * 2 - 1); cr *= .82; a += v * vinyl; b += v * vinyl;
    }
    if (thunder) {   // a far rumble about twice a minute
      const w = rnd() * 2 - 1; th1 += (w - th1) * .012; th2 += (th1 - th2) * .012;
      if (rnd() < 1 / (32 * sr)) thG = .6 + rnd() * .4;
      thA += (thG - thA) * .00008; thG *= 1 - 1 / (3 * sr); const v = th2 * thA * 2.2 * thunder; a += v; b += v * .92;
    }
    if (fire) {      // low roar that flickers, with pops on either side
      const w = rnd() * 2 - 1; fr += (w - fr) * .03;
      const v = fr * .22 * (.7 + .3 * Math.sin(TAU * t / pFire1) * Math.sin(TAU * t / pFire2));
      if (rnd() < .0003) fpL = (.04 + .22 * rnd() * rnd()) * (rnd() < .5 ? 1 : -1);
      if (rnd() < .0003) fpR = (.04 + .22 * rnd() * rnd()) * (rnd() < .5 ? 1 : -1);
      a += (v + fpL * (.4 + .6 * rnd())) * fire; b += (v + fpR * (.4 + .6 * rnd())) * fire; fpL *= .9; fpR *= .9;
    }
    if (ocean) {     // soft noise that rises and falls like waves
      o1 += ((rnd() * 2 - 1) - o1) * .06; o2 += (o1 - o2) * .06; o3 += ((rnd() * 2 - 1) - o3) * .06; o4 += (o3 - o4) * .06;
      const s1 = .5 + .5 * Math.sin(TAU * t / pOc1), s2 = .5 + .5 * Math.sin(TAU * t / pOc2 + 1.3), sw = (.15 + .85 * s1 * s1 * (.6 + .4 * s2)) * ocean;
      a += o2 * .5 * sw; b += o4 * .5 * sw;
    }
    if (wind) {      // noise whose tone and strength drift slowly
      const c = .01 + .035 * (.5 + .5 * Math.sin(TAU * t / pW1)) * (.6 + .4 * Math.sin(TAU * t / pW2 + 2)), g = (.35 + .65 * (.5 + .5 * Math.sin(TAU * t / pW3 + .7))) * wind;
      w1 += ((rnd() * 2 - 1) - w1) * c; w2 += (w1 - w2) * c; w3 += ((rnd() * 2 - 1) - w3) * c; w4 += (w3 - w4) * c;
      a += w2 * .9 * g; b += w4 * .9 * g;
    }
    if (night) {     // two crickets, one each side
      const c1 = t % .87, c2 = (t + .31) % 1.13;
      const v1 = c1 < .1 ? Math.sin(TAU * 4300 * t) * Math.max(0, Math.sin(TAU * 30 * c1)) * .01 * night : 0;
      const v2 = c2 < .13 ? Math.sin(TAU * 3900 * t) * Math.max(0, Math.sin(TAU * 27 * c2)) * .008 * night : 0;
      a += v1 + v2 * .3; b += v2 + v1 * .3;
    }
    if (brown) {     // steady deep noise with no pattern to follow, a different one each side
      bL += ((rnd() * 2 - 1) - bL) * .02; bR += ((rnd() * 2 - 1) - bR) * .02; a += bL * .5 * brown; b += bR * .5 * brown;
    }
    if (hiss) {      // steady tape hiss
      const x = rnd() * 2 - 1, y = rnd() * 2 - 1; hL += (x - hL) * .5; hR += (y - hR) * .5; a += (x - hL) * .012 * hiss; b += (y - hR) * .012 * hiss;
    }
    L[pos] = a * gain; R[pos] = b * gain;
  }
  const F = Math.min(sr, n >> 1);
  for (let i = 0; i < F; i++) { const w = i / F, j = n - F + i; L[i] = L[i] * w + L[j] * (1 - w); R[i] = R[i] * w + R[j] * (1 - w); }      // smooth wrap
  return { L, R, n };
}
