// The page at http://127.0.0.1:8317/. No build step and no outside requests.

// ---- Safe markup -----------------------------------------------------------
// Everything put into html`...` is escaped unless it is itself html`...`, so a
// model or account name can never become markup.
class Markup { constructor(s) { this.s = s; } toString() { return this.s; } }
const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const put = (v) => (v instanceof Markup ? v.s : Array.isArray(v) ? v.map(put).join("") : v === false || v == null ? "" : escapeHtml(v));
const html = (parts, ...values) => new Markup(parts.reduce((out, part, i) => out + put(values[i - 1]) + part));
const $ = (selector, root = document) => root.querySelector(selector);
const show = (el, markup) => { el.innerHTML = put(markup); };

// ---- Talking to the gateway ------------------------------------------------
const FILTER_KEY = "peaproxy.catalogFilter";
const TOKEN_KEY = "peaproxy.adminToken";

// Wire routes return a shaped error object (OpenAI or Anthropic); /admin/* and
// the pre-routing middleware return a plain string. Accept both.
const errText = (data, fallback) => {
  const e = data?.error;
  return typeof e === "string" ? e : typeof e?.message === "string" ? e.message : fallback;
};

async function api(url, method = "GET", body) {
  const headers = {}, token = localStorage.getItem(TOKEN_KEY);
  if (token) headers["X-Admin-Token"] = token;
  if (method !== "GET") headers["Content-Type"] = "application/json";
  let res;
  try { res = await fetch(url, { method, headers, body: body && JSON.stringify(body) }); }
  catch { throw new Error("peaproxy did not answer. Check that it is still running."); }
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { if (res.ok) throw new Error("peaproxy sent an answer this page cannot read."); }
  if (!res.ok) throw new Error(errText(data, text || res.statusText || "The request failed"));
  return data;
}

function toast(message, kind = "error") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = message;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), kind === "ok" ? 5000 : 12000);
}

/** Runs a button's work once at a time and reports a failure. */
async function busy(button, work) {
  if (button.disabled) return;
  button.disabled = true;
  try { await work(); } catch (err) { toast(err.message); } finally { button.disabled = false; }
}

async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); toast(`Copied ${what}`, "ok"); } catch { toast(`Could not copy. Select it instead: ${text}`); }
}

function ask(title, text, yes) {
  const box = $("#ask");
  $("#ask-title").textContent = title;
  $("#ask-text").textContent = text;
  $("#ask-yes").textContent = yes;
  box.returnValue = "no";
  box.showModal();
  return new Promise((done) => box.addEventListener("close", () => done(box.returnValue === "yes"), { once: true }));
}

// ---- Small pieces ----------------------------------------------------------
const loading = html`<p class="muted">Loading…</p>`;
const empty = (title, detail, more) => html`<div class="empty"><strong>${title}</strong><p>${detail}</p>${more}</div>`;
const heading = (title, detail, action) => html`<div class="title"><h1>${title}</h1>${action}</div>${detail && html`<p>${detail}</p>`}`;
const copyLine = (text, what) => html`<div class="copyline"><code>${text}</code><button class="btn quiet" data-copy="${text}" data-what="${what}" aria-label="Copy ${what}">Copy</button></div>`;
const table = (label, columns, rows) => html`<div class="scroll" role="region" aria-label="${label}, table" tabindex="0"><table>
  <thead><tr>${columns.map((c) => html`<th scope="col" class="${c.startsWith("#") ? "num" : ""}">${c.replace("#", "")}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;
const state = (kind, text) => html`<span class="state ${kind}">${text}</span>`;
const plural = (n, one, many = `${one}s`) => `${Number(n || 0).toLocaleString("en-US")} ${n === 1 ? one : many}`;
const count = (n) => Number(n || 0).toLocaleString("en-US");
const time = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
const usd = (n) => `$${Number(n || 0).toFixed(n && Math.abs(n) < 0.01 ? 6 : 2)}`;
const TIERS = { local: "On this computer", free: "Free", freemium: "Free with limits", paid: "Paid" };
const wait = (ms) => { const s = Math.ceil((Number(ms) || 0) / 1000); return s < 90 ? `${s} seconds` : `${Math.round(s / 60)} minutes`; };

const isOAuthAdapter = (adapter) => adapter === "antigravity" || String(adapter || "").endsWith("_oauth");
const CLI_NAMES = {
  openai_oauth: "openai", anthropic_oauth: "anthropic", antigravity: "gemini", gemini_oauth: "gemini", xai_oauth: "xai", kimi_oauth: "kimi",
  kimi_ai_oauth: "kimi-ai", meta_oauth: "meta", copilot_oauth: "copilot", kilo_oauth: "kilo", minimax_oauth: "minimax", poe_oauth: "poe",
  zai_oauth: "zai", factory_oauth: "factory", opencode_go: "opencode-go",
};
const loginCommand = (a) => `peaproxy auth login --provider ${CLI_NAMES[a.adapter] || a.adapter} --id '${String(a.id).replace(/'/g, "'\\''")}'`;

// Most providers publish no context window. peaproxy never guesses one.
function contextWindowText(n) {
  if (!n || n <= 0) return "Not published";
  if (n >= 999_500) return `${+(n / 1e6).toFixed(2)}M tokens`;
  return n >= 1000 ? `${Math.round(n / 1000)}K tokens` : `${n} tokens`;
}

const quotaByAccount = (list) => Object.fromEntries((list || []).filter((q) => q?.accountId).map((q) => [q.accountId, q]));

/** What a provider says is left. Only numbers it really sent. Nothing is said when it sent none: never 0 or unlimited. */
function quotaText(q, quotaHint) {
  const parts = [["remainingRequests", "requests"], ["remainingTokens", "tokens"], ["remainingRequestsDay", "requests today"], ["remainingTokensMinute", "tokens this minute"],
    ["remainingInputTokens", "input tokens"], ["remainingOutputTokens", "output tokens"], ["remainingCredits", "credits"]]
    .filter(([key]) => q?.[key] != null).map(([key, label]) => `${count(q[key])} ${label}`);
  if (q?.creditsUnlimited) parts.push("unlimited credits, according to the provider");
  return parts.length ? `${parts.join(", ")} left` : quotaHint ? `Provider reports ${quotaHint}` : "";
}

