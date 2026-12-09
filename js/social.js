/* Respawn — QG (serveurs avec salons texte et vocaux), Lobbies (trouver des joueurs) et petites explications.
   Chargé après app.js : utilise ses outils ($, esc, avatar, S, cloud, setView…).
   Les QG et Lobbies passent par le serveur Supabase (tables créées par supabase/02-qg-lobbies.sql). */
"use strict";

const SOC = {
  hubs: [], members: [], hub: null, channels: [], chan: null, msgs: [], tab: "mine",
  lobbies: [], lmembers: [], lobby: null, lmsgs: [], lfilter: "all",
  missing: false, subs: [], loaded: false,
};
const sb = () => cloud?.sb;
const tableMissing = e => /42P01|PGRST20[05]|does not exist|Could not find the table/i.test((e?.code || "") + " " + (e?.message || ""));
const q = async p => { const r = await p; if (r.error) { if (tableMissing(r.error)) SOC.missing = true; throw r.error; } return r.data; };
const socUnsub = () => { SOC.subs.forEach(c => sb()?.removeChannel(c)); SOC.subs = []; };
const subscribe = (name, table, filter, fn) => {
  if (!sb()) return;
  const ch = sb().channel(name + ":" + Math.random().toString(36).slice(2, 7));
  ch.on("postgres_changes", { event: "*", schema: "public", table, ...(filter ? { filter } : {}) }, fn).subscribe();
  SOC.subs.push(ch);
};
function needServer(el, what) {
  el.innerHTML = SOC.missing
    ? `<div class="empty"><h2>Mise à jour du serveur nécessaire</h2><p>Les ${what} ont besoin d'une petite mise à jour de la base de données. Lance le fichier <b>supabase/02-qg-lobbies.sql</b> dans Supabase (SQL Editor), puis recharge l'app.</p></div>`
    : `<div class="empty"><h2>Connexion requise</h2><p>Les ${what} fonctionnent quand Respawn est relié au serveur.</p></div>`;
}
const hubIcon = (h, s = 48) => `<span class="hub-ic" style="--s:${s}px;--c:${h.color || "#9146ff"}">${h.icon_url ? `<img src="${h.icon_url}" alt="">` : esc((h.name || "?").trim().slice(0, 2).toUpperCase())}</span>`;
const HUB_COLORS = ["#9146ff", "#ff4d5e", "#ffb020", "#22c55e", "#0ea5e9", "#f472b6", "#14b8a6", "#64748b"];

/* ================= QG ================= */
async function loadHubs() {
  if (!sb()) return;
  const [hubs, members] = await Promise.all([q(sb().from("hubs").select("*").order("created_at")), q(sb().from("hub_members").select("hub_id,uid,role"))]);
  SOC.hubs = hubs; SOC.members = members; SOC.loaded = true;
}
const myHubs = () => SOC.hubs.filter(h => SOC.members.some(m => m.hub_id === h.id && m.uid === S.session));
const hubCount = id => SOC.members.filter(m => m.hub_id === id).length;
const myRole = id => SOC.members.find(m => m.hub_id === id && m.uid === S.session)?.role;

