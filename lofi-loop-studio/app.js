const $=id=>document.getElementById(id);
let ctx=null, tracks=[], cur=-1, src=null, t0=0, worker=null;
const T=()=>tracks[cur];
const fmt=s=>{const m=Math.floor(s/60);return m+":"+(s%60).toFixed(3).padStart(6,"0")};
const esc=s=>s.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const TITLE=document.title;
const fmtShort=s=>{const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=Math.floor(s%60);return (h?h+"h ":"")+m+"m "+(h?"":x+"s")};
const nTracks=n=>n+(n===1?" track":" tracks"),nFiles=n=>n+(n===1?" file":" files");

function fft(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]]}}
 for(let l=2;l<=n;l<<=1){const a=-2*Math.PI/l,wr=Math.cos(a),wi=Math.sin(a);for(let i=0;i<n;i+=l){let cr=1,ci=0;for(let k=0;k<l/2;k++){const p=i+k,q=p+l/2,tr=re[q]*cr-im[q]*ci,ti=re[q]*ci+im[q]*cr;re[q]=re[p]-tr;im[q]=im[p]-ti;re[p]+=tr;im[p]+=ti;const nc=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=nc}}}}

function analyze(b){
  const sr=b.sampleRate,n=b.length,x=new Float32Array(n);
  for(let c=0;c<b.numberOfChannels;c++){const d=b.getChannelData(c);for(let i=0;i<n;i++)x[i]+=d[i]/b.numberOfChannels}
  const N=2048,H=512,F=Math.floor((n-N)/H),NB=16,feat=[],rms=new Float32Array(F),flux=new Float32Array(F);
  const win=new Float32Array(N).map((_,i)=>.5-.5*Math.cos(2*Math.PI*i/N));
  const edges=[];for(let k=0;k<=NB;k++)edges.push(Math.round(Math.pow(N/4,k/NB)*2));
  let prev=null;
  for(let f=0;f<F;f++){const re=new Float32Array(N),im=new Float32Array(N);let e=0;
    for(let i=0;i<N;i++){const v=x[f*H+i];re[i]=v*win[i];e+=v*v}rms[f]=Math.sqrt(e/N);fft(re,im);
    const bands=new Float32Array(NB);for(let k=0;k<NB;k++){let s=0;for(let j=edges[k];j<Math.max(edges[k]+1,edges[k+1]);j++)s+=re[j]*re[j]+im[j]*im[j];bands[k]=Math.log1p(s)}
    if(prev){let s=0;for(let k=0;k<NB;k++)s+=Math.max(0,bands[k]-prev[k]);flux[f]=s}prev=bands;feat.push(bands)}
  const fps=sr/H;
  let mean=flux.reduce((a,b)=>a+b,0)/F;const o=flux.map(v=>Math.max(0,v-mean));
  let best=0,bestLag=0;for(let bpm=60;bpm<=160;bpm+=.25){const lag=fps*60/bpm;let s=0,c=0;
    for(let i=0;i+lag*4<F;i++){const j=i+lag,j0=Math.floor(j),fr=j-j0;s+=o[i]*(o[j0]*(1-fr)+o[j0+1]*fr);c++}
    s/=c||1;s*=Math.exp(-.5*Math.pow(Math.log2(bpm/85),2));if(s>best){best=s;bestLag=lag}}
  const bpm=60*fps/bestLag;
  let bp=0,bs=-1;for(let p=0;p<bestLag;p+=.5){let s=0;for(let t=p;t<F;t+=bestLag)s+=o[Math.round(t)]||0;if(s>bs){bs=s;bp=p}}
  let db=0,dbs=-1;for(let k=0;k<4;k++){let s=0;for(let t=bp+k*bestLag;t<F;t+=bestLag*4){const fr=feat[Math.round(t)];if(fr)s+=fr[0]+fr[1]}if(s>dbs){dbs=s;db=k}}
  // loudness smoothed over one beat, used to skip fade in / fade out
  const w=Math.max(1,Math.round(bestLag)),sm=new Float32Array(F);let acc=0;
  for(let i=0;i<F;i++){acc+=rms[i];if(i>=w)acc-=rms[i-w];sm[i]=acc/Math.min(i+1,w)}
  const smax=sm.reduce((a,b)=>Math.max(a,b),0)||1;for(let i=0;i<F;i++)sm[i]/=smax;
  const peak=rms.reduce((a,b)=>Math.max(a,b),0);
  const I={x,sr,fps,feat,rms,sm,peak,bpm,beat0:(bp+db*bestLag)/fps,beatSec:60/bpm,dur:n/sr};
  calibrate(I);return I;
}

// sample accurate seam: slide the loop end around its bar grid position until the audio after it lines up with the audio
// after the loop start (waveform correlation, coarse on a downsampled copy, then to the sample). returns the new end and how well it matched.
function align(I,s,e){
  const D=8,sr=I.sr;
  if(!I.xd){const m=Math.floor(I.x.length/D);I.xd=new Float32Array(m);for(let i=0;i<m;i++){let a=0;for(let j=0;j<D;j++)a+=I.x[i*D+j];I.xd[i]=a/D}}
  const corr=(x,a,b,n)=>{let ab=0,aa=0,bb=0;for(let i=0;i<n;i++){const p=x[a+i],q=x[b+i];ab+=p*q;aa+=p*p;bb+=q*q}return ab/Math.sqrt(aa*bb+1e-12)};
  const win=Math.min(3,I.beatSec*4),a=Math.round(s*sr/D),b0=Math.round(e*sr/D),n=Math.floor(win*sr/D),r=Math.round(I.beatSec*.2*sr/D);
  let best=-2,bd=0;
  for(let d=-r;d<=r;d++){const b=b0+d;if(a+n>=I.xd.length||b<0||b+n>=I.xd.length)continue;const c=corr(I.xd,a,b,n);if(c>best){best=c;bd=d}}
  if(best<.3)return {e,match:best};
  // the low end gives a broad peak, so the full band search covers a few ms either side of it
  const A=Math.round(s*sr),B0=(b0+bd)*D,N=Math.floor(Math.min(2,win)*sr),F=Math.round(sr*.004);let fb=-2,fd=0;
  for(let d=-F;d<=F;d++){const B=B0+d;if(B<0||B+N>=I.x.length)continue;const c=corr(I.x,A,B,N);if(c>fb){fb=c;fd=d}}
  return {e:(B0+fd)/sr,match:fb};
}
// the tempo search above moves in 0.25 bpm steps, which drifts by tens of ms over a long loop.
// measure the real distance between repeats (1 bar, then 2, 4, 8, 16) and correct the tempo from it.
function calibrate(I){
  const bar=()=>I.beatSec*4;let s=-1;
  for(let t=I.beat0+bar();t+bar()*2<I.dur;t+=bar())if(I.sm[Math.round(t*I.fps)]>=.5){s=t;break}
  if(s<0)return;
  for(const N of [1,2,4,8,16]){const L=N*bar();if(s+L+bar()+.1>I.dur)break;const r=align(I,s,s+L);if(r.match>=.5)I.beatSec=(r.e-s)/(N*4)}
  I.bpm=60/I.beatSec;
}

function score(I,a,b){
  const fa=Math.round(a*I.fps),fb=Math.round(b*I.fps),L=Math.round(I.beatSec*4*I.fps);
  if(fb+L>=I.feat.length)return -1;
  if(I.sm[fa]<.3||I.sm[fb]<.3)return -1;
  let q=0;for(let f=fa;f<fb;f+=Math.max(1,Math.round(I.fps/4)))if(I.sm[f]<.2)q++;
  if(q>2)return -1;
  let s=0;for(let i=0;i<L;i++){const p=I.feat[fa+i],r=I.feat[fb+i];let d=0,na=0,nb=0;for(let k=0;k<p.length;k++){d+=p[k]*r[k];na+=p[k]*p[k];nb+=r[k]*r[k]}s+=d/Math.sqrt(na*nb+1e-9)}
  return s/L-Math.abs(I.sm[fa]-I.sm[fb])*.3;
}
function zc(I,t){let i=Math.round(t*I.sr);for(let d=0;d<400;d++){for(const j of [i+d,i-d]){if(j>0&&j<I.x.length&&I.x[j-1]<=0&&I.x[j]>0)return j/I.sr}}return t}