/** One view of an account from its settings, last check, quota and any pause. */
function joinAccounts(accounts, health) {
  const quota = quotaByAccount(health.quota);
  const by = (list) => Object.fromEntries((list || []).map((x) => [x.accountId, x]));
  const checks = by(health.adapterHealth), pauses = by(health.cooldowns);
  return accounts.map((a) => {
    const check = checks[a.id], pause = pauses[a.id];
    const rejected = /sign in again|invalid_grant|refresh token/i.test(check?.error || "");
    const signin = isOAuthAdapter(a.adapter) && (a.status === "oauth-login-required" || rejected);
    const [kind, label] = signin ? ["bad", "Sign in needed"] : pause ? ["rest", "Paused"] : check?.status === "ok" ? ["ok", "Working"] : check?.status === "error" ? ["bad", "Not working"] : check?.status === "cooldown" ? ["rest", "Paused"] : ["muted", "Not checked yet"];
    const why = pause ? `${pause.reason === "rate_limit" ? "The provider's limit was reached" : `Paused after: ${pause.reason}`}. Trying again in ${wait(pause.remainingMs)}.` : signin ? "Your sign-in is missing or has expired." : rejected ? "The provider rejected this key. Remove the account and add it again with a new key." : check?.error || "";
    return { ...a, check, kind, label, signin, why, quota: quotaText(quota[a.id], check?.quotaHint) };
  });
}

// ---- Pages -----------------------------------------------------------------
const pages = { overview, accounts, models, try: tryIt, apps, usage, requests, settings };
const OLD_NAMES = { catalog: "models", showcase: "try", clients: "apps", health: "overview", policy: "usage" };
let visit = 0;

