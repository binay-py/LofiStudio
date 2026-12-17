/* ---------- make a beat: a small lofi generator. every sound is synthesized here, nothing is downloaded ---------- */
// the track is laid out as 2 bars intro, 32 bars body, 2 bars outro. the body is four 8 bar parts over the same chords and drums:
// each part has its own melody (the third is the quiet one) and the comping changes between two patterns, so the body only
// comes round again after 32 bars. all "human" timing is fixed per pattern, so a loop cut on the part lines repeats cleanly.
const mkRng=seed=>()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const MAJOR=[0,2,4,5,7,9,11],MINOR=[0,2,3,5,7,8,10],DORIAN=[0,2,3,5,7,9,10];
// progressions are scale steps (0 = home chord); every chord is a stacked 7th built on that step
// voice = the instrument that plays the melody: bell, vibes, pluck (a soft guitar), horn, flute or bowl
const MOODS={
  chill:{scale:MAJOR,voice:"bell",progs:[[1,4,0,5],[0,5,1,4],[3,4,2,5]]},
  dreamy:{scale:MAJOR,voice:"vibes",progs:[[3,2,5,4],[3,0,4,5],[0,2,3,3]]},
  sad:{scale:MINOR,voice:"pluck",progs:[[0,5,2,6],[0,3,5,4],[5,6,0,0]]},
  jazzy:{scale:DORIAN,voice:"horn",progs:[[0,3,0,3],[1,4,0,3],[0,6,5,4]]},
  sunny:{scale:MAJOR,voice:"flute",progs:[[0,3,4,3],[0,4,5,3],[3,4,0,0]]}
};
// kick / snare steps are 16ths for bar 1 and bar 2; hat = a hat every n 16ths, x = chance of an extra 16th hat in between,
// late = seconds the snare sits behind the grid (the kick and hats stay on it)
const DRUMS={
  laid:{kick:[[0,10],[0,7,10]],snare:[[4,12],[4,12]],hat:2,x:.1,rim:false,late:.01,kit:"dusty"},
  boom:{kick:[[0,7,10],[0,3,10]],snare:[[4,12],[4,12]],hat:2,x:.3,rim:false,kit:"punch"},
  sparse:{kick:[[0],[0,10]],snare:[[12],[4,12]],hat:4,x:0,rim:true,kit:"brush"},
  none:null
};
// the drum sounds. k = kick: start hz, end hz, seconds of pitch drop, length, level. sn = snare noise: band hz, q, length, level.
// body = the snare's pitched thump: start hz, end hz, level. hat = high pass hz, length, level. top = low pass over the whole kit.
// swish = the snare noise swells in like a brush, clap = it is three quick bursts
const KITS={
  dusty:{k:[125,46,.13,.34,.8],sn:[1700,.8,.17,.42],body:[190,140,.19],hat:[6800,.04,.11],top:7000},
  punch:{k:[150,52,.08,.26,.85],sn:[2300,.7,.13,.5],body:[220,170,.22],hat:[8500,.03,.1],top:9000},
  brush:{k:[95,42,.16,.4,.6],sn:[1100,.5,.28,.3],hat:[5200,.06,.07],top:5000,swish:true},
  deep:{k:[110,38,.2,.5,.75],sn:[1400,1.2,.2,.34],hat:[7600,.025,.09],top:6500,clap:true}
};
const SWING={none:0,light:.1,heavy:.2};
// what the beat is made for. each one fills in the panel (tempo, mood, drums, keys, melody, swing), shapes the sound
// (top = master low pass in hz, lead = melody level, notes = how many melody notes, fill = the small drum fill every 8 bars,
// slow = every chord held for its whole bar over one long bass note, drum = the kit's level (1.7 unless set), voice and kit = a melody instrument or drum kit other than
// the one its mood and drum pattern would bring)
// and sets the bounce to match (fades, wind down and track blend; hours and ambience are pro).
// the values follow reports/Lofi beat maker controls research.md and reports/Lofi long mix bounce settings.md:
// sleep and meditation are soft, dark and drum-free (that matters more than the tempo), sleep has no melody to get stuck in the head and only steady rain;
// focus is the plainest one (no melody, fills, swing or noise); the work presets stay between 68 and 86 bpm; long fade outs are kept for sleep.
const USES={
  sleep:{bpm:62,mood:"dreamy",drums:"none",keys:"pad",mel:"none",swing:"none",top:2400,fill:false,hours:8,fin:10,fout:60,wind:30,txf:10,amb:"rain",ambLvl:2,
    say:"sleep: slow 62 bpm, no drums and no melody, warm pad, dark top end, and a mix that winds down at the end."},
  focus:{bpm:76,mood:"chill",drums:"sparse",keys:"pad",mel:"none",swing:"none",top:4200,drum:1.4,fill:false,hours:2,fin:5,fout:12,txf:6,amb:"off",ambLvl:2,
    say:"deep focus: steady 76 bpm, light straight drums, warm pad, no melody and no fills, so nothing pulls at your attention."},
  study:{bpm:80,mood:"chill",drums:"laid",keys:"rhodes",mel:"sparse",swing:"light",top:4400,lead:.8,hours:3,fin:5,fout:12,txf:6,amb:"rain",ambLvl:2,
    say:"study: easy 80 bpm, laid back drums, e-piano and a sparse bell melody that stays in the background."},
  relax:{bpm:72,mood:"dreamy",drums:"laid",keys:"rhodes",mel:"sparse",swing:"light",kit:"brush",hours:1,fin:5,fout:12,txf:6,amb:"vinyl",ambLvl:2,
    say:"relax: slow 72 bpm, dreamy chords, brushed drums, e-piano and vibes."},
  morning:{bpm:90,mood:"sunny",drums:"boom",keys:"rhodes",mel:"busy",swing:"light",top:7500,drum:1.4,hours:1,fin:3,fout:10,txf:3,amb:"off",ambLvl:2,
    say:"morning: brighter 90 bpm, sunny chords, punchy boom bap drums and a busy flute melody."},
  meditate:{bpm:56,mood:"dreamy",drums:"none",keys:"pad",mel:"sparse",swing:"none",top:2000,lead:.45,notes:.45,fill:false,slow:true,voice:"bowl",hours:1,fin:10,fout:30,txf:10,amb:"ocean",ambLvl:1,
    say:"meditation: very slow 56 bpm, long held chords, no drums and only a few far-off bowl notes."},
  reading:{bpm:68,mood:"chill",drums:"sparse",keys:"piano",mel:"none",swing:"none",top:3800,drum:1.4,fill:false,hours:2,fin:5,fout:12,txf:6,amb:"fire",ambLvl:1,
    say:"reading: quiet 68 bpm, soft piano, light straight drums and no melody to read against."},
  rain:{bpm:70,mood:"sad",drums:"laid",keys:"rhodes",mel:"sparse",swing:"heavy",top:3600,lead:.8,hours:3,fin:5,fout:15,txf:6,amb:"rain",ambLvl:2,
    say:"rainy night: 70 bpm, minor chords, heavy swing and a sparse plucked melody."},
  coding:{bpm:86,mood:"jazzy",drums:"boom",keys:"rhodes",mel:"sparse",swing:"light",top:6500,lead:.7,fill:false,kit:"deep",hours:2,fin:5,fout:12,txf:6,amb:"vinyl",ambLvl:1,
    say:"coding: steady 86 bpm, jazzy chords, deep kick and clap, a quiet horn and no fills."}
};
const mkHz=m=>440*Math.pow(2,(m-69)/12);

