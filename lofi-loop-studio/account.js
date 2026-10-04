// Sign-in window shared by the website's front page and studio: Google, or email and password (sign in, create account,
// forgot password, set a new password from an emailed link). Needs LICENSE_API and GOOGLE_CLIENT_ID to be defined first.
// The page tells it what to do after a sign-in with LLAccount.onLogin = async data => { ... }.
window.LLAccount = (() => {
  const css = `
dialog.acct{border:1px solid #a9a79e;border-radius:8px;padding:0;background:var(--key,#ecebe6);color:var(--print,#26251f);width:min(420px,calc(100% - 28px));box-shadow:0 24px 60px rgba(0,0,0,.35);overflow:hidden}
dialog.acct::backdrop{background:rgba(21,22,18,.55);animation:acctFade .25s ease both}
dialog.acct[open]{animation:acctIn .32s cubic-bezier(.2,.8,.2,1) both}
dialog.acct.out{animation:acctOut .17s ease both}
@keyframes acctIn{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}
@keyframes acctOut{to{opacity:0;transform:translateY(8px) scale(.98)}}
@keyframes acctFade{from{opacity:0}}
.acct-in{padding:26px 24px 22px;display:flex;flex-direction:column;gap:14px}
.acct-x{position:absolute;top:10px;right:10px;width:32px;height:32px;border:0;border-radius:50%;background:transparent;color:var(--print-2,#5f5d54);font-size:15px;cursor:pointer;transition:background-color .15s,transform .2s}
.acct-x:hover{background:rgba(0,0,0,.06);transform:rotate(90deg)}
.acct h3{margin:0;font:700 26px/1.1 var(--f-label,system-ui);font-stretch:75%}
.acct-lede{margin:-4px 0 0;font-size:14px;line-height:1.5;color:var(--print-2,#5f5d54)}
.acct-tabs{position:relative;display:grid;grid-template-columns:1fr 1fr;background:rgba(0,0,0,.06);border-radius:6px;padding:3px}
.acct-tabs button{position:relative;z-index:1;border:0;background:none;padding:9px 0;font:600 13px var(--f-label,system-ui);color:var(--print-2,#5f5d54);cursor:pointer;transition:color .2s;border-radius:4px}
.acct-tabs button[aria-selected=true]{color:var(--print,#26251f)}
.acct-tabs i{position:absolute;top:3px;bottom:3px;left:3px;width:calc(50% - 3px);background:#fff;border-radius:4px;box-shadow:0 1px 3px rgba(0,0,0,.15);transition:transform .28s cubic-bezier(.2,.8,.2,1)}
.acct-tabs[data-tab=up] i{transform:translateX(100%)}
.acct-g{min-height:44px;display:flex;justify-content:center}
.acct-or{display:flex;align-items:center;gap:10px;font:12px var(--f-mono,monospace);color:var(--print-2,#5f5d54)}
.acct-or::before,.acct-or::after{content:"";flex:1;height:1px;background:var(--rule,#b5b3aa)}
.acct form{display:flex;flex-direction:column;gap:12px;margin:0}
.acct-f{display:flex;flex-direction:column;gap:5px;font:600 12px var(--f-label,system-ui);color:var(--print,#26251f)}
.acct-f[hidden]{display:none}
.acct-f input{font:15px var(--f-label,system-ui);padding:11px 12px;border:1px solid #a9a79e;border-radius:5px;background:#fff;color:var(--print,#26251f);width:100%;box-sizing:border-box;transition:border-color .15s,box-shadow .2s}
.acct-f input:focus{outline:none;border-color:var(--print,#26251f);box-shadow:0 0 0 3px rgba(38,37,31,.15)}
.acct-f input[aria-invalid=true]{border-color:#d1462f;box-shadow:0 0 0 3px rgba(209,70,47,.15)}
.acct-pw{position:relative;display:block}
.acct-pw input{padding-right:62px}
.acct-eye{position:absolute;right:6px;top:50%;transform:translateY(-50%);border:0;background:none;font:600 11px var(--f-label,system-ui);letter-spacing:.06em;text-transform:uppercase;color:var(--print-2,#5f5d54);padding:6px 8px;cursor:pointer;border-radius:4px}
.acct-eye:hover{background:rgba(0,0,0,.06)}
.acct-meter{height:4px;border-radius:2px;background:var(--rule,#b5b3aa);overflow:hidden}
.acct-meter i{display:block;height:100%;width:0;background:#d1462f;transition:width .3s ease,background-color .3s}
.acct-hint{margin:-4px 0 0;font:12px var(--f-mono,monospace);color:var(--print-2,#5f5d54)}
.acct-go{font:600 13px var(--f-label,system-ui);letter-spacing:.08em;text-transform:uppercase;padding:13px;border:1px solid #000;border-radius:5px;background:var(--key-dark,#2e2d29);color:#f2f1ec;cursor:pointer;box-shadow:0 2px 0 #000;position:relative;overflow:hidden;transition:filter .15s,transform .1s}
.acct-go:hover{filter:brightness(1.12)}
.acct-go:active{transform:translateY(2px);box-shadow:none}
.acct-go[disabled]{cursor:default;background-image:repeating-linear-gradient(-45deg,rgba(255,255,255,.16) 0 7px,transparent 7px 14px);background-size:28px 100%;animation:acctBusy .7s linear infinite}
@keyframes acctBusy{to{background-position:28px 0}}
.acct-links{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
.acct-link{border:0;background:none;padding:0;font:13px var(--f-label,system-ui);color:var(--print,#26251f);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.acct-msg{margin:0;min-height:1.2em;font:13px/1.4 var(--f-mono,monospace);color:#d1462f}
.acct-msg.ok{color:#2f6b3a}
.acct-msg.shake{animation:acctShake .35s ease}
@keyframes acctShake{20%,60%{transform:translateX(-5px)}40%,80%{transform:translateX(5px)}}
.acct-small{margin:0;font-size:12px;color:var(--print-2,#5f5d54);text-align:center}
.acct [data-view]{animation:acctView .28s ease both}
@keyframes acctView{from{opacity:0;transform:translateY(6px)}}
/* profile: just the avatar in the header (an ink ring, a pro tag when it applies); it opens a panel in the same style as the studio's panels */
.pf{position:relative;display:inline-flex;align-items:center;font-family:var(--f-label,system-ui)}
.pf button.pf-btn{position:relative;display:block;padding:0;border:0;border-radius:50%;background:none;cursor:pointer;box-shadow:0 0 0 1.5px var(--print,#26251f);transition:box-shadow .15s}
.pf button.pf-btn:hover,.pf button.pf-btn[aria-expanded=true]{box-shadow:0 0 0 1.5px var(--print,#26251f),0 0 0 4px rgba(38,37,31,.14)}
.pf .pf-btn:focus-visible{outline:2px solid var(--print,#26251f);outline-offset:3px}
.pf .pf-av{width:34px;height:34px;flex:none;border-radius:50%;display:grid;place-items:center;overflow:hidden;background:var(--key-dark,#2e2d29);color:#f2f1ec;font:600 14px var(--f-label,system-ui);letter-spacing:0;text-transform:uppercase}
.pf .pf-av img{width:100%;height:100%;object-fit:cover;display:block}
.pf .pf-tag{position:absolute;right:-8px;bottom:-5px;font:700 8px var(--f-label,system-ui);letter-spacing:.1em;text-transform:uppercase;background:var(--print,#26251f);color:var(--key,#ecebe6);padding:2px 4px;border-radius:2px;line-height:1.2}
.pf .pf-menu{position:absolute;right:-4px;top:calc(100% + 12px);z-index:50;width:250px;background:var(--key,#ecebe6);border:1px solid #a9a79e;border-radius:3px;box-shadow:0 2px 0 #a9a79e,0 12px 28px rgba(0,0,0,.16);display:flex;flex-direction:column;transform-origin:top right;animation:pfIn .16s ease-out both;color:var(--print,#26251f);text-align:left}
.pf .pf-menu::before{content:"";position:absolute;top:-6px;right:15px;width:10px;height:10px;background:var(--key,#ecebe6);border-left:1px solid #a9a79e;border-top:1px solid #a9a79e;transform:rotate(45deg)}
@keyframes pfIn{from{opacity:0;transform:translateY(-6px)}}
.pf .pf-head{display:flex;gap:12px;align-items:center;padding:14px 14px 12px}
.pf .pf-head .pf-av{width:38px;height:38px;font-size:15px}
.pf .pf-id{display:flex;flex-direction:column;min-width:0;gap:1px}
.pf .pf-id b{font:600 15px var(--f-label,system-ui);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pf .pf-id span{font:12px var(--f-mono,monospace);color:var(--print-2,#5f5d54);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pf .pf-plan{display:flex;justify-content:space-between;align-items:center;margin:0 14px;padding:9px 0;border-top:1px solid var(--rule,#b5b3aa);border-bottom:1px solid var(--rule,#b5b3aa);font:600 11px var(--f-label,system-ui);letter-spacing:.12em;text-transform:uppercase;color:var(--print-2,#5f5d54)}
.pf .pf-plan span{font:inherit;color:inherit}
.pf .pf-plan b{font:inherit;color:var(--print,#26251f)}
.pf .pf-list{display:flex;flex-direction:column;padding:8px}
.pf .pf-item{display:block;width:100%;box-sizing:border-box;text-align:left;padding:9px 8px;border:0;border-radius:3px;background:transparent;font:500 14px var(--f-label,system-ui);color:var(--print,#26251f);text-decoration:none;cursor:pointer;transition:background-color .12s}
.pf .pf-item:hover,.pf .pf-item:focus-visible{background:rgba(38,37,31,.07);outline:none}
.pf .pf-getpro{margin:2px 0 6px;text-align:center;font:600 12px var(--f-label,system-ui);letter-spacing:.08em;text-transform:uppercase;background:var(--key-dark,#2e2d29);color:#f2f1ec;border:1px solid #000;box-shadow:0 2px 0 #000;padding:10px}
.pf .pf-getpro:hover,.pf .pf-getpro:focus-visible{background:var(--key-dark,#2e2d29);filter:brightness(1.15)}
.pf .pf-out{color:var(--print-2,#5f5d54)}
.pf .pf-out:hover{color:var(--print,#26251f)}
.pf button:not(.pf-getpro),.pf a{box-shadow:none;text-transform:none;letter-spacing:normal;top:0;filter:none}
.pf button:hover,.pf button:active,.pf a:hover{transform:none;top:0}
/* the studio styles every button as a key cap; the window's own buttons opt out of that */
dialog.acct button:not(.acct-go){box-shadow:none;text-transform:none;letter-spacing:normal;filter:none}
dialog.acct button:not(.acct-go):not(.acct-x):not(.acct-eye){position:relative}
dialog.acct button:hover,dialog.acct button:active{transform:none}
dialog.acct button:not(.acct-x):not(.acct-eye):active{top:0}
dialog.acct .acct-x,dialog.acct .acct-x:active{top:10px}
dialog.acct .acct-x:hover{transform:rotate(90deg)}
dialog.acct .acct-eye,dialog.acct .acct-eye:active{top:50%;transform:translateY(-50%);border:0}
dialog.acct .acct-tabs button{border:0}
dialog.acct .acct-link{border:0;font:13px var(--f-label,system-ui)}
dialog.acct .acct-go{text-transform:uppercase;letter-spacing:.08em;border:1px solid #000;box-shadow:0 2px 0 #000;top:0}
dialog.acct .acct-go:active{transform:translateY(2px);box-shadow:none;top:0}
@media (prefers-reduced-motion:reduce){dialog.acct,dialog.acct *,dialog.acct::backdrop{animation:none!important;transition:none!important}}`;
  const html = `
<dialog class="acct" id="signBox" aria-label="Sign in">
  <button class="acct-x" type="button" aria-label="close">✕</button>
  <div class="acct-in">
    <h3 id="acctTitle">Welcome back</h3>
    <p class="acct-lede" id="acctLede">Sign in so pro is saved to your account and works on any browser. Optional: the studio works without one.</p>
    <div class="acct-tabs" role="tablist" data-tab="in"><i></i>
      <button type="button" role="tab" data-to="in" aria-selected="true">Sign in</button>
      <button type="button" role="tab" data-to="up" aria-selected="false">Create account</button>
    </div>
    <div data-view="main">
      <div class="acct-g" id="gsiBtn"></div>
      <div class="acct-or" style="margin-top:14px">or with email</div>
    </div>
    <form novalidate>
      <label class="acct-f" data-only="up" hidden>Name <input name="name" autocomplete="name" maxlength="80" placeholder="optional"></label>
      <label class="acct-f" data-only="in up forgot">Email <input name="email" type="email" autocomplete="email" required placeholder="you@example.com"></label>
      <label class="acct-f" data-only="in up reset">Password
        <span class="acct-pw"><input name="password" type="password" autocomplete="current-password" required minlength="8"><button type="button" class="acct-eye">show</button></span>
      </label>
      <div class="acct-meter" data-only="up reset" hidden><i></i></div>
      <p class="acct-hint" data-only="up reset" hidden>at least 8 characters</p>
      <button class="acct-go" type="submit">Sign in</button>
      <div class="acct-links"><button type="button" class="acct-link" data-only="in" data-to="forgot">Forgot password?</button><button type="button" class="acct-link" data-only="forgot reset" data-to="in" hidden>Back to sign in</button></div>
    </form>
    <p class="acct-msg" id="signMsg" role="alert"></p>
  </div>
</dialog>`;
  const VIEWS = {
    in: { title: "Welcome back", lede: "Sign in so pro is saved to your account and works on any browser. Optional: the studio works without one.", go: "Sign in", tabs: true, google: true },
    up: { title: "Create your account", lede: "Free. It keeps pro on your account, so it works on any browser you sign in to.", go: "Create account", tabs: true, google: true },
    forgot: { title: "Reset your password", lede: "Enter your email and we'll send a link to choose a new password.", go: "Send reset link", tabs: false, google: false },
    reset: { title: "Choose a new password", lede: "Pick a new password for your account. This also signs you in.", go: "Set password", tabs: false, google: false },
  };
  let box, view = "in", resetToken = "", gsiLoaded = false;
  const api = (p, b) => fetch(LICENSE_API + "/api/" + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  const store = { get: k => { try { return JSON.parse(localStorage.getItem("lls_" + k)); } catch (_) { return null; } }, set: (k, v) => { try { localStorage.setItem("lls_" + k, JSON.stringify(v)); } catch (_) { } } };
  const q = s => box.querySelector(s);
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches;

  function build() {
    if (box) return;
    if (!document.getElementById("acctStyle")) { const st = document.createElement("style"); st.id = "acctStyle"; st.textContent = css; document.head.appendChild(st); }
    document.body.insertAdjacentHTML("beforeend", html); box = document.getElementById("signBox");
    q(".acct-x").onclick = () => close();
    box.addEventListener("click", e => { if (e.target === box) close(); });
    box.querySelectorAll("[data-to]").forEach(b => b.onclick = () => show(b.dataset.to));
    q(".acct-eye").onclick = () => { const i = q("[name=password]"), on = i.type === "password"; i.type = on ? "text" : "password"; q(".acct-eye").textContent = on ? "hide" : "show"; i.focus(); };
    q("[name=password]").addEventListener("input", meter);
    box.querySelectorAll("input").forEach(i => i.addEventListener("input", () => i.removeAttribute("aria-invalid")));
    q("form").addEventListener("submit", e => { e.preventDefault(); submit(); });
  }
  function meter() {                                        // a simple strength bar for new passwords: length plus a mix of kinds of character
    const p = q("[name=password]").value, kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/].filter(r => r.test(p)).length;
    const s = p.length < 8 ? Math.min(p.length / 8, 1) * .3 : Math.min(1, .35 + (p.length - 8) * .04 + kinds * .12);
    const i = q(".acct-meter i"); i.style.width = Math.round(s * 100) + "%"; i.style.background = s < .45 ? "#d1462f" : s < .75 ? "#c9a85a" : "#2f6b3a";
  }
  function msg(t, ok) { const m = q(".acct-msg"); m.textContent = t || ""; m.className = "acct-msg" + (ok ? " ok" : ""); if (t && !ok && !still) { void m.offsetWidth; m.classList.add("shake"); } }
  function show(v) {
    view = v; const V = VIEWS[v];
    q("#acctTitle").textContent = V.title; q("#acctLede").textContent = V.lede; q(".acct-go").textContent = V.go;
    q(".acct-tabs").hidden = !V.tabs; q("[data-view=main]").hidden = !V.google;
    if (V.tabs) { q(".acct-tabs").dataset.tab = v; q(".acct-tabs").querySelectorAll("button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.to === v))); }
    box.querySelectorAll("[data-only]").forEach(el => el.hidden = !el.dataset.only.split(" ").includes(v));
    q("[name=password]").autocomplete = v === "in" ? "current-password" : "new-password";
    if (v === "up" || v === "reset") meter();
    msg("");
    const main = q("[data-view=main]"); if (!still) { main.style.animation = "none"; void main.offsetWidth; main.style.animation = ""; }
  }
  function loadGoogle() {
    if (gsiLoaded) return;
    if (!GOOGLE_CLIENT_ID) { q("#gsiBtn").textContent = ""; return; }
    gsiLoaded = true;
    const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = () => { google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: r => api_google(r.credential) });
      google.accounts.id.renderButton(q("#gsiBtn"), { theme: "outline", size: "large", text: "continue_with", shape: "rectangular", width: Math.min(372, q("#gsiBtn").clientWidth || 372) }); };
    s.onerror = () => { gsiLoaded = false; };
    document.head.appendChild(s);
  }
  function open(opts) {
    build(); opts = opts || {};
    resetToken = opts.token || ""; show(opts.view || "in");
    if (!box.open) box.showModal();
    if (VIEWS[view].google) loadGoogle();
    const first = q(view === "reset" ? "[name=password]" : "[name=email]"); if (first) setTimeout(() => first.focus(), 30);
  }
  function close() {
    if (!box || !box.open || box.classList.contains("out")) return;
    if (still) { box.close(); return; }
    box.classList.add("out"); setTimeout(() => { box.classList.remove("out"); if (box.open) box.close(); }, 170);
  }
  async function finish(d) {                                // signed in: keep the session, close, let the page react
    store.set("session", d.token); store.set("me", d.user);
    msg(""); if (box && box.open) box.close();
    if (LLAccount.onLogin) await LLAccount.onLogin(d);
  }
  async function call(path, body, busyText) {
    const go = box && q(".acct-go"), was = go && go.textContent;
    if (go) { go.disabled = true; go.textContent = busyText; }
    try { const r = await api(path, body); const d = await r.json(); return { ok: r.ok, d }; }
    catch (e) { return { ok: false, d: { error: "couldn't reach the sign-in server. check your internet and try again." } }; }
    finally { if (go) { go.disabled = false; go.textContent = was; } }
  }
  async function api_google(credential) {
    build(); msg("signing in…", true);
    const { ok, d } = await call("login", { credential }, "Signing in…");
    if (!ok || !d.token) { msg(d.error || "sign-in failed. try again."); return false; }
    await finish(d); return true;
  }
  async function submit() {
    const email = q("[name=email]").value.trim(), password = q("[name=password]").value, name = q("[name=name]").value.trim();
    const bad = el => { el.setAttribute("aria-invalid", "true"); el.focus(); };
    if (view !== "reset" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { bad(q("[name=email]")); msg("enter a valid email address."); return; }
    if (view !== "forgot" && password.length < 8) { bad(q("[name=password]")); msg(view === "in" ? "enter your password." : "use a password of at least 8 characters."); return; }
    let res;
    if (view === "in") res = await call("password", { email, password }, "Signing in…");
    else if (view === "up") res = await call("signup", { name, email, password }, "Creating…");
    else if (view === "reset") res = await call("reset", { token: resetToken, password }, "Saving…");
    else { res = await call("forgot", { email }, "Sending…"); if (res.ok) msg("if that email has an account, a reset link is on its way.", true); else msg(res.d.error); return; }
    if (!res.ok || !res.d.token) { msg(res.d.error || "that didn't work. try again."); return; }
    if (view === "reset") history.replaceState(null, "", location.pathname);
    await finish(res.d);
  }
  async function signOut() {
    const t = store.get("session"); store.set("session", null); store.set("me", null);
    if (t) try { await api("logout", { token: t }); } catch (_) { }
  }
  // a password reset link from the email opens the window ready for the new password
  function fromLink() { const t = new URLSearchParams(location.search).get("reset"); if (t) open({ view: "reset", token: t }); }
  // ----- profile menu in the header (markup is in each page; this fills it in and makes it open and close) -----
  function wireProfile(root, o) {
    if (!root || root.dataset.wired) return; root.dataset.wired = "1"; o = o || {};
    if (!document.getElementById("acctStyle")) { const st = document.createElement("style"); st.id = "acctStyle"; st.textContent = css; document.head.appendChild(st); }
    const btn = root.querySelector(".pf-btn"), menu = root.querySelector(".pf-menu");
    const set = on => { menu.hidden = !on; btn.setAttribute("aria-expanded", String(on)); if (on) { const f = menu.querySelector(".pf-item:not([hidden])"); if (f) f.focus(); } };
    btn.onclick = e => { e.stopPropagation(); set(menu.hidden); };
    document.addEventListener("click", e => { if (!menu.hidden && !root.contains(e.target)) set(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden) { set(false); btn.focus(); } });
    const gp = root.querySelector(".pf-getpro"); if (gp) gp.onclick = () => { set(false); if (o.onGetPro) o.onGetPro(); };
    root.querySelectorAll(".pf-item").forEach(i => i.addEventListener("click", () => { if (i !== gp) set(false); }));
  }
  function fillProfile(root, me, pro) {
    if (!root || !me) return;
    const initial = ((me.name || me.email || "?").trim()[0] || "?").toUpperCase();
    root.querySelectorAll(".pf-av").forEach(av => {
      av.textContent = "";
      if (me.picture) { const img = document.createElement("img"); img.src = me.picture; img.alt = ""; img.referrerPolicy = "no-referrer"; img.onerror = () => { av.textContent = initial; }; av.appendChild(img); }
      else av.textContent = initial;
    });
    root.querySelector(".pf-name").textContent = me.name || me.email.split("@")[0];
    root.querySelector(".pf-mail").textContent = me.email;
    root.querySelector(".pf-plan").innerHTML = pro ? "<span>Plan</span><b>Pro</b>" : "<span>Plan</span><b>Free</b>";
    root.querySelector(".pf-tag").hidden = !pro;
    const gp = root.querySelector(".pf-getpro"); if (gp) gp.hidden = !!pro;
    root.querySelector(".pf-btn").title = me.email;
  }
  return { open, close, google: api_google, signOut, fromLink, wireProfile, fillProfile, isOpen: () => !!(box && box.open), onLogin: null };
})();
