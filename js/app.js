/* Klutchy — prototype. Everything is stored on this device:
   accounts, follows, notifications and messages in localStorage, video files in IndexedDB.
   A real launch needs a server for these; the data shapes below are the ones it would store. */
"use strict";

/* ================= utils ================= */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace(".0", "") + " M" : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(".0", "") + " k" : String(n);
const hash = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const icon = n => `<svg><use href="#i-${n}"/></svg>`;
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ Math.random() * 16 >> c / 4).toString(16));

/* ================= server (Supabase) ================= */
const CFG = window.RESPAWN_CONFIG || {};
const CLOUD = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);
let cloud = null;
function errMsg(e) {
  const m = String(e?.message || e || "");
  if (m.includes("hype_limit")) return "Plus de Hype aujourd'hui. Tu en récupères 3 demain";
  if (m.includes("own_clip")) return "Tu ne peux pas hyper ton propre clip";
  if (m.includes("profiles_handle_key") || m.includes("duplicate key")) return "Ce nom d'utilisateur est déjà pris";
  if (m.includes("Invalid login")) return "Email ou mot de passe incorrect";
  if (m.includes("already registered")) return "Un compte existe déjà avec cet email";
  if (m.includes("Password should")) return "Mot de passe trop court (6 caractères minimum)";
  if (m.includes("Email not confirmed")) return "Confirme ton email avant de te connecter";
  if (m.includes("exceeded the maximum") || m.includes("too large")) return "Fichier trop lourd (50 Mo maximum)";
  if (m.includes("Failed to fetch") || m.includes("NetworkError")) return "Pas de connexion, réessaie";
  return "Ça n'a pas marché, réessaie";
}
// Optimistic write: the screen already changed; if the server refuses, undo and say why.
function remote(p, undo) { if (!cloud || !p) return; Promise.resolve(p).catch(e => { console.warn(e); undo && undo(); toast(errMsg(e)); afterSync(); }); }
const DAY = 864e5;
const loadScript = src => new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.async = true; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.58.0/dist/umd/supabase.min.js";
const HLS_JS = "https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js";
function ago(ts) { const s = (Date.now() - ts) / 1000; if (s < 60) return "à l'instant"; if (s < 3600) return Math.floor(s / 60) + " min"; if (s < 86400) return Math.floor(s / 3600) + " h"; if (s < 604800) return Math.floor(s / 86400) + " j"; return new Date(ts).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }); }
const hhmm = ts => new Date(ts).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 2200); }
function cropImage(file, W, H) {
  return new Promise((res, rej) => {
    if (!file || !file.type.startsWith("image/")) return rej();
    const img = new Image();
    img.onload = () => { const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const x = cv.getContext("2d");
      const s = Math.max(W / img.width, H / img.height), w = img.width * s, h = img.height * s; x.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      URL.revokeObjectURL(img.src); res(cv.toDataURL("image/jpeg", .85)); };
    img.onerror = rej; img.src = URL.createObjectURL(file);
  });
}

/* ================= storage ================= */
const store = {
  get(k, d) { try { const v = localStorage.getItem("rsp." + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("rsp." + k, JSON.stringify(v)); return true; } catch (e) { toast("Stockage plein sur cet appareil"); return false; } },
};
const db = (() => {
  let p = null;
  const open = () => p || (p = new Promise((res, rej) => { try { const r = indexedDB.open("respawn-v2", 1); r.onupgradeneeded = () => r.result.createObjectStore("clips", { keyPath: "id" }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }));
  const run = (mode, fn) => open().then(d => new Promise((res, rej) => { const tx = d.transaction("clips", mode), q = fn(tx.objectStore("clips")); tx.oncomplete = () => res(q && q.result); tx.onerror = () => rej(tx.error); }));
  return { all: () => run("readonly", s => s.getAll()).catch(() => []), put: c => run("readwrite", s => s.put(c)).catch(() => {}), del: id => run("readwrite", s => s.delete(id)).catch(() => {}) };
})();
const persistClip = c => { if (c.demo) return DEMO.save(c); if (cloud) return; const { src, ...rec } = c; db.put(rec); };
const thumbMedia = c => c.poster ? `<img src="${c.poster}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">` : c.demo ? `<img src="${c.poster}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">` : `<video src="${c.src}#t=0.5" muted preload="metadata"></video>`;
const likeCount = c => (c.likesBase || 0) + (c.likes || []).length;

/* ================= catalogue ================= */
let CATALOG = []; // filled at boot from assets/games.json (≈1000 games, each with a cover)
const CATS = [
  { id: "clutch", name: "Clutch" }, { id: "funny", name: "Drôle" }, { id: "tips", name: "Astuce" },
  { id: "fail", name: "Fail" }, { id: "speed", name: "Speedrun" }, { id: "skill", name: "Technique" },
];
const PLATFORMS = [
  { k: "psn", label: "PSN", c: "#0070d1", ph: "ID en ligne PSN" },
  { k: "xbox", label: "XBOX", c: "#107c10", ph: "Gamertag" },
  { k: "steam", label: "STEAM", c: "#2a475e", ph: "Pseudo Steam" },
  { k: "switch", label: "SWITCH", c: "#e60012", ph: "SW-0000-0000-0000" },
  { k: "epic", label: "EPIC", c: "#3a3a3a", ph: "Pseudo Epic" },
  { k: "riot", label: "RIOT", c: "#d13639", ph: "Pseudo#TAG" },
  { k: "discord", label: "DISCORD", c: "#5865f2", ph: "Pseudo Discord" },
];

/* ================= state ================= */
const S = {
  users: store.get("users", []),
  session: store.get("session", null),
  follows: store.get("follows", []),          // {from,to,at}
  notifs: store.get("notifs", []),            // {id,to,from,type,clipId,cmId,text,at,read}
  convos: store.get("convos", []),            // {id,group,name,members,msgs:[{id,u,t,at,clipId,sys}],read:{uid:ts},last}
  games: store.get("games", []),              // games created by players
  taste: store.get("taste", {}),              // uid -> {games:{},cats:{}}
  saved: store.get("saved", {}),              // uid -> [clipId]
  clips: [],
  view: "feed", prev: "feed",
  filter: null, ex: { games: [], cats: [] }, single: null,
  profileUid: null, profileTab: "clips",
  convId: null, actFilter: "all",
  muted: true,
};
// In cloud mode the server is the source of truth: only the per-device taste is kept locally.
const local = (k, v) => cloud ? true : store.set(k, v);
const save = {
  users: () => local("users", S.users.filter(u => !u.demo)), follows: () => local("follows", S.follows), notifs: () => local("notifs", S.notifs),
  convos: () => local("convos", S.convos), games: () => local("games", S.games), taste: () => store.set("taste", S.taste), saved: () => local("saved", S.saved),
};
const me = () => S.users.find(u => u.id === S.session) || null;
const GONE = { id: "gone", name: "Compte supprimé", handle: "supprime", tags: {} };
const userById = id => S.users.find(u => u.id === id) || GONE;
const allGames = () => S.games.length ? [...S.games, ...CATALOG] : CATALOG;
const GAME_IDX = new Map();
const gameById = id => GAME_IDX.get(id) || S.games.find(g => g.id === id) || { id, name: "Jeu", genre: "" };
const catById = id => CATS.find(c => c.id === id) || { name: id };
const clipById = id => S.clips.find(c => c.id == id);
const allFollows = () => DEMO.follows.length ? S.follows.concat(DEMO.follows, DEMO.myFollows()) : S.follows;
const isFollowing = (a, b) => allFollows().some(f => f.from === a && f.to === b);
const followers = uid => allFollows().filter(f => f.to === uid).length;
const followingCount = uid => allFollows().filter(f => f.from === uid).length;
const isDemo = id => !!userById(id).demo;
const vb = u => u?.verified ? `<svg class="vbadge" viewBox="0 0 24 24" aria-label="Compte certifié"><path d="M12 1.8l2.5 1.9 3.1-.2 1 3 2.6 1.8-1 3 1 3-2.6 1.8-1 3-3.1-.2-2.5 1.9-2.5-1.9-3.1.2-1-3-2.6-1.8 1-3-1-3 2.6-1.8 1-3 3.1.2z"/><path d="M8 12.4l2.7 2.7L16.3 9.4" fill="none" stroke="#0b0b0d" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>` : "";
const mySaved = () => new Set(S.saved[S.session] || []);
const myTaste = () => { const t = (S.taste[S.session] ||= { games: {}, cats: {} }); t.tags ||= {}; return t; };


/* ================= starter content =================
   Starter accounts post short vertical clips (with their original sound) cut from official gameplay footage,
   hosted with the site (assets/clips) so they start at once.
   About half are there on first launch, the rest appear one by one over ~10 days.
   Counters start at zero: only real interactions count. They stay on this device.
   Turn off with demo:false in js/config.js. */
const isDemoId = id => typeof id === "string" && id.startsWith("d_");
const DEMO = {
  on: CFG.demo !== false,
  users: [], follows: [], pending: [], visible: [],
  state: store.get("demoState", {}),
  myF: store.get("demoFollows", []),
  myFollows() { return this.myF; },
  follow(uid, on) {
    this.myF = this.myF.filter(f => !(f.from === S.session && f.to === uid));
    if (on) this.myF.push({ from: S.session, to: uid, at: Date.now() });
    store.set("demoFollows", this.myF);
  },
  save(c) {
    this.state[c.id] = { likes: c.likes.filter(u => !isDemoId(u)), hypes: c.hypes.filter(h => !isDemoId(h.u)), cm: c.cm.filter(m => !isDemoId(m.u)),
      cmLikes: Object.fromEntries(c.cm.filter(m => (m.likes || []).length).map(m => [m.id, m.likes])) };
    store.set("demoState", this.state);
  },
  async load() {
    if (!this.on) return [];
    let d; try { d = await (await fetch("assets/demo.json")).json(); } catch (e) { return []; }
    let epoch = store.get("clipEpoch", 0); if (!epoch) { epoch = Date.now(); store.set("clipEpoch", epoch); }
    const now = Date.now();
    this.users = d.users.map(u => ({ ...u, avatar: "", created: epoch - 30 * DAY }));
    this.follows = d.follows.map(([from, to]) => ({ from, to, at: epoch - 20 * DAY, demo: true }));
    const all = d.clips.map(x => {
      const created = epoch + x.offsetH * 36e5, st = this.state[x.id] || {};
      const cm = (st.cm || []).slice();
      cm.forEach(m => { if (st.cmLikes?.[m.id]) m.likes = st.cmLikes[m.id]; });
      return { id: x.id, uid: x.uid, game: x.game, cat: x.cat, cap: x.cap, demo: true, src: `assets/clips/${x.f}.mp4`, poster: `assets/clips/${x.f}.jpg`, created,
        likes: st.likes || [], cm: cm.sort((a, b) => b.at - a.at), hypes: st.hypes || [] };
    });
    this.pending = all.filter(c => c.created > now).sort((a, b) => a.created - b.created);
    this.visible = all.filter(c => c.created <= now);
    return this.visible;
  },
  release() { const now = Date.now(), out = []; while (this.pending.length && this.pending[0].created <= now) out.push(this.pending.shift()); this.visible.push(...out); return out; },
};
// new demo clips show up while the app is open: a small pill at the top of the feed
setInterval(() => {
  if (!me()) return; const out = DEMO.release(); if (!out.length) return;
  S.clips.push(...out);
  if (["feed", "following"].includes(S.view)) { const pill = $("#newPill"); pill.textContent = `${out.length} nouveau${out.length > 1 ? "x" : ""} clip${out.length > 1 ? "s" : ""}`; pill.classList.add("show"); }
}, 30000);

/* ================= video player =================
   User clips are plain files. Demo clips are HLS streams: Safari plays them natively, other browsers via hls.js.
   Only the clip on screen streams; it loops between its start and end marks. */
const Player = {
  attach(v, c) {
    if (!c) return;
    if (c.start != null && !v._seg) {
      v._seg = true;
      v.addEventListener("timeupdate", () => { if (v.currentTime >= c.end || v.currentTime < c.start - 1) v.currentTime = c.start; });
      v.addEventListener("loadedmetadata", () => { if (v.currentTime < c.start) v.currentTime = c.start; });
    }
    if (!c.hls || v._on) return;
    v._on = true; v.autoplay = true;
    const pl = v.closest(".player"); pl?.classList.add("loading");
    const ready = () => { pl?.classList.remove("loading"); clearTimeout(v._slow); };
    if (!v._wired) {
      v._wired = true;
      v.addEventListener("playing", () => { ready(); pl?.classList.remove("is-paused"); });
      ["canplay", "loadeddata"].forEach(ev => v.addEventListener(ev, () => { ready(); if (v.paused) v.play().catch(() => pl?.classList.add("is-paused")); }));
      v.addEventListener("error", () => { ready(); pl?.classList.add("is-paused"); });
    }
    clearTimeout(v._slow);
    v._slow = setTimeout(() => { if (pl?.classList.contains("loading")) { pl.classList.remove("loading"); pl.classList.add("is-paused"); } }, 10000);
    if (v.canPlayType("application/vnd.apple.mpegurl")) v.src = c.hls + "#t=" + c.start;
    else (window.Hls ? Promise.resolve() : (Player._lib ||= loadScript(HLS_JS))).then(() => {
      if (!v._on || !window.Hls?.isSupported()) return ready();
      const h = new Hls({ startPosition: c.start, maxBufferLength: 10, capLevelToPlayerSize: true, startLevel: 2 });
      h.loadSource(c.hls); h.attachMedia(v); v._hls = h;
      h.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => { ready(); pl?.classList.add("is-paused"); }));
      h.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) { ready(); pl?.classList.add("is-paused"); } });
    }).catch(ready);
  },
  detach(v) {
    if (!v._on) return; v._on = false; v.autoplay = false; clearTimeout(v._slow);
    if (v._hls) { v._hls.destroy(); v._hls = null; }
    v.removeAttribute("src"); v.load();
  },
};