function findLoops(tr){
  const I=tr.info,barSec=I.beatSec*4,bars=tr.bars,out=[];
  if(tr.made){   // a beat made here: bar lines and repeat lengths are known exactly, so the loops are set, not searched for
    // 8 bars and up start on a part line (each part is 8 bars with its own melody); the very start of the body comes last because the intro still rings into it
    const step=bars<8?4:8,st=[];for(let k=MK_INTRO+step;k+bars<=MK_INTRO+MK_BODY;k+=step)st.push(k);if(bars<=MK_BODY)st.push(MK_INTRO);
    tr.cands=st.slice(0,6).map(k=>({s:k*barSec,e:(k+bars)*barSec,sc:1,bars,al:1,pct:tr.made.mel==="none"?100:bars%8?96:98}));tr.sel=0;return}
  for(let s=I.beat0;s+barSec*(bars+1)<I.dur;s+=barSec){const sc=score(I,s,s+barSec*bars);if(sc>0)out.push({s,e:s+barSec*bars,sc,bars})}
  out.sort((a,b)=>b.sc-a.sc);
  const pick=[];for(const c of out){if(pick.every(p=>Math.abs(p.s-c.s)>barSec*1.5))pick.push(c);if(pick.length>=6)break}
  // lined up loops keep their grid start and get a sample accurate end; if nothing lines up, fall back to zero crossings
  tr.cands=pick.map(c=>{const r=align(I,c.s,c.e),ok=r.match>=.3;
    return {...c,s:ok?c.s:zc(I,c.s),e:ok?r.e:zc(I,c.e),al:ok?r.match:0,pct:Math.max(0,Math.min(100,Math.round(c.sc*100)))}});
  tr.sel=0;
}

function renderTracks(){
  const tb=$("tracks");
  if(!tracks.length){tb.innerHTML='<tr><td colspan="5" class="empty">no tracks yet. add mp3 or wav files above, or make a beat.</td></tr>';updatePlan();return}
  // each row is two lines: what the track is, then its tempo, take and loop in small print. a made beat's name carries its tempo and take after " · "
  const many=tracks.length>1,mv=(i,d,ok)=>many?`<button class="x" data-mv="${d}" data-at="${i}" aria-label="move ${d<0?"up":"down"}" title="move ${d<0?"up":"down"} in the mix"${ok?"":" disabled"}>${d<0?"↑":"↓"}</button>`:"";
  tb.innerHTML=tracks.map((t,i)=>{const c=t.cands?.[t.sel];
    const fresh=!t.seen;t.seen=true;
    const [head,...rest]=t.made?t.name.split(" · "):[t.name],sub=[...(t.made?rest:t.info?[Math.round(t.info.bpm)+" bpm"]:[]),c?c.bars+" bar loop":t.info?"no loop, plays once":"analyzing…"].join(" · ");
    return `<tr class="${i===cur?"sel":""}${t.info?"":" busy"}${fresh?" new":""}" data-i="${i}" tabindex="0"${i===cur?" aria-current=\"true\"":""}><td>${i+1}</td><td title="${esc(t.name)}"><span class="tn">${esc(head)}</span><span class="ts">${esc(sub)}</span></td><td>${t.info?t.info.bpm.toFixed(1):"…"}</td><td>${c?fmt(c.s)+" to "+fmt(c.e)+" ("+c.bars+" bars)":t.info?"no loop, plays once":"analyzing…"}</td><td>${mv(i,-1,i>0)}${mv(i,1,i<tracks.length-1)}<button class="x" data-rm="${i}" aria-label="remove">✕</button></td></tr>`}).join("");
  tb.querySelectorAll("tr[data-i]").forEach(r=>r.onclick=e=>{if(e.target.closest("button"))return;select(+r.dataset.i)});
  // the arrows swap a track with its neighbour. the tape order is the mix order, and the track on screen stays the same one
  tb.querySelectorAll("[data-mv]").forEach(b=>b.onclick=()=>{const i=+b.dataset.at,d=+b.dataset.mv,j=i+d,on=tracks[cur];if(j<0||j>=tracks.length)return;
    [tracks[i],tracks[j]]=[tracks[j],tracks[i]];cur=tracks.indexOf(on);renderTracks();
    const again=tb.querySelector(`[data-at="${j}"][data-mv="${d}"]`);(again&&!again.disabled?again:tb.querySelector(`tr[data-i="${j}"]`))?.focus()});
  tb.querySelectorAll("[data-rm]").forEach(b=>b.onclick=()=>{const t=tracks[+b.dataset.rm];
    const go=()=>{const i=tracks.indexOf(t);if(i<0)return;stop();tracks.splice(i,1);if(cur>=tracks.length)cur=tracks.length-1;select(cur)};
    if(still)return go();b.closest("tr").classList.add("out");setTimeout(go,170)});
  updatePlan();
}

// restart a css animation on an element (used when a different track comes on screen)
const still=matchMedia("(prefers-reduced-motion:reduce)").matches;
function kick(el,cls,ms){el.classList.remove(cls);void el.offsetWidth;el.classList.add(cls);clearTimeout(el._k);el._k=setTimeout(()=>el.classList.remove(cls),ms)}
let shown=null;
function select(i){
  cur=i;stop();const t=T();renderTracks();
  const isNew=!!(t&&t.info&&t!==shown);
  if(isNew){kick(document.querySelector(".lcd"),"in",700);kick($("tb"),"in",900)}shown=t&&t.info?t:null;
  if(!t||!t.info){$("curName").textContent="--";["sBpm","sLen","sBars"].forEach(k=>$(k).textContent="--");$("tb").innerHTML='<tr><td colspan="5">--</td></tr>';draw();return}
  $("curName").textContent=t.name;$("len").value=t.bars;
  countTo($("sBpm"),t.info.bpm,1,isNew);$("sLen").textContent=fmt(t.info.dur).replace(/\.\d+$/,"");
  countTo($("sBars"),Math.floor((t.info.dur-t.info.beat0)/(t.info.beatSec*4)),0,isNew);renderLoops();
}
// readout numbers run up to their value when a new track comes on screen
function countTo(el,to,dec,run){
  cancelAnimationFrame(el._c);if(!run||still){el.textContent=to.toFixed(dec);return}
  const t0=performance.now(),step=now=>{const k=Math.min(1,(now-t0)/450),e=1-Math.pow(1-k,3);el.textContent=(to*e).toFixed(dec);if(k<1)el._c=requestAnimationFrame(step)};
  el._c=requestAnimationFrame(step);
}

function renderLoops(){
  const t=T(),tb=$("tb");if(!t)return;
  if(!t.cands.length)tb.innerHTML='<tr><td colspan="5">no clean loop at this length. try a shorter loop length.</td></tr>';
  else tb.innerHTML=t.cands.map((c,i)=>`<tr class="${i===t.sel?"sel":""}" data-i="${i}" tabindex="0"${i===t.sel?" aria-current=\"true\"":""}><td>${i+1}</td><td>${fmt(c.s)}</td><td>${fmt(c.e)}</td><td>${c.bars}</td><td><span class="meter"><i style="width:${c.pct}%"></i></span>${c.pct}%</td></tr>`).join("");
  tb.querySelectorAll("tr[data-i]").forEach(r=>r.onclick=()=>{t.sel=+r.dataset.i;renderLoops();renderTracks();if(src)play()});
  draw();
}

