// end to end check of the license server against a fake Stripe. run: node test.js
const http = require("http"), crypto = require("crypto"), fs = require("fs"), os = require("os"), path = require("path");
const data = path.join(os.tmpdir(), "lofi-license-test-" + process.pid + ".json");
const sessions = {
  cs_test_paid1: { payment_status: "paid", customer_details: { email: "a@example.com" }, payment_intent: "pi_1", line_items: { data: [{ price: { id: "price_pro" } }] } },
  cs_test_unpaid: { payment_status: "unpaid", line_items: { data: [{ price: { id: "price_pro" } }] } },
  cs_test_other: { payment_status: "paid", payment_intent: "pi_2", line_items: { data: [{ price: { id: "price_other" } }] } },
};
let stripeCalls = 0;
// fake google: tokeninfo answers for a few made-up sign-in tokens
const now = () => Math.floor(Date.now() / 1000) + 3600, G = "https://accounts.google.com";
const google = {
  "tok-alice": { aud: "cid.apps", iss: G, exp: now(), email_verified: "true", sub: "g-alice", email: "alice@example.com", name: "Alice" },
  "tok-bob": { aud: "cid.apps", iss: G, exp: now(), email_verified: "true", sub: "g-bob", email: "bob@example.com", name: "Bob" },
  "tok-wrongapp": { aud: "someone-else.apps", iss: G, exp: now(), email_verified: "true", sub: "g-x", email: "x@example.com" },
  "tok-expired": { aud: "cid.apps", iss: G, exp: Math.floor(Date.now() / 1000) - 10, email_verified: "true", sub: "g-y", email: "y@example.com" },
  "tok-unverified": { aud: "cid.apps", iss: G, exp: now(), email_verified: "false", sub: "g-z", email: "z@example.com" },
};
const mails = [];      // fake resend: emails "sent" end up here
const fake = http.createServer((q, s) => {
  if (q.url.startsWith("/emails")) { let b = ""; q.on("data", d => b += d); q.on("end", () => { mails.push({ auth: q.headers.authorization, ...JSON.parse(b) }); s.writeHead(200, { "Content-Type": "application/json" }); s.end('{"id":"m1"}'); }); return; }
  if (q.url.startsWith("/tokeninfo")) { const c = google[new URL(q.url, "http://x").searchParams.get("id_token")]; s.writeHead(c ? 200 : 400, { "Content-Type": "application/json" }); s.end(JSON.stringify(c || { error: "invalid_token" })); return; }
  stripeCalls++;
  const id = decodeURIComponent(q.url.split("/").pop().split("?")[0]), ok = q.headers.authorization === "Bearer sk_test_x" && sessions[id];
  s.writeHead(ok ? 200 : 404, { "Content-Type": "application/json" }); s.end(JSON.stringify(ok ? { id, ...sessions[id] } : { error: {} })); });