/* ================= render helpers ================= */
function avatar(u, size = 34) {
  return `<span class="av" style="--s:${size}px;--h:${u.hue ?? hash(u.id) % 360}">${u.avatar ? `<img src="${u.avatar}" alt="">` : esc((u.name || u.handle || "?")[0].toUpperCase())}</span>`;
}
function art(g) {
  return `<span class="ga" style="--h:${hash(g.name) % 360}"><b>${esc(g.name)}</b>${g.genre ? `<small>${esc(g.genre)}</small>` : ""}</span>` +
    (g.cover ? `<img class="gimg" src="${g.cover}" alt="" loading="lazy" decoding="async" onload="this.classList.add('ld')" onerror="this.remove()">` : "");
}
function coverHTML(g, on, check = true) {
  const flag = g.custom ? '<span class="flag">Ajouté</span>' : g.isNew ? '<span class="flag new">Nouveau</span>' : "";
  return `<button class="cover ${on ? "on" : ""}" data-id="${g.id}" title="${esc(g.name)}"><span class="art">${check ? '<span class="ck"></span>' : ""}${flag}${art(g)}</span><span class="name">${esc(g.name)}</span></button>`;
}
const addCardHTML = () => `<button class="cover add" data-add><span class="art"><span>${icon("plus")}Ton jeu n'est pas là ?</span></span><span class="name">Ajouter un jeu</span></button>`;
const hoverable = matchMedia("(hover: hover)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches;
function tilt(el) {
  if (!hoverable || el.dataset.tilt) return; el.dataset.tilt = 1;
  el.addEventListener("pointermove", e => { const c = e.target.closest(".cover:not(.add)"); if (!c) return; const a = c.querySelector(".art"), r = a.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    a.style.setProperty("--ry", ((x - .5) * 26).toFixed(1) + "deg"); a.style.setProperty("--rx", ((.5 - y) * 26).toFixed(1) + "deg"); a.style.setProperty("--mx", x * 100 + "%"); a.style.setProperty("--my", y * 100 + "%"); });
  el.addEventListener("pointerout", e => { const c = e.target.closest(".cover"); if (c && !c.contains(e.relatedTarget)) { const a = c.querySelector(".art"); a.style.setProperty("--rx", "0deg"); a.style.setProperty("--ry", "0deg"); } });
}
function searchGames(q) { const n = norm(q.trim()); return n ? allGames().filter(g => norm(g.name).includes(n) || norm(g.genre).includes(n)) : allGames(); }
function searchUsers(q, exclude = []) { const n = norm(q.trim().replace(/^@/, "")); return S.users.filter(u => !exclude.includes(u.id) && (!n || norm(u.name).includes(n) || norm(u.handle).includes(n))); }
function chipCats(el, sel, onToggle, single) {
  el.innerHTML = CATS.map(i => `<button class="chip ${sel.includes(i.id) ? "on" : ""}" data-id="${i.id}">${i.name}</button>`).join("");
  el.onclick = e => { const b = e.target.closest(".chip"); if (!b) return; if (single) el.querySelectorAll(".chip").forEach(x => x.classList.toggle("on", x === b)); else b.classList.toggle("on"); onToggle(b.dataset.id); };
}
const toggleIn = (arr, id) => { const i = arr.indexOf(id); i < 0 ? arr.push(id) : arr.splice(i, 1); };
function open(id) { $("#" + id).classList.add("open"); }
function close(id) { $("#" + id).classList.remove("open"); }

/* ================= notifications ================= */
function notify(to, type, extra = {}) {
  if (cloud || !to || to === S.session) return; // the server creates notifications itself
  // a like/hype toggled off and on again replaces the old one instead of stacking
  if (["like", "hype", "follow"].includes(type)) S.notifs = S.notifs.filter(n => !(n.to === to && n.from === S.session && n.type === type && n.clipId == extra.clipId));
  S.notifs.unshift({ id: newId("n"), to, from: S.session, type, at: Date.now(), read: false, ...extra });
  S.notifs = S.notifs.slice(0, 500); save.notifs();
}
function unnotify(to, type, clipId) { if (cloud) return; S.notifs = S.notifs.filter(n => !(n.to === to && n.from === S.session && n.type === type && n.clipId == clipId)); save.notifs(); }
const unreadNotifs = () => S.notifs.filter(n => n.to === S.session && !n.read).length;
const convUnread = c => { const l = c.msgs[c.msgs.length - 1]; return l && l.u !== S.session && !l.sys && l.at > (c.read[S.session] || 0); };
const myConvos = () => S.convos.filter(c => c.members.includes(S.session)).sort((a, b) => b.last - a.last);
function renderBadges() {
  const n = unreadNotifs(), m = myConvos().filter(convUnread).length;
  $$('[data-badge="notif"]').forEach(b => b.textContent = n || "");
  $$('[data-badge="msg"]').forEach(b => b.textContent = m || "");
  $$('[data-badge="all"]').forEach(b => b.textContent = (n + m) || "");
}

/* ================= taste & ranking ================= */
function learn(c, amount) {
  const t = myTaste();
  t.games[c.game] = Math.max(-5, Math.min(40, (t.games[c.game] || 0) + amount));
  t.cats[c.cat] = Math.max(-5, Math.min(40, (t.cats[c.cat] || 0) + amount * .7));
  // genres and tags too, so liking one shooter also brings other shooters
  for (const tg of (gameById(c.game).tags || []).slice(0, 4)) t.tags[tg] = Math.max(-5, Math.min(30, (t.tags[tg] || 0) + amount * .35));
  save.taste(); renderTaste();
}
const hypeScore = c => (c.hypes || []).reduce((s, h) => s + Math.exp(-(Date.now() - h.at) / (48 * 36e5)), 0);
/* every launch (and every return after a while) gets a new mix, and clips you already watched sink for a couple of days */
let SESSION = Math.floor(Math.random() * 1e9);
const SEEN = store.get("seen", {});
function markSeen(id) {
  SEEN[id] = Date.now(); clearTimeout(markSeen.t);
  markSeen.t = setTimeout(() => { const cut = Date.now() - 7 * DAY; for (const k in SEEN) if (SEEN[k] < cut) delete SEEN[k]; store.set("seen", SEEN); }, 1500);
}
/* tapping "Pour toi" always reloads the feed and starts on a different clip than the one on screen */
let lastTop = null, wantFresh = false;
function freshFeed() { if (active) markSeen(active.dataset.id); SESSION = Math.floor(Math.random() * 1e9); wantFresh = true; }
function reshuffle() { SESSION = Math.floor(Math.random() * 1e9); if (S.view === "feed") renderFeed(); }
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 10 * 60e3 && me()) reshuffle();
});
function forYou(list) {
  const t = myTaste(), now = Date.now();
  const tagScore = g => Math.max(-3, Math.min(8, (g.tags || []).slice(0, 4).reduce((s, tg) => s + (t.tags[tg] || 0), 0) * .25));
  const pop = g => g.rank != null ? Math.max(0, 1.8 - g.rank / 110) : 0;  // big games the community plays most get a small head start
  const score = c => { const g = gameById(c.game); return (t.games[c.game] || 0) * .6 + (t.cats[c.cat] || 0) * .45 + tagScore(g) + pop(g) + hypeScore(c) * 3 + Math.min(4, Math.log10(1 + likeCount(c)))
    + (isFollowing(S.session, c.uid) ? 1.5 : 0) + 2.5 * Math.exp(-(now - c.created) / 1000 / 3600 / 48) + (hash(c.id + ":" + SESSION) % 1000) / 1000 * 4.5
    - (SEEN[c.id] ? 6 * Math.exp(-(now - SEEN[c.id]) / (2 * DAY)) : 0); };
  const pool = list.map(c => ({ c, s: score(c) })).sort((a, b) => b.s - a.s).map(x => x.c), out = [];
  while (pool.length) { const l = out[out.length - 1], l2 = out[out.length - 2]; let i = pool.findIndex(c => !l || (c.game !== l.game && (!l2 || c.game !== l2.game))); if (i < 0) i = 0; out.push(pool.splice(i, 1)[0]); }
  return out;
}
function renderTaste() {
  const t = myTaste(), rows = [...Object.entries(t.games).map(([k, v]) => ({ n: gameById(k).name, v, k: "Jeu" })), ...Object.entries(t.cats).map(([k, v]) => ({ n: catById(k).name, v, k: "Type" }))].filter(r => r.v > .5).sort((a, b) => b.v - a.v).slice(0, 5);
  const max = rows[0]?.v || 1;
  $("#taste").innerHTML = rows.length ? rows.map(r => `<div><span>${esc(r.n)}</span><small>${r.k}</small><i style="--w:${Math.round(r.v / max * 100)}%"></i></div>`).join("") : `<p class="note">Rien pour l'instant. Regarde des clips jusqu'au bout, like, hype et garde : ton feed s'adapte tout seul.</p>`;
  $("#tasteReset").classList.toggle("hidden", !rows.length);
}
$("#tasteReset").onclick = () => { S.taste[S.session] = { games: {}, cats: {} }; save.taste(); renderTaste(); toast("Ton feed repart de zéro"); };
function renderSuggest() {
  const others = S.users.filter(u => u.id !== S.session && !isFollowing(S.session, u.id)).sort((a, b) => followers(b.id) - followers(a.id)).slice(0, 5);
  $("#suggest").innerHTML = others.length ? others.map(u => `<div class="urow" data-user="${u.id}" style="cursor:pointer">${avatar(u, 36)}<span class="t">${esc(u.name)}${vb(u)}<small>@${esc(u.handle)}</small></span><button class="btn sec sm" data-follow="${u.id}">Suivre</button></div>`).join("")
    : `<p class="note">Personne d'autre pour l'instant. Les joueurs qui s'inscrivent apparaîtront ici.</p>`;
}
function renderMe() {
  const u = me(); if (!u) return;
  $("#meCard").innerHTML = `${avatar(u, 36)}<span>${esc(u.name)}<small>@${esc(u.handle)}</small></span>`;
}

/* ================= feed ================= */
function feedList() {
  const all = S.clips;
  if (S.view === "single") { const c = clipById(S.single); return c ? [c] : []; }
  if (S.view === "following") return all.filter(c => isFollowing(S.session, c.uid)).sort((a, b) => b.created - a.created);
  if (S.view === "results") { const f = S.filter; return all.filter(c => (!f.games.length || f.games.includes(c.game)) && (!f.cats.length || f.cats.includes(c.cat))).sort((a, b) => b.created - a.created); }
  return forYou(all).slice(0, 90);
}
// clip rank: Hype makes a clip climb, like loot rarity
const TIERS = [["commun", "Commun", 0], ["rare", "Rare", 1], ["epique", "Épique", 5], ["legendaire", "Légendaire", 15]];
function tierOf(c) { const h = (c.hypes || []).length; let t = TIERS[0]; for (const x of TIERS) if (h >= x[2]) t = x; return t; }
const BUBBLE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>`;
function clipHTML(c) {
  const g = gameById(c.game), u = userById(c.uid), mine = c.uid === S.session, liked = (c.likes || []).includes(S.session), hyped = (c.hypes || []).some(h => h.u === S.session), hc = (c.hypes || []).length, t = tierOf(c), nc = (c.cm || []).length;
  return `<section class="clip t-${t[0]}" data-id="${c.id}">
    <div class="player${c.demo ? " portrait" : ""}">
      <canvas class="fill" width="48" height="27" aria-hidden="true"></canvas>
      ${c.demo ? `<video data-src="${c.src}" poster="${c.poster}" ${S.muted ? "muted" : ""} loop playsinline preload="none"></video>` : `<video src="${c.src}" ${c.poster ? `poster="${c.poster}"` : ""} ${S.muted ? "muted" : ""} loop playsinline preload="metadata"></video>`}
      <div class="shade"></div>
      <div class="ctop"><span class="tier" title="La Hype fait monter le clip de rang">${TIERS.map((x, i) => `<i class="${i <= TIERS.indexOf(t) ? "on" : ""}"></i>`).join("")}<b>${t[1]}</b></span><button class="gchip" data-game="${g.id}"><span class="mini">${art(g)}</span><span class="gn">${esc(g.name)}</span></button></div>
      <button class="sound" data-sound aria-label="Son">${icon(S.muted ? "muted" : "sound")}</button>
      <span class="paused-ic">${icon("play")}</span>
      <div class="cbot">
        <div class="meta">
          <div class="who"><button class="u" data-user="${u.id}">${avatar(u, 26)}<span>@${esc(u.handle)}${vb(u)}</span></button>${mine || u === GONE ? "" : `<button class="follow-btn ${isFollowing(S.session, u.id) ? "on" : ""}" data-follow="${u.id}">${isFollowing(S.session, u.id) ? "Abonné" : "Suivre"}</button>`}</div>
          ${c.cap ? `<p class="cap">${esc(c.cap)}</p>` : ""}
          <div class="stats">${fmt(c.views || 0)} vues · ${fmt(likeCount(c))} ♥ · ${fmt(hc)} hype</div>
        </div>
        <div class="acts">
          <button data-like class="${liked ? "liked" : ""}" aria-label="J'aime"><span class="ic">${icon("heart")}</span></button>
          <button data-comments aria-label="${nc} commentaire${nc > 1 ? "s" : ""}"><span class="ic bub">${BUBBLE}<b>${nc > 999 ? fmt(nc) : nc}</b></span></button>
          <button data-hype class="${hyped ? "hyped" : ""}" aria-label="Hype"><span class="ic">${icon("bolt")}</span></button>
          <button class="x ${mySaved().has(c.id) ? "saved" : ""}" data-save aria-label="Garder"><span class="ic">${icon("save")}</span></button>
          <button class="x" data-share aria-label="Partager"><span class="ic">${icon("share")}</span></button>
          ${mine ? `<button class="x" data-del aria-label="Supprimer"><span class="ic">${icon("trash")}</span></button>` : ""}
          <button data-more aria-label="Plus d'actions"><span class="ic">${icon("dots")}</span></button>
        </div>
      </div>
      <div class="bar" data-seek><i></i><span class="seek-t"></span></div>
    </div>
  </section>`;
}
function emptyHTML() {
  if (S.view === "following") return `<div class="empty"><h2>Personne à suivre pour l'instant</h2><p>Abonne-toi à des joueurs depuis leurs clips ou leur profil, leurs clips arriveront ici.</p><button class="btn primary" data-view="explore">Trouver des joueurs</button></div>`;
  if (S.view === "results") return `<div class="empty"><h2>Aucun clip pour ce choix</h2><p>Personne n'a encore posté ce genre de moment. Lance-toi, ou élargis ta recherche.</p><div class="row" style="justify-content:center"><button class="btn ghost" data-view="explore">Modifier</button><button class="btn primary" data-action="upload">Publier un clip</button></div></div>`;
  if (S.view === "single") return `<div class="empty"><h2>Ce clip n'existe plus</h2><p>Il a été supprimé par son auteur.</p></div>`;
  return `<div class="empty"><h2>Le feed attend ton premier clip</h2><p>Un clutch, un fail, une astuce, ton plus beau but. Poste-le et il apparaît ici, mélangé avec ceux des autres.</p><button class="btn primary" data-action="upload">Publier un clip</button>
    <h4>Les jeux du moment</h4><div class="covers" id="emptyCovers">${allGames().slice(0, 5).map(g => coverHTML(g, false, false)).join("")}${addCardHTML()}</div></div>`;
}