// one pending frame at most, however many things ask for a redraw
let raf=0,hl=null;
const again=()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;draw()})};
// small level meter next to the stats: 12 bars from the low end up to about 8 khz, only while a loop plays
let an=null,anBuf=null;
function drawVu(col){
  const c=$("vu"),g=c.getContext("2d"),W=c.width,H=c.height;g.clearRect(0,0,W,H);if(!src||!an||still)return;
  an.getByteFrequencyData(anBuf);g.fillStyle=col||"#e9c46a";
  for(let b=0;b<12;b++){let m=0;for(let j=0;j<4;j++)m=Math.max(m,anBuf[b*4+j]);const h=Math.max(2,m/255*H);g.fillRect(b*12,H-h,8,h)}
}
function draw(){
  const cv=$("cv"),g=cv.getContext("2d"),W=cv.width,Hh=cv.height,cs=getComputedStyle(document.documentElement),v=n=>cs.getPropertyValue(n).trim();
  drawVu(v("--scr-fg"));g.clearRect(0,0,W,Hh);const t=T();if(!t||!t.info){idle(g,W,Hh,v("--scr-dim"));return}const I=t.info,px=s=>s/I.dur*W,c=t.cands[t.sel];
  // the highlighted loop glides to a newly picked loop instead of jumping
  let h=c;
  if(!c)hl=null;
  else if(still||!hl||hl.t!==t)hl={t,s:c.s,e:c.e};
  else{hl.s+=(c.s-hl.s)*.22;hl.e+=(c.e-hl.e)*.22;if(Math.abs(c.s-hl.s)+Math.abs(c.e-hl.e)<I.dur/W){hl.s=c.s;hl.e=c.e}else again()}
  if(c)h=hl;
  if(c){g.fillStyle=v("--loop");g.fillRect(px(h.s),0,px(h.e)-px(h.s),Hh)}
  for(let k=0,s=I.beat0;s<I.dur;s+=I.beatSec,k++){g.fillStyle=k%4===0?v("--bar"):v("--beat");g.fillRect(Math.round(px(s)),0,k%4===0?2:1,Hh)}
  g.fillStyle=v("--wave");const step=I.x.length/W;
  for(let i=0;i<W;i++){let mx=0;const a=Math.floor(i*step),b=Math.floor((i+1)*step);for(let j=a;j<b;j+=8)mx=Math.max(mx,Math.abs(I.x[j]));const h=mx/(I.peak*3||1)*Hh*.9;g.fillRect(i,Hh/2-h/2,1,Math.max(1,h))}
  if(c){g.fillStyle=v("--accent");g.fillRect(px(h.s)-1,0,3,Hh);g.fillRect(px(h.e)-1,0,3,Hh)}
  if(src&&c){const el=ctx.currentTime-t0,len=c.e-c.s,s=c.s+(el%len),x=px(s),x0=Math.max(px(c.s),x-150),tr=g.createLinearGradient(x0,0,x,0);tr.addColorStop(0,"rgba(0,0,0,0)");tr.addColorStop(1,v("--bar"));g.fillStyle=tr;g.fillRect(x0,0,x-x0,Hh);g.fillStyle=v("--fg");g.fillRect(x,0,2,Hh);again()}
  // hairline and time under the pointer
  if(hov>=0){const x=Math.round(hov*W),label=fmt(hov*I.dur).replace(/\.\d+$/,"");g.fillStyle="rgba(244,236,216,.6)";g.fillRect(x,0,2,Hh);
    g.font='22px "JetBrains Mono", ui-monospace, monospace';g.textBaseline="top";const tw=g.measureText(label).width+16,lx=x+tw+8>W?x-tw-6:x+8;
    g.fillStyle="rgba(21,22,18,.85)";g.fillRect(lx,6,tw,32);g.fillStyle=v("--fg");g.fillText(label,lx+8,11)}
}
let hov=-1;
// nothing on the tape yet (or a track still being read): a slow wave drifts across the screen
function idle(g,W,H,col){
  const ph=still?0:performance.now()/900;g.strokeStyle=col;g.lineWidth=3;g.beginPath();
  for(let x=0;x<=W;x+=8){const k=x/W,y=H/2+Math.sin(k*14+ph)*Math.sin(k*Math.PI)*H*.16*(.6+.4*Math.sin(ph*.7+k*5));x?g.lineTo(x,y):g.moveTo(x,y)}
  g.stroke();if(!still)again();
}
$("cv").addEventListener("mousemove",e=>{const r=e.currentTarget.getBoundingClientRect();hov=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width));again()});
$("cv").addEventListener("mouseleave",()=>{hov=-1;again()});

function loopBuffer(t,c){
  const xf=+$("xf").value,b=t.buf,sr=b.sampleRate,s=Math.round(c.s*sr),e=Math.round(c.e*sr),L=e-s,X=Math.round(xf*sr);
  const out=ctx.createBuffer(b.numberOfChannels,L,sr);
  for(let ch=0;ch<b.numberOfChannels;ch++){const d=b.getChannelData(ch),o=out.getChannelData(ch);
    for(let i=0;i<L;i++)o[i]=d[s+i];
    for(let i=0;i<X&&e+i<d.length;i++){const k=i/X;o[i]=o[i]*k+d[e+i]*(1-k)}}
  return out;
}
// the chosen ambience plays under the loop preview, at the same level it will have in the bounce
let ambSrc=null;
function ambPreview(){
  if(ambSrc){try{ambSrc.stop()}catch(_){}ambSrc=null}
  if(!src)return;const o=opt();if(!o.amb)return;
  const sr=ctx.sampleRate,A=makeAmbience(o.amb,o.ambLvl,sr,20),n=A.n-sr,b=ctx.createBuffer(2,n,sr);
  b.copyToChannel(A.L.subarray(0,n),0);b.copyToChannel(A.R.subarray(0,n),1);
  ambSrc=ctx.createBufferSource();ambSrc.buffer=b;ambSrc.loop=true;ambSrc.connect(ctx.destination);ambSrc.start();
}
// Stop silences everything the studio can be playing: the loop preview, its ambience, and the finished mix's player
function stop(){if(src){try{src.stop()}catch(_){}src=null}const mix=$("out").querySelector("audio,video");if(mix&&!mix.paused)mix.pause();ambPreview();$("play").classList.remove("on");document.body.classList.remove("is-playing");draw()}
function play(){
  const t=T(),c=t?.cands[t.sel];if(!c)return;ctx=ctx||new AudioContext();ctx.resume();stop();
  src=ctx.createBufferSource();src.buffer=loopBuffer(t,c);src.loop=true;
  const mixEl=$("out").querySelector("audio,video");if(mixEl)mixEl.pause();
  if(!an){an=ctx.createAnalyser();an.fftSize=256;an.smoothingTimeConstant=.6;anBuf=new Uint8Array(an.frequencyBinCount);an.connect(ctx.destination)}
  src.connect(an);t0=ctx.currentTime;src.start();$("play").style.setProperty("--beat",t.info.beatSec+"s");$("play").classList.add("on");document.body.classList.add("is-playing");ambPreview();draw();
}
$("play").onclick=play;$("stop").onclick=stop;
// space bar starts / stops the preview, unless a control has the keyboard
// tape and loop rows also answer to Enter and Space, and keep the focus when their list is redrawn
for(const id of ["tracks","tb"])$(id).addEventListener("keydown",e=>{const r=e.target;if(r.tagName!=="TR"||r.dataset.i===undefined||(e.key!=="Enter"&&e.key!==" "))return;e.preventDefault();e.stopPropagation();const i=r.dataset.i;r.click();$(id).querySelector("tr[data-i=\""+i+"\"]")?.focus()});
document.addEventListener("keydown",e=>{if(e.code!=="Space"||/^(INPUT|SELECT|TEXTAREA|BUTTON|A|LABEL)$/.test(e.target.tagName))return;e.preventDefault();src?stop():play()});
// a button clicked with the mouse lets go of focus, so a later space bar press can't press it again by accident
// (keyboard users keep focus as usual: their clicks report detail 0)
document.addEventListener("click",e=>{const b=e.target.closest("button,a.key");if(b&&e.detail>0&&!b.closest("dialog"))b.blur()});
$("len").onchange=()=>{const t=T();if(!t)return;stop();t.bars=+$("len").value;findLoops(t);renderLoops();renderTracks()};
$("xf").onchange=()=>{if(src)play()};
$("cv").onclick=ev=>{const t=T();if(!t||!t.cands.length)return;const r=ev.target.getBoundingClientRect(),s=(ev.clientX-r.left)/r.width*t.info.dur;let b=0,bd=1e9;t.cands.forEach((c,i)=>{const d=s<c.s?c.s-s:s>c.e?s-c.e:0;if(d<bd){bd=d;b=i}});t.sel=b;renderLoops();renderTracks();if(src)play()};