/** Opens the page named in the address. Pages get a check that turns false once they are left. */
function open(moveFocus) {
  const asked = location.hash.slice(1), name = pages[asked] ? asked : OLD_NAMES[asked] || "overview";
  const mine = ++visit, root = document.createElement("div");
  document.querySelectorAll("nav a").forEach((a) => (a.dataset.page === name ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  document.title = `${$(`nav [data-page="${name}"]`).textContent} · peaproxy`;
  $("#page").replaceChildren(root);
  if (moveFocus) { $("#page").focus({ preventScroll: true }); scrollTo(0, 0); }
  const here = () => mine === visit;
  Promise.resolve(pages[name](root, here)).catch((err) => { if (here()) show(root, html`${heading("Something went wrong")}${empty(err.message, "Try again, or look at the terminal where peaproxy runs.", html`<div class="row"><button class="btn" data-reload>Try again</button></div>`)}`); });
}

const START = [["ollama-local", "Ollama"], ["lmstudio-local", "LM Studio"], ["anthropic-key", "Anthropic API key"], ["openai-key", "OpenAI API key"], ["opencode-go", "OpenCode Go"], ["copilot-oauth", "GitHub Copilot"]];
const gettingStarted = () => html`<div class="panel"><h2>Getting started</h2>
  <p>Add a model that runs on this computer, or an API key. Then connect a coding tool on the Apps page.</p>
  <div class="row" style="margin-top:1rem">${START.map(([id, label]) => html`<button class="btn quiet" data-add="${id}">${label}</button>`)}<button class="btn" data-add="">All providers</button></div></div>`;

async function overview(root, here) {
  show(root, html`${heading("Overview")}${loading}`);
  const [accountData, health, usageData, policy] = await Promise.all([api("/admin/accounts"), api("/admin/health"), api("/admin/usage"), api("/admin/policy")]);
  if (!here()) return;
  const list = joinAccounts(accountData.accounts || [], health), trouble = list.filter((a) => a.kind === "bad" || a.kind === "rest");
  const broken = trouble.filter((a) => a.kind === "bad").length, p = policy.policy || {};
  const day = new Date().toISOString().slice(0, 10), today = (usageData.byDay || []).filter((d) => d.day === day);
  const sum = (key) => today.reduce((n, d) => n + (d[key] || 0), 0);
  const title = !list.length ? "Add your first account" : broken ? `${plural(broken, "account needs", "accounts need")} attention` : trouble.length ? `${plural(trouble.length, "account is", "accounts are")} paused` : list.some((a) => a.kind === "muted") ? "Accounts not checked yet" : "Everything is working";
  show(root, html`${heading(title, "", list.length > 0 && html`<button class="btn quiet" id="probe">Check all accounts</button>`)}
    ${(!list.length || accountData.onboarding) && gettingStarted()}
    ${trouble.length > 0 && html`<ul class="list">${trouble.map((a) => html`<li><div><h2 class="name">${a.id}</h2><p>${a.why}</p></div><div class="row">${state(a.kind, a.label)}${a.signin ? html`<button class="btn" data-signin="${a.id}">Sign in</button>` : html`<a class="btn quiet" href="#accounts">Open accounts</a>`}</div></li>`)}</ul>`}
    <section aria-labelledby="ov-address"><h2 id="ov-address">Your address</h2><p class="muted">Point any OpenAI-compatible tool here. Any API key works.</p><div class="panel">${copyLine(`${location.origin}/v1`, "the address")}
      <p class="muted" style="margin-top:0.75rem">For Claude tools, leave off <code>/v1</code>. The <a href="#apps">Apps page</a> can set this up for you.</p></div></section>
    <section aria-labelledby="ov-today"><h2 id="ov-today">Today</h2><dl class="panel figures">
      <div><dt>Requests</dt><dd>${count(sum("calls"))}</dd><dd>${sum("errors") ? plural(sum("errors"), "failed", "failed") : "None failed"}</dd></div>
      <div><dt>Tokens</dt><dd>${count(sum("promptTokens") + sum("completionTokens"))}</dd><dd>That providers reported</dd></div>
      <div><dt>Spent in 30 days</dt><dd>${usd(p.spentLast30DaysUSD)}</dd><dd>${p.spendMeasurable === false ? "At least. Some calls had no price." : p.spendCeilingUSD == null ? "No limit set" : `Limit ${usd(p.spendCeilingUSD)}`}</dd></div>
    </dl></section>
    <section aria-labelledby="ov-recent"><h2 id="ov-recent">Latest requests</h2>${recentTable(usageData.recent)}</section>`);
}

const recentTable = (recent) => ((recent || []).length ? table("Latest requests", ["Time", "Model", "Account", "Result"], recent.slice(0, 8).map((e) => html`<tr><td>${time(e.time)}</td><td>${e.model}</td><td>${e.accountId}</td><td class="wide">${result(e)}</td></tr>`)) : empty("No requests yet", "Send one from Try it, or from a connected app."));

/** A streamed failure can be logged with status 200, so an error always wins. */
const result = (e) => (e.error || e.status >= 400 ? html`${state("bad", "Failed")}<p>${e.error || `Status ${e.status}`}</p>` : state("ok", "Worked"));

// ---- Accounts
const signins = new Map(); // One pending sign-in per account, kept while moving between pages.

async function accounts(root, here) {
  show(root, html`${heading("Accounts", "Where your models come from. If one hits its limit, peaproxy uses the next.", html`<div class="row"><button class="btn quiet" id="probe">Check all accounts</button><button class="btn" data-add="">Add account</button></div>`)}<div id="acc-list">${loading}</div>`);
  const [data, health] = await Promise.all([api("/admin/accounts"), api("/admin/health")]);
  if (!here()) return;
  const list = joinAccounts(data.accounts || [], health);
  show($("#acc-list"), html`${(!list.length || data.onboarding) && gettingStarted()}${list.length > 0 && html`<ul class="list">${list.map((a) => html`<li data-account="${a.id}">
    <div><h2 class="name">${a.id}<span class="tag">${TIERS[a.tier] || a.tier}</span></h2>
      ${a.why && html`<p>${a.why}</p>`}
      <p class="muted">${a.check ? `${plural(a.check.models, "model")}${a.quota && `. ${a.quota}`}` : "Check it to see its models."}</p>
      <p class="muted">${a.adapter}${a.baseURL && html`, <code>${a.baseURL}</code>`}</p></div>
    <div class="row">${state(a.kind, a.label)}${isOAuthAdapter(a.adapter) && html`<button class="btn ${a.signin ? "" : "quiet"}" data-oauth="${a.id}">Sign in</button>`}<button class="btn quiet" data-remove="${a.id}" aria-label="Remove ${a.id}">Remove</button></div>
    ${isOAuthAdapter(a.adapter) && html`<details><summary>Sign in from a terminal instead</summary>${copyLine(loginCommand(a), "the sign-in command")}</details>`}</li>`)}</ul>`}`);
  for (const [id, started] of signins) showSignin(id, started);
}

const rowOf = (id) => $(`[data-account="${CSS.escape(id)}"]`);
function showSignin(id, started) {
  const row = rowOf(id);
  if (!row) return;
  $(".oauth-panel", row)?.remove();
  $("[data-oauth]", row).disabled = true;
  if (!started) return;
  const panel = document.createElement("div");
  panel.className = "oauth-panel";
  panel.setAttribute("role", "status");
  const link = /^https:\/\//.test(started.loginURL || "") && started.loginURL;
  show(panel, html`${started.userCode && html`<p>Enter this code: <strong>${started.userCode}</strong></p>`}<p>${link ? html`<a href="${link}" target="_blank" rel="noopener">Open the sign-in page</a> and finish there.` : "Finish signing in with the command below."} This page updates by itself.</p>`);
  row.append(panel);
}

async function signIn(id) {
  if (signins.has(id)) return;
  signins.set(id, null);
  showSignin(id, null);
  const end = (message, kind) => { signins.delete(id); toast(message, kind); if (location.hash === "#accounts" || rowOf(id)) open(); };
  try {
    const started = await api("/admin/oauth/start", "POST", { id });
    if (started.warning) toast(started.warning);
    signins.set(id, started);
    showSignin(id, started);
    if (/^https:\/\//.test(started.loginURL || "")) window.open(started.loginURL, "_blank", "noopener");
    const poll = async () => {
      let status;
      try { status = await api(`/admin/oauth/status?id=${encodeURIComponent(id)}`); } catch { return setTimeout(poll, 2000); }
      if (status.status === "complete") return end(`Signed in to ${id}`, "ok");
      if (status.status === "error") return end(status.error || "The sign-in did not work");
      setTimeout(poll, 2000);
    };
    setTimeout(poll, 2000);
  } catch (err) { end(err.message); }
}

const GROUPS = { "Local models": "On this computer", "Official API keys": "API keys (recommended)", "Subscription OAuth": "Subscriptions (can get you banned)" };
/** The server sends presets already sorted into groups. One without a group still shows. */
function presetOptions(presets) {
  const groups = new Map();
  for (const p of presets) groups.set(p.group || "", [...(groups.get(p.group || "") || []), p]);
  return [...groups].map(([group, list]) => {
    const options = list.map((p) => html`<option value="${p.id}">${(p.label || p.id).replace(/ \(subscription OAuth\)/, "")}${p.unverified && (isOAuthAdapter(p.adapter) ? " (untested)" : " (not verified)")}</option>`);
    return group ? html`<optgroup label="${GROUPS[group] || group}">${options}</optgroup>` : options;
  });
}

async function addAccount(presetId) {
  const { presets = [] } = await api("/admin/presets");
  if (!presets.length) throw new Error("This build has no providers to add");
  const box = document.createElement("dialog");
  box.setAttribute("aria-labelledby", "add-title");
  show(box, html`<form class="fields" id="add"><h2 id="add-title">Add an account</h2>
    <label>Provider<select id="preset">${presetOptions(presets)}</select></label>
    <p class="note warn" id="ban" hidden>Using a subscription here may break that provider's terms and can get your account banned. The peaproxy authors are not liable. An API key is safer.</p>
    <label id="acc-key-wrap"><span id="acc-key-label">API key</span><input id="acc-key" type="password" autocomplete="off" /><small id="acc-key-hint"></small></label>
    <label id="acc-account-wrap" hidden>Account ID<input id="acc-account-id" autocomplete="off" /><small id="acc-account-hint"></small></label>
    <p class="hint" id="preset-note" hidden></p>
    <details id="more"><summary>More options</summary><div class="fields">
      <label>Name for this account<input id="acc-id" required autocomplete="off" /></label>
      <label>Address<input id="acc-url" type="text" inputmode="url" autocomplete="off" /></label>
      <label>Cost<select id="acc-tier">${Object.entries(TIERS).map(([id, label]) => html`<option value="${id}">${label}</option>`)}</select></label></div></details>
    <p class="note warn" id="add-error" role="alert" hidden></p>
    <div class="row"><button class="btn" id="acc-add">Add account</button><button class="btn quiet" type="button" id="add-cancel">Cancel</button></div></form>`);
  document.body.append(box);
  const field = (id) => $(`#${id}`, box), chosen = () => presets.find((p) => p.id === field("preset").value) || presets[0];
  const problem = (text) => { field("add-error").hidden = !text; field("add-error").textContent = text; };
  const apply = () => {
    const p = chosen(), oauth = isOAuthAdapter(p.adapter), local = p.group === "Local models";
    field("acc-id").value = p.id;
    field("acc-url").value = p.baseURL || "";
    field("acc-tier").value = p.tier || "paid";
    field("acc-key").value = "";
    field("ban").hidden = !oauth;
    field("acc-key-wrap").hidden = oauth;
    field("acc-key-label").textContent = local ? "API key (usually not needed)" : "API key";
    field("acc-key-hint").textContent = !p.envKey ? "" : p.envKeySet ? `Leave empty to use ${p.envKey}, which is already set.` : `Or set ${p.envKey} before starting peaproxy.`;
    field("acc-account-wrap").hidden = !p.accountIDEnv && !p.urlPlaceholder;
    field("acc-account-id").value = "";
    field("acc-account-hint").textContent = !p.accountIDEnv ? "" : p.accountIDEnvSet ? `Leave empty to use ${p.accountIDEnv}, which is already set.` : `Or set ${p.accountIDEnv} before starting peaproxy.`;
    const note = [p.warn && !oauth && p.warn, p.note, oauth && "You sign in after adding it.", oauth && p.unverified && "Nobody has tested this one yet. Please say how it went at github.com/ks1686/peaproxy/issues."].filter(Boolean).join(" ");
    field("preset-note").hidden = !note;
    field("preset-note").textContent = note;
    field("more").open = p.id === "custom";
    problem("");
  };
  if (presets.some((p) => p.id === presetId)) field("preset").value = presetId;
  apply();
  field("preset").addEventListener("change", apply);
  field("add-cancel").addEventListener("click", () => box.close());
  box.addEventListener("close", () => box.remove());
  field("add").addEventListener("submit", (event) => {
    event.preventDefault();
    busy(field("acc-add"), async () => {
      const p = chosen(), account = field("acc-account-id").value.trim();
      let url = field("acc-url").value.trim();
      if (p.urlPlaceholder && account) url = url.split(p.urlPlaceholder).join(account);
      if (p.urlPlaceholder && url.includes(p.urlPlaceholder) && !p.accountIDEnvSet) { problem("This provider also needs your account ID."); return field("acc-account-id").focus(); }
      const body = { id: field("acc-id").value.trim(), adapter: p.adapter, baseURL: url, apiKey: field("acc-key").value, tier: field("acc-tier").value };
      if (!body.apiKey && p.envKey) body.apiKeyEnv = p.envKey;
      try { await api("/admin/accounts", "POST", body); } catch (err) { return problem(err.message); }
      box.close();
      toast(`Added ${body.id}`, "ok");
      location.hash === "#accounts" ? open() : (location.hash = "accounts");
      if (isOAuthAdapter(p.adapter)) signIn(body.id);
    });
  });
  box.showModal();
}

// ---- Models
const KINDS = { text: "Text", image_in: "Reads images", image_out: "Makes images", embeddings: "Embeddings", audio_in: "Hears audio", audio_out: "Speaks" };
async function models(root, here) {
  let filter = localStorage.getItem(FILTER_KEY) || "all", list = [];
  const filters = [["all", "All"], ["local", "On this computer"], ["free", "Free"], ["paid", "Paid"], ["subscription_oauth", "Subscriptions"]];
  show(root, html`${heading("Models", "Everything your accounts offer, straight from the providers.", html`<button class="btn quiet" id="refresh">Refresh list</button>`)}
    <div class="row between"><div class="filters" id="filters" role="group" aria-label="Show">${filters.map(([id, label]) => html`<button class="btn quiet" data-filter="${id}" aria-pressed="${id === filter}">${label}</button>`)}</div>
    <label class="search" style="margin-top:1rem"><span>Find a model</span><input id="find" type="search" autocomplete="off" /></label></div><div id="cat-table">${loading}</div>`);
  const draw = () => {
    const want = $("#find").value.trim().toLowerCase();
    const found = list.filter((m) => `${m.id} ${m.displayName || ""} ${m.accountId || ""}`.toLowerCase().includes(want));
    show($("#cat-table"), !found.length ? empty(list.length ? "No model matches" : "No models here", list.length ? "Try fewer letters." : "Add an account, or pick All. Models on this computer show up once their app is running.") : html`<ul class="list">${found.map((m) => html`<li>
      <div><h2 class="name">${m.displayName || m.id}${m.pinned && html`<span class="tag">Pinned</span>`}${m.hidden && html`<span class="tag">Hidden</span>`}<span class="tag">${TIERS[m.tier] || m.tier}</span></h2>
        ${(m.displayName || m.aliasOf) && html`<p class="muted"><code>${m.id}</code>${m.aliasOf && html` goes to <code>${m.aliasOf}</code>`}</p>`}
        <p class="muted">${[m.accountId, (m.modalities || []).map((x) => KINDS[x] || x).join(", "), m.contextWindow > 0 && contextWindowText(m.contextWindow)].filter(Boolean).join(" · ")}</p>
        ${m.routable === false && html`<p class="rest">Not usable right now</p>`}${m.privacyNote && html`<p class="rest">${m.privacyNote}</p>`}</div>
      ${!m.aliasOf && html`<div class="row"><button class="btn quiet" data-pin="${m.id}" data-on="${m.pinned ? 0 : 1}" aria-label="${m.pinned ? "Unpin" : "Pin"} ${m.id}">${m.pinned ? "Unpin" : "Pin"}</button><button class="btn quiet" data-hide="${m.id}" data-on="${m.hidden ? 0 : 1}" aria-label="${m.hidden ? "Show" : "Hide"} ${m.id}">${m.hidden ? "Show" : "Hide"}</button><button class="btn quiet" data-edit aria-expanded="false" aria-label="Rename ${m.id}">Rename</button></div>
      <form class="row" data-rename="${m.id}" hidden><label class="search">Name shown in apps<input name="displayName" value="${m.displayName || ""}" autocomplete="off" /></label><button class="btn quiet" style="align-self:end">Save name</button></form>`}</li>`)}</ul>
      <p class="muted" style="margin-top:1rem">Hidden models leave the list apps see, but still work if an app asks for them by name.</p>`);
  };
  const load = async () => { const data = await api(`/admin/catalog?filter=${encodeURIComponent(filter)}`); if (here()) { list = (data.models || []).filter((m) => m.status !== "auth_error"); draw(); } };
  const change = (button, url, body) => busy(button, async () => { await api(url, "POST", body); await load(); $(`[data-${button.dataset.pin ? "pin" : "hide"}="${CSS.escape(body.id)}"]`)?.focus(); });
  $("#find").addEventListener("input", draw);
  $("#filters").addEventListener("click", (e) => {
    const button = e.target.closest("[data-filter]");
    if (!button) return;
    filter = button.dataset.filter;
    localStorage.setItem(FILTER_KEY, filter);
    document.querySelectorAll("#filters button").forEach((b) => b.setAttribute("aria-pressed", b === button));
    load().catch((err) => toast(err.message));
  });
  $("#refresh").addEventListener("click", (e) => busy(e.currentTarget, async () => { await api("/admin/catalog/refresh", "POST"); await load(); toast("List refreshed", "ok"); }));
  $("#cat-table").addEventListener("click", (e) => {
    const edit = e.target.closest("[data-edit]"), b = e.target.closest("[data-pin],[data-hide]");
    if (edit) {
      const form = $("form", edit.closest("li"));
      form.hidden = !form.hidden;
      edit.setAttribute("aria-expanded", !form.hidden);
      if (!form.hidden) form.displayName.focus();
    }
    if (b?.dataset.pin) change(b, "/admin/catalog/overlay", { id: b.dataset.pin, pinned: b.dataset.on === "1" });
    else if (b) change(b, "/admin/hide", { kind: "model", id: b.dataset.hide, hidden: b.dataset.on === "1" });
  });
  $("#cat-table").addEventListener("submit", (e) => {
    e.preventDefault();
    busy($("button", e.target), async () => { await api("/admin/catalog/overlay", "POST", { id: e.target.dataset.rename, displayName: e.target.displayName.value.trim() }); toast("Name saved", "ok"); await load(); });
  });
  await load();
}

// ---- Try it
async function tryIt(root, here) {
  show(root, html`${heading("Try it", "Send one request to check that a model works.")}${loading}`);
  const list = ((await api("/admin/catalog?filter=all")).models || []).filter((m) => m.routable && m.status !== "auth_error");
  if (!here()) return;
  if (!list.length) return show(root, html`${heading("Try it")}${empty("Nothing to try yet", "Add a working account first.", html`<div class="row"><button class="btn" data-add="">Add account</button></div>`)}`);
  const groups = Object.entries(Object.groupBy ? Object.groupBy(list, (m) => m.accountId || m.provider || "Other") : { Models: list });
  show(root, html`${heading("Try it", "Send one request to check that a model works.")}<form class="panel fields" id="send" style="max-width:none">
    <label>Model<select id="show-model">${groups.map(([name, models]) => html`<optgroup label="${name}">${models.map((m) => html`<option value="${m.id}">${m.displayName ? `${m.displayName} (${m.id})` : m.id}</option>`)}</optgroup>`)}</select></label>
    <label><span id="show-label">Message</span><textarea id="show-prompt"></textarea></label>
    <details id="show-vision" hidden><summary>Add an image</summary><div class="fields"><label>Image address<input id="show-image-url" inputmode="url" /></label><label>Or a file from this computer<input id="show-file" type="file" accept="image/*" /></label></div></details>
    <p class="note warn" id="show-blocked" hidden></p>
    <div class="row"><button class="btn" id="show-send">Send</button></div></form>
    <section aria-labelledby="answer" id="show-answer" hidden><h2 id="answer">Answer</h2><div class="panel" id="show-out" aria-live="polite"></div></section>`);
  // Images use /v1/images/generations and embeddings use /v1/embeddings. Neither is ever faked as chat.
  const MODES = { chat: ["Message", "Say hello in one short sentence.", "Send"], image: ["Describe the picture", "A simple icon of a pea pod", "Generate image"], embed: ["Text", "hello world", "Embed"] };
  let mode = "";
  const pick = () => {
    const m = list.find((x) => x.id === $("#show-model").value), kinds = m.modalities || [];
    const next = kinds.includes("image_out") ? "image" : kinds.includes("embeddings") ? "embed" : "chat";
    const blocked = (next === "image" && !m.imageOutReady) || (next === "embed" && !m.embeddingsReady);
    if (next !== mode) [$("#show-label").textContent, $("#show-prompt").value, $("#show-send").textContent] = MODES[next];
    mode = next;
    $("#show-vision").hidden = next !== "chat" || !kinds.includes("image_in");
    $("#show-send").disabled = blocked;
    $("#show-blocked").hidden = !blocked;
    $("#show-blocked").textContent = blocked ? `This account can't ${next === "image" ? "make images" : "create embeddings"}. Use an account with an API key instead.` : "";
  };
  $("#show-model").addEventListener("change", pick);
  pick();
  $("#send").addEventListener("submit", (event) => {
    event.preventDefault();
    const out = $("#show-out"), sent = mode;
    $("#show-answer").hidden = false;
    show(out, html`<p class="muted">Waiting for an answer…</p>`);
    busy($("#show-send"), async () => {
      const body = { model: $("#show-model").value, prompt: $("#show-prompt").value };
      if (sent === "image") body.generateImage = true;
      if (sent === "embed") body.createEmbeddings = true;
      if (sent === "chat" && !$("#show-vision").hidden) { const file = $("#show-file").files[0], url = file ? await fileToDataURL(file) : $("#show-image-url").value.trim(); if (url) body.imageUrl = url; }
      let data;
      try { data = await api("/admin/showcase", "POST", body); } catch (err) { if (here()) show(out, html`<p class="bad"><strong>That didn't work.</strong></p><p>${err.message}</p>`); return; }
      if (!here()) return;
      const by = html`<p class="muted" style="margin-top:0.75rem">${data.model || body.model}${data.account && ` on ${data.account}`}</p>`;
      if (data.imageOut) {
        const images = [...(data.urls || []).filter((u) => /^https?:\/\//.test(u)), ...(data.b64 || []).map((b) => `data:image/png;base64,${b}`)];
        show(out, html`${images.length ? images.map((src) => html`<img class="made" src="${src}" alt="Picture made from: ${body.prompt}" />`) : "The model sent no picture."}${by}`);
      } else if (data.embeddings) show(out, html`<p>Made ${plural(data.count, "embedding")} with ${count(data.dimensions)} numbers each.</p>${by}`);
      else show(out, html`<p style="white-space:pre-wrap">${data.content || JSON.stringify(data, null, 2)}</p>${by}`);
    });
  });
}

const fileToDataURL = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ""));
  reader.onerror = () => reject(reader.error || new Error("The file could not be read"));
  reader.readAsDataURL(file);
});

// ---- Apps
async function apps(root, here) {
  show(root, html`${heading("Apps", "Connect your coding tools to peaproxy.")}${loading}`);
  const list = (await api("/admin/clients")).clients || [];
  if (!here()) return;
  const order = [...list].sort((a, b) => Number(b.connectable) - Number(a.connectable));
  show(root, html`${heading("Apps", "Connect your coding tools to peaproxy.")}${!list.length ? empty("No apps in this build", "Any OpenAI-compatible tool still works with the address on the Overview page.") : html`<ul class="list">${order.map((c) => html`<li>
    <div><h2 class="name">${c.name}</h2><p class="muted">${c.connectable ? "peaproxy can change its settings for you." : "Set it up with the steps below."}</p></div>
    ${c.connectable && html`<div class="row"><button class="btn" data-connect="${c.name}" aria-label="Connect ${c.name}">Connect</button><button class="btn quiet" data-probe="${c.name}" aria-label="Test ${c.name}">Test</button><button class="btn quiet" data-disconnect="${c.name}" aria-label="Disconnect ${c.name}">Disconnect</button></div>`}
    <details><summary>Set up ${c.name} by hand</summary><p class="muted">${c.notes}</p><p>Address: <code>${c.baseURL}</code></p>
      <pre>${c.snippet}</pre><div class="row"><button class="btn quiet" data-copy="${c.snippet}" data-what="the settings for ${c.name}">Copy settings</button></div>
      <p>To test it from a terminal:</p>${copyLine(c.verify || `peaproxy clients verify ${c.name}`, `the test command for ${c.name}`)}</details></li>`)}</ul>`}`);
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-connect],[data-disconnect],[data-probe]");
    if (!b) return;
    const { connect, disconnect, probe } = b.dataset, name = connect || disconnect || probe, url = `/admin/clients/${encodeURIComponent(name)}/`;
    busy(b, async () => {
      if (connect) {
        const data = await api(`${url}connect`, "POST", { model: "" });
        if (data.status === "guided") { $("details", b.closest("li")).open = true; return toast(`${name} needs manual setup. The steps are open below it.`); }
        toast(`Connected ${name}`, "ok");
      } else if (disconnect) { await api(`${url}disconnect`, "POST", {}); toast(`Disconnected ${name}`, "ok"); }
      else { await api(`${url}verify`, "POST", {}); toast(`${name} works`, "ok"); }
    });
  });
}