let active = null, seenAt = 0;
function leaveClip(el) {
  if (!el || !seenAt) return; const c = clipById(el.dataset.id), v = el.querySelector("video"); if (!c || !v || !v.duration) { seenAt = 0; return; }
  const secs = (performance.now() - seenAt) / 1000, r = secs / v.duration; seenAt = 0;
  if (c.uid === S.session) return;
  if (r >= 1.6) learn(c, 2); else if (r >= .8) learn(c, 1); else if (secs < 1.5) learn(c, -.4);
}
const io = new IntersectionObserver(es => es.forEach(e => {
  const v = e.target.querySelector("video"); if (!v) return;
  if (e.isIntersecting && e.intersectionRatio > .6) { arm(v); arm(e.target.nextElementSibling?.querySelector("video"), true); countView(e.target); if (active && active !== e.target) leaveClip(active); active = e.target; seenAt = performance.now(); v.muted = S.muted; Player.attach(v, clipById(e.target.dataset.id)); e.target.classList.add("on");
    const ok = () => e.target.querySelector(".player").classList.remove("is-paused");
    v.play().then(ok).catch(() => { if (!v.muted) { v.muted = true; S.muted = true; $$("[data-sound]").forEach(x => x.innerHTML = icon("muted")); v.play().then(ok).catch(() => {}); } }); }
  else { v.pause(); e.target.classList.remove("on"); Player.detach(v); if (active === e.target) { leaveClip(active); active = null; } }
}), { threshold: [.6] });

// a view counts once per clip and per session, after 2 seconds on screen (not your own clips)
const VIEWED = new Set();
function countView(el) {
  const id = el.dataset.id; clearTimeout(countView.t);
  countView.t = setTimeout(() => { const c = clipById(id); if (c && active === el) markSeen(id); if (!c || active !== el || VIEWED.has(id) || c.uid === S.session || c.demo) return; VIEWED.add(id); c.views = (c.views || 0) + 1; cloud?.view(id); }, 2000);
}
// clips hosted with the site load only near the screen: the one shown, plus the next one in advance
function arm(v, ahead) { if (!v?.dataset.src || v.getAttribute("src")) return; v.preload = "auto"; v.src = v.dataset.src; if (ahead) v.load(); }
/* sound: browsers start videos muted; the first touch turns sound on (unless the user switched it off before) */
function setMuted(m) {
  S.muted = m; $$(".feed video").forEach(x => x.muted = m); $$("[data-sound]").forEach(x => x.innerHTML = icon(m ? "muted" : "sound"));
  const v = active?.querySelector("video"); if (v && !m && v.paused) v.play().catch(() => {});
}
["pointerdown", "touchend", "keydown"].forEach(ev => addEventListener(ev, function first(e) {
  if (e.target.closest?.("[data-sound]")) return;
  if (store.get("soundPref", "on") === "on" && S.muted) setMuted(false);
  ["pointerdown", "touchend", "keydown"].forEach(x => removeEventListener(x, first, true));
}, true));
function renderFeed() {
  $("#newPill")?.classList.remove("show");
  const feed = $("#feed"), list = feedList();
  if (S.view === "feed") {
    const cur = active?.dataset.id;
    if (wantFresh && list.length > 1) { for (const id of [cur, lastTop]) { const i = list.findIndex(c => c.id === id); if (i >= 0 && i < 2) list.push(...list.splice(i, 1)); } }
    if (wantFresh) { feed.classList.remove("refresh"); void feed.offsetWidth; feed.classList.add("refresh"); }
    wantFresh = false; lastTop = list[0]?.id ?? null;
  }
  if (active) leaveClip(active); io.disconnect(); active = null;
  feed.classList.toggle("filtered", S.view === "results" || S.view === "single");
  feed.innerHTML = list.length ? list.map(clipHTML).join("") : emptyHTML();
  feed.scrollTop = 0;
  feed.querySelectorAll(".clip").forEach(el => {
    io.observe(el);
    const v = el.querySelector("video"), pl = el.querySelector(".player");
    v.addEventListener("loadedmetadata", () => { if (v.videoHeight > v.videoWidth) pl.classList.add("portrait"); else pl.classList.add("land"); });
    v.addEventListener("loadeddata", () => paintFill(el)); v.addEventListener("seeked", () => paintFill(el));
  });
  const ec = $("#emptyCovers"); if (ec) { tilt(ec); ec.onclick = e => { if (e.target.closest("[data-add]")) return openAddGame(id => openUpload(id)); const c = e.target.closest(".cover"); if (c) openUpload(c.dataset.id); }; }
}
function popBtn(c, k, on) { if (on) $(`#feed .clip[data-id="${c.id}"] [data-${k}]`)?.classList.add("pop"); }
function refreshClip(c) { // re-render one clip in place without losing scroll
  const el = $(`#feed .clip[data-id="${c.id}"]`); if (!el) return;
  const n = new DOMParser().parseFromString(clipHTML(c), "text/html").querySelector(".clip"), was = TIERS.findIndex(x => el.classList.contains("t-" + x[0])), now = TIERS.indexOf(tierOf(c)), more = el.querySelector(".acts")?.classList.contains("more");
  for (const k of [".ctop", ".stats", ".acts"]) el.querySelector(k)?.replaceWith(n.querySelector(k));
  if (more) el.querySelector(".acts").classList.add("more");
  TIERS.forEach(x => el.classList.toggle("t-" + x[0], x === TIERS[now]));
  if (now > was && was >= 0) { const p = el.querySelector(".player"); p.classList.remove("rankup"); void p.offsetWidth; p.classList.add("rankup"); setTimeout(() => { if (tierOf(c) === TIERS[now]) toast(`Clip passé ${TIERS[now][1]}`); }, 900); }
}
// landscape clips: a tiny blurred copy of the current frame fills the card around the video
function paintFill(el) { const pl = el?.querySelector(".player"), cv = el?.querySelector("canvas.fill"), v = el?.querySelector("video"); if (!pl?.classList.contains("land") || !cv || !v || v.readyState < 2) return; try { cv.getContext("2d").drawImage(v, 0, 0, cv.width, cv.height); } catch (e) {} }
let fillAt = 0;
(function loop() { if (active && performance.now() - fillAt > 900) { fillAt = performance.now(); paintFill(active); } if (active) { const v = active.querySelector("video"), b = active.querySelector(".bar i"), c = clipById(active.dataset.id);
  if (v && b && c) { const st = c.start || 0, en = c.end || v.duration; if (en) b.style.width = Math.max(0, Math.min(100, (v.currentTime - st) / (en - st) * 100)) + "%"; } } requestAnimationFrame(loop); })();

/* ---- seek: drag the progress bar to go back or forward, like TikTok ---- */
(function () {
  let drag = null;
  const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const seek = (e) => { const r = drag.bar.getBoundingClientRect(), x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), d = drag.v.duration || 0;
    if (!d) return; drag.v.currentTime = x * d; drag.bar.querySelector("i").style.width = x * 100 + "%"; drag.bar.querySelector(".seek-t").textContent = `${fmtT(x * d)} / ${fmtT(d)}`; };
  $("#feed").addEventListener("pointerdown", e => {
    const bar = e.target.closest("[data-seek]"); if (!bar) return; const v = bar.closest(".clip").querySelector("video"); if (!v) return;
    e.preventDefault(); e.stopPropagation(); bar.setPointerCapture?.(e.pointerId);
    drag = { bar, v, was: !v.paused }; v.pause(); bar.classList.add("drag"); seek(e);
  });
  $("#feed").addEventListener("pointermove", e => { if (drag) { e.preventDefault(); seek(e); } });
  const end = () => { if (!drag) return; drag.bar.classList.remove("drag"); if (drag.was) drag.v.play().catch(() => {}); drag = null; };
  $("#feed").addEventListener("pointerup", end); $("#feed").addEventListener("pointercancel", end);
})();