// free version: true once the one allowed track is on the tape (the built in demo beat does not count)
const tapeFull=()=>!pro&&tracks.filter(t=>!t.demo).length>=FREE.tracks;
async function addFiles(files){
  let list=[...files].filter(f=>f.type.startsWith("audio")||/\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(f.name));
  if(!list.length){if(files.length)$("fname").textContent="that isn't an audio file. add mp3 or wav files.";return}
  if(tracks.length===1&&tracks[0].demo){tracks=[];cur=-1}
  // free version: the tape holds one track. once it is taken nothing more goes on until that track is removed, and the purchase window opens
  if(tapeFull()){if(list.length){$("fname").textContent="the free version holds one track. remove it from the tape (✕) to add a different one.";openBuy(WHY.tracks)}return}
  const many=!pro&&list.length>FREE.tracks,capped=many;
  if(!pro&&list.length){list=list.slice(0,FREE.tracks);stop();tracks=[];cur=-1}
  $("fname").textContent=nFiles(list.length)+" added. analyzing…";
  const bad=[];
  for(const f of list){
    const t={name:f.name,bars:+$("len").value,cands:[],sel:0};tracks.push(t);renderTracks();
    try{const ac=new OfflineAudioContext(2,44100,44100);t.buf=await ac.decodeAudioData(await f.arrayBuffer());
      await new Promise(r=>setTimeout(r,10));t.info=analyze(t.buf);findLoops(t);
      if(!t.cands.length&&t.bars>4){t.bars=4;findLoops(t)}
    }catch(e){tracks.splice(tracks.indexOf(t),1);bad.push(f.name)}
    if(cur<0||cur>=tracks.length)cur=tracks.indexOf(t);
    select(Math.max(0,tracks.indexOf(t)));
  }
  // a file that couldn't be read is named, and stays named: the "ready" line follows it instead of replacing it
  const failed=bad.length?"couldn't read "+bad.join(", ")+". try mp3 or wav. ":"";
  $("fname").textContent=failed+(!tracks.length?"":pro?nTracks(tracks.length)+" ready. drop more here or press add tracks"
    :"1 track ready. "+(capped?"the free version keeps one track on the tape; pro mixes as many as you like.":"the free version holds one track."));
  if(many)openBuy(WHY.tracks);      // several files at once is someone building a multi track mix
}
$("f").onchange=e=>{addFiles(e.target.files);e.target.value=""};
const dz=$("drop");let dzText=null;
["dragover","dragenter"].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.add("over");if(dzText===null){dzText=$("fname").textContent;$("fname").textContent="drop to add to the tape"}}));
["dragleave","drop"].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();if(t==="dragleave"&&dz.contains(e.relatedTarget))return;dz.classList.remove("over");if(dzText!==null){$("fname").textContent=dzText;dzText=null}}));
dz.addEventListener("drop",e=>addFiles(e.dataTransfer.files));

/* ---------- long mix ---------- */
function opt(){
  return {rotate:pro&&$("rot").checked, txf:+$("txf").value, amb:pro?ambMix():null, ambLvl:+$("ambLvl").value};
}
// a track becomes a list of segments: play buf[a..b), blending the first x samples with buf[from..] for a smooth jump
function plan(){
  const o=opt(),total=Math.max(.01,limHours())*3600,ready=tracks.filter(t=>t.info).slice(0,pro?99:FREE.tracks),sr=44100;
  const n=ready.length||1,per=(total+(n-1)*o.txf)/n,xs=+$("xf").value;
  return ready.map(t=>{
    const b=t.buf,len=b.length,c=t.cands[t.sel];
    if(!c)return {t,segs:[{a:0,b:len,from:-1,x:0,g:1}],reps:0,len,loops:0};
    const best=t.cands[t.sel].pct,loops=[c,...t.cands.filter(k=>k!==c&&k.pct>=best-8)].slice(0,o.rotate?(t.made?4:3):1)
      .map(k=>({s:Math.round(k.s*sr),e:Math.round(k.e*sr)}));
    const L0=loops[0],body=L0.e-L0.s,rest=len-body,reps=Math.max(1,Math.round((per*sr-rest)/body));
    const beatX=Math.round(t.info.beatSec/4*sr),segs=[{a:0,b:L0.e,from:-1,x:0,g:1}];
    let prev=L0,rnd=t.name.length*9301;
    for(let r=1;r<reps;r++){
      const k=loops[Math.floor(r/2)%loops.length],same=k===prev;
      rnd=(rnd*9301+49297)%233280;const g=o.rotate?1+(rnd/233280-.5)*.05:1;
      segs.push({a:k.s,b:k.e,from:prev.e,x:same?Math.round(xs*sr):Math.max(Math.round(xs*sr),beatX),g,eq:same?0:1});prev=k;
    }
    segs.push({a:prev.e,b:len,from:-1,x:0,g:1});
    const tl=segs.reduce((a,s)=>a+s.b-s.a,0);
    return {t,segs,reps,len:tl,loops:loops.length};
  });
}
let planShown="";
function updatePlan(){
  const p=plan();if(!p.length){$("plan").textContent="add at least one track";$("build").disabled=true;return}
  $("build").disabled=!!worker;const o=opt();
  const tot=(p.reduce((a,x)=>a+x.len,0)-Math.max(0,p.length-1)*o.txf*44100)/44100,kb=limKbps(),f=fmtOut();
  $("plan").textContent=`${f.toUpperCase()} · ${nTracks(p.length)} · final length ${fmtShort(tot)} · about ${Math.round(tot*(kb+vidKbps())*1000/8/1048576)} MB · `+(windSec(tot)?`winds down over the last ${Math.round(windSec(tot)/60)} min · `:"")+
    p.map((x,i)=>`#${i+1} ${x.reps?"loop x"+x.reps+(x.loops>1?" across "+x.loops+" loop points":""):"once"}`).join(", ")+(pro?"":freeNote());
  if($("plan").textContent!==planShown){planShown=$("plan").textContent;kick($("plan"),"chg",520)}      // the summary line flashes when it changes
}
["hours","kbps","rot","txf","amb","ambLvl","xf","fmt","wind","covMove"].forEach(id=>$(id).addEventListener("input",updatePlan));
["amb","ambLvl"].forEach(id=>$(id).addEventListener("input",()=>{if(src)ambPreview()}));

/* ---------- ambience mixer ---------- */
// the ambience is a mix { sound: strength }, or null for none. a ready-made scene is its sounds at strength 1.
// "custom mix" opens one slider per sound: 50 is the strength a scene uses, 100 is double. it starts from the scene that was on before
const AMB_NAME={rain:"rain",thunder:"thunder",vinyl:"vinyl crackle",fire:"fireplace",ocean:"ocean waves",wind:"wind",night:"night crickets",brown:"brown noise",hiss:"tape hiss"};
let ambWas=$("amb").value,ambT=0;
function ambMix(){
  const v=$("amb").value,m={};if(v==="off")return null;
  if(v!=="custom"){v.split("+").forEach(k=>m[k]=1);return m}
  AMB_LAYERS.forEach(k=>{const x=+$("am_"+k).value;if(x>0)m[k]=x/50});return Object.keys(m).length?m:null;
}
const ambName=()=>{const m=opt().amb;if(!m)return "";return $("amb").value==="custom"?Object.keys(m).map(k=>AMB_NAME[k]).join(", "):$("amb").selectedOptions[0].textContent.replace(/\s*\(.*\)/,"")};
function ambShow(){
  const v=$("amb").value,cu=v==="custom";
  if(cu&&ambWas!=="custom"){const s=ambWas==="off"?[]:ambWas.split("+");AMB_LAYERS.forEach(k=>$("am_"+k).value=s.includes(k)?50:0)}
  ambWas=v;$("ambMix").hidden=!cu;
}
$("amb").addEventListener("input",ambShow);
// the preview is remade a moment after the last slider move, not on every step
AMB_LAYERS.forEach(k=>$("am_"+k).addEventListener("input",()=>{clearTimeout(ambT);ambT=setTimeout(()=>{if(src)ambPreview()},250)}));

/* ---------- output format and cover image ---------- */
let coverImg=null;
const fmtOut=()=>pro?$("fmt").value:"mp3";
$("cov").onchange=async e=>{const f=e.target.files[0];e.target.value="";if(!f)return;
  try{coverImg=await createImageBitmap(f);$("covName").textContent=f.name;drawCover()}catch(_){$("covName").textContent="couldn't read that image. try jpg or png."}};
$("covClear").onclick=()=>{coverImg=null;$("covName").textContent="no image, a plain cover with the mix title is used";drawCover()};
$("covTitle").addEventListener("input",drawCover);$("covFit").addEventListener("input",drawCover);
// 16:9 frame: image fills the frame (center crop), optional title bottom left, up to 3 lines (enter = new line).
// draws into the small preview by default, or into any canvas passed in (the full size video frame)
function drawCover(c){
  c=c&&c.getContext?c:$("covPrev");const g=c.getContext("2d"),W=c.width,H=c.height;
  g.fillStyle="#151612";g.fillRect(0,0,W,H);
  if(coverImg){
    const iw=coverImg.width,ih=coverImg.height,put=s=>g.drawImage(coverImg,(W-iw*s)/2,(H-ih*s)/2,iw*s,ih*s),fill=Math.max(W/iw,H/ih);
    if($("covFit").value==="fit"){   // whole image, nothing cropped: a blurred, dimmed copy fills the space left over
      g.filter=`blur(${Math.round(H/27)}px)`;put(fill*1.15);g.filter="none";g.fillStyle="rgba(0,0,0,.35)";g.fillRect(0,0,W,H);put(Math.min(W/iw,H/ih))}
    else put(fill);
  }
  const lines=$("covTitle").value.split("\n").map(s=>s.trim()).filter(Boolean).slice(0,3);
  if(lines.length){let fs=Math.round(H*.06);const font=()=>g.font=`600 ${fs}px "Archivo", system-ui, sans-serif`;font();
    const wide=Math.max(...lines.map(l=>g.measureText(l).width));if(wide>W*.9){fs=Math.floor(fs*W*.9/wide);font()}   // long lines shrink to fit
    g.textBaseline="bottom";const o=Math.max(1,Math.round(H/135));
    lines.forEach((t,i)=>{const y=H*.92-(lines.length-1-i)*fs*1.25;g.fillStyle="rgba(0,0,0,.45)";g.fillText(t,W*.05+o,y+o);g.fillStyle="#f4ecd8";g.fillText(t,W*.05,y)})}
  else if(!coverImg){g.textBaseline="alphabetic";g.fillStyle="#e9c46a";g.font=`600 ${Math.round(H*.05)}px "JetBrains Mono", monospace`;g.fillText("lofi mix",W*.05,H*.9)}
}
// the video frame is drawn at full size, not scaled up from the preview, so the title stays sharp
async function coverFrame(){const c=document.createElement("canvas");c.width=1920;c.height=1080;drawCover(c);return createImageBitmap(c)}
$("fmt").addEventListener("change",()=>{$("coverRow").hidden=fmtOut()!=="mp4";updatePlan()});