async function renderHubs() {
  const el = $("#hubsPane");
  if (!cloud) return needServer(el, "QG");
  if (!SOC.loaded) el.innerHTML = `<div class="loader"></div>`;
  try { await loadHubs(); } catch (e) { return needServer(el, "QG"); }
  const mine = myHubs(), qtxt = norm($("#hubSearch")?.value || "");
  const discover = SOC.hubs.filter(h => h.is_public && !mine.includes(h) && (!qtxt || norm(h.name + " " + h.about).includes(qtxt)))
    .sort((a, b) => (b.official - a.official) || hubCount(b.id) - hubCount(a.id));
  const card = h => `<button class="hub-row" data-hub="${h.id}">${hubIcon(h)}<span class="t"><b>${esc(h.name)}${h.official ? ' <i class="ok">Officiel</i>' : ""}</b><small>${fmt(hubCount(h.id))} membre${hubCount(h.id) > 1 ? "s" : ""}${h.about ? " · " + esc(h.about) : ""}</small></span>${icon("back")}</button>`;
  el.innerHTML = `
    <div class="hub-actions"><button class="btn primary" data-soc="newhub">${icon("plus")}Créer un QG</button><button class="btn sec" data-soc="joincode">Rejoindre avec un code</button></div>
    <h4 class="label">Tes QG</h4>
    ${mine.length ? `<div class="hub-list">${mine.map(card).join("")}</div>` : `<p class="none">Tu n'es dans aucun QG. Crée le tien ou rejoins-en un ci-dessous.</p>`}
    <h4 class="label">Découvrir</h4>
    <label class="search small"><svg><use href="#i-search"/></svg><input id="hubSearch" placeholder="Chercher un QG" autocomplete="off" value="${esc($("#hubSearch")?.value || "")}"></label>
    ${discover.length ? `<div class="hub-list">${discover.map(card).join("")}</div>` : `<p class="none">Aucun QG public pour l'instant.</p>`}`;
  $("#hubSearch").oninput = () => { clearTimeout(renderHubs.t); renderHubs.t = setTimeout(renderHubs, 200); };
}

async function openHub(id) {
  SOC.hub = SOC.hubs.find(h => h.id === id) || (await q(sb().from("hubs").select("*").eq("id", id).single()));
  setView("hub");
}
async function renderHub() {
  const h = SOC.hub, el = $("#p-hub"); if (!h) return setView("hubs");
  try {
    SOC.channels = await q(sb().from("hub_channels").select("*").eq("hub_id", h.id).order("position").order("created_at"));
    await loadHubs(); SOC.hub = SOC.hubs.find(x => x.id === h.id) || h;
  } catch (e) { return needServer(el, "QG"); }
  const member = !!myRole(h.id), role = myRole(h.id), text = SOC.channels.filter(c => c.kind === "text"), voice = SOC.channels.filter(c => c.kind === "voice");
  const memberIds = SOC.members.filter(m => m.hub_id === h.id);
  el.innerHTML = `
    <div class="phead"><button class="iconbtn ghost" data-view="hubs" aria-label="Retour">${icon("back")}</button>${hubIcon(SOC.hub, 40)}
      <div class="t"><b>${esc(SOC.hub.name)}</b><small>${fmt(memberIds.length)} membre${memberIds.length > 1 ? "s" : ""}${SOC.hub.is_public ? "" : " · privé"}</small></div>
      ${member ? `<button class="iconbtn ghost" data-soc="hubmenu" aria-label="Options">${icon("dots")}</button>` : ""}</div>
    ${SOC.hub.about ? `<p class="hub-about">${esc(SOC.hub.about)}</p>` : ""}
    ${member ? "" : `<button class="btn primary wide" data-soc="joinhub">Rejoindre ce QG</button>`}
    <h4 class="label">Salons textuels</h4>
    <div class="chan-list">${text.map(c => `<button class="chan" data-chan="${c.id}"><span class="hash">#</span>${esc(c.name)}</button>`).join("")}${["owner", "mod"].includes(role) ? `<button class="chan add" data-soc="newchan" data-kind="text"><span class="hash">+</span>Salon textuel</button>` : ""}</div>
    <h4 class="label">Salons vocaux</h4>
    <div class="chan-list">${voice.map(c => `<button class="chan voice ${Voice.chan?.id === c.id ? "live" : ""}" data-chan="${c.id}">${icon("sound")}${esc(c.name)}<span class="vc-people" data-vc="${c.id}"></span></button>`).join("")}${["owner", "mod"].includes(role) ? `<button class="chan add" data-soc="newchan" data-kind="voice"><span class="hash">+</span>Salon vocal</button>` : ""}</div>
    <h4 class="label">Membres</h4>
    <div class="people">${memberIds.slice(0, 30).map(m => { const u = userById(m.uid); return `<button data-user="${u.id}">${avatar(u, 48)}<span>${m.role === "owner" ? "👑 " : ""}@${esc(u.handle)}</span></button>`; }).join("")}</div>`;
  Voice.peek(voice);
}

async function openChan(id) {
  SOC.chan = SOC.channels.find(c => c.id === id);
  if (!SOC.chan) return;
  if (SOC.chan.kind === "voice") return setView("voice");
  setView("chan");
}
async function renderChan() {
  const c = SOC.chan, el = $("#p-chan"); if (!c) return setView("hub");
  const member = !!myRole(c.hub_id);
  el.innerHTML = `<div class="phead"><button class="iconbtn ghost" data-view="hub" aria-label="Retour">${icon("back")}</button>
      <div class="t"><b># ${esc(c.name)}</b><small>${esc(SOC.hub?.name || "")}</small></div></div>
    <div class="hchat" id="hchat"><div class="loader"></div></div>
    ${member ? `<form class="composer" id="hcomp"><input id="hcIn" placeholder="Écrire dans #${esc(c.name)}" autocomplete="off" maxlength="2000"><button class="iconbtn" type="submit" aria-label="Envoyer">${icon("msg")}</button></form>`
      : `<div class="composer"><button class="btn primary wide" data-soc="joinhub">Rejoindre le QG pour écrire</button></div>`}`;
  try { SOC.msgs = (await q(sb().from("hub_messages").select("*").eq("channel_id", c.id).order("created_at", { ascending: false }).limit(100))).reverse(); }
  catch (e) { return needServer(el, "QG"); }
  drawChat();
  socUnsub();
  subscribe("hubmsg", "hub_messages", `channel_id=eq.${c.id}`, p => {
    if (p.eventType === "INSERT" && !SOC.msgs.some(m => m.id === p.new.id)) { SOC.msgs.push(p.new); drawChat(); }
    if (p.eventType === "DELETE") { SOC.msgs = SOC.msgs.filter(m => m.id !== p.old.id); drawChat(); }
  });
  $("#hcomp")?.addEventListener("submit", async e => {
    e.preventDefault(); const t = $("#hcIn").value.trim(); if (!t) return; $("#hcIn").value = "";
    const m = { id: uuid(), channel_id: c.id, hub_id: c.hub_id, uid: S.session, t, created_at: new Date().toISOString() };
    SOC.msgs.push(m); drawChat();
    try { await q(sb().from("hub_messages").insert({ id: m.id, channel_id: m.channel_id, hub_id: m.hub_id, uid: m.uid, t })); }
    catch (err) { SOC.msgs = SOC.msgs.filter(x => x !== m); drawChat(); toast(errMsg(err)); }
  });
}
function drawChat() {
  const box = $("#hchat"); if (!box) return;
  let html = "", last = null;
  SOC.msgs.forEach(m => {
    const at = new Date(m.created_at).getTime(), u = userById(m.uid), cont = last && last.uid === m.uid && at - last.at < 5 * 6e4;
    if (!last || new Date(last.at).toDateString() !== new Date(at).toDateString()) html += `<div class="tstamp">${new Date(at).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</div>`;
    html += cont ? `<div class="hmsg cont"><p>${linkify(m.t)}</p></div>`
      : `<div class="hmsg">${avatar(u, 36).replace('class="av"', `class="av" data-user="${u.id}"`)}<div><b data-user="${u.id}">${esc(u.name)}</b><time>${hhmm(at)}</time><p>${linkify(m.t)}</p></div></div>`;
    last = { uid: m.uid, at };
  });
  box.innerHTML = html || `<div class="sys">C'est le début de ce salon. Dis bonjour !</div>`;
  box.scrollTop = box.scrollHeight;
}
const linkify = t => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');

/* ---- QG : créer, rejoindre, gérer ---- */
let nhColor = HUB_COLORS[0], nhIcon = "";
function openNewHub() {
  nhColor = HUB_COLORS[0]; nhIcon = "";
  $("#nhName").value = ""; $("#nhAbout").value = ""; $("#nhPublic").checked = true;
  $("#nhColors").innerHTML = HUB_COLORS.map(c => `<button type="button" class="swatch ${c === nhColor ? "on" : ""}" data-color="${c}" style="--c:${c}" aria-label="Couleur"></button>`).join("");
  nhPreview(); open("newhub"); setTimeout(() => $("#nhName").focus(), 60);
}
function nhPreview() { $("#nhPrev").innerHTML = hubIcon({ name: $("#nhName").value || "QG", color: nhColor, icon_url: nhIcon }, 64); $("#nhGo").disabled = $("#nhName").value.trim().length < 2; }
$("#nhName").addEventListener("input", nhPreview);
$("#nhColors").onclick = e => { const b = e.target.closest("[data-color]"); if (!b) return; nhColor = b.dataset.color; $$("#nhColors .swatch").forEach(x => x.classList.toggle("on", x === b)); nhPreview(); };
$("#nhFile").onchange = e => cropImage(e.target.files[0], 256, 256).then(d => { nhIcon = d; nhPreview(); }).catch(() => toast("Choisis une image"));
$("#nhGo").onclick = async () => {
  const b = $("#nhGo"); b.disabled = true; b.textContent = "Création…";
  try {
    let icon_url = "";
    if (nhIcon) { const blob = await (await fetch(nhIcon)).blob(), path = `${S.session}/hub-${Date.now()}.jpg`; await q(sb().storage.from("images").upload(path, blob, { contentType: "image/jpeg" })); icon_url = sb().storage.from("images").getPublicUrl(path).data.publicUrl; }
    const h = await q(sb().from("hubs").insert({ name: $("#nhName").value.trim(), about: $("#nhAbout").value.trim(), color: nhColor, icon_url, is_public: $("#nhPublic").checked, owner: S.session }).select().single());
    close("newhub"); toast("QG créé"); await loadHubs(); openHub(h.id);
  } catch (e) { toast(errMsg(e)); } finally { b.disabled = false; b.textContent = "Créer le QG"; }
};
async function joinHub() {
  try { await q(sb().from("hub_members").insert({ hub_id: SOC.hub.id, uid: S.session })); toast(`Bienvenue dans ${SOC.hub.name}`); renderHub(); }
  catch (e) { toast(errMsg(e)); }
}
$("#jcGo").onclick = async () => {
  const raw = $("#jcCode").value.trim(), code = (raw.match(/qg=([a-z0-9]+)/i) || raw.match(/code\s*:\s*([a-z0-9]+)/i) || [, raw.split(/\s+/).pop()])[1]; if (!code) return;
  try { const id = await q(sb().rpc("join_hub_by_code", { code })); close("joincode"); await loadHubs(); openHub(id); toast("QG rejoint"); }
  catch (e) { toast(/bad_code/.test(e.message) ? "Ce code ne correspond à aucun QG" : errMsg(e)); }
};
function openHubMenu() {
  const h = SOC.hub, role = myRole(h.id), owner = role === "owner";
  $("#hmCode").textContent = h.invite_code;
  $("#hmOwner").classList.toggle("hidden", !owner);
  $("#hmLeave").classList.toggle("hidden", owner || h.official);
  if (owner) { $("#hmName").value = h.name; $("#hmAbout").value = h.about; $("#hmPublic").checked = h.is_public; }
  open("hubmenu");
}
$("#hmCopy").onclick = () => { const h = SOC.hub; navigator.clipboard?.writeText(`Rejoins mon QG « ${h.name} » sur Respawn : ${location.origin}${location.pathname}#qg=${h.invite_code}\nCode : ${h.invite_code}`).catch(() => {}); toast("Invitation copiée"); };
$("#hmSave").onclick = async () => {
  try { await q(sb().from("hubs").update({ name: $("#hmName").value.trim(), about: $("#hmAbout").value.trim(), is_public: $("#hmPublic").checked }).eq("id", SOC.hub.id)); close("hubmenu"); toast("QG mis à jour"); renderHub(); }
  catch (e) { toast(errMsg(e)); }
};
$("#hmDelete").onclick = async () => {
  if (!confirm(`Supprimer « ${SOC.hub.name} » ? Tous ses salons et messages seront effacés.`)) return;
  try { await q(sb().from("hubs").delete().eq("id", SOC.hub.id)); close("hubmenu"); SOC.hub = null; setView("hubs"); toast("QG supprimé"); } catch (e) { toast(errMsg(e)); }
};
$("#hmLeave").onclick = async () => {
  if (!confirm("Quitter ce QG ?")) return;
  try { await q(sb().from("hub_members").delete().match({ hub_id: SOC.hub.id, uid: S.session })); close("hubmenu"); setView("hubs"); } catch (e) { toast(errMsg(e)); }
};
$("#ncnGo").onclick = async () => {
  const name = $("#ncnName").value.trim().toLowerCase().replace(/\s+/g, "-"), kind = $("#ncnVoice").checked ? "voice" : "text"; if (!name) return;
  try { await q(sb().from("hub_channels").insert({ hub_id: SOC.hub.id, name: kind === "voice" ? $("#ncnName").value.trim() : name, kind, position: SOC.channels.length })); close("newchan"); renderHub(); }
  catch (e) { toast(errMsg(e)); }
};

/* ================= Vocal =================
   Audio en direct entre navigateurs (WebRTC). Le serveur Supabase sert seulement à se présenter (« signalisation ») :
   le son passe directement d'un appareil à l'autre. Jusqu'à 8 personnes par salon vocal. */
const VOICE_MAX = 8;
const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
const Voice = {
  chan: null, hub: null, ch: null, stream: null, peers: new Map(), people: {}, muted: false, deaf: false, speaking: new Set(), peeks: [], ctx: null,
  async join(chan, hub) {
    if (this.chan?.id === chan.id) return;
    if (this.chan) await this.leave();
    if (!navigator.mediaDevices?.getUserMedia) return toast("Ton navigateur ne permet pas le vocal");
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }); }
    catch (e) { return toast("Autorise le micro pour rejoindre le vocal"); }
    this.chan = chan; this.hub = hub; this.muted = false; this.deaf = false;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.meter(S.session, this.stream);
    const ch = sb().channel("voice:" + chan.id, { config: { presence: { key: S.session }, broadcast: { self: false } } });
    this.ch = ch;
    ch.on("presence", { event: "sync" }, () => { this.people = ch.presenceState(); this.syncPeers(); this.draw(); });
    ch.on("broadcast", { event: "signal" }, ({ payload }) => this.onSignal(payload));
    ch.subscribe(async status => {
      if (status !== "SUBSCRIBED") return;
      const n = Object.keys(ch.presenceState()).length;
      if (n >= VOICE_MAX) { toast(`Salon vocal plein (${VOICE_MAX} max)`); return this.leave(); }
      await ch.track({ muted: false, at: Date.now() });
    });
    this.draw(); toast(`Connecté à ${chan.name}`);
  },
  syncPeers() {
    const ids = Object.keys(this.people).filter(id => id !== S.session);
    ids.forEach(id => { if (!this.peers.has(id) && S.session < id) this.call(id); }); // le plus petit identifiant appelle : jamais deux appels croisés
    [...this.peers.keys()].forEach(id => { if (!ids.includes(id)) this.drop(id); });
  },
  peer(id) {
    let p = this.peers.get(id); if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: ICE });
    p = { pc, queue: [] }; this.peers.set(id, p);
    this.stream.getTracks().forEach(t => pc.addTrack(t, this.stream));
    pc.onicecandidate = e => e.candidate && this.send(id, { type: "ice", c: e.candidate });
    pc.ontrack = e => {
      let a = document.getElementById("va-" + id);
      if (!a) { a = document.createElement("audio"); a.id = "va-" + id; a.autoplay = true; a.playsInline = true; document.body.appendChild(a); }
      a.srcObject = e.streams[0]; a.muted = this.deaf; a.play().catch(() => {}); this.meter(id, e.streams[0]);
    };
    pc.onconnectionstatechange = () => { if (pc.connectionState === "failed") { this.drop(id); if (S.session < id) setTimeout(() => this.people[id] && this.call(id), 1500); } this.draw(); };
    return p;
  },
  async call(id) { const { pc } = this.peer(id); const o = await pc.createOffer(); await pc.setLocalDescription(o); this.send(id, { type: "offer", sdp: pc.localDescription }); },
  async onSignal(m) {
    if (m.to !== S.session || !this.stream) return;
    const p = this.peer(m.from), pc = p.pc;
    try {
      if (m.type === "offer") { await pc.setRemoteDescription(m.sdp); const a = await pc.createAnswer(); await pc.setLocalDescription(a); this.send(m.from, { type: "answer", sdp: pc.localDescription }); }
      else if (m.type === "answer") await pc.setRemoteDescription(m.sdp);
      else if (m.type === "ice") { if (pc.remoteDescription) await pc.addIceCandidate(m.c); else p.queue.push(m.c); return; }
      while (p.queue.length) await pc.addIceCandidate(p.queue.shift()).catch(() => {});
    } catch (e) { console.warn("vocal", e); }
  },
  send(to, msg) { this.ch?.send({ type: "broadcast", event: "signal", payload: { ...msg, to, from: S.session } }); },
  drop(id) { const p = this.peers.get(id); if (p) { p.pc.close(); this.peers.delete(id); } document.getElementById("va-" + id)?.remove(); this.speaking.delete(id); },
  meter(id, stream) {
    try {
      const src = this.ctx.createMediaStreamSource(stream), an = this.ctx.createAnalyser(); an.fftSize = 512; src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      const tick = () => {
        if (!this.chan || (id !== S.session && !this.peers.has(id))) return;
        an.getByteTimeDomainData(buf); let s = 0; for (const v of buf) s += (v - 128) ** 2;
        const on = Math.sqrt(s / buf.length) > 6 && !(id === S.session && this.muted);
        if (on !== this.speaking.has(id)) { on ? this.speaking.add(id) : this.speaking.delete(id); $$(`[data-vu="${id}"]`).forEach(x => x.classList.toggle("talk", on)); }
        requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {}
  },
  toggleMute() { this.muted = !this.muted; this.stream?.getAudioTracks().forEach(t => t.enabled = !this.muted); this.ch?.track({ muted: this.muted, at: Date.now() }); this.draw(); },
  toggleDeaf() { this.deaf = !this.deaf; $$("audio[id^=va-]").forEach(a => a.muted = this.deaf); this.draw(); },
  async leave() {
    this.peers.forEach((_, id) => this.drop(id));
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null;
    if (this.ch) { await this.ch.untrack().catch(() => {}); sb().removeChannel(this.ch); this.ch = null; }
    this.ctx?.close().catch(() => {}); this.ctx = null;
    this.chan = null; this.people = {}; this.speaking.clear(); this.draw();
  },
  // qui est dans les salons vocaux d'un QG, sans s'y connecter
  peek(voiceChans) {
    this.peeks.forEach(c => sb().removeChannel(c)); this.peeks = [];
    voiceChans.forEach(vc => {
      if (this.chan?.id === vc.id) return this.drawPeek(vc.id, this.people);
      const ch = sb().channel("voice:" + vc.id, { config: { presence: { key: "peek-" + S.session } } });
      ch.on("presence", { event: "sync" }, () => this.drawPeek(vc.id, ch.presenceState())).subscribe();
      this.peeks.push(ch);
    });
  },
  drawPeek(id, state) {
    const ids = Object.keys(state).filter(k => !k.startsWith("peek-")), el = document.querySelector(`[data-vc="${id}"]`); if (!el) return;
    el.innerHTML = ids.length ? `<span class="av-stack" style="--s:22px">${ids.slice(0, 4).map(i => avatar(userById(i), 22)).join("")}</span>${ids.length > 4 ? `+${ids.length - 4}` : ""}` : "";
  },
  draw() {
    const bar = $("#voiceBar"), on = !!this.chan;
    bar.classList.toggle("hidden", !on || S.view === "voice");
    if (on) bar.innerHTML = `<span class="dot-live"></span><span class="t"><b>Vocal · ${esc(this.chan.name)}</b><small>${esc(this.hub?.name || "")}</small></span>
      <button class="iconbtn ghost ${this.muted ? "off" : ""}" data-voice="mute" aria-label="Micro">${icon(this.muted ? "mic-off" : "mic")}</button>
      <button class="iconbtn danger" data-voice="leave" aria-label="Quitter">${icon("phone-off")}</button>`;
    if (S.view === "voice") renderVoice();
    if (S.view === "hub") $$(".chan.voice").forEach(b => b.classList.toggle("live", b.dataset.chan === this.chan?.id));
  },
};
function renderVoice() {
  const c = SOC.chan, el = $("#p-voice"); if (!c) return setView("hub");
  const inside = Voice.chan?.id === c.id, ids = inside ? Object.keys(Voice.people) : [];
  if (inside && !ids.includes(S.session)) ids.unshift(S.session);
  el.innerHTML = `<div class="phead"><button class="iconbtn ghost" data-view="hub" aria-label="Retour">${icon("back")}</button>
      <div class="t"><b>${icon("sound")} ${esc(c.name)}</b><small>${esc(SOC.hub?.name || "")} · ${inside ? ids.length + "/" + VOICE_MAX : "salon vocal"}</small></div></div>
    <div class="vgrid">${inside ? ids.map(id => { const u = userById(id), muted = Voice.people[id]?.[0]?.muted || (id === S.session && Voice.muted);
        return `<div class="vtile" data-vu="${id}">${avatar(u, 76)}<b>${esc(u.name)}</b>${muted ? `<span class="vmute">${icon("mic-off")}</span>` : ""}</div>`; }).join("")
      : `<div class="vjoin"><span class="vbig">${icon("sound")}</span><p>Rejoins le salon pour parler avec les autres en direct. Ton micro sera utilisé.</p></div>`}</div>
    <div class="vctrl">${inside ? `
      <button class="vbtn ${Voice.muted ? "off" : ""}" data-voice="mute">${icon(Voice.muted ? "mic-off" : "mic")}<span>${Voice.muted ? "Micro coupé" : "Micro"}</span></button>
      <button class="vbtn ${Voice.deaf ? "off" : ""}" data-voice="deaf">${icon(Voice.deaf ? "muted" : "sound")}<span>${Voice.deaf ? "Son coupé" : "Son"}</span></button>
      <button class="vbtn danger" data-voice="leave">${icon("phone-off")}<span>Quitter</span></button>`
      : `<button class="btn primary wide" data-voice="join">Rejoindre le vocal</button>`}</div>`;
  ids.forEach(id => Voice.speaking.has(id) && document.querySelector(`[data-vu="${id}"]`)?.classList.add("talk"));
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-voice]"); if (!b) return;
  const a = b.dataset.voice;
  if (a === "join") { if (!myRole(SOC.chan.hub_id)) return toast("Rejoins le QG pour aller en vocal"); await Voice.join(SOC.chan, SOC.hub); Intro.maybe("voice"); }
  if (a === "mute") Voice.toggleMute();
  if (a === "deaf") Voice.toggleDeaf();
  if (a === "leave") { await Voice.leave(); toast("Vocal quitté"); }
  if (S.view === "voice") renderVoice();
});
$("#voiceBar").addEventListener("click", e => { if (e.target.closest("[data-voice]")) return; if (Voice.chan) { SOC.hub = Voice.hub; SOC.chan = Voice.chan; setView("voice"); } });