/* ---- pull a sheet down from its handle (or from the top when it is scrolled to the top) to close it ---- */
function swipeClose(panel, onClose, scroller = panel) {
  let y0 = null, dy = 0, t0 = 0, live = false;
  panel.addEventListener("touchstart", e => {
    const r = panel.getBoundingClientRect(), y = e.touches[0].clientY, fromTop = y - r.top < 60;
    const sc = e.target.closest(".cmlist") || scroller;
    if (!fromTop && (sc.scrollTop > 2 || e.target.closest("input,textarea,select,.covers,.chips,.coverpick,video"))) return;
    y0 = y; dy = 0; t0 = Date.now(); live = false;
  }, { passive: true });
  panel.addEventListener("touchmove", e => {
    if (y0 == null) return; dy = e.touches[0].clientY - y0;
    if (!live && dy < 6) { if (dy < -6) y0 = null; return; }
    live = true; panel.style.transition = "none"; panel.style.transform = `translateY(${Math.max(0, dy)}px)`; if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (y0 == null) return; y0 = null; if (!live) return; live = false; panel.style.transition = "";
    if (dy > Math.min(160, panel.offsetHeight * .25) || (dy > 50 && dy / (Date.now() - t0) > .6)) {
      panel.style.transform = "translateY(110%)"; setTimeout(() => { onClose(); panel.style.transform = ""; }, 230);
    } else panel.style.transform = "";
  };
  panel.addEventListener("touchend", end); panel.addEventListener("touchcancel", end);
}
$$(".scrim > .sheet").forEach(s => swipeClose(s, () => close(s.parentElement.id)));
swipeClose($("#comments"), () => close("comments"), $("#cmlist"));

/* ---- reactions ---- */
function toggleLike(c, x, y) {
  c.likes ||= []; const on = !c.likes.includes(S.session);
  on ? c.likes.push(S.session) : c.likes.splice(c.likes.indexOf(S.session), 1);
  persistClip(c); learn(c, on ? 3 : -3);
  remote(!c.demo && cloud?.like(c.id, S.session, on), () => { const i = c.likes.indexOf(S.session); on ? i >= 0 && c.likes.splice(i, 1) : c.likes.push(S.session); refreshClip(c); });
  if (on) { window.fx3d?.burst(x, y, "like"); notify(c.uid, "like", { clipId: c.id }); } else unnotify(c.uid, "like", c.id);
  refreshClip(c); popBtn(c, "like", on);
}
const HYPES_PER_DAY = 3;
const hypesLeft = () => HYPES_PER_DAY - S.clips.reduce((n, c) => n + (c.hypes || []).filter(h => h.u === S.session && Date.now() - h.at < DAY).length, 0);
function toggleHype(c, x, y) {
  if (c.uid === S.session) return toast("Tu ne peux pas hyper ton propre clip");
  c.hypes ||= []; const i = c.hypes.findIndex(h => h.u === S.session);
  if (i >= 0) { const old = c.hypes.splice(i, 1)[0]; persistClip(c); unnotify(c.uid, "hype", c.id); learn(c, -2); refreshClip(c);
    remote(!c.demo && cloud?.hype(c.id, S.session, false), () => { c.hypes.push(old); refreshClip(c); });
    return toast(`Hype retiré. Il t'en reste ${hypesLeft()} aujourd'hui`); }
  const left = hypesLeft(); if (left <= 0) return toast("Plus de Hype aujourd'hui. Tu en récupères 3 demain");
  c.hypes.push({ u: S.session, at: Date.now() }); persistClip(c); learn(c, 4);
  remote(!c.demo && cloud?.hype(c.id, S.session, true), () => { c.hypes = c.hypes.filter(h => h.u !== S.session); refreshClip(c); });
  window.fx3d?.burst(x, y, "hype"); notify(c.uid, "hype", { clipId: c.id });
  refreshClip(c); popBtn(c, "hype", true); toast(`Clip hypé : il remonte dans Pour toi. ${left - 1} Hype${left - 1 > 1 ? "s" : ""} restant${left - 1 > 1 ? "s" : ""} aujourd'hui`);
}
function toggleFollow(uid) {
  if (uid === S.session) return;
  if (isDemo(uid)) { const on = !DEMO.myFollows().some(f => f.to === uid); DEMO.follow(uid, on); return afterFollow(uid); }
  const i = S.follows.findIndex(f => f.from === S.session && f.to === uid);
  if (i >= 0) { S.follows.splice(i, 1); unnotify(uid, "follow"); } else { S.follows.push({ from: S.session, to: uid, at: Date.now() }); notify(uid, "follow"); }
  save.follows();
  const nowOn = i < 0;
  remote(cloud?.follow(S.session, uid, nowOn), () => { nowOn ? S.follows = S.follows.filter(f => !(f.from === S.session && f.to === uid)) : S.follows.push({ from: S.session, to: uid, at: Date.now() }); });
  afterFollow(uid);
}
function afterFollow(uid) {
  const on = isFollowing(S.session, uid);
  $$(`[data-follow="${uid}"]`).forEach(b => { if (b.classList.contains("follow-btn")) { b.classList.toggle("on", on); b.textContent = on ? "Abonné" : "Suivre"; } else b.textContent = on ? "Abonné" : "Suivre"; });
  if (S.view === "profile") renderProfile();
  if (S.view === "search") renderSearch();
  renderSuggest();
}

$("#feed").addEventListener("click", e => {
  if (e.target.closest("[data-user],[data-follow],[data-view],[data-action]")) return;
  const sec = e.target.closest(".clip"); if (!sec) return; const c = clipById(sec.dataset.id); if (!c) return;
  const v = sec.querySelector("video"), pl = sec.querySelector(".player");
  const center = el => { const r = el.querySelector(".ic").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  let b;
  if (e.target.closest("[data-sound]")) { setMuted(!S.muted); store.set("soundPref", S.muted ? "off" : "on"); return; }
  if ((b = e.target.closest("[data-like]"))) return toggleLike(c, ...center(b));
  if ((b = e.target.closest("[data-hype]"))) return toggleHype(c, ...center(b));
  if (e.target.closest("[data-comments]")) return openComments(c);
  if ((b = e.target.closest("[data-save]"))) { const list = S.saved[S.session] ||= []; toggleIn(list, c.id); save.saved(); const on = list.includes(c.id); b.classList.toggle("saved", on); learn(c, on ? 2 : -2);
    remote(!c.demo && cloud?.save(c.id, S.session, on), () => { toggleIn(list, c.id); b.classList.toggle("saved", !on); }); return toast(on ? "Ajouté à tes clips gardés" : "Retiré"); }
  if (e.target.closest("[data-share]")) return openShare(c);
  if (e.target.closest("[data-game]")) { const id = e.target.closest("[data-game]").dataset.game; S.filter = { games: [id], cats: [] }; S.ex = { games: [id], cats: [] }; return setView("results"); }
  if ((b = e.target.closest("[data-more]"))) return b.closest(".acts").classList.toggle("more");
  if (e.target.closest("[data-del]")) { if (!confirm("Supprimer ce clip ? Il sera effacé pour tout le monde.")) return; deleteClip(c); renderFeed(); return toast("Clip supprimé"); }
  if (e.target.closest(".acts,.meta,.ctop,[data-seek]")) return;
  if (v.paused) { v.play().catch(() => {}); pl.classList.remove("is-paused"); } else { v.pause(); pl.classList.add("is-paused"); }
});
$("#feed").addEventListener("dblclick", e => {
  const sec = e.target.closest(".clip"); if (!sec || e.target.closest(".acts,.sound,.meta,.ctop,[data-seek]")) return; const c = clipById(sec.dataset.id);
  sec.querySelector("video").play().catch(() => {}); sec.querySelector(".player").classList.remove("is-paused");
  if (!(c.likes || []).includes(S.session)) toggleLike(c, e.clientX, e.clientY); else window.fx3d?.burst(e.clientX, e.clientY, "like");
});
function deleteClip(c) {
  S.clips = S.clips.filter(x => x !== c);
  if (cloud) remote(cloud.deleteClip(c), () => { S.clips.unshift(c); });
  else { db.del(c.id); if (c.src?.startsWith("blob:")) URL.revokeObjectURL(c.src); }
  S.notifs = S.notifs.filter(n => n.clipId != c.id); save.notifs();
}

/* ---- comments ---- */
let cmClip = null;
function openComments(c) {
  cmClip = c; c.cm ||= [];
  $("#cTitle").textContent = c.cm.length ? `${c.cm.length} commentaire${c.cm.length > 1 ? "s" : ""}` : "Commentaires";
  $("#cmlist").innerHTML = c.cm.length ? c.cm.map(m => { const u = userById(m.u), on = (m.likes || []).includes(S.session);
    return `<div class="cm">${avatar(u, 32).replace('class="av"', `class="av" data-user="${u.id}"`)}<div class="body"><b data-user="${u.id}">${esc(u.name)}${vb(u)}${m.u === c.uid ? "<em>Auteur</em>" : ""}</b><p>${esc(m.t)}</p><time>${ago(m.at)}</time></div><button class="cl ${on ? "on" : ""}" data-cmlike="${m.id}" aria-label="J'aime">${icon("heart")}${(m.likes || []).length || ""}</button></div>`; }).join("")
    : `<p class="none">Aucun commentaire. Lance la discussion.</p>`;
  open("comments"); setTimeout(() => $("#cinput").focus(), 250);
}
$("#cmlist").addEventListener("click", e => {
  const b = e.target.closest("[data-cmlike]"); if (!b || !cmClip) return;
  const m = cmClip.cm.find(x => x.id === b.dataset.cmlike); m.likes ||= [];
  const on = !m.likes.includes(S.session); on ? m.likes.push(S.session) : m.likes.splice(m.likes.indexOf(S.session), 1);
  persistClip(cmClip); if (on) notify(m.u, "cmlike", { clipId: cmClip.id, text: m.t.slice(0, 80) });
  remote(!cmClip.demo && cloud?.cmLike(m.id, S.session, on), () => { toggleIn(m.likes, S.session); });
  openComments(cmClip);
});
$("#cform").addEventListener("submit", e => {
  e.preventDefault(); const t = $("#cinput").value.trim(); if (!t || !cmClip) return;
  const m = { id: uuid(), u: S.session, t, at: Date.now(), likes: [] }, cc = cmClip;
  cc.cm.unshift(m); persistClip(cc); learn(cc, 2);
  remote(!cc.demo && cloud?.comment(cc.id, S.session, m), () => { cc.cm = cc.cm.filter(x => x !== m); });
  notify(cmClip.uid, "comment", { clipId: cmClip.id, text: t.slice(0, 80) });
  $("#cinput").value = ""; openComments(cmClip); refreshClip(cmClip);
});

/* ---- share to conversations ---- */
let shClip = null, shPick = [];
function openShare(c) { shClip = c; shPick = []; $("#shSearch").value = ""; renderShare(); open("share"); }
function renderShare() {
  const q = $("#shSearch").value, convs = myConvos().filter(cv => cv.group && (!q || norm(convTitle(cv)).includes(norm(q))));
  const dmWith = new Set(myConvos().filter(c => !c.group).map(c => c.members.find(m => m !== S.session)));
  const users = searchUsers(q, [S.session]).filter(u => !u.demo).sort((a, b) => (dmWith.has(b.id) ? 1 : 0) - (dmWith.has(a.id) ? 1 : 0));
  const row = (key, av, title, sub) => `<button class="urow ${shPick.includes(key) ? "on" : ""}" data-key="${key}">${av}<span class="t">${esc(title)}<small>${esc(sub)}</small></span><span class="ck"></span></button>`;
  $("#shList").innerHTML = [...convs.map(c => row("c:" + c.id, convAvatar(c, 36), convTitle(c), `Groupe · ${c.members.length} membres`)), ...users.map(u => row("u:" + u.id, avatar(u, 36), u.name, "@" + u.handle))].join("")
    || `<p class="none">Personne à qui l'envoyer pour l'instant.</p>`;
  $("#shSend").disabled = !shPick.length; $("#shSend").textContent = shPick.length > 1 ? `Envoyer (${shPick.length})` : "Envoyer";
}
$("#shList").onclick = e => { const b = e.target.closest("[data-key]"); if (!b) return; toggleIn(shPick, b.dataset.key); renderShare(); };
$("#shSearch").addEventListener("input", renderShare);
$("#shCopy").onclick = () => { navigator.clipboard?.writeText(location.href.split("#")[0] + "#clip-" + shClip.id).catch(() => {}); learn(shClip, 1); toast("Lien copié"); };
$("#shSend").onclick = () => {
  shPick.forEach(k => { const [t, id] = k.split(":"); const cv = t === "c" ? S.convos.find(c => c.id === id) : getOrCreateDM(id); sendMsg(cv, "", shClip.id); });
  learn(shClip, 1.5); close("share"); toast(shPick.length > 1 ? `Envoyé à ${shPick.length} conversations` : "Envoyé"); renderBadges();
};

/* ================= navigation ================= */
const FEEDS = ["feed", "following", "results", "single"];
function setView(v, opts = {}) {
  if (v === "me") { S.profileUid = S.session; S.profileTab = "clips"; v = "profile"; }
  if (!["results", "single"].includes(v) && FEEDS.concat("explore").includes(v)) S.prev = v;
  S.view = v;
  const tab = v === "results" ? "explore" : v === "single" ? S.prev : v === "profile" && S.profileUid === S.session ? "me" : v;
  $$("[data-view]").forEach(b => { if (b.closest(".nav,.tabbar,.topbar,.seg")) b.classList.toggle("on", b.dataset.view === tab || (b.dataset.also || "").split(",").includes(tab)); });
  { const tb = $$(".tabbar > [data-view]"), i = tb.findIndex(b => b.classList.contains("on")); $$(".pad-leds i").forEach((l, j) => l.classList.toggle("on", j === i)); }
  const isFeed = FEEDS.includes(v), isInbox = ["activity", "messages", "hubs"].includes(v);
  $$(".spage").forEach(el => el.classList.toggle("hidden", el.id !== "p-" + v));
  $("#search").classList.toggle("hidden", v !== "search"); if (v === "search") { renderSearch(); setTimeout(() => $("#sInput").focus(), 30); }
  $("#feed").classList.toggle("hidden", !isFeed); $("#explore").classList.toggle("hidden", v !== "explore"); $("#profile").classList.toggle("hidden", v !== "profile"); $("#inbox").classList.toggle("hidden", !isInbox);
  $("#topbar").classList.toggle("hidden", !(isFeed || v === "explore")); $("#filterbar").classList.toggle("hidden", !(v === "results" || v === "single"));
  $("#app").classList.toggle("wide", v === "profile" || isInbox);
  if (!isFeed) { if (active) leaveClip(active); active = null; $$(".feed video").forEach(x => x.pause()); }
  const shown = isFeed ? $("#feed") : v === "explore" ? $("#explore") : v === "profile" ? $("#profile") : v === "search" ? $("#search") : $("#p-" + v) || $("#inbox");
  shown.classList.remove("anim", "view-in"); void shown.offsetWidth; shown.classList.add("anim", "view-in"); clearTimeout(shown._a); shown._a = setTimeout(() => shown.classList.remove("anim"), 800);
  if (isFeed) renderFeed(); if (v === "explore") renderExplore(); if (v === "profile") renderProfile();
  if (isInbox) renderInbox(v, opts);
  if (v === "results") { const f = S.filter, parts = [...f.games.map(id => gameById(id).name), ...f.cats.map(id => catById(id).name)]; $("#filterText").innerHTML = `Filtré : <b>${esc(parts.join(" · "))}</b>`; $("#filterEdit").classList.remove("hidden"); }
  window.Social?.render(v);
  if (v === "single") { const c = clipById(S.single); $("#filterText").innerHTML = c ? `Clip de <b>@${esc(userById(c.uid).handle)}</b>` : "Clip"; $("#filterEdit").classList.add("hidden"); }
}
function openClip(id) { S.single = id; setView("single"); }
function openProfile(uid) { S.profileUid = uid; S.profileTab = "clips"; setView("profile"); }
$("#filterEdit").onclick = () => setView("explore");
$("#newPill").onclick = () => renderFeed();
$("#filterClear").onclick = () => {
  if (S.view === "results") { S.filter = null; S.ex = { games: [], cats: [] }; return setView("feed"); }
  const to = S.back || S.prev; S.back = null; setView(to);
};

document.addEventListener("click", e => {
  let t;
  if ((t = e.target.closest("[data-follow]"))) { e.stopPropagation(); return toggleFollow(t.dataset.follow); }
  if ((t = e.target.closest("[data-user]"))) { const id = t.dataset.user; if (id === "gone") return; close("comments"); close("groupinfo"); return openProfile(id); }
  if ((t = e.target.closest("[data-view]"))) { if (t.dataset.view === "feed") freshFeed(); return setView(t.dataset.view); }
  if ((t = e.target.closest("[data-action]"))) {
    const a = t.dataset.action;
    if (a === "upload") return openUpload(); if (a === "addgame") return openAddGame(); if (a === "account") return open("account");
    if (a === "editprof") { close("account"); return openEditProfile(); } if (a === "newchat") return openNewChat();
  }
  if ((t = e.target.closest("[data-close]"))) return close(t.dataset.close);
  if (e.target.classList.contains("scrim")) e.target.classList.remove("open");
});
document.addEventListener("keydown", e => { if (e.key !== "Escape") return; close("comments"); for (const id of ["groupinfo", "newchat", "share", "addgame", "editprof", "account", "upload"]) if ($("#" + id).classList.contains("open")) return close(id); });

/* ================= search ================= */
S.sq = ""; S.stab = "all"; S.exGenre = ""; S.exLimit = 48;
const STOP = new Set(["amp", "lt", "gt", "quot"]);
const toks = q => norm(q.trim()).replace(/[@#]/g, " ").split(/\s+/).filter(Boolean);
const hits = (text, ts) => { const t = norm(text); return ts.every(k => t.includes(k)); };
function hl(s, ts) { // highlight matched words (accent-insensitive)
  let out = esc(s); const n = norm(out);
  const marks = []; ts.filter(k => k.length > 1 && !STOP.has(k)).forEach(k => { let i = n.indexOf(k); while (i >= 0) { marks.push([i, i + k.length]); i = n.indexOf(k, i + k.length); } });
  if (!marks.length || n.length !== out.length) return out;
  marks.sort((a, b) => b[0] - a[0]).reduce((end, [a, b]) => { if (b > end) return end; out = out.slice(0, a) + "<mark>" + out.slice(a, b) + "</mark>" + out.slice(b); return a; }, Infinity);
  return out;
}
const clipText = c => { const u = userById(c.uid), g = gameById(c.game); return [c.cap, g.name, g.genre, catById(c.cat).name, u.name, u.handle].join(" "); };
const recents = () => (store.get("recent", {})[S.session] || []);
function addRecent(q) { q = q.trim(); if (!q) return; const all = store.get("recent", {}); all[S.session] = [q, ...(all[S.session] || []).filter(x => norm(x) !== norm(q))].slice(0, 8); store.set("recent", all); }
function delRecent(q) { const all = store.get("recent", {}); all[S.session] = (all[S.session] || []).filter(x => x !== q); store.set("recent", all); }
function clipTile(c, ts = []) {
  const u = userById(c.uid), hc = (c.hypes || []).length;
  return `<button class="ctile" data-sclip="${c.id}"><span class="v">${thumbMedia(c)}${hc ? `<span class="ghype">Hypé ×${hc}</span>` : ""}<span class="gstat">${icon("heart")}${fmt(likeCount(c))}</span></span>
    <p>${c.cap ? hl(c.cap, ts) : `<span style="color:var(--muted)">${esc(gameById(c.game).name)}</span>`}</p><small>${avatar(u, 18)}@${hl(u.handle, ts)} · ${esc(gameById(c.game).name)}</small></button>`;
}
function userRow(u, ts = []) {
  const f = isFollowing(S.session, u.id);
  return `<div class="urow" data-user="${u.id}" style="cursor:pointer">${avatar(u, 48)}<span class="t">${hl(u.name, ts)}<small>@${hl(u.handle, ts)} · ${fmt(followers(u.id))} abonné${followers(u.id) > 1 ? "s" : ""}${u.bio ? " · " + esc(u.bio) : ""}</small></span>${u.id === S.session ? "" : `<button class="btn ${f ? "sec" : "primary"} sm" data-follow="${u.id}">${f ? "Abonné" : "Suivre"}</button>`}</div>`;
}
function renderSearch() {
  const q = S.sq, ts = toks(q); $("#sInput").value = q; $("#sClear").classList.toggle("hidden", !q);
  const body = $("#sBody"), tabs = $("#sTabs");
  if (!ts.length) {
    tabs.innerHTML = ""; tabs.classList.add("hidden");
    const rec = recents();
    const trend = allGames().slice(0, 300).map((g, i) => ({ g, s: S.clips.filter(c => c.game === g.id).reduce((s, c) => s + 1 + hypeScore(c) * 2, 0) + (g.isNew ? .5 : 0) - i / 300 })).sort((a, b) => b.s - a.s).slice(0, 12).map(x => x.g);
    const people = S.users.filter(u => u.id !== S.session).sort((a, b) => followers(b.id) - followers(a.id)).slice(0, 10);
    body.innerHTML = `<div class="sres">
      ${rec.length ? `<h4>Recherches récentes</h4><div class="recent">${rec.map(r => `<div data-recent="${esc(r)}">${icon("search")}<span>${esc(r)}</span><button data-delrecent="${esc(r)}" aria-label="Retirer">✕</button></div>`).join("")}</div>` : ""}
      <h4>Jeux en tendance</h4><div class="trend-chips">${trend.map(g => `<button data-sgame="${g.id}"><span class="mini">${art(g)}</span>${esc(g.name)}</button>`).join("")}</div>
      ${people.length ? `<h4>Joueurs</h4><div class="people">${people.map(u => `<button data-user="${u.id}">${avatar(u, 56)}<span>@${esc(u.handle)}</span></button>`).join("")}</div>` : ""}
    </div>`;
    return;
  }
  const users = S.users.filter(u => hits([u.name, u.handle, u.bio, Object.values(u.tags || {}).join(" ")].join(" "), ts)).sort((a, b) => followers(b.id) - followers(a.id));
  const clips = S.clips.filter(c => hits(clipText(c), ts)).sort((a, b) => (hypeScore(b) * 3 + (b.likes || []).length * .3 + b.created / 1e12) - (hypeScore(a) * 3 + (a.likes || []).length * .3 + a.created / 1e12));
  const games = allGames().filter(g => hits(g.name + " " + g.genre, ts));
  const T = [["all", "Tout", users.length + clips.length + games.length], ["users", "Joueurs", users.length], ["clips", "Clips", clips.length], ["games", "Jeux", games.length]];
  tabs.classList.remove("hidden");
  tabs.innerHTML = T.map(([k, l, n]) => `<button data-stab="${k}" class="${S.stab === k ? "on" : ""}">${l}<span>${n}</span></button>`).join("");
  const sec = (title, tab, n, html) => n ? `<h4>${title}${S.stab === "all" && n > (tab === "users" ? 3 : 6) ? `<button data-stab="${tab}">Tout voir (${n})</button>` : ""}</h4>${html}` : "";
  const lim = (arr, n) => S.stab === "all" ? arr.slice(0, n) : arr;
  let html = "";
  if (S.stab === "all" || S.stab === "users") html += sec("Joueurs", "users", users.length, `<div class="ulist">${lim(users, 3).map(u => userRow(u, ts)).join("")}</div>`);
  if (S.stab === "all" || S.stab === "clips") html += sec("Clips", "clips", clips.length, `<div class="cgrid">${lim(clips, 6).map(c => clipTile(c, ts)).join("")}</div>`);
  if (S.stab === "all" || S.stab === "games") html += sec("Jeux", "games", games.length, `<div class="covers" id="sGames">${(S.stab === "all" ? games.slice(0, 6) : games.slice(0, 90)).map(g => coverHTML(g, false, false)).join("")}</div>`);
  body.innerHTML = `<div class="sres">${html || `<div class="empty" style="min-height:40vh"><h2>Aucun résultat pour « ${esc(q.trim())} »</h2><p>Vérifie l'orthographe, ou cherche un jeu, un pseudo, un type de clip comme « clutch » ou « fail ».</p></div>`}</div>`;
  const sg = $("#sGames"); if (sg) tilt(sg);
}
$("#sInput").addEventListener("input", e => { S.sq = e.target.value; if (!toks(S.sq).length) S.stab = "all"; renderSearch(); });
$("#sForm").addEventListener("submit", e => { e.preventDefault(); addRecent(S.sq); $("#sInput").blur(); });
$("#sClear").onclick = () => { S.sq = ""; S.stab = "all"; renderSearch(); $("#sInput").focus(); };
$("#search").addEventListener("click", e => {
  let t;
  if ((t = e.target.closest("[data-delrecent]"))) { e.stopPropagation(); delRecent(t.dataset.delrecent); return renderSearch(); }
  if ((t = e.target.closest("[data-recent]"))) { S.sq = t.dataset.recent; return renderSearch(); }
  if ((t = e.target.closest("[data-stab]"))) { S.stab = t.dataset.stab; $("#search").scrollTop = 0; return renderSearch(); }
  if (e.target.closest("[data-user],[data-follow]")) { addRecent(S.sq); return; }
  if ((t = e.target.closest("[data-sclip]"))) { addRecent(S.sq); S.back = "search"; return openClip(t.dataset.sclip); }
  if ((t = e.target.closest("[data-sgame],.cover[data-id]"))) { addRecent(S.sq); const id = t.dataset.sgame || t.dataset.id; S.filter = { games: [id], cats: [] }; S.ex = { games: [id], cats: [] }; return setView("results"); }
});
document.addEventListener("keydown", e => { if (e.key === "/" && me() && !/INPUT|TEXTAREA/.test(document.activeElement.tagName) && !$$(".scrim.open").length) { e.preventDefault(); setView("search"); } });

/* ================= explore ================= */
function renderExplore() {
  const q = $("#exSearch").value, el = $("#exGames");
  const genres = topGenres();
  $("#exGenres").innerHTML = [["", "Tous"], ...genres.map(g => [g, g])].map(([k, l]) => `<button class="chip ${S.exGenre === k ? "on" : ""}" data-genre="${esc(k)}">${esc(l)}</button>`).join("");
  let list = searchGames(q); if (S.exGenre) list = list.filter(g => g.genre === S.exGenre || (g.tags || []).includes(S.exGenre));
  const picked = S.ex.games.map(gameById).filter(g => g.name), rest = list.filter(g => !S.ex.games.includes(g.id));
  const shown = (q || S.exGenre ? list : picked.concat(rest)).slice(0, S.exLimit);
  el.innerHTML = shown.map(g => coverHTML(g, S.ex.games.includes(g.id))).join("") + (list.length > S.exLimit ? "" : addCardHTML());
  $("#exMore").classList.toggle("hidden", list.length <= S.exLimit);
  $("#exCount").textContent = `${fmt(list.length)} jeu${list.length > 1 ? "x" : ""}`;
  tilt(el);
  const people = q.trim() ? searchUsers(q).slice(0, 12) : [];
  $("#exPeopleWrap").classList.toggle("hidden", !people.length);
  $("#exPeople").innerHTML = people.map(u => `<button data-user="${u.id}">${avatar(u, 56)}<span>@${esc(u.handle)}</span></button>`).join("");
  chipCats($("#exCats"), S.ex.cats, id => { toggleIn(S.ex.cats, id); updateExCta(); });
  updateExCta();
}
$("#exGames").onclick = e => {
  if (e.target.closest("[data-add]")) return openAddGame(id => { S.ex.games.push(id); renderExplore(); });
  const c = e.target.closest(".cover"); if (!c) return; toggleIn(S.ex.games, c.dataset.id); c.classList.toggle("on"); updateExCta();
};
$("#exSearch").addEventListener("input", () => { S.exLimit = 48; renderExplore(); });
$("#exGenres").onclick = e => { const b = e.target.closest("[data-genre]"); if (!b) return; S.exGenre = b.dataset.genre; S.exLimit = 48; renderExplore(); };
// load 48 more covers when the end of the grid scrolls into view
new IntersectionObserver(es => { if (es[0].isIntersecting && S.view === "explore") { S.exLimit += 48; renderExplore(); } }, { rootMargin: "400px" }).observe($("#exMore"));
let _genres = null;
function topGenres() {
  if (_genres) return _genres;
  const n = {}; CATALOG.forEach(g => { if (g.genre) n[g.genre] = (n[g.genre] || 0) + 1; });
  return (_genres = Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 16).map(x => x[0]));
}
function updateExCta() {
  const f = S.ex, n = S.clips.filter(c => (!f.games.length || f.games.includes(c.game)) && (!f.cats.length || f.cats.includes(c.cat))).length, none = !f.games.length && !f.cats.length;
  $("#exGo").textContent = none ? "Choisis au moins un jeu ou un type" : `Voir ${n} clip${n > 1 ? "s" : ""}`; $("#exGo").disabled = none;
}
$("#exReset").onclick = () => { S.ex = { games: [], cats: [] }; $("#exSearch").value = ""; renderExplore(); };
$("#exGo").onclick = () => { S.filter = { games: [...S.ex.games], cats: [...S.ex.cats] }; setView("results"); };

/* ================= profile ================= */
function renderProfile() {
  const u = userById(S.profileUid), mine = u.id === S.session;
  const clips = S.clips.filter(c => c.uid === u.id).sort((a, b) => b.created - a.created);
  const likes = clips.reduce((s, c) => s + (c.likes || []).length, 0), hypes = clips.reduce((s, c) => s + (c.hypes || []).length, 0);
  const tags = PLATFORMS.filter(p => u.tags?.[p.k]);
  const tabs = [["clips", "Clips"], ...(mine ? [["saved", "Gardés"]] : []), ["hyped", "Hypés"]];
  if (!tabs.some(t => t[0] === S.profileTab)) S.profileTab = "clips";
  let list = clips;
  if (S.profileTab === "saved") { const s = mySaved(); list = S.clips.filter(c => s.has(c.id)); }
  if (S.profileTab === "hyped") list = S.clips.filter(c => (c.hypes || []).some(h => h.u === u.id));
  const tile = c => `<button data-open="${c.id}">${thumbMedia(c)}${(c.hypes || []).length ? `<span class="ghype">Hypé ×${c.hypes.length}</span>` : ""}<span class="gstat">${icon("play")}${fmt(c.views || 0)}</span></button>`;
  const emptyTxt = { clips: mine ? `Tu n'as encore rien publié. <button class="link" data-action="upload">Publier un clip</button>` : "Aucun clip pour l'instant.", saved: "Les clips que tu gardes apparaîtront ici.", hyped: mine ? "Les clips que tu hypes apparaîtront ici." : "Aucun clip hypé pour l'instant." }[S.profileTab];
  $("#profile").innerHTML = `
    <div class="prof-head">${avatar(u, 96)}<div style="min-width:0"><h2>${esc(u.name)}${vb(u)}</h2><div class="handle">@${esc(u.handle)}</div>
      <div class="prof-actions">${mine ? `<button class="btn sec" data-action="editprof">Modifier le profil</button><button class="btn sec" data-action="account" aria-label="Compte">${"Compte"}</button>`
        : u === GONE ? "" : `<button class="btn ${isFollowing(S.session, u.id) ? "sec" : "primary"}" data-follow="${u.id}">${isFollowing(S.session, u.id) ? "Abonné" : "Suivre"}</button>${u.demo ? "" : `<button class="btn sec" id="pMsg">Message</button>`}`}</div></div></div>
    ${u.bio ? `<p class="bio">${esc(u.bio)}</p>` : mine ? `<p class="bio" style="color:var(--muted)">Ajoute une bio pour dire à quoi tu joues.</p>` : ""}
    ${tags.length ? `<div class="gtags">${tags.map(p => `<button class="gtag" data-copy="${esc(u.tags[p.k])}" title="Copier"><b style="--pc:${p.c}">${p.label}</b>${esc(u.tags[p.k])}</button>`).join("")}</div>` : ""}
    <div class="stats"><span><b>${fmt(followers(u.id))}</b>abonnés</span><span><b>${fmt(followingCount(u.id))}</b>abonnements</span><span><b>${fmt(likes)}</b>j'aime</span><span><b>${fmt(hypes)}</b>hypes reçus</span></div>
    <div class="ptabs">${tabs.map(([k, l]) => `<button data-ptab="${k}" class="${S.profileTab === k ? "on" : ""}">${l}</button>`).join("")}</div>
    ${list.length ? `<div class="grid">${list.map(tile).join("")}</div>` : `<p class="none">${emptyTxt}</p>`}`;
  $("#pMsg")?.addEventListener("click", () => openConv(getOrCreateDM(u.id).id));
}
$("#profile").addEventListener("click", e => {
  let t;
  if ((t = e.target.closest("[data-ptab]"))) { S.profileTab = t.dataset.ptab; return renderProfile(); }
  if ((t = e.target.closest("[data-open]"))) { S.back = "profile"; return openClip(t.dataset.open); }
  if ((t = e.target.closest("[data-copy]"))) { navigator.clipboard?.writeText(t.dataset.copy).catch(() => {}); return toast("Pseudo copié"); }
});

/* ---- edit profile ---- */
const HANDLE_RE = /^[a-z0-9._]{3,20}$/;
function handleState(h, selfId) { if (!h) return ["", ""]; if (!HANDLE_RE.test(h)) return ["bad", "3 à 20 caractères : lettres minuscules, chiffres, point, tiret bas."]; if (S.users.some(u => u.handle === h && u.id !== selfId)) return ["bad", `@${h} est déjà pris`]; return ["ok", `@${h} est disponible`]; }
const tagFields = (el, tags = {}) => el.innerHTML = PLATFORMS.map(p => `<label class="prefix"><b style="--pc:${p.c}">${p.label}</b><input data-tag="${p.k}" maxlength="40" placeholder="${p.ph}" value="${esc(tags[p.k] || "")}"></label>`).join("");
const readTags = el => Object.fromEntries([...el.querySelectorAll("[data-tag]")].map(i => [i.dataset.tag, i.value.trim()]).filter(([, v]) => v));
let epAvatar = null;
function openEditProfile() {
  const u = me(); epAvatar = u.avatar || "";
  $("#epName").value = u.name; $("#epHandle").value = u.handle; $("#epBio").value = u.bio || ""; $("#epBioN").textContent = `${(u.bio || "").length}/120`;
  tagFields($("#epTags"), u.tags); epRender(); open("editprof");
}
function epRender() {
  const u = me(), fake = { ...u, avatar: epAvatar, name: $("#epName").value || u.name };
  $("#epAv").innerHTML = avatar(fake, 76).replace(/^<span[^>]*>|<\/span>$/g, "") + '<input type="file" accept="image/*" hidden id="epAvFile">';
  $("#epAv").style.setProperty("--h", hash(u.id) % 360);
  $("#epAvFile").onchange = e => cropImage(e.target.files[0], 256, 256).then(d => { epAvatar = d; epRender(); }).catch(() => toast("Choisis une image"));
  $("#epAvDel").classList.toggle("hidden", !epAvatar);
  const h = $("#epHandle").value.trim().toLowerCase(), [st, msg] = handleState(h, u.id);
  $("#epHint").className = "hint " + st; $("#epHint").textContent = h === u.handle ? "" : msg;
  $("#epSave").disabled = st === "bad" || !$("#epName").value.trim();
}
["epName", "epHandle"].forEach(id => $("#" + id).addEventListener("input", epRender));
$("#epBio").addEventListener("input", e => $("#epBioN").textContent = `${e.target.value.length}/120`);
$("#epAvDel").onclick = () => { epAvatar = ""; epRender(); };
$("#epSave").onclick = async () => {
  const u = me(), next = { name: $("#epName").value.trim(), handle: $("#epHandle").value.trim().toLowerCase(), bio: $("#epBio").value.trim(), avatar: epAvatar, tags: readTags($("#epTags")) };
  if (cloud) {
    const b = $("#epSave"); b.disabled = true; b.textContent = "Enregistrement…";
    try { next.avatar = await cloud.updateProfile(u.id, next); } catch (e) { toast(errMsg(e)); return; } finally { b.disabled = false; b.textContent = "Enregistrer"; }
  }
  Object.assign(u, next); save.users(); close("editprof"); renderMe(); if (S.view === "profile") renderProfile(); toast("Profil mis à jour");
};

/* ---- account ---- */
$("#acSwitch").onclick = () => { close("account"); S.session = null; store.set("session", null); showAuth("list"); };
$("#acLogout").onclick = async () => { close("account"); if (cloud) { await cloud.signOut().catch(() => {}); stopLive(); } S.session = null; store.set("session", null); showAuth(); };
$("#acDelete").onclick = async () => {
  if (!confirm("Supprimer ton compte ? Tes clips, abonnements et messages seront effacés. C'est définitif.")) return;
  if (cloud) {
    try { await cloud.deleteAccount(); } catch (e) { return toast(errMsg(e)); }
    stopLive(); S.session = null; close("account"); showAuth(); return toast("Compte supprimé");
  }
  const id = S.session;
  S.clips.filter(c => c.uid === id).forEach(deleteClip);
  S.clips.forEach(c => { let ch = false; if ((c.likes || []).includes(id)) { c.likes = c.likes.filter(x => x !== id); ch = true; } if ((c.hypes || []).some(h => h.u === id)) { c.hypes = c.hypes.filter(h => h.u !== id); ch = true; } if (ch) persistClip(c); });
  S.follows = S.follows.filter(f => f.from !== id && f.to !== id); S.notifs = S.notifs.filter(n => n.to !== id && n.from !== id);
  S.convos = S.convos.filter(c => c.group ? (c.members = c.members.filter(m => m !== id)).length > 0 : !c.members.includes(id));
  S.users = S.users.filter(u => u.id !== id); delete S.taste[id]; delete S.saved[id];
  Object.values(save).forEach(f => f()); S.session = null; store.set("session", null); close("account"); showAuth(); toast("Compte supprimé");
};

/* ================= inbox: notifications ================= */
const NTYPES = { like: ["heart", "var(--like)", "a aimé ton clip"], comment: ["chat", "var(--accent)", "a commenté"], hype: ["bolt", "var(--hype)", "a hypé ton clip, il remonte dans Pour toi"], follow: ["user", "var(--accent)", "s'est abonné à toi"], cmlike: ["heart", "var(--like)", "a aimé ton commentaire"], lobby: ["swords", "var(--accent)", "a rejoint ton lobby"] };
function renderInbox(v, opts) {
  $("#activity").classList.toggle("hidden", v !== "activity"); $("#msgs").classList.toggle("hidden", v !== "messages"); $("#hubsPane").classList.toggle("hidden", v !== "hubs");
  if (v === "activity") renderActivity(); else { if (opts.conv) S.convId = opts.conv; renderConvs(); renderThread(); }
  renderBadges();
}
function renderActivity() {
  const filters = [["all", "Tout"], ["like", "J'aime"], ["comment", "Commentaires"], ["hype", "Hypes"], ["follow", "Abonnés"]];
  const list = S.notifs.filter(n => n.to === S.session && (S.actFilter === "all" || n.type === S.actFilter || (S.actFilter === "like" && n.type === "cmlike")));
  const row = n => {
    const u = userById(n.from), [ic, col, txt] = NTYPES[n.type] || ["bell", "var(--accent)", ""], c = n.clipId ? clipById(n.clipId) : null;
    const right = n.type === "follow" ? (u === GONE ? "" : `<button class="btn ${isFollowing(S.session, u.id) ? "sec" : "primary"} sm" data-follow="${u.id}">${isFollowing(S.session, u.id) ? "Abonné" : "Suivre en retour"}</button>`)
      : c ? `<span class="thumb">${thumbMedia(c)}</span>` : "";
    return `<div class="nrow ${n.read ? "" : "unread"}" data-n="${n.id}"><span class="avw">${avatar(u, 44)}<span class="ico" style="background:${col}"><svg style="fill:#fff;stroke:#fff"><use href="#i-${ic}"/></svg></span></span>
      <span class="txt"><b>${esc(u.name)}</b> ${txt}${n.text ? ` <q>${esc(n.text)}</q>` : ""}<time>${ago(n.at)}</time></span>${right}</div>`;
  };
  const fresh = list.filter(n => Date.now() - n.at < DAY), older = list.filter(n => Date.now() - n.at >= DAY);
  $("#activity").innerHTML = `<div class="chips" id="actChips">${filters.map(([k, l]) => `<button class="chip ${S.actFilter === k ? "on" : ""}" data-af="${k}">${l}</button>`).join("")}</div>` +
    (list.length ? (fresh.length ? `<h3 class="label" style="margin-top:18px">Aujourd'hui</h3>${fresh.map(row).join("")}` : "") + (older.length ? `<h3 class="label" style="margin-top:18px">Plus tôt</h3>${older.map(row).join("")}` : "")
      : `<div class="empty" style="min-height:50vh"><h2>Rien de neuf</h2><p>Quand quelqu'un aimera, commentera, hypera tes clips ou s'abonnera à toi, ça s'affichera ici.</p></div>`);
  let changed = false; S.notifs.forEach(n => { if (n.to === S.session && !n.read) { n.read = true; changed = true; } }); if (changed) { save.notifs(); setTimeout(renderBadges, 0); remote(cloud?.markNotifsRead(S.session)); }
}
$("#activity").addEventListener("click", e => {
  let t;
  if (e.target.closest("[data-follow],[data-user]")) return;
  if ((t = e.target.closest("[data-af]"))) { S.actFilter = t.dataset.af; return renderActivity(); }
  if ((t = e.target.closest("[data-n]"))) { const n = S.notifs.find(x => x.id === t.dataset.n); if (!n) return; if (n.type === "follow") return openProfile(n.from); if (n.type === "lobby") return setView("lobbies"); if (n.clipId) { S.back = "activity"; openClip(n.clipId); if (n.type === "comment" || n.type === "cmlike") { const c = clipById(n.clipId); if (c) openComments(c); } } }
});

/* ================= inbox: messages ================= */
function getOrCreateDM(uid) {
  let c = S.convos.find(c => !c.group && c.members.includes(uid) && c.members.includes(S.session) && (uid !== S.session || c.members.length === 1));
  if (!c) { c = { id: uuid(), group: false, name: "", members: uid === S.session ? [uid] : [S.session, uid], msgs: [], read: {}, last: Date.now(), by: S.session }; S.convos.push(c); save.convos(); createRemote(c); }
  return c;
}
// A conversation must exist on the server before its messages: messages wait for this promise.
function createRemote(c) { if (!cloud) return; c._ready = cloud.createConvo(S.session, c).then(() => { c._done = true; }); remote(c._ready, () => { S.convos = S.convos.filter(x => x !== c); }); }
// Server writes for one conversation run one after another, so messages keep their order
// and "left the group" is sent before actually leaving.
function whenReady(c, fn) { if (!cloud) return null; const p = Promise.resolve(c._q).then(() => c._ready).then(fn); c._q = p.catch(() => {}); return p; }
const convOthers = c => c.members.filter(m => m !== S.session).map(userById);
function convTitle(c) { if (c.group) return c.name || convOthers(c).map(u => u.name).join(", ") || "Groupe"; const o = convOthers(c)[0]; return o ? o.name : "Toi"; }
function convAvatar(c, s = 44) {
  const o = convOthers(c); if (!c.group) return avatar(o[0] || me(), s);
  return `<span class="av-stack" style="--s:${Math.round(s * .72)}px">${o.slice(0, 2).map(u => avatar(u, Math.round(s * .72))).join("")}</span>`;
}
function sendMsg(c, t, clipId) {
  if (!c) return; const m = { id: uuid(), u: S.session, t, at: Date.now() }; if (clipId) m.clipId = clipId;
  c.msgs.push(m); c.last = m.at; c.read[S.session] = m.at; save.convos();
  remote(whenReady(c, () => cloud.sendMsg(c.id, S.session, m)), () => { c.msgs = c.msgs.filter(x => x !== m); });
}
function sysMsg(c, t) {
  const m = { id: uuid(), u: S.session, t, at: Date.now(), sys: true }; c.msgs.push(m); c.last = Date.now(); save.convos();
  remote(whenReady(c, () => cloud.sendMsg(c.id, S.session, m)));
}
function openConv(id) { S.convId = id; setView("messages", { conv: id }); }
function renderConvs() {
  const q = norm($("#convSearch").value), list = myConvos().filter(c => !q || norm(convTitle(c)).includes(q));
  $("#convs").innerHTML = list.length ? list.map(c => {
    const l = c.msgs[c.msgs.length - 1], unr = convUnread(c);
    const prev = !l ? "Nouvelle conversation" : l.sys ? l.t : (l.u === S.session ? "Toi : " : c.group ? userById(l.u).name + " : " : "") + (l.clipId ? "a partagé un clip" : l.t);
    return `<button class="crow ${c.id === S.convId ? "on" : ""} ${unr ? "unr" : ""}" data-conv="${c.id}">${convAvatar(c)}<span class="t"><b>${esc(convTitle(c))}</b><span>${esc(prev)}${l ? " · " + ago(l.at) : ""}</span></span>${unr ? '<span class="dot"></span>' : ""}</button>`;
  }).join("") : `<p class="none" style="padding:16px 8px">Aucune conversation. Lance-en une avec le bouton crayon.</p>`;
}
$("#convs").onclick = e => { const b = e.target.closest("[data-conv]"); if (b) { S.convId = b.dataset.conv; renderConvs(); renderThread(); renderBadges(); } };
$("#convSearch").addEventListener("input", renderConvs);
function renderThread() {
  const c = S.convos.find(x => x.id === S.convId && x.members.includes(S.session));
  $("#msgs").classList.toggle("in-thread", !!c);
  if (!c) { $("#thread").innerHTML = `<div class="blank"><div><b>Tes messages</b>Écris à un joueur ou crée un groupe pour organiser vos sessions.<div class="row" style="justify-content:center"><button class="btn primary" data-action="newchat">Nouveau message</button></div></div></div>`; return; }
  if (convUnread(c) && cloud) remote(whenReady(c, () => cloud.markRead(c.id, S.session)));
  c.read[S.session] = Date.now(); save.convos();
  const o = convOthers(c), sub = c.group ? `${c.members.length} membres` : o[0] ? "@" + o[0].handle : "";
  let html = "", lastU = null, lastAt = 0;
  c.msgs.forEach(m => {
    if (m.at - lastAt > 15 * 6e4) { html += `<div class="tstamp">${new Date(m.at).toDateString() === new Date().toDateString() ? hhmm(m.at) : new Date(m.at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + " " + hhmm(m.at)}</div>`; lastU = null; }
    lastAt = m.at;
    if (m.sys) { html += `<div class="sys">${m.u === S.session ? "Tu as" : esc(userById(m.u).name) + " a"} ${esc(m.t)}</div>`; lastU = null; return; }
    const u = userById(m.u), mine = m.u === S.session, cont = lastU === m.u; lastU = m.u;
    let body = esc(m.t);
    if (m.clipId) { const cl = clipById(m.clipId), g = cl ? gameById(cl.game) : null;
      body = cl ? `<span class="shared" data-clip="${cl.id}"><span class="thumb">${thumbMedia(cl)}</span><span>Clip de @${esc(userById(cl.uid).handle)}<small>${esc(g.name)}${cl.cap ? " · " + esc(cl.cap.slice(0, 40)) : ""}</small></span></span>` : `<em style="opacity:.7">Clip supprimé</em>`; }
    html += `<div class="bub ${mine ? "me" : ""} ${cont ? "cont" : ""}">${mine ? "" : avatar(u, 26)}<div class="in">${c.group && !mine && !cont ? `<i>${esc(u.name)}</i>` : ""}${body}</div></div>`;
  });
  $("#thread").innerHTML = `<div class="head"><button class="iconbtn ghost back" id="thBack" aria-label="Retour">${icon("back")}</button>${convAvatar(c, 40)}<div class="t"><b>${esc(convTitle(c))}</b><small>${esc(sub)}</small></div>
      <button class="iconbtn ghost" id="thInfo" aria-label="Infos">${icon("dots")}</button></div>
    <div class="tbody" id="tbody">${html || `<div class="sys">${c.group ? "Groupe créé. Dites bonjour." : "Début de votre conversation."}</div>`}</div>
    <form class="composer" id="composer"><input id="msgIn" placeholder="Écris un message" autocomplete="off" maxlength="1000"><button class="iconbtn" type="submit" aria-label="Envoyer">${icon("msg")}</button></form>`;
  const tb = $("#tbody"); tb.scrollTop = tb.scrollHeight;
  $("#thBack").onclick = () => { S.convId = null; renderConvs(); renderThread(); };
  $("#thInfo").onclick = () => c.group ? openGroupInfo(c) : o[0] && openProfile(o[0].id);
  $("#composer").onsubmit = e => { e.preventDefault(); const t = $("#msgIn").value.trim(); if (!t) return; sendMsg(c, t); renderThread(); renderConvs(); $("#msgIn").focus(); };
  tb.onclick = e => { const s = e.target.closest("[data-clip]"); if (s) { S.back = "messages"; openClip(s.dataset.clip); } };
  renderConvs(); renderBadges();
}

/* ---- new conversation / add members ---- */
let ncPick = [], ncMode = "new";
function openNewChat(mode = "new") {
  ncMode = mode; ncPick = []; $("#ncSearch").value = ""; $("#ncName").value = "";
  $("#ncTitle").textContent = mode === "add" ? "Ajouter des membres" : "Nouveau message"; renderNewChat(); open("newchat"); setTimeout(() => $("#ncSearch").focus(), 50);
}
function renderNewChat() {
  const exclude = ncMode === "add" ? S.convos.find(c => c.id === S.convId).members : [S.session];
  const list = searchUsers($("#ncSearch").value, exclude).filter(u => !u.demo);
  $("#ncList").innerHTML = list.length ? list.map(u => `<button class="urow ${ncPick.includes(u.id) ? "on" : ""}" data-pick="${u.id}">${avatar(u, 38)}<span class="t">${esc(u.name)}${vb(u)}<small>@${esc(u.handle)}</small></span><span class="ck"></span></button>`).join("")
    : `<p class="none">${S.users.length < 2 ? "Aucun autre joueur inscrit pour l'instant." : "Aucun joueur trouvé."}</p>`;
  $("#ncPicked").innerHTML = ncPick.map(id => `<span>${esc(userById(id).name)}</span>`).join("");
  $("#ncNameWrap").classList.toggle("hidden", ncMode === "add" || ncPick.length < 2);
  $("#ncGo").disabled = !ncPick.length; $("#ncGo").textContent = ncMode === "add" ? "Ajouter" : ncPick.length > 1 ? "Créer le groupe" : "Discuter";
}
$("#ncList").onclick = e => { const b = e.target.closest("[data-pick]"); if (b) { toggleIn(ncPick, b.dataset.pick); renderNewChat(); } };
$("#ncSearch").addEventListener("input", renderNewChat);
$("#ncGo").onclick = () => {
  if (ncMode === "add") {
    const c = S.convos.find(x => x.id === S.convId), added = [...ncPick]; added.forEach(id => c.members.push(id));
    if (cloud) c._ready = Promise.resolve(c._ready).then(() => cloud.addMembers(c.id, added));
    remote(c._ready, () => { c.members = c.members.filter(m => !added.includes(m)); });
    sysMsg(c, `ajouté ${ncPick.map(id => userById(id).name).join(", ")}`); close("newchat"); renderThread(); return openGroupInfo(c);
  }
  let c;
  if (ncPick.length === 1) c = getOrCreateDM(ncPick[0]);
  else { c = { id: uuid(), group: true, name: $("#ncName").value.trim(), members: [S.session, ...ncPick], msgs: [], read: {}, last: Date.now(), by: S.session }; S.convos.push(c); createRemote(c); sysMsg(c, "créé le groupe"); }
  close("newchat"); openConv(c.id);
};

/* ---- group info ---- */
let giConv = null;
function openGroupInfo(c) {
  giConv = c; $("#giName").value = c.name || ""; $("#giName").placeholder = convTitle(c);
  $("#giCount").textContent = `${c.members.length} membres`;
  $("#giMembers").innerHTML = c.members.map(userById).map(u => `<div class="urow" data-user="${u.id}" style="cursor:pointer">${avatar(u, 36)}<span class="t">${esc(u.name)}${u.id === S.session ? " (toi)" : ""}<small>@${esc(u.handle)}${u.id === c.by ? " · a créé le groupe" : ""}</small></span></div>`).join("");
  open("groupinfo");
}
$("#giRename").onclick = () => {
  const n = $("#giName").value.trim(); if (n === (giConv.name || "")) return close("groupinfo");
  const old = giConv.name, gc = giConv; gc.name = n;
  remote(whenReady(gc, () => cloud.rename(gc.id, n)), () => { gc.name = old; });
  sysMsg(giConv, n ? `renommé le groupe en « ${n} »` : "retiré le nom du groupe"); close("groupinfo"); renderThread(); toast("Groupe renommé");
};
$("#giAdd").onclick = () => { close("groupinfo"); S.convId = giConv.id; openNewChat("add"); };
$("#giLeave").onclick = () => {
  if (!confirm("Quitter ce groupe ? Tu ne recevras plus ses messages.")) return;
  sysMsg(giConv, "quitté le groupe"); giConv.members = giConv.members.filter(m => m !== S.session);
  const gl = giConv; remote(whenReady(gl, () => cloud.leave(gl.id, S.session)));
  if (!giConv.members.length) S.convos = S.convos.filter(c => c !== giConv); save.convos();
  close("groupinfo"); S.convId = null; renderConvs(); renderThread(); toast("Tu as quitté le groupe");
};

/* ================= add a game ================= */
let agCover = "", agDone = null;
function agRender() { const n = $("#agName").value.trim(), g = $("#agGenre").value.trim(); $("#agPreview").innerHTML = `<span class="art">${art({ name: n || "Ton jeu", genre: g, cover: agCover })}</span>`; $("#agSave").disabled = !n; }
function openAddGame(done) { agDone = done || null; agCover = ""; $("#agName").value = ""; $("#agGenre").value = ""; $("#agFile").value = ""; agRender(); open("addgame"); setTimeout(() => $("#agName").focus(), 50); }
["input", "change"].forEach(ev => { $("#agName").addEventListener(ev, agRender); $("#agGenre").addEventListener(ev, agRender); });
$("#agFile").onchange = e => cropImage(e.target.files[0], 300, 450).then(d => { agCover = d; agRender(); }).catch(() => toast("Choisis une image"));
$("#agSave").onclick = async () => {
  const name = $("#agName").value.trim(); if (!name) return;
  const ex = allGames().find(g => norm(g.name) === norm(name));
  if (ex) { close("addgame"); toast(`${ex.name} existe déjà`); return agDone && agDone(ex.id); }
  const g = { id: newId("g"), name, genre: $("#agGenre").value.trim(), cover: agCover, custom: true, by: S.session };
  if (cloud) {
    const b = $("#agSave"); b.disabled = true; b.textContent = "Création…";
    try { g.cover = await cloud.addGame(S.session, g); } catch (e) { toast(errMsg(e)); return; } finally { b.disabled = false; b.textContent = "Créer le jeu"; }
    S.games.unshift(g); toast(`${name} ajouté`);
  } else { S.games.unshift(g); if (!save.games()) { g.cover = ""; save.games(); toast("Pochette trop lourde, jeu créé sans image"); } else toast(`${name} ajouté`); }
  close("addgame"); if (S.view === "explore") renderExplore(); if (S.view === "feed" && !S.clips.length) renderFeed();
  agDone && agDone(g.id);
};

/* ================= upload ================= */
let upFile = null, upCat = null, upGame = null;
let upLimit = 35;
function renderUpGames() {
  const el = $("#uGames"), list = searchGames($("#uSearch").value), sel = upGame && !list.slice(0, upLimit).some(g => g.id === upGame) ? [gameById(upGame)] : [];
  el.innerHTML = addCardHTML() + sel.concat(list.slice(0, upLimit)).map(g => coverHTML(g, g.id === upGame, false)).join("") +
    (list.length > upLimit ? `<button class="cover more" data-more><span class="art"><span>+${fmt(list.length - upLimit)}<br>Voir plus</span></span></button>` : "");
  tilt(el);
}
function openUpload(gameId) {
  upFile = null; upCat = null; upGame = gameId || null; upLimit = 35; upPoster = ""; upPosterOwn = false; $("#coverPick").style.display = "none"; $("#uTitle").value = ""; $("#uSearch").value = ""; $("#preview").style.display = "none"; $("#drop").style.display = ""; $("#file").value = "";
  renderUpGames(); chipCats($("#uCats"), [], id => { upCat = id; checkUp(); }, true); checkUp(); open("upload");
}
$("#uGames").onclick = e => {
  if (e.target.closest("[data-add]")) return openAddGame(id => { upGame = id; $("#uSearch").value = ""; renderUpGames(); checkUp(); });
  if (e.target.closest("[data-more]")) { upLimit += 70; return renderUpGames(); }
  const c = e.target.closest(".cover"); if (!c) return; $$("#uGames .cover").forEach(x => x.classList.toggle("on", x === c)); upGame = c.dataset.id; checkUp();
};
$("#uSearch").addEventListener("input", () => { upLimit = 35; renderUpGames(); });
function setFile(f) {
  if (!f || !f.type.startsWith("video/")) return toast("Choisis un fichier vidéo");
  upFile = f; upPoster = ""; upPosterOwn = false; const pv = $("#pv"); pv.src = URL.createObjectURL(f);
  $("#preview").style.display = "block"; $("#drop").style.display = "none"; $("#coverPick").style.display = ""; $("#cpRange").value = 3; $("#cpImg").removeAttribute("src");
  pv.addEventListener("loadeddata", () => { pv.currentTime = Math.min(.3, (pv.duration || 1) / 10); }, { once: true });
  checkUp();
}
/* cover: any frame of the video (slider) or an imported image */
let upPoster = "", upPosterOwn = false;
function grabFrame() {
  const pv = $("#pv"); if (!pv.videoWidth || upPosterOwn) return;
  const W = Math.min(540, pv.videoWidth), H = Math.round(W * pv.videoHeight / pv.videoWidth), cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  try { cv.getContext("2d").drawImage(pv, 0, 0, W, H); upPoster = cv.toDataURL("image/jpeg", .82); $("#cpImg").src = upPoster; } catch (e) {}
}
$("#pv").addEventListener("seeked", grabFrame);
$("#cpRange").addEventListener("input", e => { const pv = $("#pv"); upPosterOwn = false; pv.pause(); if (pv.duration) pv.currentTime = e.target.value / 1000 * pv.duration; $("#cpOwn").classList.remove("on"); });
$("#cpFile").onchange = e => cropImage(e.target.files[0], 540, 960).then(d => { upPoster = d; upPosterOwn = true; $("#cpImg").src = d; $("#cpOwn").classList.add("on"); }).catch(() => toast("Choisis une image"));
function checkUp() { $("#uPost").disabled = !(upFile && upCat && upGame); }
$("#file").onchange = e => setFile(e.target.files[0]);
["dragover", "dragenter"].forEach(ev => $("#drop").addEventListener(ev, e => { e.preventDefault(); $("#drop").classList.add("over"); }));
["dragleave", "drop"].forEach(ev => $("#drop").addEventListener(ev, e => { e.preventDefault(); $("#drop").classList.remove("over"); }));
$("#drop").addEventListener("drop", e => setFile(e.dataTransfer.files[0]));
// Big or long videos are compressed on the device first (720p), so they fit under the server's 50 MB limit.
async function prepareVideo(file, onProgress) {
  if (file.size <= 25 * 1024 * 1024) return file;
  let mod; try { mod = await import("./compress.js"); } catch (e) { mod = null; }
  if (!mod || !mod.canCompress()) { if (file.size <= 45 * 1024 * 1024) return file; throw new Error("too_big"); }
  try { const r = await mod.compress(file, onProgress); if (r.droppedAudio) toast("Le son n'a pas pu être gardé sur ce navigateur"); return r.file; }
  catch (e) { if (e.message === "too_long") throw e; console.warn(e); if (file.size <= 45 * 1024 * 1024) return file; throw new Error("too_big"); }
}
/* publishing runs in the background, like TikTok: the sheet closes at once and a small pill shows the progress */
const UPJOBS = [];
$("#uPost").onclick = () => {
  if (!upFile) return; grabFrame();
  const job = { file: upFile, poster: upPoster, meta: { id: uuid(), uid: S.session, game: upGame, cat: upCat, cap: $("#uTitle").value.trim() }, p: 0, stage: "Préparation", state: "run" };
  UPJOBS.push(job); $("#pv").pause(); $("#pv").removeAttribute("src"); close("upload"); if (!FEEDS.includes(S.view)) setView("feed");
  runUpload(job);
};
function renderUpPill() {
  const el = $("#upPill"), j = UPJOBS[UPJOBS.length - 1]; if (!j) return el.classList.remove("show");
  el.classList.add("show"); el.classList.toggle("err", j.state === "err"); el.classList.toggle("ok", j.state === "ok");
  el.innerHTML = `${j.poster ? `<img src="${j.poster}" alt="">` : `<span class="ph">${icon("play")}</span>`}<span class="t">${j.state === "ok" ? "Clip publié" : j.state === "err" ? "Échec de l'envoi" : j.stage}<small>${j.state === "ok" ? "Touche pour le voir" : j.state === "err" ? esc(j.err || "Touche pour réessayer") : Math.round(j.p * 100) + " %"}</small></span>${j.state === "run" ? `<i style="--p:${j.p}"></i>` : ""}`;
}
$("#upPill").onclick = () => {
  const j = UPJOBS[UPJOBS.length - 1]; if (!j) return;
  if (j.state === "err") return runUpload(j);
  if (j.state === "ok") { UPJOBS.pop(); renderUpPill(); S.single = j.meta.id; setView("single"); }
};
async function runUpload(job) {
  job.state = "run"; job.p = 0; job.stage = "Préparation"; renderUpPill();
  const set = (stage, p) => { job.stage = stage; job.p = p; renderUpPill(); };
  try {
    let file = job.file;
    const big = file.size > 25 * 1024 * 1024;
    file = await prepareVideo(file, p => set("Compression", p * .5));
    const c = { ...job.meta, likes: [], hypes: [], cm: [], views: 0, created: Date.now() };
    if (cloud) Object.assign(c, await cloud.uploadClip(S.session, c, file, job.poster, p => set("Envoi", (big ? .5 : 0) + p * (big ? .5 : 1))));
    else Object.assign(c, { blob: file, src: URL.createObjectURL(file), poster: job.poster });
    if (!clipById(c.id)) { S.clips.unshift(c); persistClip(c); learn(c, 1); }
    job.state = "ok"; renderUpPill(); toast("Clip publié");
    setTimeout(() => { if (UPJOBS[UPJOBS.length - 1] === job && job.state === "ok") { UPJOBS.pop(); renderUpPill(); } }, 6000);
  } catch (e) {
    job.state = "err"; job.err = e.message === "too_long" ? "Vidéo trop longue : 7 minutes maximum" : e.message === "too_big" ? "Vidéo trop lourde pour ce navigateur" : "Touche pour réessayer"; renderUpPill();
  }
}
addEventListener("beforeunload", e => { if (UPJOBS.some(j => j.state === "run")) { e.preventDefault(); e.returnValue = ""; } });

/* ================= auth ================= */
let suAvatar = "", suPending = null;
function showAuth(mode) {
  $("#boot")?.remove();
  $("#auth").classList.remove("hidden");
  ["authAccounts", "signup1", "signup2", "loginForm"].forEach(id => $("#" + id).classList.add("hidden"));
  if (cloud && mode !== "profile") { $("#liPass").value = ""; $("#liMsg").textContent = ""; $("#loginForm").classList.remove("hidden"); return; }
  $("#su1Step").textContent = cloud ? "Ton profil · étape 1 sur 2" : "Étape 1 sur 2";
  const real = S.users.filter(u => !u.demo);
  if (!cloud && (mode === "list" || !mode) && real.length) {
    $("#authList").innerHTML = real.map(u => `<button class="urow" data-login="${u.id}">${avatar(u, 44)}<span class="t">${esc(u.name)}${vb(u)}<small>@${esc(u.handle)}</small></span></button>`).join("");
    $("#authAccounts").classList.remove("hidden");
  } else {
    suAvatar = ""; $("#suName").value = ""; $("#suHandle").value = ""; suRender();
    $("#toLoginWrap").classList.toggle("hidden", cloud ? true : !real.length); $("#signup1").classList.remove("hidden");
  }
}
function suRender() {
  const lab = $("#suAv"); lab.classList.toggle("empty", !suAvatar);
  lab.innerHTML = (suAvatar ? `<img src="${suAvatar}" alt="">` : icon("camera")) + '<input type="file" accept="image/*" hidden id="suAvFile">';
  $("#suAvFile").onchange = e => cropImage(e.target.files[0], 256, 256).then(d => { suAvatar = d; suRender(); }).catch(() => toast("Choisis une image"));
  $("#suAvBtn").textContent = suAvatar ? "Changer la photo" : "Ajouter une photo";
  const h = $("#suHandle").value.trim().toLowerCase(), [st, msg] = handleState(h);
  $("#suHint").className = "hint " + st; $("#suHint").textContent = msg || "Lettres, chiffres, point et tiret bas. 3 à 20 caractères.";
  $("#su1Next").disabled = st !== "ok" || !$("#suName").value.trim();
}
$("#suAvBtn").onclick = () => $("#suAvFile").click();
$("#suName").addEventListener("input", () => { const h = $("#suHandle"); if (!h.dataset.touched) h.value = norm($("#suName").value).replace(/[^a-z0-9._]/g, "").slice(0, 20); suRender(); });
$("#suHandle").addEventListener("input", e => { e.target.dataset.touched = 1; e.target.value = e.target.value.toLowerCase().replace(/\s/g, ""); suRender(); });
$("#signup1").onsubmit = e => { e.preventDefault(); if ($("#su1Next").disabled) return; suPending = { name: $("#suName").value.trim(), handle: $("#suHandle").value.trim().toLowerCase(), avatar: suAvatar };
  $("#signup1").classList.add("hidden"); tagFields($("#suTags")); $("#signup2").classList.remove("hidden"); };
async function finishSignup(tags) {
  if (cloud) {
    const b = $("#signup2 button[type=submit]"); b.disabled = true; b.textContent = "Création du profil…";
    try {
      const avatar = await cloud.createProfile(S.session, { ...suPending, tags });
      S.users.push({ id: S.session, ...suPending, avatar, bio: "", tags, created: Date.now() });
    } catch (e) { toast(errMsg(e)); if (errMsg(e).includes("déjà pris")) showAuth("profile"); return; }
    finally { b.disabled = false; b.textContent = "Terminer"; }
    login(S.session); startLive(); return toast(`Bienvenue @${suPending.handle}`);
  }
  const u = { id: newId("u"), ...suPending, bio: "", tags, created: Date.now() };
  S.users.push(u); save.users(); $("#suHandle").dataset.touched = ""; login(u.id); toast(`Bienvenue @${u.handle}`);
}
$("#signup2").onsubmit = e => { e.preventDefault(); finishSignup(readTags($("#suTags"))); };
$("#su2Skip").onclick = () => finishSignup({});
$("#toSignup").onclick = () => showAuth("signup");
$("#toLogin").onclick = () => showAuth("list");
$("#authList").onclick = e => { const b = e.target.closest("[data-login]"); if (b) login(b.dataset.login); };
function login(id) {
  $("#boot")?.remove();
  S.session = id; if (!cloud) store.set("session", id); $("#auth").classList.add("hidden");
  S.view = "feed"; S.filter = null; S.convId = null; S.ex = { games: [], cats: [] };
  renderMe(); renderTaste(); renderSuggest(); renderBadges(); setView("feed");
}

/* ---- cloud login (email + password) ---- */
async function authSubmit(kind) {
  const email = $("#liEmail").value.trim(), pass = $("#liPass").value, msg = $("#liMsg");
  if (!email || !pass) { msg.textContent = "Remplis ton email et ton mot de passe."; return; }
  const btns = $$("#loginForm button"); btns.forEach(b => b.disabled = true); msg.textContent = "";
  try {
    if (kind === "signup") {
      const r = await cloud.signUp(email, pass);
      if (r.needsConfirm) { msg.textContent = "On t'a envoyé un email. Clique sur le lien de confirmation, puis reviens te connecter ici."; return; }
      return cloudEnter(r.uid);
    }
    return cloudEnter(await cloud.signIn(email, pass));
  } catch (e) { msg.textContent = errMsg(e); }
  finally { btns.forEach(b => b.disabled = false); }
}
$("#loginForm").onsubmit = e => { e.preventDefault(); authSubmit("login"); };
$("#liSignup").onclick = () => authSubmit("signup");

/* ---- sync with the server ---- */
async function sync() {
  if (!cloud || !S.session) return;
  const d = await cloud.loadAll(S.session), prev = new Map(S.convos.map(c => [c.id, c]));
  Object.assign(S, { users: d.users.concat(DEMO.users), games: d.games, clips: d.clips.concat(DEMO.visible), follows: d.follows, notifs: d.notifs, saved: { [S.session]: d.saved } });
  S.convos = d.convos.map(c => { const p = prev.get(c.id); if (p) { c._ready = p._ready; c._q = p._q; } return c; });
  prev.forEach(p => { if (p._ready && !p._done && !S.convos.some(c => c.id === p.id)) S.convos.push(p); }); // still being created
}
function afterSync() {
  if (!me()) return;
  window.checkInvite?.();
  renderMe(); renderBadges(); renderSuggest(); renderTaste();
  const v = S.view;
  if (FEEDS.includes(v)) { const els = $$("#feed .clip"); if (!els.length) renderFeed(); else els.forEach(el => { const c = clipById(el.dataset.id); if (c) refreshClip(c); }); }
  else if (v === "messages") { const i = $("#msgIn"), val = i?.value, foc = document.activeElement === i; renderConvs(); renderThread(); const n = $("#msgIn"); if (n && val) n.value = val; if (n && foc) n.focus(); }
  else if (v === "activity") renderActivity();
  else if (v === "profile") renderProfile();
  else if (v === "search") renderSearch();
  else if (v === "explore") updateExCta();
  if ($("#comments").classList.contains("open") && cmClip) { const c = clipById(cmClip.id); if (c) { cmClip = c; openComments(c); } }
}
let unsub = null, syncT = null, poll = null;
const resync = () => { clearTimeout(syncT); syncT = setTimeout(() => sync().then(afterSync).catch(e => console.warn(e)), 500); };
function startLive() {
  if (!cloud) return; stopLive();
  unsub = cloud.subscribe(resync); poll = setInterval(resync, 60000); addEventListener("focus", resync);
}
function stopLive() { unsub && unsub(); unsub = null; clearInterval(poll); removeEventListener("focus", resync); }
async function cloudEnter(uid) {
  S.session = uid;
  try { await sync(); } catch (e) { toast(errMsg(e)); return showAuth("login"); }
  if (!me()) return showAuth("profile"); // account exists but no profile yet
  login(uid); startLive();
}

/* ================= boot ================= */
(async function boot() {
  const cloudP = CLOUD ? (window.supabase ? Promise.resolve() : loadScript(SUPABASE_JS)).then(() => import("./cloud.js")).then(m => m.createCloud(CFG)).catch(e => { console.warn(e); return null; }) : Promise.resolve(null);
  const [cat, demoClips, cl] = await Promise.all([fetch("assets/games.json").then(r => r.json()).catch(() => []), DEMO.load(), cloudP]);
  CATALOG = cat; CATALOG.forEach(g => GAME_IDX.set(g.id, g));
  S.users = S.users.filter(u => !u.demo).concat(DEMO.users);
  cloud = cl;
  if (CLOUD && !cloud) toast("Impossible de joindre le serveur. Vérifie ta connexion.");
  if (cloud) {
    $("#acSwitch").classList.add("hidden");
    let uid = null; try { uid = await cloud.session(); } catch (e) {}
    return uid ? cloudEnter(uid) : showAuth("login");
  }
  const rows = await db.all();
  S.clips = rows.filter(r => r.blob).map(r => ({ ...r, src: URL.createObjectURL(r.blob) })).concat(demoClips);
  if (me()) login(S.session); else showAuth();
})();
// other tabs on this device (another account) can change shared data
addEventListener("storage", e => {
  if (cloud || !e.key || !e.key.startsWith("rsp.")) return; const k = e.key.slice(4); if (k in S && k !== "session") S[k] = store.get(k, S[k]);
  if (!me()) return; renderBadges(); if (S.view === "messages") { renderConvs(); renderThread(); } if (S.view === "activity") renderActivity();
});

/* ================= installable app (PWA) ================= */
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
let installPrompt = null;
function renderInstall() { const show = !standalone(); $("#acInstall").classList.toggle("hidden", !show); $("#sideInstall").classList.toggle("hidden", !installPrompt); }
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installPrompt = e; renderInstall(); if (typeof GATED !== "undefined" && GATED) renderGate(); });
addEventListener("appinstalled", () => { installPrompt = null; renderInstall(); toast("Klutchy est installé"); });
async function doInstall() {
  close("account");
  if (installPrompt) { installPrompt.prompt(); const r = await installPrompt.userChoice.catch(() => null); if (r?.outcome === "accepted") installPrompt = null; renderInstall(); }
  else open("install");
}
$("#acInstall").onclick = doInstall; $("#sideInstall").onclick = doInstall;
renderInstall();
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});