$("build").onclick=async()=>{
  stop();const p=plan();if(!p.length)return;const o=opt();const format=fmtOut();
  const totS=(p.reduce((a,x)=>a+x.len,0)-Math.max(0,p.length-1)*o.txf*44100)/44100;
  if(totS*(limKbps()+vidKbps())/8/1024>1900){$("status").textContent="a moving video this long is too big to build in the browser. pick a still image, or make the mix shorter.";return}
  const mk=p[0].t.made||{},meta={use:mk.use||"",amb:ambName(),wind:windSec(totS)};
  const cover=format==="mp4"?await coverFrame():null;
  if(format==="mp4"&&!("VideoEncoder" in window)){$("status").textContent="video export needs chrome or brave 94 or newer. export mp3 instead.";return}
  const bufs=[],idx=new Map();
  const parts=p.map(x=>{
    if(!idx.has(x.t)){const b=x.t.buf;idx.set(x.t,bufs.length);bufs.push({L:b.getChannelData(0).slice(),R:(b.numberOfChannels>1?b.getChannelData(1):b.getChannelData(0)).slice()})}
    return {buf:idx.get(x.t),segs:x.segs,len:x.len}});
  try{worker=new Worker("worker.js")}
  catch(err){worker=null;$("status").textContent="could not start the encoder. reload the page and try again.";return}
  const kbpsUsed=limKbps(),playing=$("out").querySelector("audio,video");if(playing)playing.pause();
  $("build").disabled=true;$("cancel").disabled=false;$("out").innerHTML="";$("bar").style.width="0";$("bar").parentNode.classList.add("busy");
  $("bar").parentNode.classList.remove("done");$("status").classList.remove("ok");$("build").textContent="Bouncing…";$("reels").hidden=false;document.body.classList.add("is-busy");
  const start=Date.now();
  worker.onmessage=e=>{
    if(e.data.p!==undefined){const f=e.data.p,el=(Date.now()-start)/1000,eta=f>.01?el/f-el:0;$("bar").style.width=(f*100).toFixed(1)+"%";document.title=Math.floor(f*100)+"% · "+TITLE;$("status").textContent=`encoding ${(f*100).toFixed(1)}%`+(f>.01?` · about ${fmtShort(eta)} left`:"")}
    if(e.data.done){const blob=e.data.done,url=URL.createObjectURL(blob);
      showResult(url,blob.size,format,p.length===1?p[0].t.name:"lofi mix",limHours(),kbpsUsed,meta);
      $("status").textContent="done in "+fmtShort((Date.now()-start)/1000);finishWorker();$("bar").parentNode.classList.add("done");$("status").classList.add("ok");if(!document.hasFocus())document.title="mix ready · "+TITLE}
  };
  const prevMsg=worker.onmessage;worker.onmessage=e=>{if(e.data.error){$("status").textContent=e.data.error;$("bar").style.width="0";finishWorker();return}prevMsg(e)};
  worker.onerror=e=>{$("status").textContent="something went wrong while encoding: "+e.message;finishWorker()};
  worker.postMessage({format,cover,bufs,parts,kbps:limKbps(),fin:+$("fin").value,fout:+$("fout").value,wind:meta.wind,motion:$("covMove").value,txf:o.txf,amb:o.amb,ambLvl:o.ambLvl},bufs.flatMap(b=>[b.L.buffer,b.R.buffer]).concat(cover?[cover]:[]));
};
// the finished mix: a screen with its name, length and size, a player in the studio's own style, and the download key
const clock=s=>{s=Math.max(0,Math.floor(s||0));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=String(s%60).padStart(2,"0");return h?h+":"+String(m).padStart(2,"0")+":"+x:m+":"+x};
let nudged=false;      // read from storage at start-up, at the end of this file
// ready-made upload text for a finished mix, built from what it was made for, its length and its ambience
const YT={
  sleep:{t:"Sleep Lofi",l:"slow, soft and drum-free, to fall asleep to",tags:["sleep music","lofi sleep","deep sleep","music for sleeping","insomnia relief"]},
  focus:{t:"Deep Focus Lofi",l:"steady beats with no melody to pull at your attention",tags:["focus music","deep focus","concentration music","work music","productivity music"]},
  study:{t:"Study Lofi",l:"easy beats and soft piano to study to",tags:["study music","lofi study","beats to study to","homework music","exam study"]},
  relax:{t:"Relaxing Lofi",l:"dreamy chords and laid back drums to unwind to",tags:["relaxing music","chill beats","chillhop","calm music","stress relief"]},
  morning:{t:"Morning Lofi",l:"bright, sunny beats to start the day",tags:["morning music","morning lofi","good morning","coffee music","wake up music"]},
  meditate:{t:"Meditation Lofi",l:"long held chords and no drums, for meditation and slow breathing",tags:["meditation music","mindfulness","breathing","calm music","yoga music"]},
  reading:{t:"Reading Lofi",l:"quiet piano and light drums to read to",tags:["reading music","music for reading","book ambience","quiet music","library ambience"]},
  rain:{t:"Rainy Night Lofi",l:"moody beats for a rainy night",tags:["rainy night","rain lofi","rain sounds","cozy rain","night lofi"]},
  coding:{t:"Coding Lofi",l:"steady, jazzy beats to code or work to",tags:["coding music","programming music","music for coding","developer music","work music"]},
  "":{t:"Lofi Beats",l:"chill beats to relax, study or work to",tags:["chill beats","chillhop","relaxing music","study music"]}
};
function ytText(m,hours){
  const y=YT[m.use]||YT[""],h=hours>=1?+hours.toFixed(1)+(hours===1?" Hour":" Hours"):Math.round(hours*60)+(Math.round(hours*60)===1?" Minute":" Minutes"),a=m.amb||"";
  const title=h+" of "+y.t+(a?" with "+a.replace(/\b[a-z]/g,c=>c.toUpperCase()):"");
  const desc=h+" of "+y.t.toLowerCase()+": "+y.l+"."+(a?" With "+a+" underneath.":"")+(m.wind?" The last "+Math.round(m.wind/60)+" minutes slowly get quieter and darker.":"")+
    "\n\nNo vocals and nothing sudden. Put it on and leave it running.\n\nMade with Lofi Loop Studio.\n\n#lofi "+y.tags.slice(0,2).map(t=>"#"+t.replace(/ /g,"")).join(" ");
  const tags=["lofi","lofi hip hop","lofi beats",...y.tags,...(a?a.split(", ").map(x=>x+" sounds"):[]),h.toLowerCase().replace(/s$/,"")+" lofi"].join(", ");
  return {title,desc,tags};
}
function ytHtml(m,hours){
  const y=ytText(m,hours);
  return `<div class="result yt"><p class="lbl"><span>For YouTube</span><span>edit, then copy</span></p>`+[["Title",y.title,1],["Description",y.desc,8],["Tags",y.tags,3]].map(([l,v,r],i)=>
    `<div class="ytrow"><div class="ythead"><label for="yt${i}">${l}</label><button type="button" data-yt="${i}">Copy</button></div><textarea id="yt${i}" rows="${r}" spellcheck="false">${esc(v)}</textarea></div>`).join("")+"</div>";
}
function showResult(url,bytes,format,title,hours,kbps,meta){
  const slug=title.toLowerCase().replace(/\.[a-z0-9]{2,4}$/,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,40)||"lofi-mix";
  const name=`${slug}_${hours>=1?+hours.toFixed(2)+"h":Math.round(hours*60)+"min"}.${format}`,mb=bytes/1048576;
  $("out").innerHTML=`<div class="result">
    <p class="lbl"><span>Mix ready</span><span>${format==="mp4"?"MP4 video · 1920 x 1080":"MP3 audio"} · ${kbps} kbps</span></p>
    <h3>${esc(name)}</h3>
    <div class="stats"><div><b id="rLen">--</b>length</div><div><b id="rMb">${mb<10?mb.toFixed(1):mb.toFixed(0)}</b>MB</div></div>
    ${format==="mp4"?`<video id="rMedia" controls preload="metadata" src="${url}"></video>`
      :`<div class="player"><button id="rPlay" aria-label="play the mix">▶︎</button><div class="seek"><i class="fill"></i><i class="knob"></i><input type="range" id="rSeek" min="0" max="1000" value="0" aria-label="position in the mix"></div><i class="eq" aria-hidden="true"><b></b><b></b><b></b><b></b></i><span id="rTime">0:00</span><a class="key" href="${url}" download="${name}">Download</a><audio id="rMedia" preload="metadata" src="${url}"></audio></div>`}
    ${format==="mp4"?`<a class="key" href="${url}" download="${name}">Download</a>`:""}
  </div>${ytHtml(meta||{},hours)}${!pro&&!nudged?`<p class="nudge" id="nudge">Your free mix is ready. Pro makes the same mix 1, 3 or 10 hours long, as a video if you like. <button id="nudgeGo">See pro</button><button class="x" id="nudgeX">not now</button></p>`:""}`;
  $("out").querySelectorAll("[data-yt]").forEach(b=>b.onclick=async()=>{const el=$("yt"+b.dataset.yt);
    try{await navigator.clipboard.writeText(el.value)}catch(_){el.select();document.execCommand("copy")}
    b.textContent="Copied";b.classList.add("did");setTimeout(()=>{b.textContent="Copy";b.classList.remove("did")},1500)});
  if($("nudge")){nudged=true;store.set("nudged",true);$("nudgeGo").onclick=()=>{$("nudge").remove();openBuy(WHY.nudge)};$("nudgeX").onclick=()=>$("nudge").remove()}
  const m=$("rMedia");m.addEventListener("loadedmetadata",()=>{const el=$("rLen"),d=m.duration;if(still){el.textContent=clock(d);return}
    const t0=performance.now(),step=now=>{const k=Math.min(1,(now-t0)/500);el.textContent=clock(d*(1-Math.pow(1-k,3)));if(k<1&&el.isConnected)requestAnimationFrame(step)};requestAnimationFrame(step)});
  countTo($("rMb"),mb,mb<10?1:0,true);
  // the download key confirms the click for a moment
  $("out").querySelectorAll("a.key").forEach(a=>a.addEventListener("click",()=>{a.textContent="Saved";a.classList.add("did");setTimeout(()=>{a.textContent="Download";a.classList.remove("did")},1800)}));
  // the loop preview and the finished mix never play over each other (stop() itself would pause this player too, so the loop is stopped directly)
  m.addEventListener("play",()=>{if(src){try{src.stop()}catch(_){}src=null;$("play").classList.remove("on");document.body.classList.remove("is-playing");ambPreview();draw()}});
  if(format==="mp4")return;
  const pb=$("rPlay"),sk=$("rSeek"),tm=$("rTime");
  pb.onclick=()=>m.paused?m.play():m.pause();
  const sync=()=>{pb.textContent=m.paused?"▶︎":"❚❚";pb.classList.toggle("on",!m.paused);pb.parentNode.classList.toggle("playing",!m.paused);if(!m.paused)requestAnimationFrame(glide)};
  m.addEventListener("play",sync);m.addEventListener("pause",sync);m.addEventListener("ended",sync);
  const show=()=>{if(!sk.matches(":active"))sk.value=m.duration?m.currentTime/m.duration*1000:0;tm.textContent=clock(m.currentTime)+" / "+clock(m.duration);sk.parentNode.style.setProperty("--at",(m.duration?m.currentTime/m.duration*100:0)+"%")};
  const glide=()=>{show();if(!m.paused&&pb.isConnected)requestAnimationFrame(glide)};
  m.addEventListener("timeupdate",show);
  sk.addEventListener("input",()=>{if(m.duration)m.currentTime=sk.value/1000*m.duration;sk.parentNode.style.setProperty("--at",sk.value/10+"%")});
}
function finishWorker(){if(worker)worker.terminate();worker=null;$("cancel").disabled=true;$("bar").parentNode.classList.remove("busy");$("build").textContent="Bounce";$("reels").hidden=true;document.body.classList.remove("is-busy");document.title=TITLE;updatePlan()}
window.addEventListener("focus",()=>{if(!worker)document.title=TITLE});
$("cancel").onclick=()=>{finishWorker();$("status").textContent="cancelled";$("bar").style.width="0"};

