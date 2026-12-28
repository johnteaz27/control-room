// How the Control room gets its data outside Claude: the owner signs in, and one guarded
// function (app_snapshot, see crm-db/app.sql) returns the picture. The key below is the
// project's publishable key. It is public by design; the login and the database rules are the lock.
const SB = { url: "https://htfgjeavxversdbnhykw.supabase.co", key: "sb_publishable_ouPdb_sMYt73x7Dfk2_m7w_azash2hg" };
const KEY = "control-room-session";
window.connectPage = "connect.html";      // the page that lets a program in or takes it back. The box "Since you last looked" shows a small link to it
const sbFetch = (path, body, token) => fetch(SB.url + path, { method: "POST", headers: { "Content-Type": "application/json", apikey: SB.key, Authorization: "Bearer " + (token || SB.key) }, body: JSON.stringify(body || {}) });
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } };
const keep = s => localStorage.setItem(KEY, JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Date.now() + (s.expires_in - 60) * 1000 }));
let renewing = null;      // one renewal and one sign-in sheet for all who ask at the same time
async function session() {
  const s = saved();
  if (s && s.expires_at > Date.now()) return s;
  return renewing = renewing || renew(s).finally(() => { renewing = null; });
}
async function renew(s) {
  if (s && s.refresh_token) {
    const r = await sbFetch("/auth/v1/token?grant_type=refresh_token", { refresh_token: s.refresh_token });
    if (r.ok) { keep(await r.json()); return saved(); }
    if (r.status >= 500 || r.status === 429) throw new Error("The server did not answer. Try again in a minute.");      // its trouble, not his login: he stays signed in
  }
  localStorage.removeItem(KEY);
  return signIn();
}
function signIn() {
  return new Promise(resolve => {
    const el = document.createElement("div");
    el.id = "signin";
    el.innerHTML = '<form><h2>Control room</h2><p id="si-msg">Sign in to see your day.</p><label>Email<input id="si-email" type="email" autocomplete="username" required></label><label>Password<input id="si-pass" type="password" autocomplete="current-password" required minlength="10"></label><button type="submit">Sign in</button><button type="button" id="si-new">First time here? Create your login</button></form>';
    document.body.appendChild(el);
    const msg = t => { el.querySelector("#si-msg").textContent = t; }, val = id => el.querySelector(id).value.trim();
    el.querySelector("form").onsubmit = async e => {
      e.preventDefault(); msg("Signing in…");
      const r = await sbFetch("/auth/v1/token?grant_type=password", { email: val("#si-email"), password: el.querySelector("#si-pass").value });
      if (!r.ok) { msg("That did not work. Check the email and password. If you just created the login, open the confirmation email first."); return; }
      keep(await r.json()); el.remove(); resolve(saved());
    };
    el.querySelector("#si-new").onclick = async () => {
      if (!el.querySelector("form").reportValidity()) return;
      msg("Creating your login…");
      const r = await sbFetch("/auth/v1/signup", { email: val("#si-email"), password: el.querySelector("#si-pass").value });
      if (r.ok) { msg("Done. Open the confirmation email, press the link, then sign in here."); return; }
      const why = await r.json().catch(() => ({})), code = why.error_code || why.code || "";
      msg(/exists|registered/.test(code + (why.msg || "")) ? "This login already exists. Press Sign in." : code === "signup_disabled" ? "New logins are closed. If you already have one, press Sign in." : r.status === 429 ? "Too many tries. Wait a few minutes, then press Sign in." : "The login could not be created (" + (code || r.status) + ").");
    };
  });
}
async function loadCRM() {
  try { const r = await fetch("data.json"); if (r.ok) return await r.json(); } catch (e) {}
  for (let i = 0; i < 2; i++) {
    const s = await session(), r = await sbFetch("/rest/v1/rpc/app_snapshot", {}, s.access_token);
    if (r.ok) return await r.json();
    if (r.status === 401) { localStorage.removeItem(KEY); continue; }
    if (r.status === 403 || r.status === 404) throw new Error("This login is not let in yet. Tell Claude.");
    throw new Error("The data did not load.");
  }
  throw new Error("Sign in again.");
}
window.loadCRM = loadCRM;
window.signOut = () => { localStorage.removeItem(KEY); location.reload(); };

// Ask: the page looks for claude.use("sample"). Outside Claude, answer through the private function.
window.claude = window.claude || { use: async name => name !== "sample" ? null : async prompt => {
  const s = await session();
  const r = await fetch(SB.url + "/functions/v1/ask", { method: "POST",
    headers: { apikey: SB.key, Authorization: "Bearer " + s.access_token, "Content-Type": "application/json" },
    body: JSON.stringify(Object.assign((i => i < 0 ? { prompt } : { prompt: prompt.slice(0, i), context: prompt.slice(i + 8) })(prompt.indexOf("\n\nDATA:\n")), { job: window.askJob })) });
  const d = await r.json().catch(() => ({}));
  if (r.ok && d.text) return { text: d.text, trail: d.trail };
  if (d.error === "no_key" || d.error === "bad_key") return { text: "Ask is not switched on yet. The model key is missing or not accepted." };
  throw Object.assign(new Error(d.error || "failed"), { code: r.status === 429 ? "rate_limited" : d.error });
} };