let fails = 0; const check = (name, ok, detail) => { if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + JSON.stringify(detail)}`); };

fake.listen(0, "127.0.0.1", async () => {
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", STRIPE_PRICE_ID: "price_pro", ACTIVATION_LIMIT: "1", DATA_FILE: data, STRIPE_API_BASE: "http://127.0.0.1:" + fake.address().port,
    GOOGLE_CLIENT_ID: "cid.apps", GOOGLE_TOKENINFO_URL: "http://127.0.0.1:" + fake.address().port + "/tokeninfo", RATE_LIMIT: "200",
    RESEND_API_KEY: "re_test", RESEND_API_BASE: "http://127.0.0.1:" + fake.address().port, SITE_URL: "https://site.test", MAIL_FROM: "Lofi <hi@site.test>" });
  const { server } = require("./server.js");
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port;
  const post = async (p, body, headers = {}) => { const r = await fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }); return { code: r.status, ...(await r.json()) }; };
  const hook = (ev, secret = "whsec_test", t = Math.floor(Date.now() / 1000)) => { const raw = JSON.stringify(ev);
    return post("/webhook", raw, { "Stripe-Signature": `t=${t},v1=${crypto.createHmac("sha256", secret).update(t + "." + raw).digest("hex")}` }); };
  const keyOf = html => (html.match(/LOFI-[A-Z0-9]{5}(?:-[A-Z0-9]{5}){3}/) || [])[0];
  try {
    let r = await hook({ type: "checkout.session.completed", data: { object: { id: "cs_test_paid1" } } }, "whsec_wrong");
    check("webhook with a wrong signature is rejected", r.code === 400, r);
    r = await hook({ type: "checkout.session.completed", data: { object: { id: "cs_test_paid1" } } }, "whsec_test", Math.floor(Date.now() / 1000) - 3600);
    check("webhook with an old timestamp is rejected", r.code === 400, r);
    r = await hook({ type: "checkout.session.completed", data: { object: { id: "cs_test_paid1" } } });
    check("signed webhook for a paid checkout is accepted", r.code === 200 && r.received, r);

    let t = await (await fetch(base + "/thanks?session_id=cs_test_paid1")).text(); const key = keyOf(t);
    check("thanks page shows the key issued for that checkout", !!key, t.slice(0, 200));
    const again = keyOf(await (await fetch(base + "/thanks?session_id=cs_test_paid1")).text());
    await hook({ type: "checkout.session.completed", data: { object: { id: "cs_test_paid1" } } });
    check("one checkout gives exactly one key, however often it is asked for", again === key && Object.keys(JSON.parse(fs.readFileSync(data, "utf8")).licenses).length === 1, again);
    let p = await fetch(base + "/thanks?session_id=cs_test_unpaid");
    check("unpaid checkout gets no key", p.status === 402 && !keyOf(await p.text()));
    p = await fetch(base + "/thanks?session_id=cs_test_other");
    check("paid checkout for a different product gets no key", p.status === 402 && !keyOf(await p.text()));
    p = await fetch(base + "/thanks?session_id=cs_test_madeup999");
    check("made up checkout id gets no key", p.status === 402 && !keyOf(await p.text()));
    p = await fetch(base + "/thanks?session_id=../../etc"); const before = stripeCalls;
    check("malformed checkout id is refused without asking stripe", p.status === 400 && stripeCalls === before);

    r = await post("/api/activate", { key: "LOFI-AAAAA-AAAAA-AAAAA-AAAAA", instance_name: "b1" });
    check("unknown key does not activate", r.activated === false && /not found/.test(r.error), r);
    const a1 = await post("/api/activate", { key: " " + key.toLowerCase() + " ", instance_name: "b1" });
    check("real key activates (case and spaces forgiven)", a1.activated === true && !!a1.instance_id, a1);
    r = await post("/api/activate", { key, instance_name: "b1" });
    check("same browser activating again reuses its slot", r.activated === true && r.instance_id === a1.instance_id, r);
    r = await post("/api/activate", { key, instance_name: "b2" });
    check("second browser is refused at a limit of 1", r.activated === false && /activation limit/.test(r.error), r);
    r = await post("/api/validate", { key, instance_id: a1.instance_id });
    check("activated browser validates", r.valid === true, r);
    r = await post("/api/validate", { key, instance_id: "someone-else" });
    check("key without its activation does not validate", r.valid === false, r);
    r = await post("/api/validate", { key });
    check("key with no activation id does not validate", r.valid === false, r);
    r = await post("/api/deactivate", { key, instance_id: a1.instance_id });
    check("remove key releases the slot", r.deactivated === true, r);
    r = await post("/api/validate", { key, instance_id: a1.instance_id });
    check("released browser no longer validates", r.valid === false, r);
    const a2 = await post("/api/activate", { key, instance_name: "b2" });
    check("the freed slot can be used by another browser", a2.activated === true, a2);

    r = await hook({ type: "charge.refunded", data: { object: { refunded: false, payment_intent: "pi_1" } } });
    check("partial refund leaves the key working", (await post("/api/validate", { key, instance_id: a2.instance_id })).valid === true);
    r = await hook({ type: "charge.refunded", data: { object: { refunded: true, payment_intent: "pi_1" } } });
    const v = await post("/api/validate", { key, instance_id: a2.instance_id }), a3 = await post("/api/activate", { key, instance_name: "b2" });
    check("full refund disables the key", r.code === 200 && v.valid === false && a3.activated === false && /disabled/.test(a3.error), [v, a3]);

    // website flow: claim by checkout id, no key typed
    sessions.cs_test_paid2 = { payment_status: "paid", customer_details: { email: "b@example.com" }, payment_intent: "pi_9", line_items: { data: [{ price: { id: "price_pro" } }] } };
    const c1 = await post("/api/claim", { session_id: "cs_test_paid2", instance_name: "web1" });
    check("claim: a paid checkout unlocks that browser and returns its key", c1.activated === true && !!c1.instance_id && /^LOFI-/.test(c1.key), c1);
    r = await post("/api/claim", { session_id: "cs_test_paid2", instance_name: "web1" });
    check("claim: reloading the same browser gives the same key and slot", r.activated === true && r.key === c1.key && r.instance_id === c1.instance_id, r);
    r = await post("/api/claim", { session_id: "cs_test_paid2", instance_name: "web2" });
    check("claim: the same checkout cannot unlock a second browser", r.activated === false && /activation limit/.test(r.error) && !r.key, r);
    r = await post("/api/claim", { session_id: "cs_test_unpaid", instance_name: "web1" });
    check("claim: unpaid checkout unlocks nothing", r.activated === false && !r.key, r);
    r = await post("/api/claim", { session_id: "cs_test_madeup1", instance_name: "web1" });
    check("claim: made up checkout id unlocks nothing", r.activated === false && !r.key, r);
    r = await post("/api/claim", { session_id: "'; drop", instance_name: "web1" });
    check("claim: malformed checkout id is refused", r.activated === false && !r.key, r);
    r = await post("/api/validate", { key: c1.key, instance_id: c1.instance_id });
    check("claim: the claimed key validates like any other", r.valid === true, r);

    // sign in with google: pro follows the account
    for (const bad of ["tok-wrongapp", "tok-expired", "tok-unverified", "made-up"]) { r = await post("/api/login", { credential: bad }); check("login: refused for " + bad, r.code === 401 && !r.token, r); }
    const la = await post("/api/login", { credential: "tok-alice" });
    check("login: a real google sign-in gives a session and starts free", !!la.token && la.user.email === "alice@example.com" && la.pro === false, la);
    r = await post("/api/me", { token: la.token });
    check("login: the session identifies the user", r.code === 200 && r.user.email === "alice@example.com" && r.pro === false, r);
    sessions.cs_test_paid3 = { payment_status: "paid", customer_details: { email: "alice@example.com" }, payment_intent: "pi_3", line_items: { data: [{ price: { id: "price_pro" } }] } };
    const ca = await post("/api/claim", { session_id: "cs_test_paid3", instance_name: "alice-laptop", token: la.token });
    check("login: buying while signed in puts pro on the account", ca.activated === true && ca.account === true && /^LOFI-/.test(ca.key) && !ca.instance_id, ca);
    const la2 = await post("/api/login", { credential: "tok-alice" });
    check("login: signing in on another browser has pro straight away, no key", la2.pro === true && la2.key === ca.key && la2.token !== la.token, la2);
    const lb = await post("/api/login", { credential: "tok-bob" });
    r = await post("/api/claim", { session_id: "cs_test_paid3", instance_name: "bob-pc", token: lb.token });
    check("login: someone else cannot take a purchase that is on another account", r.activated === false && /another account/.test(r.error), r);
    r = await post("/api/link", { token: lb.token, key: ca.key });
    check("login: nor can they attach its key", r.linked === false && /another account/.test(r.error), r);
    r = await post("/api/link", { token: lb.token, key: c1.key });
    const mb = await post("/api/me", { token: lb.token });
    check("login: a key bought before signing in moves onto the account", r.linked === true && mb.pro === true && mb.key === c1.key, [r, mb]);
    await post("/api/logout", { token: la.token });
    r = await post("/api/me", { token: la.token });
    check("login: signing out ends that session only", r.code === 401 && (await post("/api/me", { token: la2.token })).pro === true, r);
    await hook({ type: "charge.refunded", data: { object: { refunded: true, payment_intent: "pi_3" } } });
    r = await post("/api/me", { token: la2.token });
    check("login: a refund takes pro off the account", r.pro === false && r.key === null, r);
    r = await post("/api/me", { token: "nonsense" });
    check("login: a made-up session is refused", r.code === 401, r);

    // email + password accounts
    r = await post("/api/signup", { email: "not-an-email", password: "longenough" });
    check("email: a malformed address is refused", r.code === 400 && /valid email/.test(r.error), r);
    r = await post("/api/signup", { email: "dave@example.com", password: "short" });
    check("email: a password under 8 characters is refused", r.code === 400 && /8 characters/.test(r.error), r);
    const sd = await post("/api/signup", { name: "Dave", email: "Dave@Example.com", password: "correct horse" });
    check("email: creating an account signs you in, free", sd.code === 200 && !!sd.token && sd.user.email === "Dave@Example.com" && sd.user.name === "Dave" && sd.pro === false && sd.user.password === true, sd);
    r = await post("/api/signup", { email: "dave@example.com", password: "another one" });
    check("email: the same address cannot make a second account (any capitalisation)", r.code === 400 && /already exists/.test(r.error), r);
    r = await post("/api/signup", { email: "alice@example.com", password: "whatever123" });
    check("email: an address that already signs in with google is pointed to the google button", r.code === 400 && /google/.test(r.error), r);
    r = await post("/api/password", { email: "dave@example.com", password: "wrong password" });
    check("email: a wrong password is refused without saying which part was wrong", r.code === 401 && r.error === "wrong email or password.", r);
    r = await post("/api/password", { email: "nobody@example.com", password: "whatever123" });
    check("email: an unknown address gets the same answer", r.code === 401 && r.error === "wrong email or password.", r);
    const pd = await post("/api/password", { email: " DAVE@example.com ", password: "correct horse" });
    check("email: the right password signs in (address case and spaces forgiven)", pd.code === 200 && !!pd.token && (await post("/api/me", { token: pd.token })).user.email === "Dave@Example.com", pd);
    sessions.cs_test_paid4 = { payment_status: "paid", customer_details: { email: "dave@example.com" }, payment_intent: "pi_4", line_items: { data: [{ price: { id: "price_pro" } }] } };
    r = await post("/api/claim", { session_id: "cs_test_paid4", instance_name: "dave-pc", token: pd.token });
    check("email: buying while signed in with a password puts pro on the account", r.activated === true && r.account === true && (await post("/api/me", { token: sd.token })).pro === true, r);
    // forgotten password
    mails.length = 0;
    r = await post("/api/forgot", { email: "nobody@example.com" });
    check("reset: an unknown address gets the same 'ok' and no email goes out", r.code === 200 && r.ok === true && mails.length === 0, [r, mails.length]);
    r = await post("/api/forgot", { email: "dave@example.com" });
    const mail = mails[0] || {}, link = ((mail.html || "").match(/href="([^"]+)"/) || [])[1] || "", rtok = new URL(link || "https://x/").searchParams.get("reset");
    check("reset: a real address gets one email with a one-time link to the studio", r.ok === true && mails.length === 1 && mail.auth === "Bearer re_test" && mail.to[0] === "Dave@Example.com" && link.startsWith("https://site.test/studio.html?reset=") && !!rtok, [mail, link]);
    r = await post("/api/reset", { token: rtok, password: "short" });
    check("reset: the new password must be 8 characters too", r.code === 400 && /8 characters/.test(r.error), r);
    const rs = await post("/api/reset", { token: rtok, password: "brand new pass" });
    check("reset: setting a new password signs you in and the old sessions end", rs.code === 200 && !!rs.token && rs.pro === true && (await post("/api/me", { token: pd.token })).code === 401, rs);
    r = await post("/api/reset", { token: rtok, password: "another new one" });
    check("reset: the link works only once", r.code === 400 && /expired/.test(r.error), r);
    check("reset: old password no longer works, new one does", (await post("/api/password", { email: "dave@example.com", password: "correct horse" })).code === 401 && (await post("/api/password", { email: "dave@example.com", password: "brand new pass" })).code === 200);
    // someone makes an account with another person's address; when the real owner signs in with google, the account is theirs and the password is gone
    google["tok-erin"] = { aud: "cid.apps", iss: G, exp: now(), email_verified: "true", sub: "g-erin", email: "erin@example.com", name: "Erin" };
    await post("/api/signup", { email: "erin@example.com", password: "squatter123" });
    const ge = await post("/api/login", { credential: "tok-erin" });
    r = await post("/api/password", { email: "erin@example.com", password: "squatter123" });
    check("email: an address made by someone else gives way to its real owner signing in with google", ge.code === 200 && r.code === 401 && /google/.test(r.error), [ge.code, r]);

    r = await post("/api/activate", "not json");
    check("bad request body is refused cleanly", r.code === 400, r);
    let last; for (let i = 0; i < 260; i++) { last = await post("/api/validate", { key: "X" }); if (last.code === 429) break; }
    check("repeated guessing is rate limited", last.code === 429, last);
    const saved = JSON.parse(fs.readFileSync(data, "utf8"));
    check("keys are saved to disk with email and status", saved.licenses[key].email === "a@example.com" && saved.licenses[key].status === "disabled" && saved.sessions.cs_test_paid1 === key, saved);
  } catch (e) { check("test crashed", false, e.stack); }
  server.close(); fake.close(); try { fs.unlinkSync(data); } catch (_) { }
  console.log(fails ? `\n${fails} FAILED` : "\nall passed"); process.exit(fails ? 1 : 0);
});