/* ---------- demo track so the page isn't empty ---------- */
async function demo(){
  const sr=44100,bpm=78,beat=60/bpm,bars=14,dur=bars*4*beat+1,oc=new OfflineAudioContext(2,Math.ceil(dur*sr),sr);
  const master=oc.createGain();master.connect(oc.destination);
  master.gain.setValueAtTime(0,0);master.gain.linearRampToValueAtTime(1,beat*8);master.gain.setValueAtTime(1,dur-beat*8);master.gain.linearRampToValueAtTime(0,dur-.5);
  const noise=oc.createBuffer(1,sr,sr);const nd=noise.getChannelData(0);for(let i=0;i<sr;i++)nd[i]=Math.random()*2-1;
  const chords=[[220,261.6,329.6],[174.6,220,261.6],[196,246.9,293.7],[164.8,196,246.9]],pent=[440,493.9,587.3,659.3,784];
  for(let b=0;b<bars;b++){const T0=b*4*beat;
    chords[b%4].forEach(fq=>{const o=oc.createOscillator(),g=oc.createGain();o.type="triangle";o.frequency.value=fq;g.gain.setValueAtTime(0,T0);g.gain.linearRampToValueAtTime(.05,T0+.1);g.gain.linearRampToValueAtTime(0,T0+4*beat);o.connect(g).connect(master);o.start(T0);o.stop(T0+4*beat)});
    for(let k=0;k<4;k++){const t=T0+k*beat;
      if(k%2===0){const o=oc.createOscillator(),g=oc.createGain();o.frequency.setValueAtTime(110,t);o.frequency.exponentialRampToValueAtTime(40,t+.15);g.gain.setValueAtTime(.6,t);g.gain.exponentialRampToValueAtTime(.001,t+.3);o.connect(g).connect(master);o.start(t);o.stop(t+.3)}
      else{const s=oc.createBufferSource(),g=oc.createGain(),f=oc.createBiquadFilter();f.type="bandpass";f.frequency.value=1800;s.buffer=noise;g.gain.setValueAtTime(.35,t);g.gain.exponentialRampToValueAtTime(.001,t+.18);s.connect(f).connect(g).connect(master);s.start(t);s.stop(t+.2)}
      for(const h of [0,.55]){const s=oc.createBufferSource(),g=oc.createGain(),f=oc.createBiquadFilter();f.type="highpass";f.frequency.value=7000;s.buffer=noise;g.gain.setValueAtTime(.08,t+h*beat);g.gain.exponentialRampToValueAtTime(.001,t+h*beat+.05);s.connect(f).connect(g).connect(master);s.start(t+h*beat);s.stop(t+h*beat+.06)}
      const o=oc.createOscillator(),g=oc.createGain();o.type="sine";o.frequency.value=pent[(b*3+k*2)%5];g.gain.setValueAtTime(.09,t+beat/2);g.gain.exponentialRampToValueAtTime(.001,t+beat/2+.6);o.connect(g).connect(master);o.start(t+beat/2);o.stop(t+beat/2+.7)}}
  const buf=await oc.startRendering(),t={name:"demo beat (made in your browser)",demo:true,bars:8,buf,cands:[],sel:0};
  if(tracks.length)return;      // something was added or made while the demo was rendering
  t.info=analyze(buf);findLoops(t);tracks=[t];select(0);
  $("fname").textContent="demo beat loaded. drop your own mp3 / wav files here (several at once is fine)";
}
/* ---------- pro license: stripe checkout takes the payment, your license server (lofi-loop-license-server) issues and checks the key ---------- */
const BUY_URL="https://buy.stripe.com/REPLACE_ME";      // stripe payment link for the pro product
const PRO_PRICE="";      // the one-time price as you want it shown, e.g. "$9". empty = the button just says Get pro
const buyReady=!/REPLACE_ME/.test(BUY_URL);      // false until BUY_URL above is a real payment link
// website only: Google sign-in so pro follows the account to any browser. paste the OAuth client ID (…apps.googleusercontent.com); empty = sign-in not set up
const GOOGLE_CLIENT_ID="638904936916-p57bpaoae7h75sn7ui9m3mtnutoidtru.apps.googleusercontent.com";
// where the license server runs, no trailing slash. keep host_permissions in manifest.json in step.
// when the website is opened on this computer (localhost) it talks to a license server running here too, so sign-in can be tried before going live
const LICENSE_API=/^(localhost|127\.0\.0\.1)$/.test(location.hostname)?"http://localhost:8787":"https://lofi-loop-license.bhandariatt.workers.dev";
const api=(path,body)=>fetch(LICENSE_API+"/api/"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
const FREE={hours:.5,tracks:1,kbps:128};
// TEMPORARY, REMOVE BEFORE RELEASE: this key unlocks pro without asking the license server. set to "" to switch it off.
const DEV_KEY="";
let pro=false,me=null,acctPro=false;      // me = the signed-in account (website), acctPro = pro comes from that account
const limHours=()=>pro?+$("hours").value:Math.min(+$("hours").value,FREE.hours);
const limKbps=()=>pro?+$("kbps").value:FREE.kbps;
const vidKbps=()=>fmtOut()!=="mp4"?0:{still:30,zoom:400,rain:900,"zoom+rain":900}[$("covMove").value]||30;      // rough video bitrate on top of the audio
const windSec=tot=>Math.min(+$("wind").value*60,tot/2);      // wind down, in seconds, for a mix tot seconds long
function freeNote(){
  const cut=[];if(+$("hours").value>FREE.hours)cut.push("length capped at 30 min");
  if(tracks.filter(t=>t.info).length>FREE.tracks)cut.push("only track 1 used");
  if(+$("kbps").value!==FREE.kbps)cut.push("128 kbps");
  if($("fmt").value==="mp4")cut.push("mp3 only");
  return cut.length?" · free version: "+cut.join(", ")+". unlock pro for the full mix.":"";
}
// saved settings: the extension's own storage when running as an extension, the browser's local storage when running as a web page
const extStore=typeof chrome!=="undefined"&&chrome.storage&&chrome.storage.local;
const store=extStore?{get:k=>new Promise(r=>{try{chrome.storage.local.get(k,v=>r(v[k]))}catch(_){r(null)}}),
                      set:(k,v)=>{try{chrome.storage.local.set({[k]:v})}catch(_){}}}
                    :{get:async k=>{try{return JSON.parse(localStorage.getItem("lls_"+k))}catch(_){return null}},
                      set:(k,v)=>{try{localStorage.setItem("lls_"+k,JSON.stringify(v))}catch(_){}}};
// free: pro controls are switched off and locked, so the page never shows a setting the bounce won't use
const PRO_CTLS=["hours","kbps","rot","amb","ambLvl","fmt"];
function resetCtl(id){const el=$(id);if(el.type==="checkbox")el.checked=el.defaultChecked;else if(el.options)[...el.options].forEach(o=>o.selected=o.defaultSelected);else el.value=el.defaultValue}
function lockCtls(on){
  ["rot","amb","ambLvl"].forEach(id=>{$(id).disabled=!on;$(id).title=on?"":"pro feature"});
  [...$("kbps").options].forEach(o=>o.disabled=!on&&+o.value!==FREE.kbps);
  $("fmt").querySelector('[value="mp4"]').disabled=!on;
  if(on){$("hours").removeAttribute("max");ambShow();return}
  $("hours").max=FREE.hours;if(+$("hours").value>FREE.hours)$("hours").value=FREE.hours;
  $("kbps").value=FREE.kbps;$("rot").checked=false;$("amb").value="off";$("fmt").value="mp3";ambShow();
}
// fresh = the key was activated just now (not restored on start): show the thank-you screen and flash the unlocked controls
function setPro(on,key,fresh){
  if(on&&!pro)PRO_CTLS.forEach(resetCtl);
  pro=on;$("proState").textContent=on?"pro":"free";$("proState").className=on?(fresh?"badge on pop":"badge on"):"badge";
  $("thanks").hidden=!(on&&fresh);$("thanksSave").hidden=extStore||acctPro||!!me;$("keepKey").hidden=acctPro;$("keepAcct").hidden=!acctPro;$("thanksAcct").textContent=me?me.email:"";document.body.classList.toggle("is-pro",on);ambPreview();
  // header: a purchase key while free, the pro badge once unlocked. the purchase window shows the thank-you right after activation, then closes
  $("proState").hidden=!on;$("buyOpen").hidden=on;
  const box=$("buyBox");if(on&&fresh&&!box.open)box.showModal();else if(on&&!fresh&&box.open)box.close();
  PRO_CTLS.forEach(id=>{const c=$(id).closest(".ctl");c.classList.remove("unlocked");if(on&&fresh){void c.offsetWidth;c.classList.add("unlocked")}});
  $("proAcct").hidden=!(on&&acctPro);
  $("license").hidden=on;lockCtls(on);$("fmt").querySelector('[value="mp4"]').textContent=on?"MP4 video (cover image)":"MP4 video (pro)";$("coverRow").hidden=fmtOut()!=="mp4";$("proDone").hidden=!on||acctPro;if(on&&key){$("proKey").textContent=key.slice(0,8)+"…";$("thanksKey").textContent=key}
  updatePlan();
  if(!extStore&&me)LLAccount.fillProfile($("who"),me,on);      // the profile menu shows the current plan
}
// one name per browser, so the license server can tell browsers apart
async function instName(){let inst=await store.get("instance");if(!inst){inst=crypto.randomUUID();store.set("instance",inst)}return "lofi-loop-studio-"+inst}
// website: stripe sends the buyer back here with ?session_id=... and pro unlocks by itself, no key to type.
// the server checks the payment with stripe, issues the key and activates this browser in one go.
async function claim(){
  const id=new URLSearchParams(location.search).get("session_id");if(!id||pro)return;
  openBuy();$("keyMsg").classList.add("wait");$("keyMsg").textContent="confirming your payment…";
  try{
    const t=await session(),r=await api("claim",{session_id:id,instance_name:await instName(),token:t||undefined}),d=await r.json();
    if(d.activated&&d.account&&d.key){history.replaceState(null,"",location.pathname);$("keyMsg").textContent="";acctPro=true;setPro(true,d.key,true);renderAccount()}
    else if(d.activated&&d.key&&d.instance_id){
      store.set("license",{key:d.key,id:d.instance_id});history.replaceState(null,"",location.pathname);
      $("keyMsg").textContent="";setPro(true,d.key,true);
    }else $("keyMsg").textContent=d.error||"couldn't confirm the payment. reload this page to try again.";
  }catch(e){$("keyMsg").textContent="couldn't reach the license server. reload this page to try again."}
  $("keyMsg").classList.remove("wait");
}
async function activate(key){
  if(DEV_KEY&&key===DEV_KEY){store.set("license",{key,id:null});setPro(true,key,true);$("keyMsg").textContent="";return}
  $("keyMsg").textContent="checking…";
  try{
    const t=await session();
    if(t){const r=await api("link",{token:t,key}),d=await r.json();
      if(d.linked){acctPro=true;setPro(true,d.key,true);renderAccount();$("keyMsg").textContent="";$("keyIn").value=""}else $("keyMsg").textContent=d.error||"that key didn't work. check for typos, or contact support.";return}
    const r=await api("activate",{key,instance_name:await instName()});
    const d=await r.json();
    if(d.activated&&d.instance_id){
      store.set("license",{key,id:d.instance_id});setPro(true,key,true);$("keyMsg").textContent="";$("keyIn").value="";
    }else $("keyMsg").textContent=d.error||"that key didn't work. check for typos, or contact support.";
  }catch(e){$("keyMsg").textContent="couldn't reach the license server. check your internet and try again."}
}
$("activate").onclick=async()=>{const k=$("keyIn").value.trim();if(!k){$("keyIn").focus();return}
  $("activate").disabled=true;$("keyMsg").classList.add("wait");await activate(k);$("activate").disabled=false;$("keyMsg").classList.remove("wait")};
$("keyIn").addEventListener("keydown",e=>{if(e.key==="Enter"&&!$("activate").disabled)$("activate").click()});
// the small "pro" tags lead to the unlock box while on the free version
document.querySelectorAll("em.pro").forEach(el=>el.onclick=e=>{
  if(pro)return;e.preventDefault();openBuy();const l=$("license");l.classList.remove("flash");void l.offsetWidth;l.classList.add("flash")});
$("buy").href=BUY_URL;
// until the payment link is set, the buy key says so instead of opening a dead checkout page
$("buy").addEventListener("click",e=>{if(buyReady)return;e.preventDefault();$("keyMsg").textContent="checkout isn't set up yet: BUY_URL in app.js still needs the Stripe payment link."});
if(PRO_PRICE)$("buy").textContent="Get pro for "+PRO_PRICE;
// when to ask for what (no account is ever required, to use the studio or to buy):
//   Get pro window  - opened from the header, or at the moment a free limit or a pro feature is reached, with the reason on top
//   nudge           - once, under the first finished free mix; never a popup
//   sign in         - quiet link in the header; offered (not required) in the Get pro window; offered after paying without one
// in the Get pro window on the website: signed in -> "pro will be saved to your account"; signed out -> optional "sign in first" link
function renderBuy(){
  const signed=!!me;
  $("buy").href=signed?BUY_URL+(BUY_URL.includes("?")?"&":"?")+"prefilled_email="+encodeURIComponent(me.email):BUY_URL;
  if(extStore)return;
  $("buyAcct").innerHTML=signed?"Pro will be saved to your account, <b>"+esc(me.email)+"</b>.":
    'No account needed. <button id="buyAcctSign">Sign in first</button> to keep pro on an account, so it works on any browser.';
  const b=$("buyAcctSign");if(b)b.onclick=()=>{$("buyBox").close();openSignIn("buy")};
}
// why = one line saying which free limit was just hit (left out when the window is opened from the header)
const openBuy=why=>{if(pro)return;const b=$("buyBox"),w=typeof why==="string"?why:"";$("buyWhy").textContent=w;$("buyWhy").hidden=!w;renderBuy();
  if(!b.open)b.showModal();(!$("keyRow").hidden?$("keyIn"):$("buy")).focus()};
// free version: reaching for something past the free limits opens the purchase window with the reason
const WHY={hours:"Free mixes run up to 30 minutes. Pro makes them any length: 1, 3, 10 hours or more.",
  tracks:"The free version holds one track on the tape. Get pro to keep and mix as many as you like, or remove the track to use a different one.",
  kbps:"Free mixes are 128 kbps. Pro goes up to 256 kbps.",
  fmt:"MP4 video with your cover image is part of pro.",
  rot:"Loop rotation is part of pro. It switches between the best loop points so the repeat is harder to hear.",
  nudge:"Make it longer: pro mixes run 1, 3 or 10 hours, with as many tracks as you like.",
  amb:"Ambience is part of pro: rain, storm, fireplace, ocean waves and nine more scenes under your mix."};
$("hours").addEventListener("change",()=>{if(!pro&&+$("hours").value>FREE.hours){$("hours").value=FREE.hours;updatePlan();openBuy(WHY.hours)}});
["kbps","fmt"].forEach(id=>$(id).addEventListener("mousedown",e=>{if(!pro){e.preventDefault();openBuy(WHY[id])}}));
[["rot","rot"],["amb","amb"],["ambLvl","amb"]].forEach(([id,k])=>$(id).closest(".ctl").addEventListener("click",e=>{if(!pro&&!e.target.closest("em.pro"))openBuy(WHY[k])}));
// the extension always shows the key field (stripe can't send a buyer back into an extension page).
// on the website it stays tucked behind "I already have a key", for moving to another browser or after clearing browsing data
const showKeyRow=()=>{$("keyRow").hidden=false;$("haveKey").hidden=true};
document.body.classList.toggle("is-ext",!!extStore);if(extStore)showKeyRow();
$("haveKey").onclick=()=>{showKeyRow();$("keyIn").focus()};
// website: paying happens in another tab; when that tab unlocks pro, this one follows without a reload
if(!extStore)window.addEventListener("storage",e=>{if(e.key==="lls_license"||e.key==="lls_session")restore()});
// closing by the x or by a click on the dimmed page fades the window out first
const closeBuy=()=>{const b=$("buyBox");if(!b.open||b.classList.contains("closing"))return;if(still){b.close();return}
  b.classList.add("closing");setTimeout(()=>{b.classList.remove("closing");if(b.open)b.close()},170)};
$("buyOpen").onclick=openBuy;$("buyClose").onclick=closeBuy;
$("buyBox").addEventListener("click",e=>{if(e.target===$("buyBox"))closeBuy()});      // a click on the dimmed page closes it
$("buyBox").addEventListener("close",()=>{$("thanks").hidden=true});
$("thanksSave").onclick=()=>{$("thanks").hidden=true;$("buyBox").close();openSignIn()};      // signing in moves the key onto the account
$("notNow").onclick=()=>closeBuy();
$("thanksOk").onclick=()=>{$("thanks").hidden=true;$("buyBox").close();$("hours").focus()};
// removing the key also releases its activation on the license server, so the key can be used on another browser.
// if the server can't be reached the key is kept, otherwise the activation would be lost for good.
$("deact").onclick=async()=>{
  const l=await store.get("license");
  if(l&&l.key&&l.id){
    $("deact").disabled=true;$("deactMsg").textContent="releasing…";
    try{
      const r=await api("deactivate",{key:l.key,instance_id:l.id});
      await r.json();
    }catch(e){$("deact").disabled=false;$("deactMsg").textContent="couldn't reach the license server, so the key was kept. check your internet and try again.";return}
    $("deact").disabled=false;
  }
  $("deactMsg").textContent="";store.set("license",null);setPro(false);
};

// a stored key is re-checked with the license server on every start; pro stays off until it answers.
// only when the server can't be reached (offline) is the stored key trusted as is.
/* ---------- sign in with google (website only) ---------- */
async function session(){return extStore?null:await store.get("session")}
function renderAccount(){
  if(extStore)return;renderBuy();LLAccount.wireProfile($("who"),{onGetPro:()=>openBuy()});if(me)LLAccount.fillProfile($("who"),me,pro);
  $("signIn").hidden=!!me;$("who").hidden=!me;if(me){$("whoName").textContent=me.email;$("whoName").title=me.name||me.email}
  $("proAcctMail").textContent=me?me.email:"your account";
}
// the sign-in window (google, or email and password) lives in account.js; this is what the studio does around it
async function signedIn(credential){return LLAccount.google(credential)}      // google's button calls this
LLAccount.onLogin=async d=>{
  me=d.user;
  // a key bought on this browser before signing in moves onto the account
  const l=await store.get("license");if(!d.pro&&l&&l.key&&l.key!==DEV_KEY)try{await (await api("link",{token:d.token,key:l.key})).json()}catch(_){}
  await restore();
  if(signNext==="buy"&&!pro)openBuy();signNext=null;
};
async function signOut(){await LLAccount.signOut();me=null;await restore()}
let signNext=null;      // "buy" when sign-in was started from the purchase window
function openSignIn(next){if(extStore)return;signNext=next==="buy"?"buy":null;LLAccount.open()}
$("signIn").onclick=()=>openSignIn();
$("keepOnAcct").onclick=()=>openSignIn();$("signOut").onclick=signOut;

async function restore(){
  setPro(false);acctPro=false;
  const t=await session();
  if(t){
    try{const r=await api("me",{token:t}),d=await r.json();
      if(r.status===401){store.set("session",null);store.set("me",null);me=null}
      else if(r.ok){me=d.user;store.set("me",d.user);if(d.pro){acctPro=true;setPro(true,d.key);renderAccount();return}}
    }catch(e){me=await store.get("me")}      // offline: still show who is signed in
  }else me=null;
  renderAccount();
  const l=await store.get("license");if(!l||!l.key)return;
  if(DEV_KEY&&l.key===DEV_KEY){setPro(true,l.key);return}
  try{
    const r=await api("validate",{key:l.key,instance_id:l.id||null});
    const d=await r.json();
    if(r.ok&&d.valid===false){   // only a clear "no" from the server removes the key; a server hiccup does not
      store.set("license",null);$("keyMsg").textContent="your saved key is no longer valid. paste a key to unlock pro again.";return}
  }catch(e){}
  setPro(true,l.key);
}
restore().then(()=>{if(location.hash==="#license")openBuy();if(location.hash==="#signin"&&!me)openSignIn();if(!extStore)LLAccount.fromLink();claim()});      // "get pro" links land here with the purchase window open

store.get("nudged").then(v=>{nudged=!!v});
drawCover();renderTracks();draw();demo();