/* ================= install guide =================
   On a phone, Klutchy only opens once it's on the home screen (it then runs full screen, like an app).
   Add ?web=1 to the address to skip the guide while testing. */
const UA = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(UA) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(UA));
const isAndroid = /Android/.test(UA);
const isPhone = isIOS || isAndroid || /Mobi/.test(UA);
const inAppBrowser = /Instagram|FBAN|FBAV|TikTok|musical_ly|Snapchat|Line\/|Twitter/.test(UA);
function needGate() {
  if (!isPhone || standalone()) return false;
  try { if (new URLSearchParams(location.search).has("web")) sessionStorage.setItem("rsp.web", "1"); if (sessionStorage.getItem("rsp.web")) return false; } catch (e) {}
  return true;
}
function renderGate() {
  const step = (txt, ic, pulse) => `<li><span class="n"></span><span>${txt}</span>${ic ? `<span class="ic ${pulse ? "pulse" : ""}">${ic}</span>` : ""}</li>`;
  const appIcon = `<img src="assets/icons/klutchy-192.png?v=2" alt="" style="width:30px;height:30px;border-radius:8px">`;
  let steps;
  if (inAppBrowser) steps = [step("Touche <b>⋯</b> ou <b>⋮</b> en haut de l'écran", icon("dots"), true), step(`Choisis « <b>Ouvrir dans ${isIOS ? "Safari" : "le navigateur"}</b> »`), step("Suis le guide qui s'affiche là-bas")];
  else if (isIOS) steps = [step(`Touche le bouton <b>Partager</b>${/CriOS|FxiOS|EdgiOS/.test(UA) ? " (en haut à droite)" : " en bas de l'écran"}`, icon("ios-share"), true),
    step("Fais défiler et choisis « <b>Sur l'écran d'accueil</b> »", icon("addsq")), step("Ouvre <b>Klutchy</b> depuis son icône", appIcon)];
  else steps = [step("Touche le menu <b>⋮</b> en haut à droite", icon("kebab"), true), step("Choisis « <b>Installer l'application</b> » ou « <b>Ajouter à l'écran d'accueil</b> »", icon("addsq")), step("Ouvre <b>Klutchy</b> depuis son icône", appIcon)];
  $("#gateSteps").innerHTML = steps.join("");
  const inv = (location.hash.match(/qg=([a-z0-9]+)/i) || [])[1] || (() => { try { return sessionStorage.getItem("rsp.invite"); } catch (e) {} })();
  if (inv && !$("#gateInvite")) {
    $("#gateSteps").insertAdjacentHTML("beforebegin", `<div class="gate-invite" id="gateInvite"><b>Tu es invité dans un QG</b><span>Une fois l'app ouverte : Social → QG → « Rejoindre avec un code »</span><button class="btn sec" id="gateCode">Copier le code ${esc(inv)}</button></div>`);
    $("#gateCode").onclick = () => { navigator.clipboard?.writeText(inv).then(() => toast("Code copié"), () => {}); };
  }
  $$("#gateSteps .n").forEach((n, i) => n.textContent = i + 1);
  $("#gateArrow").classList.toggle("hidden", !(isIOS && /iPhone/.test(UA) && !/CriOS|FxiOS|EdgiOS/.test(UA) && !inAppBrowser));
  $("#gateInstall").classList.toggle("hidden", !installPrompt);
  $("#gateNote").textContent = "Déjà installée ? Ouvre Klutchy depuis ton écran d'accueil.";
}
$("#gateInstall").onclick = async () => { if (!installPrompt) return; installPrompt.prompt(); await installPrompt.userChoice.catch(() => null); installPrompt = null; renderGate(); };
const GATED = needGate();
if (GATED) { $("#gate").classList.remove("hidden"); renderGate(); }
addEventListener("appinstalled", () => { if (GATED) $("#gateNote").textContent = "C'est installé ! Ouvre Klutchy depuis ton écran d'accueil."; });