const MK_INTRO=2,MK_BODY=32,MK_OUTRO=2;
async function renderBeat(o){
  const R=mkRng(o.seed),pick=a=>a[Math.floor(R()*a.length)],U=USES[o.use]||{};
  const sr=44100,beat=60/o.bpm,bar=beat*4,BARS=MK_INTRO+MK_BODY+MK_OUTRO,end=BARS*bar,TAIL=2.5;

  // ----- harmony -----
  const M=MOODS[o.mood]||MOODS.chill,scale=M.scale,prog=pick(M.progs),root=48+pick([0,2,3,5,7,8,10]);
  const deg=i=>root+scale[i%7]+12*Math.floor(i/7);
  const chord=d=>[0,2,4,6].map(k=>{let n=deg(d+k);while(n<55)n+=12;while(n>72)n-=12;return n}).sort((a,b)=>a-b);
  const bassNote=(d,up)=>{let n=deg(d+(up?4:0));while(n>=48)n-=12;while(n<36)n+=12;return n};

  // ----- timing: swing plus small fixed nudges that repeat every 2 bars -----
  const sw=SWING[o.swing]||0,hum=Array.from({length:32},()=>(R()-.5)*.01),vel=Array.from({length:32},()=>.75+R()*.25);
  const at=(b,s)=>Math.max(0,b*bar+s*beat/4+(s%4===2?sw*beat*.5:s%2===1?sw*beat*.25:0)+hum[(b%2)*16+s]);

  // ----- patterns, decided once so every repeat is identical -----
  const mkKeys=()=>prog.map(()=>U.slow?[{s:0,d:3.8,v:1}]:R()<.55?[{s:0,d:2.3,v:1},{s:10,d:1.3,v:.6}]:[{s:0,d:3.6,v:1}]);
  const mkBass=()=>prog.map(()=>{if(U.slow)return [{s:0,d:3.6}];const p=[{s:0,d:1.5}];if(R()<.4)p.push({s:6,d:.5});if(R()<.75)p.push({s:10,d:1.2});if(R()<.3)p.push({s:14,d:.5,up:true});return p});
  const keyPat=mkKeys(),bassPat=mkBass(),keyPat2=mkKeys(),bassPat2=mkBass();      // the second set is the other way of playing the same chords
  const strum=[0,1,2,3].map(i=>i*(.008+R()*.01));
  const D=DRUMS[o.drums],K=KITS[U.kit||(D&&D.kit)]||KITS.dusty,voice=U.voice||M.voice||"bell",hatSteps=D?Array.from({length:32},(_,i)=>i%D.hat===0||R()<D.x):[];
  const openHat=D?Math.floor(R()*2)*16+14:-1;
  // melody: one walk over the pentatonic notes of the scale, cut into four 8 bar parts. each part has its own share of notes
  const pent=(scale[2]===4?[0,1,2,4,5]:[0,2,3,4,6]).map(i=>scale[i]),pool=[];
  for(let n=65;n<=84;n++)if(pent.includes(((n-root)%12+12)%12))pool.push(n);
  const mels=[[],[],[],[]];
  if(o.mel!=="none"){let idx=Math.floor(pool.length/2);
   [1,.8,.5,1.1].forEach((dens,part)=>{const mel=mels[part],p=(o.mel==="busy"?.5:.27)*(U.notes||1)*dens;
    for(let b=0;b<8;b++){if(o.mel==="sparse"&&b%2===1&&R()<.35)continue;
      const pcs=chord(prog[b%4]).map(n=>n%12);
      for(let s=0;s<16;s+=2){if(R()>=p)continue;idx=Math.max(0,Math.min(pool.length-1,idx+pick([-2,-1,-1,0,1,1,2])));
        if(s%8===0){let best=idx,bd=99;pool.forEach((n,i)=>{if(pcs.includes(n%12)&&Math.abs(i-idx)<bd){bd=Math.abs(i-idx);best=i}});idx=best}
        mel.push({b,s,n:pool[idx],v:.7+R()*.3})}}
   });
    if(!mels[0].length)mels[0].push({b:0,s:0,n:pool[Math.floor(pool.length/2)],v:.9})}
  const noiseData=new Float32Array(sr);for(let i=0;i<sr;i++)noiseData[i]=R()*2-1;

  // ----- one short piece of the arrangement, rendered dry with its ring-out. the instruments are built fresh for each piece -----
  async function piece(bars,fill){
    const oc=new OfflineAudioContext(2,Math.ceil((bars*bar+TAIL)*sr),sr),out=oc.destination;
    const bus=(pan,dest=out)=>{const p=oc.createStereoPanner();p.pan.value=pan;p.connect(dest);return p};
    const drumOut=oc.createGain();drumOut.gain.value=U.drum||1.7;drumOut.connect(out);      // the whole kit's level against the music
    const keysBus=bus(-.15),bassBus=bus(0),melBus=bus(.2),hatBus=bus(.25,drumOut);
    const filt=(type,f,q,dest)=>{const x=oc.createBiquadFilter();x.type=type;x.frequency.value=f;if(q)x.Q.value=q;x.connect(dest);return x};
    const drumBus=filt("lowpass",K.top,0,drumOut);
    // filters are shared per instrument and every envelope ends at a fixed time, so finished notes cost nothing
    const padLp=filt("lowpass",850,0,keysBus),pianoLp=filt("lowpass",2200,0,keysBus),bassLp=filt("lowpass",420,0,bassBus);
    const snBp=filt("bandpass",K.sn[0],K.sn[1],drumBus),rimBp=filt("bandpass",2600,2,drumBus),hatHp=filt("highpass",K.hat[0],0,hatBus),breathBp=filt("bandpass",2400,1.5,melBus);
    // melody echo, three 16ths late
    const dl=oc.createDelay(2),fb=oc.createGain(),dlp=filt("lowpass",1800,0,fb),wet=oc.createGain();
    dl.delayTime.value=beat*.75;fb.gain.value=.32;wet.gain.value=.35;melBus.connect(dl);dl.connect(dlp);fb.connect(dl);dlp.connect(wet).connect(out);
    // slow tape wobble on every pitched voice, one cycle per 2 bars so it repeats with the loop
    const lfo=oc.createOscillator(),wob=oc.createGain();lfo.frequency.value=1/(bar*2);wob.gain.value=7;lfo.connect(wob);lfo.start(0);
    const osc=(type,f,t,stop,det)=>{const x=oc.createOscillator();x.type=type;x.frequency.value=f;if(det)x.detune.value=det;wob.connect(x.detune);x.start(t);x.stop(stop);return x};
    const noise=oc.createBuffer(1,sr,sr);noise.copyToChannel(noiseData,0);
    // rise to pk, settle to pk*sus over dec seconds, hold until the note ends, then fade over rel seconds
    // (the level at the moment the note ends is worked out here, so this runs in every browser)
    const env=(g,t,dur,pk,att,sus,dec,rel)=>{const p=g.gain,low=Math.max(.0001,pk*sus);p.setValueAtTime(0,t);
      if(dur<=att)p.linearRampToValueAtTime(Math.max(.0001,pk*dur/att),t+dur);
      else{p.linearRampToValueAtTime(pk,t+att);
        if(!dec)p.setValueAtTime(pk,t+dur);
        else if(dur<att+dec)p.exponentialRampToValueAtTime(pk*Math.pow(low/pk,(dur-att)/dec),t+dur);
        else{p.exponentialRampToValueAtTime(low,t+att+dec);p.setValueAtTime(low,t+dur)}}
      p.exponentialRampToValueAtTime(.0001,t+dur+rel);p.setValueAtTime(0,t+dur+rel+.002);return t+dur+rel+.01};
    const hit=(dest,t,off,len,peak,att)=>{const s=oc.createBufferSource(),g=oc.createGain();s.buffer=noise;
      if(att){g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(peak,t+att)}else g.gain.setValueAtTime(peak,t);
      g.gain.exponentialRampToValueAtTime(.001,t+len);s.connect(g).connect(dest);s.start(t,off,len+.02)};
    const V={
      key(f,t,dur,v){
        const g=oc.createGain(),pk=v*.11;
        if(o.keys==="pad"){const stop=env(g,t,dur,pk*.5,.4,1,0,.5);g.connect(padLp);osc("sawtooth",f,t,stop,-8).connect(g);osc("sawtooth",f,t,stop,8).connect(g);return}
        if(o.keys==="piano"){const stop=env(g,t,dur,pk*1.3,.005,.11,.9,.15),h=oc.createGain();h.gain.value=.15;g.connect(pianoLp);
          osc("triangle",f,t,stop).connect(g);osc("sine",f*2,t,stop).connect(h).connect(g);return}
        // electric piano: two slightly detuned sines and a short bell an octave up
        const stop=env(g,t,dur,pk,.008,.4,.5,.2),h=oc.createGain();h.gain.setValueAtTime(.35,t);h.gain.exponentialRampToValueAtTime(.001,t+.35);g.connect(keysBus);
        osc("sine",f,t,stop).connect(g);osc("sine",f,t,stop,7).connect(g);osc("sine",f*2,t,Math.min(stop,t+.4)).connect(h).connect(g)},
      bass(f,t,dur){const g=oc.createGain(),tg=oc.createGain(),stop=env(g,t,dur,.42,.012,1,0,.12);tg.gain.value=.25;g.connect(bassLp);
        osc("sine",f,t,stop).connect(g);osc("triangle",f,t,stop).connect(tg).connect(g)},
      // the melody instrument. every one is a struck or blown note of a fixed length, so the melody rhythm is the same whichever plays it
      lead(f,t,v){
        const L=v*(U.lead||1),g=oc.createGain(),h=oc.createGain();
        // struck: straight up to pk, then dying away over len seconds
        const struck=(pk,att,len)=>{g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(pk*L,t+att);g.gain.exponentialRampToValueAtTime(.0001,t+len);g.gain.setValueAtTime(0,t+len+.01);return t+len+.05};
        const tone=(dest,start,endHz,sec,q)=>{const x=oc.createBiquadFilter();x.type="lowpass";x.Q.value=q;x.frequency.setValueAtTime(start,t);x.frequency.exponentialRampToValueAtTime(endHz,t+sec);x.connect(dest);return x};
        if(voice==="vibes"){      // a soft mallet note with a slow tremolo
          const stop=struck(.16,.004,1.6),tr=oc.createGain(),lf=oc.createOscillator(),lg=oc.createGain();g.connect(tr).connect(melBus);
          lf.frequency.value=5.2;lg.gain.value=.22;lf.connect(lg).connect(tr.gain);lf.start(t);lf.stop(stop);
          h.gain.setValueAtTime(.1,t);h.gain.exponentialRampToValueAtTime(.001,t+.3);
          osc("sine",f,t,stop).connect(g);osc("sine",f*4,t,t+.35).connect(h).connect(g);return}
        g.connect(melBus);
        if(voice==="pluck"){      // a nylon string an octave down: bright at the pick, dull straight after
          const stop=struck(.2,.003,1),lp=tone(g,f*4,f*.75,.3,.5);h.gain.value=.5;
          osc("triangle",f/2,t,stop).connect(lp);osc("sawtooth",f/2,t,stop).connect(h).connect(lp);return}
        if(voice==="horn"){      // a muted horn an octave down, the tone opening as the note starts
          const stop=env(g,t,.4,.1*L,.04,.75,.15,.22),lp=tone(g,f*.75,f*1.6,.06,.8);h.gain.value=.5;
          osc("sawtooth",f/2,t,stop).connect(lp);osc("sine",f/2,t,stop).connect(h).connect(g);return}
        if(voice==="flute"){      // a breathy held note, the vibrato coming in late
          const stop=env(g,t,.45,.07*L,.06,.8,.2,.3),vib=oc.createOscillator(),vg=oc.createGain(),a=osc("sine",f,t,stop),b=osc("sine",f*2,t,stop);
          vib.frequency.value=5;vg.gain.setValueAtTime(0,t);vg.gain.linearRampToValueAtTime(10,t+.25);vib.connect(vg);vg.connect(a.detune);vg.connect(b.detune);vib.start(t);vib.stop(stop);
          h.gain.value=.12;a.connect(g);b.connect(h).connect(g);hit(breathBp,t,.6,.1,.02*L);return}
        if(voice==="bowl"){      // a singing bowl: two sines beating slowly and a long ring
          const stop=struck(.15,.03,2.2);h.gain.value=.06;
          osc("sine",f,t,stop).connect(g);osc("sine",f,t,stop,5).connect(g);osc("sine",f*2.76,t,stop).connect(h).connect(g);return}
        h.gain.setValueAtTime(.12,t);h.gain.exponentialRampToValueAtTime(.001,t+.2);struck(.17,.004,1.2);      // bell
        osc("sine",f,t,t+1.25).connect(g);osc("sine",f*3,t,t+.25).connect(h).connect(g)},
      kick(t,v){const x=oc.createOscillator(),g=oc.createGain(),[f0,f1,drop,len,lvl]=K.k;x.frequency.setValueAtTime(f0,t);x.frequency.exponentialRampToValueAtTime(f1,t+drop);
        g.gain.setValueAtTime(lvl*v,t);g.gain.exponentialRampToValueAtTime(.001,t+len);x.connect(g).connect(drumBus);x.start(t);x.stop(t+len+.02)},
      snare(t,v){
        if(D.rim){hit(rimBp,t,.1,.05,.3*v);return}
        const len=K.sn[2],lvl=K.sn[3]*v;
        if(K.clap){hit(snBp,t,0,.02,lvl);hit(snBp,t+.011,.08,.02,lvl);hit(snBp,t+.023,.16,len,lvl)}
        else hit(snBp,t,0,len,lvl,K.swish&&.03);
        if(!K.body)return;
        const x=oc.createOscillator(),g=oc.createGain();x.type="triangle";x.frequency.setValueAtTime(K.body[0],t);x.frequency.exponentialRampToValueAtTime(K.body[1],t+.08);
        g.gain.setValueAtTime(K.body[2]*v,t);g.gain.exponentialRampToValueAtTime(.001,t+.1);x.connect(g).connect(drumBus);x.start(t);x.stop(t+.12)},
      hat(t,v,open){hit(hatHp,t,.37,open?K.hat[1]+.1:K.hat[1],K.hat[2]*v)}
    };
    fill(V);
    return oc.startRendering();
  }
  // bar writers: b = bar inside the piece (pieces always start on an even bar, so the 2 bar nudges stay in step)
  const keys=(V,b,pi,v,held,kp=keyPat)=>{const notes=chord(prog[pi]);for(const h of (held?[{s:0,d:4.5,v:1}]:kp[pi]))notes.forEach((n,i)=>V.key(mkHz(n),at(b,h.s)+strum[i],h.d*beat,h.v*v))};
  const bassBar=(V,b,pi,bp=bassPat)=>{for(const h of bp[pi])V.bass(mkHz(bassNote(prog[pi],h.up)),at(b,h.s),h.d*beat)};
  const drums=(V,b)=>{const two=b%2;for(const s of D.kick[two])V.kick(at(b,s),.9+vel[two*16+s]*.1);for(const s of D.snare[two])V.snare(at(b,s)+(D.late||0),vel[two*16+s]);
    for(let s=0;s<16;s++)if(hatSteps[two*16+s])V.hat(at(b,s),vel[two*16+s]*(s%4===2?1:.65),two*16+s===openHat)};

  const [intro,chords4,chords4b,drums2,outro,...leads]=await Promise.all([
    piece(2,V=>{keys(V,0,2,.8);keys(V,1,3,.8)}),
    piece(4,V=>{for(let b=0;b<4;b++){keys(V,b,b,1);bassBar(V,b,b)}}),
    piece(4,V=>{for(let b=0;b<4;b++){keys(V,b,b,1,false,keyPat2);bassBar(V,b,b,bassPat2)}}),
    D?piece(2,V=>{drums(V,0);drums(V,1)}):null,
    piece(2,V=>{keys(V,0,0,.8);bassBar(V,0,0);keys(V,1,1,.8,true)}),
    ...mels.map(mel=>piece(8,V=>{for(const m of mel)V.lead(mkHz(m.n),at(m.b,m.s),m.v);if(D&&U.fill!==false){V.snare(at(7,13),.35);V.snare(at(7,15),.5)}}))      // one melody per part, plus a small drum fill into the next part
  ]);

  // ----- tile the pieces onto the timeline -----
  const len=Math.ceil((end+1.5)*sr),mix=new AudioBuffer({numberOfChannels:2,length:len,sampleRate:sr});
  const put=(buf,atBar)=>{if(!buf)return;const off=Math.round(atBar*bar*sr);for(let c=0;c<2;c++){const d=buf.getChannelData(c),x=mix.getChannelData(c),n=Math.min(d.length,len-off);for(let i=0;i<n;i++)x[off+i]+=d[i]}};
  put(intro,0);
  const second=[0,0,0,1,1,0,1,1];      // which 4 bar blocks use the second chord and bass pattern
  for(let k=0;k<MK_BODY;k+=4)put(second[(k>>2)%8]?chords4b:chords4,MK_INTRO+k);
  for(let k=0;k<MK_BODY;k+=2)put(drums2,MK_INTRO+k);
  for(let k=0;k<MK_BODY;k+=8)put(leads[(k>>3)%4],MK_INTRO+k);
  put(outro,MK_INTRO+MK_BODY);

  // ----- master: soft saturation, a low pass for the dull tape top end, fade out over the outro -----
  const oc=new OfflineAudioContext(2,len,sr),src=oc.createBufferSource(),master=oc.createGain(),shape=oc.createWaveShaper(),lp=oc.createBiquadFilter(),hp=oc.createBiquadFilter();
  const curve=new Float32Array(1024);for(let i=0;i<1024;i++)curve[i]=Math.tanh((i/511.5-1)*1.5)/Math.tanh(1.5);
  shape.curve=curve;lp.type="lowpass";lp.frequency.value=U.top||4800;lp.Q.value=.4;hp.type="highpass";hp.frequency.value=38;
  src.buffer=mix;src.connect(master).connect(shape).connect(lp).connect(hp).connect(oc.destination);src.start(0);
  master.gain.setValueAtTime(.85,0);master.gain.setValueAtTime(.85,(MK_INTRO+MK_BODY)*bar+bar*.5);master.gain.linearRampToValueAtTime(.0001,end+1.2);
  const buf=await oc.startRendering();
  let peak=0;for(let c=0;c<2;c++){const x=buf.getChannelData(c);for(let i=0;i<x.length;i++){const a=Math.abs(x[i]);if(a>peak)peak=a}}
  if(peak>0){const g=.89/peak;for(let c=0;c<2;c++){const x=buf.getChannelData(c);for(let i=0;i<x.length;i++)x[i]*=g}}
  return buf;
}