// What is new since his last visit, and what was looked at: one guarded function, owner only (app_since in crm-db/staged/2026-12-26-watch-box.sql).
const inTime = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("late")), 15000))]);      // a line that hangs: the page says so
window.loadSince = async () => { const s = await session(); return inTime((async () => { const r = await sbFetch("/rest/v1/rpc/app_since", {}, s.access_token); if (!r.ok) throw new Error("since"); return r.json(); })()); };

// "Done" on something that waits for him there, or the tap taken back: one guarded function, owner only (app_sorted_seen in crm-db/staged/2026-12-26-sorter.sql).
window.sortedSeen = (ids, yes) => inTime((async () => { const s = await session(); const r = await sbFetch("/rest/v1/rpc/app_sorted_seen", { p_items: ids, p_seen: yes }, s.access_token); if (!r.ok) throw new Error("seen"); return r.json(); })());      // a second tap does no harm

// What an agent asks him, and his answer to one exact text: two guarded functions, owner only (crm-db/staged/2026-12-26-carry.sql). Without them in the database the page shows no question.
window.loadQuestions = async () => { const s = await session(); const r = await sbFetch("/rest/v1/rpc/app_questions", {}, s.access_token); if (!r.ok) throw new Error("questions"); return r.json(); };
window.answerQuestion = async (matter, seal, words) => { const s = await session(); const r = await sbFetch("/rest/v1/rpc/app_answer", { p_matter: matter, p_seal: seal, p_words: words }, s.access_token); if (!r.ok) throw new Error("answer"); const d = await r.json(); if (d.taken) ringBell(); return d; };
// Work that has stopped and his word on it: two guarded functions, owner only (crm-db/staged/2026-12-27-stopped.sql). Without them in the database the page shows no such card.
window.loadStopped = async () => { const s = await session(); const r = await sbFetch("/rest/v1/rpc/app_stopped", {}, s.access_token); if (!r.ok) throw new Error("stopped"); return r.json(); };
window.restartWork = async (id, flag, what, words) => { const s = await session(); const r = await sbFetch("/rest/v1/rpc/app_restart", { p_id: id, p_flag: flag, p_do: what, p_words: words }, s.access_token); if (!r.ok) throw new Error("restart"); const d = await r.json(); if (d.taken && what !== "drop") ringBell(); return d; };
// The bell of the team: when there is work and nobody at it, the database gives a ticket, and the function `wake` starts the run (crm-db/staged/2026-12-27-bell.sql). Asked after his answer and when the page opens. If it fails, the page goes on; the next look rings again.
window.ringBell = async () => { try { const s = await session(); if (!s) return; const r = await sbFetch("/rest/v1/rpc/app_bell", {}, s.access_token); const ticket = r.ok && await r.json(); if (ticket) await fetch(SB.url + "/functions/v1/wake", { method: "POST", headers: { apikey: SB.key, "Content-Type": "application/json" }, body: JSON.stringify({ ticket }) }); } catch (_) {} };

// Keep a rewritten draft: one guarded function, owner only (app_set_draft in crm-db/app.sql).
window.saveDraft = async (id, text) => { const s = await session(); const r = await sbFetch("/rest/v1/rpc/app_set_draft", { p_step: id, p_text: text }, s.access_token); if (!r.ok) throw new Error("save"); return r.json(); };

// The real Claude window: a message starts a Claude session; the reply comes back through the CRM.
window.talk = {
  send: async (step, text) => { const s = await session();
    const r = await fetch(SB.url + "/functions/v1/ask", { method: "POST", headers: { apikey: SB.key, Authorization: "Bearer " + s.access_token, "Content-Type": "application/json" }, body: JSON.stringify({ job: { kind: "talk", step }, text }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || "failed"), { code: d.error });
    return d; },
  list: async step => { const s = await session(); const r = await sbFetch("/rest/v1/rpc/app_chat_list", { p_step: step }, s.access_token); if (!r.ok) throw new Error("list"); return r.json(); },
  event: async (step, text) => { const s = await session(); return sbFetch("/rest/v1/rpc/app_chat_send", { p_step: step, p_text: text, p_role: "event" }, s.access_token); },
};

// Where a drafted message goes out (app_set_channel in crm-db/app.sql).
window.setChannel = async (id, channel) => { const s = await session(); return sbFetch("/rest/v1/rpc/app_set_channel", { p_step: id, p_channel: channel }, s.access_token); };
