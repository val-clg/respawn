// Supabase adapter: turns database rows into the shapes app.js already uses, and back.
// The Supabase library is loaded by app.js as one file (faster on phones than many small modules).
const { createClient } = window.supabase;

export function createCloud(cfg) {
  const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const ok = r => { if (r.error) throw r.error; return r.data; };
  const ms = s => new Date(s).getTime();
  const now = () => new Date().toISOString();

  async function uploadImage(uid, dataUrl, name) {
    if (!dataUrl || !dataUrl.startsWith("data:")) return dataUrl || "";
    const blob = await (await fetch(dataUrl)).blob(), path = `${uid}/${name}-${Date.now()}.jpg`;
    ok(await sb.storage.from("images").upload(path, blob, { contentType: "image/jpeg", upsert: true }));
    return sb.storage.from("images").getPublicUrl(path).data.publicUrl;
  }
  const all = (q) => q.then(ok);

  return {
    sb,
    async session() { const { data } = await sb.auth.getSession(); return data.session?.user?.id || null; },
    async signIn(email, password) { return ok(await sb.auth.signInWithPassword({ email, password })).user.id; },
    async signUp(email, password) {
      const d = ok(await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.href.split("#")[0] } }));
      return { uid: d.session ? d.user.id : null, needsConfirm: !d.session };
    },
    async signOut() { await sb.auth.signOut(); },
    async createProfile(uid, p) {
      const avatar_url = await uploadImage(uid, p.avatar, "avatar");
      ok(await sb.from("profiles").insert({ id: uid, handle: p.handle, name: p.name, avatar_url, tags: p.tags || {} }));
      return avatar_url;
    },
    async updateProfile(uid, p) {
      const avatar_url = await uploadImage(uid, p.avatar, "avatar");
      ok(await sb.from("profiles").update({ handle: p.handle, name: p.name, bio: p.bio, avatar_url, tags: p.tags }).eq("id", uid));
      return avatar_url;
    },
    async deleteAccount() { ok(await sb.rpc("delete_my_account")); await sb.auth.signOut(); },

    // Everything the app needs, loaded in one go (fine for a young network; paginate later).
    async loadAll(uid) {
      const [profiles, games, clips, likes, hypes, comments, cmlikes, saves, follows, notifs, convos, members, messages] = await Promise.all([
        all(sb.from("profiles").select("*")),
        all(sb.from("games").select("*").order("created_at", { ascending: false })),
        all(sb.from("clips").select("*").order("created_at", { ascending: false }).limit(500)),
        all(sb.from("likes").select("clip_id,uid")),
        all(sb.from("hypes").select("clip_id,uid,created_at")),
        all(sb.from("comments").select("*").order("created_at", { ascending: false })),
        all(sb.from("comment_likes").select("*")),
        all(sb.from("saves").select("clip_id").eq("uid", uid)),
        all(sb.from("follows").select("*")),
        all(sb.from("notifs").select("*").order("created_at", { ascending: false }).limit(300)),
        all(sb.from("convos").select("*")),
        all(sb.from("convo_members").select("*")),
        all(sb.from("messages").select("*").order("created_at", { ascending: true }).limit(3000)),
      ]);
      const cmLikes = {}; cmlikes.forEach(l => (cmLikes[l.comment_id] ||= []).push(l.uid));
      const byClip = (rows, map) => { const o = {}; rows.forEach(r => (o[r.clip_id] ||= []).push(map(r))); return o; };
      const L = byClip(likes, r => r.uid), H = byClip(hypes, r => ({ u: r.uid, at: ms(r.created_at) })),
        CM = byClip(comments, r => ({ id: r.id, u: r.uid, t: r.t, at: ms(r.created_at), likes: cmLikes[r.id] || [] }));
      const mem = {}, read = {}; members.forEach(m => { (mem[m.convo_id] ||= []).push(m.uid); (read[m.convo_id] ||= {})[m.uid] = ms(m.read_at); });
      const msgs = {}; messages.forEach(m => (msgs[m.convo_id] ||= []).push({ id: m.id, u: m.uid, t: m.t, at: ms(m.created_at), clipId: m.clip_id || undefined, sys: m.sys }));
      return {
        users: profiles.map(p => ({ id: p.id, handle: p.handle, name: p.name, bio: p.bio, avatar: p.avatar_url, tags: p.tags || {}, verified: !!p.verified, created: ms(p.created_at) })),
        games: games.map(g => ({ id: g.id, name: g.name, genre: g.genre, cover: g.cover_url, custom: true, by: g.created_by })),
        clips: clips.map(c => ({ id: c.id, uid: c.uid, game: c.game, cat: c.cat, cap: c.cap, created: ms(c.created_at), src: c.video_url, path: c.video_path, poster: c.poster_url || "", views: c.views || 0, likes: L[c.id] || [], hypes: H[c.id] || [], cm: CM[c.id] || [] })),
        saved: saves.map(s => s.clip_id),
        follows: follows.map(f => ({ from: f.from_id, to: f.to_id, at: ms(f.created_at) })),
        notifs: notifs.map(n => ({ id: n.id, to: n.to_id, from: n.from_id, type: n.type, clipId: n.clip_id, text: n.text, at: ms(n.created_at), read: n.read })),
        convos: convos.filter(c => (mem[c.id] || []).includes(uid)).map(c => ({ id: c.id, group: c.is_group, name: c.name, by: c.created_by, members: mem[c.id] || [], read: read[c.id] || {}, msgs: msgs[c.id] || [], last: ms(c.last_at) })),
      };
    },

    like: (clip_id, uid, on) => on ? sb.from("likes").insert({ clip_id, uid }).then(ok) : sb.from("likes").delete().match({ clip_id, uid }).then(ok),
    hype: (clip_id, uid, on) => on ? sb.from("hypes").insert({ clip_id, uid }).then(ok) : sb.from("hypes").delete().match({ clip_id, uid }).then(ok),
    save: (clip_id, uid, on) => on ? sb.from("saves").insert({ clip_id, uid }).then(ok) : sb.from("saves").delete().match({ clip_id, uid }).then(ok),
    follow: (from_id, to_id, on) => on ? sb.from("follows").insert({ from_id, to_id }).then(ok) : sb.from("follows").delete().match({ from_id, to_id }).then(ok),
    comment: (clip_id, uid, m) => sb.from("comments").insert({ id: m.id, clip_id, uid, t: m.t }).then(ok),
    cmLike: (comment_id, uid, on) => on ? sb.from("comment_likes").insert({ comment_id, uid }).then(ok) : sb.from("comment_likes").delete().match({ comment_id, uid }).then(ok),
    markNotifsRead: uid => sb.from("notifs").update({ read: true }).eq("to_id", uid).eq("read", false).then(ok),
    async addGame(uid, g) {
      const cover_url = await uploadImage(uid, g.cover, "cover");
      ok(await sb.from("games").insert({ id: g.id, name: g.name, genre: g.genre, cover_url, created_by: uid }));
      return cover_url;
    },
    // sent with XHR so the app can show real upload progress
    async uploadClip(uid, meta, file, poster, onProgress = () => {}) {
      const ext = (file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4", path = `${uid}/${meta.id}.${ext}`;
      const posterP = uploadImage(uid, poster, `poster-${meta.id}`).catch(() => "");
      const token = (await sb.auth.getSession()).data.session?.access_token;
      await new Promise((res, rej) => {
        const x = new XMLHttpRequest();
        x.open("POST", `${cfg.supabaseUrl}/storage/v1/object/clips/${path}`);
        x.setRequestHeader("Authorization", "Bearer " + token); x.setRequestHeader("apikey", cfg.supabaseAnonKey);
        x.setRequestHeader("Content-Type", file.type || "video/mp4"); x.setRequestHeader("cache-control", "max-age=31536000");
        x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
        x.onload = () => x.status < 300 ? res() : rej(new Error((() => { try { return JSON.parse(x.responseText).message; } catch (e) { return "upload " + x.status; } })()));
        x.onerror = () => rej(new Error("Failed to fetch"));
        x.send(file);
      });
      const video_url = sb.storage.from("clips").getPublicUrl(path).data.publicUrl, poster_url = await posterP;
      ok(await sb.from("clips").insert({ id: meta.id, uid, game: meta.game, cat: meta.cat, cap: meta.cap, video_url, video_path: path, poster_url }));
      return { src: video_url, path, poster: poster_url };
    },
    view: id => sb.rpc("add_view", { clip: id }).then(() => {}, () => {}),
    async deleteClip(c) {
      ok(await sb.from("clips").delete().eq("id", c.id));
      if (c.path) await sb.storage.from("clips").remove([c.path]);
    },
    async createConvo(uid, c) {
      ok(await sb.from("convos").insert({ id: c.id, is_group: c.group, name: c.name || "", created_by: uid }));
      ok(await sb.from("convo_members").insert(c.members.map(m => ({ convo_id: c.id, uid: m }))));
    },
    addMembers: (convo_id, uids) => sb.from("convo_members").insert(uids.map(uid => ({ convo_id, uid }))).then(ok),
    sendMsg: (convo_id, uid, m) => sb.from("messages").insert({ id: m.id, convo_id, uid, t: m.t || "", clip_id: m.clipId || null, sys: !!m.sys }).then(ok),
    markRead: (convo_id, uid) => sb.from("convo_members").update({ read_at: now() }).match({ convo_id, uid }).then(ok),
    rename: (id, name) => sb.from("convos").update({ name }).eq("id", id).then(ok),
    leave: (convo_id, uid) => sb.from("convo_members").delete().match({ convo_id, uid }).then(ok),

    subscribe(onChange) {
      const ch = sb.channel("respawn");
      ["clips", "likes", "hypes", "comments", "follows", "notifs", "convos", "convo_members", "messages"].forEach(table =>
        ch.on("postgres_changes", { event: "*", schema: "public", table }, () => onChange(table)));
      ch.subscribe();
      return () => sb.removeChannel(ch);
    },
  };
}