// ----- panel -----
const MK=["mkMood","mkDrums","mkKeys","mkMel","mkSwing"];
let mkTake=0,useShow=()=>{};
// saved = a kept take { name, o }: its settings and seed are used as they are, so the same beat comes out again
async function makeBeat(saved){
  saved=saved&&saved.o?saved:null;
  // free version: one track on the tape. with it taken, no new beat is made and the purchase window opens
  if(tapeFull()){$("mkMsg").textContent="the free version holds one track. remove it from the tape (✕) to make a new beat.";openBuy(WHY.tracks);return}
  if(saved){const s=saved.o;$("mkBpm").value=s.bpm;MK.forEach(id=>$(id).value=s[id.slice(2).toLowerCase()]);$("mkUse").value=s.use||"";useShow()}      // the panel and the screen colour follow the take
  const bpm=Math.max(55,Math.min(120,Math.round(+$("mkBpm").value)||78));$("mkBpm").value=bpm;
  const o=saved?{...saved.o}:{bpm,mood:$("mkMood").value,drums:$("mkDrums").value,keys:$("mkKeys").value,mel:$("mkMel").value,swing:$("mkSwing").value,use:$("mkUse").value,seed:(Math.random()*2147483647)|0};
  ctx=ctx||new AudioContext();ctx.resume();stop();      // started inside the click so the new beat is allowed to play
  $("mkGo").disabled=$("mkRnd").disabled=true;$("mkMsg").textContent="making your beat…";document.body.classList.add("is-making");
  try{
    await new Promise(r=>setTimeout(r,30));
    const buf=await renderBeat(o);
    if(tracks.length===1&&tracks[0].demo){tracks=[];cur=-1}
    const t={name:saved?saved.name:`${o.use||o.mood} beat · ${bpm} bpm · take ${++mkTake}`,bars:MK_BODY,cands:[],sel:0,buf,made:o};tracks.push(t);renderTracks();
    await new Promise(r=>setTimeout(r,30));
    t.info=analyze(buf);
    // the generator knows its own tempo and where bar 1 is, so the bar grid is set from that instead of the estimate
    t.info.bpm=bpm;t.info.beatSec=60/bpm;t.info.beat0=0;
    findLoops(t);if(!t.cands.length){t.bars=4;findLoops(t)}
    select(tracks.indexOf(t));      // no autoplay: sound only starts from Play loop (or the space bar)
    $("fname").textContent=pro?nTracks(tracks.length)+" ready. drop more here or press add tracks":"1 track ready. the free version holds one track.";
    const what=saved?"made "+saved.name+" again":"made take "+mkTake;
    $("mkMsg").textContent=pro?what+". press Play loop to hear it, Make beat for a new one, or bounce it below.":what+". press Play loop to hear it, then bounce it below. the free version holds one track: remove it to make another, or get pro.";
  }catch(e){$("mkMsg").textContent="couldn't make a beat: "+(e.message||e)}
  $("mkGo").disabled=$("mkRnd").disabled=false;document.body.classList.remove("is-making");
}
// the panel only exists in the studio; the website's front page loads this file just for renderBeat
if(typeof $==="function"&&$("mkGo")){
  $("mkGo").onclick=()=>makeBeat();
  // made for: picking a use sets the whole panel and the bounce; changing any control by hand goes back to "anything"
  // the keys show which use is on, and the screen takes its colour (redrawn for as long as the colour is fading)
  useShow=()=>{const v=$("mkUse").value;document.querySelectorAll("#mkUses .use").forEach(b=>{const on=b.dataset.use===v;b.classList.toggle("on",on);b.setAttribute("aria-checked",on)});
    if((document.documentElement.dataset.use||"")===v)return;document.documentElement.dataset.use=v;
    const end=performance.now()+700,f=()=>{draw();if(performance.now()<end)requestAnimationFrame(f)};f()};
  document.querySelectorAll("#mkUses .use").forEach(b=>b.onclick=()=>{$("mkUse").value=b.dataset.use;$("mkUse").onchange()});
  $("mkUse").onchange=()=>{
    useShow();
    const u=USES[$("mkUse").value];if(!u){$("mkMsg").textContent="set the tempo, mood and instruments yourself. every press is a new take.";return}
    const ids=["mkBpm",...MK,"fin","fout","wind","txf",...(pro?["hours","amb","ambLvl"]:[])],was=ids.map(id=>$(id).value);
    $("mkBpm").value=u.bpm;MK.forEach(id=>$(id).value=u[id.slice(2).toLowerCase()]);
    $("fin").value=u.fin;$("fout").value=u.fout;$("wind").value=u.wind||0;$("txf").value=u.txf;
    if(pro){$("hours").value=u.hours;$("amb").value=u.amb;$("ambLvl").value=u.ambLvl;ambShow()}
    ids.forEach((id,i)=>{if($(id).value!==was[i])kick($(id),"set",1100)});      // every control this changed lights up once
    updatePlan();if(src)ambPreview();
    const amb=u.amb==="off"?"":" with "+$("amb").querySelector(`[value="${u.amb}"]`).textContent+" under it";
    $("mkMsg").textContent=u.say+(pro?` bounce is set to ${u.hours} h${amb}.`:` pro makes it ${u.hours} h long${amb}.`)+" press Make beat.";
  };
  ["mkBpm",...MK].forEach(id=>$(id).addEventListener("input",()=>{$("mkUse").value="";useShow()}));
  // kept takes: a beat is fully described by its settings and its seed, so keeping one stores only those, and it is made again when asked for
  let kept=[];
  const keptShow=()=>{$("mkKeptBox").hidden=!kept.length;
    $("mkKept").innerHTML=kept.map((k,i)=>`<li><button class="x kname" data-i="${i}" title="make this take again">${esc(k.name)}</button><button class="x" data-rm="${i}" aria-label="forget this take">✕</button></li>`).join("");
    $("mkKept").querySelectorAll("[data-i]").forEach(b=>b.onclick=()=>makeBeat(kept[+b.dataset.i]));
    $("mkKept").querySelectorAll("[data-rm]").forEach(b=>b.onclick=()=>{kept.splice(+b.dataset.rm,1);store.set("kept",kept);keptShow()})};
  store.get("kept").then(v=>{if(Array.isArray(v))kept=v.filter(k=>k&&k.o&&k.name);keptShow()});
  $("mkKeep").onclick=()=>{
    const t=T();if(!t||!t.made){$("mkMsg").textContent="only a beat made here can be kept. make one first, then press Keep.";return}
    if(kept.some(k=>k.o.seed===t.made.seed&&k.o.bpm===t.made.bpm)){$("mkMsg").textContent="this take is already kept.";return}
    kept.unshift({name:t.name,o:t.made});kept=kept.slice(0,20);store.set("kept",kept);keptShow();
    $("mkMsg").textContent="kept. it stays in this browser: click it in the list below to make the same beat again.";
  };
  $("mkRnd").onclick=()=>{
    $("mkUse").value="";useShow();
    MK.forEach(id=>{const el=$(id);el.selectedIndex=Math.floor(Math.random()*el.options.length)});
    if($("mkDrums").value==="none"&&Math.random()<.7)$("mkDrums").selectedIndex=0;      // mostly keep the drums
    $("mkBpm").value=66+Math.floor(Math.random()*26);makeBeat();
  };
}