/* computer: QR code to open Klutchy on a phone */
(function () {
  const url = location.origin + location.pathname, local = /localhost|127\.0\.0\.1/.test(location.hostname);
  $("#deskUrl").textContent = local ? "Lien local : il ne marche que sur cet ordinateur. Mets Klutchy en ligne pour scanner le code." : url.replace(/^https?:\/\//, "");
  try { const q = qrcode(0, "M"); q.addData(url); q.make(); $("#qr").innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch (e) { $("#qr").classList.add("hidden"); }
})();

/* splash: the app icon pops in, once per session */
(function () {
  const sp = $("#splash");
  let seen = false; try { seen = sessionStorage.getItem("rsp.splash") === "1"; sessionStorage.setItem("rsp.splash", "1"); } catch (e) {}
  const hide = () => { if (sp.classList.contains("out")) return; sp.classList.add("out"); setTimeout(() => sp.remove(), 600); };
  if (seen || GATED || matchMedia("(prefers-reduced-motion: reduce)").matches) { sp.remove(); return; }
  setTimeout(hide, 1500); sp.addEventListener("click", hide);
})();


/* ---------- interactive controller menu: touch the pad (or swipe it up) and it lifts, buttons pop and a shortcut drawer slides out ---------- */
(function padMenu() {
  const pad = document.getElementById("pad"); if (!pad) return;
  let t = 0, y0 = null;
  const set = on => {
    if (pad.classList.contains("open") === on) { if (on) arm(); return; }
    pad.classList.toggle("open", on); if (on) { arm(); try { navigator.vibrate?.(8); } catch (e) {} } else clearTimeout(t);
  };
  const arm = () => { clearTimeout(t); t = setTimeout(() => set(false), 4500); };
  pad.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) { if (pad.classList.contains("open")) setTimeout(() => set(false), 140); return; }
    set(!pad.classList.contains("open"));
  });
  pad.addEventListener("touchstart", e => { y0 = e.touches[0].clientY; }, { passive: true });
  pad.addEventListener("touchmove", e => { if (y0 == null) return; const dy = e.touches[0].clientY - y0; if (dy < -18) { set(true); y0 = null; } else if (dy > 18) { set(false); y0 = null; } }, { passive: true });
  document.addEventListener("pointerdown", e => { if (!pad.contains(e.target)) set(false); }, true);
  // pressing a button tips the controller slightly towards that side, like a real pad in your hands
  let tt = 0;
  pad.addEventListener("pointerdown", e => {
    const b = e.target.closest(".pb,.plus"); if (!b) return;
    const r = pad.getBoundingClientRect(), x = ((b.getBoundingClientRect().left + b.offsetWidth / 2) - r.left) / r.width - .5;
    pad.style.setProperty("--tilt", (x * 3).toFixed(2) + "deg"); clearTimeout(tt); tt = setTimeout(() => pad.style.setProperty("--tilt", "0deg"), 160);
    try { navigator.vibrate?.(5); } catch (e) {}
  });
  // first time: show once that the controller opens
  if (!store.get("padSeen", false)) setTimeout(() => { if (me() && !$("#app").classList.contains("hidden")) { set(true); store.set("padSeen", true); } }, 2600);
})();