/* ================= Lobbies ================= */
const PLAT = { ps: ["PlayStation", "#0070d1", "psn"], xbox: ["Xbox", "#107c10", "xbox"], pc: ["PC", "#3a3a3a", "steam"], switch: ["Switch", "#e60012", "switch"], mobile: ["Mobile", "#7c3aed", "discord"], cross: ["Crossplay", "#0f766e", null] };
const MODES = ["1v1", "2v2", "Duo", "Trio", "Squad", "Classé", "Fun", "Tournoi", "Coop"];
const platTag = p => `<span class="plat" style="--pc:${PLAT[p]?.[1]}">${PLAT[p]?.[0] || p}</span>`;
function when(ts) {
  const d = new Date(ts), now = Date.now();
  if (d.getTime() <= now + 5 * 6e4) return "Maintenant";
  const sameDay = d.toDateString() === new Date().toDateString(), tomorrow = d.toDateString() === new Date(now + 864e5).toDateString();
  return `${sameDay ? "Aujourd'hui" : tomorrow ? "Demain" : d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" })} à ${hhmm(d)}`;
}
async function loadLobbies() {
  const since = new Date(Date.now() - 4 * 36e5).toISOString();
  const [lobbies, members] = await Promise.all([
    q(sb().from("lobbies").select("*").neq("status", "closed").gte("starts_at", since).order("starts_at").limit(200)),
    q(sb().from("lobby_members").select("lobby_id,uid,joined_at")),
  ]);
  SOC.lobbies = lobbies; SOC.lmembers = members;
}
const lobbyPeople = id => SOC.lmembers.filter(m => m.lobby_id === id).sort((a, b) => a.joined_at < b.joined_at ? -1 : 1);
const inLobby = id => SOC.lmembers.some(m => m.lobby_id === id && m.uid === S.session);
async function renderLobbies() {
  const el = $("#lobbyList");
  if (!cloud) return needServer(el, "Lobbies");
  if (!SOC.lobbies.length) el.innerHTML = `<div class="loader"></div>`;
  try { await loadLobbies(); } catch (e) { return needServer(el, "Lobbies"); }
  $("#lobbyChips").innerHTML = [["all", "Tous"], ["mine", "Les miens"], ...Object.entries(PLAT).map(([k, v]) => [k, v[0]])].map(([k, l]) => `<button class="chip ${SOC.lfilter === k ? "on" : ""}" data-lf="${k}">${l}</button>`).join("");
  const qt = norm($("#lobbySearch").value);
  const list = SOC.lobbies.filter(l => (SOC.lfilter === "all" || (SOC.lfilter === "mine" ? inLobby(l.id) : l.platform === SOC.lfilter || l.platform === "cross"))
    && (!qt || norm(l.title + " " + l.goal + " " + gameById(l.game).name).includes(qt)));
  el.innerHTML = list.length ? list.map(lobbyCard).join("") : `<div class="empty"><h2>Aucun lobby ${SOC.lfilter === "mine" ? "rejoint" : "ouvert"}</h2><p>Lance le tien : choisis le jeu, le mode et le nombre de places. Les autres n'ont plus qu'à te rejoindre.</p><button class="btn primary" data-soc="newlobby">Créer un lobby</button></div>`;
  socUnsub();
  subscribe("lobbies", "lobbies", null, () => { clearTimeout(renderLobbies.t); renderLobbies.t = setTimeout(renderLobbies, 400); });
  subscribe("lmembers", "lobby_members", null, () => { clearTimeout(renderLobbies.t); renderLobbies.t = setTimeout(renderLobbies, 400); });
}
function lobbyCard(l) {
  const g = gameById(l.game), ppl = lobbyPeople(l.id), host = userById(l.host), mine = inLobby(l.id), full = ppl.length >= l.max_players;
  return `<article class="lcard" data-lobby="${l.id}">
    <span class="lcover">${art(g)}</span>
    <div class="lbody">
      <div class="ltop"><b>${esc(l.title)}</b>${platTag(l.platform)}</div>
      <small class="lgame">${esc(g.name)}</small>
      ${l.goal ? `<p>${esc(l.goal)}</p>` : ""}
      <div class="lmeta">${avatar(host, 20)}<span>@${esc(host.handle)}</span><span class="lwhen">${when(l.starts_at)}</span></div>
      <div class="lfoot"><span class="slots">${Array.from({ length: Math.min(l.max_players, 12) }, (_, i) => `<i class="${i < ppl.length ? "on" : ""}"></i>`).join("")}<em>${ppl.length}/${l.max_players}</em></span>
        ${mine ? `<span class="in">Tu y es</span>` : `<button class="btn primary sm" data-ljoin="${l.id}" ${full ? "disabled" : ""}>${full ? "Complet" : "Rejoindre"}</button>`}</div>
    </div></article>`;
}
async function joinLobby(id) {
  try { await q(sb().from("lobby_members").insert({ lobby_id: id, uid: S.session })); toast("Tu as rejoint le lobby"); await loadLobbies(); SOC.lobby = SOC.lobbies.find(l => l.id === id); setView("lobby"); }
  catch (e) { toast(/lobby_full/.test(e.message) ? "Ce lobby est complet" : /lobby_closed/.test(e.message) ? "Ce lobby est fermé" : errMsg(e)); }
}
async function renderLobby() {
  const l = SOC.lobby, el = $("#p-lobby"); if (!l) return setView("lobbies");
  try { await loadLobbies(); } catch (e) { return needServer(el, "Lobbies"); }
  const fresh = SOC.lobbies.find(x => x.id === l.id); if (!fresh) { toast("Ce lobby est terminé"); return setView("lobbies"); }
  SOC.lobby = fresh;
  const g = gameById(fresh.game), ppl = lobbyPeople(fresh.id), mine = inLobby(fresh.id), host = fresh.host === S.session, tagKey = PLAT[fresh.platform]?.[2];
  const idOf = u => { const t = u.tags || {}; if (tagKey && t[tagKey]) return [PLAT[fresh.platform][0], t[tagKey]]; const any = Object.entries(t)[0]; return any ? [any[0].toUpperCase(), any[1]] : null; };
  el.innerHTML = `<div class="phead"><button class="iconbtn ghost" data-view="lobbies" aria-label="Retour">${icon("back")}</button>
      <div class="t"><b>${esc(fresh.title)}</b><small>${esc(g.name)}</small></div>${platTag(fresh.platform)}</div>
    <div class="lhero"><span class="lcover big">${art(g)}</span><div>
      <p class="lgoal">${fresh.goal ? esc(fresh.goal) : "Pas d'objectif précisé."}</p>
      <div class="lmeta"><span class="lwhen">${when(fresh.starts_at)}</span><span>${ppl.length}/${fresh.max_players} joueurs</span></div></div></div>
    <h4 class="label">Joueurs</h4>
    <div class="ulist">${ppl.map(m => { const u = userById(m.uid), id = mine ? idOf(u) : null;
      return `<div class="urow">${avatar(u, 40).replace('class="av"', `class="av" data-user="${u.id}"`)}<span class="t">${esc(u.name)}${m.uid === fresh.host ? ' <i class="ok">Hôte</i>' : ""}<small>${id ? `${esc(id[0])} : ${esc(id[1])}` : mine ? "Pas d'identifiant renseigné" : "@" + esc(u.handle)}</small></span>${id ? `<button class="btn sec sm" data-copy="${esc(id[1])}">Copier</button>` : ""}</div>`; }).join("")}</div>
    ${mine && !idOf(me()) ? `<p class="hint-box">Ajoute ton identifiant ${esc(PLAT[fresh.platform]?.[0] || "de jeu")} dans ton profil pour que les autres puissent t'inviter. <button class="link" data-action="editprof">Modifier mon profil</button></p>` : ""}
    ${mine ? `<h4 class="label">Discussion du lobby</h4><div class="hchat small" id="lchat"></div>
      <form class="composer inline" id="lcomp"><input id="lcIn" placeholder="Écris aux joueurs du lobby" autocomplete="off" maxlength="1000"><button class="iconbtn" type="submit" aria-label="Envoyer">${icon("msg")}</button></form>`
      : `<p class="none">Rejoins le lobby pour voir les identifiants des joueurs et discuter avec eux.</p>`}
    <div class="row" style="justify-content:stretch">${mine ? (host ? `<button class="btn danger wide" data-lclose>Fermer le lobby</button>` : `<button class="btn sec wide" data-lleave>Quitter le lobby</button>`)
      : `<button class="btn primary wide" data-ljoin="${fresh.id}" ${ppl.length >= fresh.max_players ? "disabled" : ""}>Rejoindre (${ppl.length}/${fresh.max_players})</button>`}</div>`;
  if (!mine) return;
  try { SOC.lmsgs = await q(sb().from("lobby_messages").select("*").eq("lobby_id", fresh.id).order("created_at").limit(200)); } catch (e) { SOC.lmsgs = []; }
  drawLobbyChat();
  socUnsub();
  subscribe("lmsg", "lobby_messages", `lobby_id=eq.${fresh.id}`, p => { if (p.eventType === "INSERT" && !SOC.lmsgs.some(m => m.id === p.new.id)) { SOC.lmsgs.push(p.new); drawLobbyChat(); } });
  subscribe("lmem", "lobby_members", `lobby_id=eq.${fresh.id}`, () => { clearTimeout(renderLobby.t); renderLobby.t = setTimeout(renderLobby, 500); });
  $("#lcomp").onsubmit = async e => {
    e.preventDefault(); const t = $("#lcIn").value.trim(); if (!t) return; $("#lcIn").value = "";
    const m = { id: uuid(), lobby_id: fresh.id, uid: S.session, t, created_at: new Date().toISOString() }; SOC.lmsgs.push(m); drawLobbyChat();
    try { await q(sb().from("lobby_messages").insert({ id: m.id, lobby_id: m.lobby_id, uid: m.uid, t })); } catch (err) { SOC.lmsgs = SOC.lmsgs.filter(x => x !== m); drawLobbyChat(); toast(errMsg(err)); }
  };
}
function drawLobbyChat() {
  const box = $("#lchat"); if (!box) return;
  box.innerHTML = SOC.lmsgs.length ? SOC.lmsgs.map(m => { const u = userById(m.uid); return `<div class="hmsg">${avatar(u, 28)}<div><b>${esc(u.name)}</b><time>${hhmm(new Date(m.created_at))}</time><p>${linkify(m.t)}</p></div></div>`; }).join("")
    : `<div class="sys">Organisez-vous ici : qui invite qui, à quelle heure…</div>`;
  box.scrollTop = box.scrollHeight;
}

/* ---- créer un lobby ---- */
const NL = { game: null, mode: "", platform: "ps", max: 2, when: "now" };
function openNewLobby(gameId) {
  Object.assign(NL, { game: gameId || null, mode: "", platform: "ps", max: 2, when: "now" });
  $("#nlTitle").value = ""; $("#nlGoal").value = ""; $("#nlSearch").value = ""; $("#nlTime").value = "";
  drawNewLobby(); open("newlobby");
}
function drawNewLobby() {
  const list = searchGames($("#nlSearch").value).slice(0, 24), sel = NL.game ? gameById(NL.game) : null;
  $("#nlGames").innerHTML = (sel && !list.some(g => g.id === sel.id) ? [sel] : []).concat(list).map(g => coverHTML(g, g.id === NL.game, false)).join("");
  $("#nlModes").innerHTML = MODES.map(m => `<button type="button" class="chip ${NL.mode === m ? "on" : ""}" data-mode="${m}">${m}</button>`).join("");
  $("#nlPlats").innerHTML = Object.entries(PLAT).map(([k, v]) => `<button type="button" class="chip ${NL.platform === k ? "on" : ""}" data-plat="${k}">${v[0]}</button>`).join("");
  $("#nlMax").textContent = NL.max;
  $("#nlWhen").innerHTML = [["now", "Maintenant"], ["30", "Dans 30 min"], ["evening", "Ce soir 21 h"], ["custom", "Choisir…"]].map(([k, l]) => `<button type="button" class="chip ${NL.when === k ? "on" : ""}" data-when="${k}">${l}</button>`).join("");
  $("#nlTime").classList.toggle("hidden", NL.when !== "custom");
  $("#nlGo").disabled = !(NL.game && ($("#nlTitle").value.trim() || NL.mode));
}
$("#nlSearch").addEventListener("input", drawNewLobby);
$("#nlTitle").addEventListener("input", () => { $("#nlGo").disabled = !(NL.game && ($("#nlTitle").value.trim() || NL.mode)); });
$("#newlobby").addEventListener("click", e => {
  let t;
  if ((t = e.target.closest("#nlGames .cover"))) { NL.game = t.dataset.id; return drawNewLobby(); }
  if ((t = e.target.closest("[data-mode]"))) { NL.mode = NL.mode === t.dataset.mode ? "" : t.dataset.mode; if (NL.mode === "1v1") NL.max = 2; if (NL.mode === "2v2" || NL.mode === "Duo") NL.max = NL.mode === "Duo" ? 2 : 4; if (NL.mode === "Trio") NL.max = 3; if (NL.mode === "Squad") NL.max = 4; return drawNewLobby(); }
  if ((t = e.target.closest("[data-plat]"))) { NL.platform = t.dataset.plat; return drawNewLobby(); }
  if ((t = e.target.closest("[data-when]"))) { NL.when = t.dataset.when; return drawNewLobby(); }
  if ((t = e.target.closest("[data-step]"))) { NL.max = Math.max(2, Math.min(32, NL.max + +t.dataset.step)); $("#nlMax").textContent = NL.max; }
});
$("#nlGo").onclick = async () => {
  const g = gameById(NL.game), short = g.name.replace(/[:™®].*$/, "").trim();
  const title = ($("#nlTitle").value.trim() || `${NL.mode} ${short}`).slice(0, 40);
  let starts = new Date();
  if (NL.when === "30") starts = new Date(Date.now() + 30 * 6e4);
  if (NL.when === "evening") { starts = new Date(); starts.setHours(21, 0, 0, 0); if (starts < new Date()) starts.setDate(starts.getDate() + 1); }
  if (NL.when === "custom") { const v = $("#nlTime").value; if (!v) return toast("Choisis une date et une heure"); starts = new Date(v); }
  const b = $("#nlGo"); b.disabled = true; b.textContent = "Création…";
  try {
    const l = await q(sb().from("lobbies").insert({ host: S.session, game: NL.game, title, goal: $("#nlGoal").value.trim(), platform: NL.platform, max_players: NL.max, starts_at: starts.toISOString() }).select().single());
    close("newlobby"); toast("Lobby créé : les joueurs peuvent te rejoindre"); SOC.lobby = l; setView("lobby");
  } catch (e) { toast(errMsg(e)); } finally { b.disabled = false; b.textContent = "Créer le lobby"; }
};

/* ================= explications à la découverte =================
   La première fois qu'on ouvre une partie de l'app, une petite fiche explique à quoi elle sert. */
const INTROS = {
  feed: ["home", "Pour toi", "Ton fil de clips, mélangé et personnalisé.", ["Fais défiler vers le haut pour passer au clip suivant.", "Double-tape pour aimer. ⚡ <b>Hype</b> pousse un clip en avant (3 par jour).", "Plus tu regardes, likes et gardes, plus le fil te ressemble."]],
  explore: ["compass", "Explorer", "Choisis précisément ce que tu veux voir.", ["Près de 1 000 jeux, avec filtres par genre.", "Sélectionne des jeux et des types de clips, puis « Voir les clips ».", "Ton jeu manque ? Tu peux l'ajouter."]],
  lobbies: ["users", "Lobbies", "Trouve des joueurs pour une partie, maintenant ou plus tard.", ["Crée un lobby : jeu, mode (1v1, squad…), plateforme et nombre de places.", "Les autres le rejoignent jusqu'à ce qu'il soit complet.", "Dans le lobby, vous voyez vos identifiants de jeu et vous discutez pour vous inviter."]],
  hubs: ["msg", "QG", "Tes serveurs, comme sur Discord.", ["Un QG regroupe des salons textuels (#général, #clips…) et des salons vocaux.", "Crée le tien, public ou privé avec un code d'invitation.", "Le QG officiel Respawn est ouvert à tous."]],
  voice: ["sound", "Salon vocal", "Tu parles en direct avec les autres membres.", ["Coupe ton micro ou le son avec les boutons du bas.", "Tu peux continuer à naviguer : la barre violette te garde connecté.", "Jusqu'à 8 personnes par salon vocal."]],
  messages: ["msg", "Messages", "Tes discussions privées et tes groupes.", ["Écris à un joueur depuis son profil ou avec le crayon.", "Crée un groupe et renomme-le quand tu veux.", "Partage un clip dans une discussion depuis le bouton Partager."]],
};
const Intro = {
  seen() { return store.get("intro", {})[S.session] || []; },
  maybe(key) {
    if (!INTROS[key] || !me() || this.seen().includes(key) || $$(".scrim.open").length || !$("#auth").classList.contains("hidden") || !$("#gate").classList.contains("hidden")) return;
    const [ic, title, sub, pts] = INTROS[key];
    $("#introBody").innerHTML = `<span class="intro-ic">${icon(ic)}</span><div class="step">Nouveau pour toi</div><h2>${title}</h2><p class="sub">${sub}</p><ul class="intro-pts">${pts.map(p => `<li>${p}</li>`).join("")}</ul>`;
    const all = store.get("intro", {}); all[S.session] = [...this.seen(), key]; store.set("intro", all);
    setTimeout(() => open("intro"), 350);
  },
};

/* ================= guide : récupérer ses clips ================= */
$("#clipGuideBtn")?.addEventListener("click", () => open("clipguide"));

/* ================= branchement sur la navigation de l'app ================= */
window.Social = {
  views: ["hubs", "hub", "chan", "voice", "lobbies", "lobby"],
  render(v) {
    if (!["chan", "lobby"].includes(v)) socUnsub();
    if (v !== "hub" && Voice.peeks.length) { Voice.peeks.forEach(c => sb()?.removeChannel(c)); Voice.peeks = []; }
    if (v === "hubs") renderHubs();
    if (v === "hub") renderHub();
    if (v === "chan") renderChan();
    if (v === "voice") renderVoice();
    if (v === "lobbies") renderLobbies();
    if (v === "lobby") renderLobby();
    Voice.draw();
    const key = { feed: "feed", explore: "explore", lobbies: "lobbies", hubs: "hubs", messages: "messages" }[v];
    if (key) Intro.maybe(key);
  },
};
document.addEventListener("click", e => {
  let t;
  if ((t = e.target.closest("[data-hub]"))) return openHub(t.dataset.hub);
  if ((t = e.target.closest("[data-chan]"))) return openChan(t.dataset.chan);
  if ((t = e.target.closest("[data-ljoin]"))) { e.stopPropagation(); return joinLobby(t.dataset.ljoin); }
  if ((t = e.target.closest("[data-lf]"))) { SOC.lfilter = t.dataset.lf; return renderLobbies(); }
  if (e.target.closest("[data-lleave]")) return (async () => { if (!confirm("Quitter ce lobby ?")) return; try { await q(sb().from("lobby_members").delete().match({ lobby_id: SOC.lobby.id, uid: S.session })); setView("lobbies"); } catch (err) { toast(errMsg(err)); } })();
  if (e.target.closest("[data-lclose]")) return (async () => { if (!confirm("Fermer ce lobby ? Il disparaîtra de la liste.")) return; try { await q(sb().from("lobbies").update({ status: "closed" }).eq("id", SOC.lobby.id)); toast("Lobby fermé"); setView("lobbies"); } catch (err) { toast(errMsg(err)); } })();
  if ((t = e.target.closest(".lcard[data-lobby]"))) { SOC.lobby = SOC.lobbies.find(l => l.id === t.dataset.lobby); return setView("lobby"); }
  if ((t = e.target.closest("#p-lobby [data-copy]"))) { navigator.clipboard?.writeText(t.dataset.copy).catch(() => {}); return toast("Identifiant copié"); }
  if ((t = e.target.closest("[data-soc]"))) {
    const a = t.dataset.soc;
    if (!cloud && a !== "newlobby") return toast("Disponible quand Respawn est relié au serveur");
    if (a === "newhub") openNewHub();
    if (a === "joincode") { $("#jcCode").value = ""; open("joincode"); }
    if (a === "joinhub") joinHub();
    if (a === "hubmenu") openHubMenu();
    if (a === "newchan") { const v = t.dataset.kind === "voice"; $("#ncnName").value = ""; $("#ncnVoice").checked = v; $("#newchan h2").textContent = v ? "Nouveau salon vocal" : "Nouveau salon textuel"; $("#ncnName").placeholder = v ? "Général" : "stratégies"; open("newchan"); setTimeout(() => $("#ncnName").focus(), 300); }
    if (a === "newlobby") { if (!cloud) return toast("Disponible quand Respawn est relié au serveur"); openNewLobby(); }
  }
});
$("#lobbySearch").addEventListener("input", () => { clearTimeout(renderLobbies.t); renderLobbies.t = setTimeout(renderLobbies, 250); });
// lien d'invitation : …/#qg=code
// the code is kept until the user is signed in and the server is ready, then the QG opens
(function () { const m = location.hash.match(/qg=([a-z0-9]+)/i); if (m) { try { sessionStorage.setItem("rsp.invite", m[1]); } catch (e) {} history.replaceState(null, "", location.pathname + location.search); } })();
addEventListener("hashchange", () => { const m = location.hash.match(/qg=([a-z0-9]+)/i); if (!m) return; try { sessionStorage.setItem("rsp.invite", m[1]); } catch (e) {} history.replaceState(null, "", location.pathname + location.search); window.checkInvite(); });
window.checkInvite = async () => {
  let code; try { code = sessionStorage.getItem("rsp.invite"); } catch (e) {} if (!code || !cloud || !me() || window.checkInvite.busy) return;
  window.checkInvite.busy = true;
  try { const id = await q(sb().rpc("join_hub_by_code", { code })); sessionStorage.removeItem("rsp.invite"); await loadHubs(); openHub(id); toast("Bienvenue dans le QG"); }
  catch (e) { sessionStorage.removeItem("rsp.invite"); toast("Ce lien d'invitation ne marche plus"); }
  finally { window.checkInvite.busy = false; }
};