// ---- Usage and limits
// A provider's own cost and peaproxy's estimate are always told apart: a total
// that mixes them without saying so reads as a bill.
function cost(d) {
  if (d.costUSD == null && d.estimatedUSD == null) return d.calls ? "No price published" : "";
  const priced = (d.costCalls || 0) + (d.estimatedCalls || 0);
  return [usd((d.costUSD || 0) + (d.estimatedUSD || 0)), d.estimatedUSD && `${usd(d.estimatedUSD)} of it estimated`, priced < (d.calls || 0) && `${priced} of ${d.calls} calls priced`].filter(Boolean).join(", ");
}
// Search rounds that were paid for and then replaced. This is money spent, never money saved.
function discarded(a) {
  if (!a.discarded) return "None";
  const money = [a.discardedUSD != null && usd(a.discardedUSD), a.discardedEstimatedUSD != null && `${usd(a.discardedEstimatedUSD)} estimated`].filter(Boolean).join(" and ") || "cost unknown";
  return `${plural(a.discarded, "round")}, ${count(a.discardedTokens)} tokens, ${money}`;
}

async function usage(root, here) {
  show(root, html`${heading("Usage")}${loading}`);
  const [d, policy] = await Promise.all([api("/admin/usage"), api("/admin/policy")]);
  if (!here()) return;
  const p = policy.policy || {}, unpriced = (p.totalCallsLast30Days || 0) - (p.pricedCallsLast30Days || 0);
  const rule = (on, name, what) => html`<li><div><h3>${name}</h3><p class="muted">${what}</p></div>${typeof on === "string" ? html`<span>${on || "Not set"}</span>` : state(on ? "ok" : "muted", on ? "On" : "Off")}</li>`;
  show(root, html`${heading("Usage", "Counted on this computer. Tokens and prices come only from providers that report them.")}
    <section aria-labelledby="us-spend"><h2 id="us-spend">Last 30 days</h2><dl class="panel figures">
      <div><dt>Spent</dt><dd>${usd(p.spentLast30DaysUSD)}</dd><dd>${p.spendMeasurable === false ? `At least. ${plural(unpriced, "call")} had no price.` : "Every call had a price"}</dd></div>
      ${p.estimatedLast30DaysUSD > 0 && html`<div><dt>Estimated part</dt><dd>${usd(p.estimatedLast30DaysUSD)}</dd><dd>Worked out from published token prices</dd></div>`}
      ${p.inFlightReservedUSD > 0 && html`<div><dt>In progress</dt><dd>${usd(p.inFlightReservedUSD)}</dd><dd>Held for requests running now</dd></div>`}
      <div><dt>Limit</dt><dd>${p.spendCeilingUSD == null ? "None set" : usd(p.spendCeilingUSD)}</dd><dd>${p.spendCeilingUSD == null ? "Set one in the config file" : "peaproxy stops there"}</dd></div></dl></section>
    <section aria-labelledby="us-rules"><h2 id="us-rules">Saving money</h2><p class="muted">What peaproxy is doing now. Change these in the config file.</p><ul class="list" id="policy-body">
      ${rule(p.automatic, "Automatic savings", "Picks cheaper routes and reuses cached prompts.")}
      ${rule(p.freeOnly, "Free only", "Refuses any model that can't prove it costs nothing.")}
      ${rule(p.contextOptimization, "Context optimization", "Remembers context between turns for tools that can't do it themselves.")}
      ${rule(p.localAssistant, "Local assistant", p.localEndpointConfigured ? "Uses a model on this computer for small jobs." : "Needs a model on this computer first.")}
      ${rule(p.persistentContext, "Keep context after a restart", "Saves it on this computer.")}
      ${rule(String(p.promptCache || ""), "Prompt cache", "How repeated beginnings of prompts are handled.")}</ul></section>
    <section aria-labelledby="us-account"><h2 id="us-account">By account</h2>${(d.byAccount || []).length ? table("Usage by account", ["Account", "#Requests", "#Failed", "#Tokens", "Replaced searches"], d.byAccount.map((a) => html`<tr><td>${a.accountId}</td><td class="num">${count(a.calls)}</td><td class="num">${count(a.errors)}</td><td class="num">${count(a.tokens)}</td><td>${discarded(a)}</td></tr>`)) : empty("Nothing yet", "Accounts show up here after their first request.")}</section>
    <section aria-labelledby="us-provider"><h2 id="us-provider">By provider</h2>${(d.byProvider || []).length ? table("Usage by provider", ["Provider", "#Accounts", "#Requests", "#Failed", "#Tokens"], d.byProvider.map((a) => html`<tr><td>${a.provider}</td><td class="num">${count(a.accounts)}</td><td class="num">${count(a.calls)}</td><td class="num">${count(a.errors)}</td><td class="num">${count(a.tokens)}</td></tr>`)) : empty("Nothing yet", "Providers show up here after their first request.")}</section>
    <section aria-labelledby="us-day"><h2 id="us-day">By day</h2><p class="muted">Kept for 90 days. Days start at midnight UTC.</p>${(d.byDay || []).length ? table("Usage by day", ["Day", "Account", "#Requests", "#Failed", "#Tokens", "Price"], d.byDay.map((x) => html`<tr><td style="white-space:nowrap">${new Date(`${x.day}T12:00Z`).toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" })}</td><td>${x.accountId}</td><td class="num">${count(x.calls)}</td><td class="num">${count(x.errors)}</td><td class="num">${x.promptTokens || x.completionTokens ? count((x.promptTokens || 0) + (x.completionTokens || 0)) : "Not reported"}</td><td>${cost(x)}</td></tr>`)) : empty("Nothing yet", "Daily totals start with your first request.")}</section>`);
}

// ---- Requests
async function requests(root, here) {
  show(root, html`${heading("Requests", "The latest requests, to help when something goes wrong. Keys and tokens are removed before anything is saved.", html`<label class="row"><input type="checkbox" id="reqlog" /> Keep a log</label>`)}<div id="req-table">${loading}</div><p class="muted" id="req-path" style="margin-top:1rem"></p>`);
  const box = $("#reqlog");
  let last = "";
  const load = async () => {
    const d = await api("/admin/requests");
    if (!here()) return;
    box.checked = !!d.enabled;
    const now = JSON.stringify([d.enabled, d.events]);
    if (now === last) return; // Redraw only on a change, so reading and selecting are not interrupted.
    last = now;
    $("#req-path").textContent = d.enabled && d.path ? `Saved in ${d.path}` : "";
    show($("#req-table"), !d.enabled ? empty("The log is off", "Turn on Keep a log to see requests here.") : !(d.events || []).length ? empty("No requests yet", "New ones show up by themselves.") : table("Requests", ["Time", "Model", "Account", "Result", "#Took", "Preview"], d.events.map((e) => html`<tr><td style="white-space:nowrap">${time(e.time)}</td><td>${e.model}<p class="muted"><code>${e.path || e.protocol}</code></p></td><td>${e.accountId}${e.quotaHint && html`<p class="muted">${e.quotaHint}</p>`}</td><td class="wide">${result(e)}</td><td class="num" style="white-space:nowrap">${count(e.durationMs)} ms</td><td class="wide muted">${e.preview}</td></tr>`)));
  };
  box.addEventListener("change", () => busy(box, async () => { try { await api("/admin/settings", "POST", { requestLog: box.checked }); toast(box.checked ? "Log is on" : "Log is off", "ok"); } finally { await load(); } }));
  await load();
  const timer = setInterval(() => { if (!here()) clearInterval(timer); else if (!document.hidden) load().catch(() => {}); }, 4000);
}

// ---- Settings
async function settings(root, here) {
  show(root, html`${heading("Settings")}${loading}`);
  const d = await api("/admin/settings");
  if (!here()) return;
  const catalog = d.catalog || {};
  show(root, html`${heading("Settings")}
    <section aria-labelledby="se-who"><h2 id="se-who">Who can connect</h2><div class="panel"><p>${d.loopback ? html`Only this computer, at <code>${d.bind}:${d.port}</code>.` : html`Other devices on your network, at <code>${d.bind}:${d.port}</code>.`}</p>
      <p class="muted">${d.adminTokenRequired ? "This page needs the admin token." : "This page needs no password, because only this computer can open it."} To allow other devices, set an admin token and start peaproxy with <code>--allow-lan</code>.</p>
      <form class="fields" id="token-form" style="margin-top:1rem"><label>Admin token<input id="ui-token" type="password" autocomplete="off" /><small>Saved in this browser only.</small></label><div class="row" style="margin-top:0"><button class="btn quiet">Save token</button></div></form></div></section>
    <section aria-labelledby="se-files"><h2 id="se-files">Files and keys</h2><div class="panel"><p>Config file</p>${copyLine(d.configPath || "Not saved to a file", "the config path")}
      <p style="margin-top:1rem">Keys are kept in: <strong id="secret-backend">${d.secretBackend || "file"}</strong></p><p class="muted">${d.secretBackendNote}</p></div></section>
    <section aria-labelledby="se-log"><h2 id="se-log">Request log</h2><div class="panel"><p>${d.requestLog ? "On" : "Off"}. Turn it on or off on the <a href="#requests">Requests page</a>. Usage is counted either way.</p></div></section>
    <section aria-labelledby="se-models"><h2 id="se-models">Your model changes</h2><div class="panel"><p>${plural((catalog.pin || []).length, "pinned", "pinned")}, ${plural(Object.keys(catalog.rename || {}).length, "renamed", "renamed")}, ${plural((d.hide?.models || []).length, "hidden", "hidden")}. Change them on the <a href="#models">Models page</a>.</p>
      <p class="muted">${d.listingOnlyHide === false ? "Hidden models are also blocked." : "Hidden models still work if an app asks for them by name."}</p></div></section>
    <section><details><summary>All settings as JSON (no keys)</summary><pre>${JSON.stringify(d, null, 2)}</pre></details></section>`);
  $("#ui-token").value = localStorage.getItem(TOKEN_KEY) || "";
  $("#token-form").addEventListener("submit", (e) => { e.preventDefault(); localStorage.setItem(TOKEN_KEY, $("#ui-token").value); toast("Token saved in this browser", "ok"); });
}

// ---- The parts around the page
async function frame() {
  let d;
  try { d = await (await fetch("/healthz")).json(); } catch { return; }
  $("#version").textContent = d.version ? `Version ${String(d.version).replace(/^v/, "").replace(/-0\.\d{14}-/, " ")}` : "";
  const banner = $("#lan-banner");
  banner.hidden = !d.lanWarning && !d.adminTokenRequired;
  if (banner.hidden) return;
  show(banner, html`<p><strong>Other devices on your network can reach peaproxy</strong> at ${d.bind}:${d.port}. Never open it to the internet.</p>
    <form class="row"><label>Admin token<input id="banner-token" type="password" autocomplete="off" /></label><button class="btn quiet" style="align-self:end">Save token</button></form>`);
  $("#banner-token").value = localStorage.getItem(TOKEN_KEY) || "";
  $("form", banner).addEventListener("submit", (e) => { e.preventDefault(); localStorage.setItem(TOKEN_KEY, $("#banner-token").value); toast("Token saved in this browser", "ok"); open(); });
}

document.addEventListener("click", (e) => {
  $("#toasts").replaceChildren(); // A new action makes older messages stale.
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.copy !== undefined) copy(b.dataset.copy, b.dataset.what);
  else if (b.dataset.add !== undefined) busy(b, () => addAccount(b.dataset.add));
  else if (b.dataset.reload !== undefined) open();
  else if (b.dataset.oauth) signIn(b.dataset.oauth);
  else if (b.dataset.signin) { location.hash = "accounts"; signIn(b.dataset.signin); }
  else if (b.dataset.remove) busy(b, async () => {
    const id = b.dataset.remove;
    if (!(await ask(`Remove ${id}?`, "Its models stop working here. Your account with the provider stays as it is.", "Remove"))) return;
    await api(`/admin/accounts/${encodeURIComponent(id)}`, "DELETE");
    toast(`Removed ${id}`, "ok");
    open(true);
  });
  else if (b.id === "probe") busy(b, async () => { await api("/admin/health/probe", "POST"); toast("Checked all accounts", "ok"); open(); });
});
$(".skip-link").addEventListener("click", (e) => { e.preventDefault(); $("#page").focus(); });
addEventListener("hashchange", () => open(true));
frame();
open();
