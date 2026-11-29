// Backend Qais PRIVATE WEB: satu fungsi Vercel, tanpa library tambahan.
// Data disimpan permanen di Upstash Redis (dipasang lewat Vercel > Storage, kunci terpasang otomatis).
const crypto = require('crypto');

const DB_URL = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const DB_TOKEN = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SESSION_SECONDS = 60 * 60 * 24 * 90;
const ADMIN_SESSION_SECONDS = 60 * 60 * 12;
function setAdminCookie(req,res,value,maxAge){const secure=(req.headers['x-forwarded-proto']||'').includes('https')?'; Secure':'';res.setHeader('Set-Cookie',`ernesto_a=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`)}
const adminTokenFrom=req=>cookies(req).ernesto_a;
async function needAdmin(ctx){const token=adminTokenFrom(ctx.req);if(!token)throw new Fail('Mode admin belum aktif.',401,'admin');const s=await db('GET','admin_sess:'+token);if(!s)throw new Fail('Sesi admin berakhir.',401,'admin');const x=JSON.parse(s);if(x.uid!==ctx.user.uid)throw new Fail('Sesi admin tidak cocok.',403,'admin');return x;}
async function adminLog(uid,action,detail=''){await db('LPUSH','adminlogs',JSON.stringify({uid,action,detail:String(detail).slice(0,500),t:Date.now()}));await db('LTRIM','adminlogs',0,299);}

class Fail extends Error { constructor(msg, status = 400, code) { super(msg); this.status = status; this.code = code; } }

async function db(...cmd) {
  const res = await fetch(DB_URL(), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + DB_TOKEN(), 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd.map(String)),
  });
  const j = await res.json();
  if (j.error) throw new Error('DB: ' + j.error);
  return j.result;
}

const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const pub = u => u && { uid: u.uid, name: u.name, username: u.username, bio: u.bio || '', avatar: u.avatar || '' };
const self = u => ({ ...pub(u), email: u.email });
const chatId = (a, b) => [Number(a), Number(b)].sort((x, y) => x - y).join('_');
const getUser = async uid => { const s = await db('GET', 'u:' + uid); return s ? JSON.parse(s) : null; };

function cookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim(); });
  return o;
}
function setCookie(req, res, value, maxAge) {
  const secure = (req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `ernesto_s=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}
async function startSession(req, res, uid) {
  const token = crypto.randomBytes(32).toString('hex');
  await db('SET', 'sess:' + token, uid, 'EX', SESSION_SECONDS);
  setCookie(req, res, token, SESSION_SECONDS);
}

const getGroup = async gid => { const s = await db('GET', 'g:' + gid); return s ? JSON.parse(s) : null; };
const saveGroup = g => db('SET', 'g:' + g.id, JSON.stringify(g));
const sysMsg = (gid, text) => db('RPUSH', 'gmsgs:' + gid, JSON.stringify({ from: 0, text, t: Date.now() }));
const MAX_MEMBERS = 50;
async function needGroup(gid, uid) {
  gid = parseInt(gid, 10);
  const g = gid > 0 && await getGroup(gid);
  if (!g) throw new Fail('Grup tidak ditemukan.', 404, 'nogroup');
  if (!g.members.includes(uid)) throw new Fail('Kamu bukan anggota grup ini.', 403, 'nomember');
  return g;
}
const groupPub = async g => ({ id: g.id, name: g.name, owner: g.owner, members: (await Promise.all(g.members.map(getUser))).filter(Boolean).map(pub) });
async function parseUids(list, exclude = []) {
  const ids = [...new Set((Array.isArray(list) ? list : []).map(x => parseInt(x, 10)))].filter(n => !exclude.includes(n));
  for (const id of ids) if (!(id > 0) || !(await getUser(id))) throw new Fail('UID ' + id + ' tidak ditemukan.', 404);
  return ids;
}

// Cache sesi singkat agar database tidak dibaca di setiap polling (hemat kuota).
const sessCache = new Map();
async function authUser(token) {
  const c = sessCache.get(token);
  if (c && c.exp > Date.now()) return c.user;
  const uid = await db('GET', 'sess:' + token);
  const user = uid && await getUser(uid);
  if (user) { if (sessCache.size > 500) sessCache.clear(); sessCache.set(token, { user, exp: Date.now() + 60000 }); }
  return user;
}

const actions = {
  async adminLogin(b,ctx){
    const username=String(b.username||''),password=String(b.password||'');
    if(!process.env.ADMIN_USERNAME||!process.env.ADMIN_PASSWORD)throw new Fail('Admin belum dikonfigurasi di Vercel Environment Variables.',503,'admin_setup');
    if(username!==process.env.ADMIN_USERNAME||password!==process.env.ADMIN_PASSWORD)throw new Fail('Username atau password admin salah.',401,'admin_login');
    const token=crypto.randomBytes(32).toString('hex');await db('SET','admin_sess:'+token,JSON.stringify({uid:ctx.user.uid,username}), 'EX',ADMIN_SESSION_SECONDS);setAdminCookie(ctx.req,ctx.res,token,ADMIN_SESSION_SECONDS);await adminLog(ctx.user.uid,'ADMIN LOGIN');return {ok:true,username};
  },
  async adminLogout(b,ctx){const token=adminTokenFrom(ctx.req);if(token)await db('DEL','admin_sess:'+token);setAdminCookie(ctx.req,ctx.res,'',0);return {ok:true};},
  async adminGroups(b,ctx){await needAdmin(ctx);const keys=await db('KEYS','g:*');const groups=[];for(const k of (keys||[])){if(!/^g:\d+$/.test(k))continue;const g=await getGroup(k.slice(2));if(g)groups.push(await groupPub(g));}groups.sort((a,b)=>b.id-a.id);return {groups};},
  async adminInspectGroup(b,ctx){await needAdmin(ctx);const gid=parseInt(b.gid,10),g=gid>0&&await getGroup(gid);if(!g)throw new Fail('Grup tidak ditemukan.',404,'nogroup');const raw=await db('LRANGE','gmsgs:'+gid,0,-1);await adminLog(ctx.user.uid,'INSPECT GROUP',`gid=${gid} ${g.name}`);return {group:await groupPub(g),messages:raw.map(x=>JSON.parse(x))};},
  async adminLogs(b,ctx){await needAdmin(ctx);const raw=await db('LRANGE','adminlogs',0,99);return {logs:(raw||[]).map(x=>JSON.parse(x))};},
  async adminSetUID(b,ctx){
    await needAdmin(ctx);
    const old=parseInt(b.oldUid,10), next=parseInt(b.newUid,10);
    if(!(old>0&&next>=100001)||old===next)throw new Fail('UID tidak valid.');
    const u=await getUser(old); if(!u)throw new Fail('Akun target tidak ditemukan.',404);
    if(await getUser(next))throw new Fail('UID baru sudah digunakan.',409);
    const keys=await db('KEYS','*');
    // Prepare the new user record and account lookup indexes.
    await db('SET','u:'+next,JSON.stringify({...u,uid:next}));
    await db('SET','uname:'+u.username,next); if(u.email)await db('SET','email:'+u.email,next);
    for(const key of keys||[]){
      if(key.startsWith('contacts:')||key.startsWith('groups:')){
        const members=await db('SMEMBERS',key);
        if((members||[]).includes(String(old))){await db('SREM',key,old);await db('SADD',key,next);}
      }
      if(/^g:\d+$/.test(key)){const g=await getGroup(key.slice(2));if(g){g.members=g.members.map(v=>v===old?next:v);if(g.owner===old)g.owner=next;await saveGroup(g);}}
      if(key.startsWith('gmsgs:')||key.startsWith('msgs:')){
        const list=await db('LRANGE',key,0,-1);for(let i=0;i<(list||[]).length;i++){const msg=JSON.parse(list[i]);if(msg.from===old){msg.from=next;await db('LSET',key,i,JSON.stringify(msg));}}
      }
      if(key.startsWith('chats:')){const list=await db('SMEMBERS',key);for(const cid of list||[]){if(cid.split('_').includes(String(old))){const renamed=cid.split('_').map(v=>v===String(old)?String(next):v).sort((a,b)=>Number(a)-Number(b)).join('_');await db('SREM',key,cid);await db('SADD',key,renamed);}}}
    }
    const oldChats=await db('SMEMBERS','chats:'+old);
    for(const cid of oldChats||[]){const renamed=cid.split('_').map(v=>v===String(old)?String(next):v).sort((a,b)=>Number(a)-Number(b)).join('_');await db('SADD','chats:'+next,renamed);const source='msgs:'+cid,target='msgs:'+renamed;if(source!==target){const sourceMessages=await db('LRANGE',source,0,-1),targetMessages=await db('LRANGE',target,0,-1);if(sourceMessages&&sourceMessages.length&&(!targetMessages||!targetMessages.length))await db('RENAME',source,target);else if(sourceMessages&&sourceMessages.length)await db('DEL',source);}}
    await db('DEL','u:'+old,'chats:'+old);await adminLog(ctx.user.uid,'SET UID',old+' -> '+next+' ('+u.username+')');return {ok:true,user:pub({...u,uid:next})};
  },
  async adminDeleteGroup(b,ctx){await needAdmin(ctx);const gid=parseInt(b.gid,10),g=gid>0&&await getGroup(gid);if(!g)throw new Fail('Grup tidak ditemukan.',404);await Promise.all(g.members.map(uid=>db('SREM','groups:'+uid,g.id)));await db('DEL','g:'+gid,'gmsgs:'+gid);await adminLog(ctx.user.uid,'DELETE GROUP',`gid=${gid} ${g.name}`);return {ok:true};},
  async status() { return { storage: !!(DB_URL() && DB_TOKEN()) }; },

  async register(b, ctx) {
    const name = String(b.name || '').trim().slice(0, 40);
    const username = String(b.username || '').trim().replace(/^@/, '').toLowerCase();
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    if (!name) throw new Fail('Nama wajib diisi.');
    if (!/^[a-z0-9_.]{3,20}$/.test(username)) throw new Fail('Username 3-20 karakter: huruf kecil, angka, titik, atau garis bawah.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Fail('Format email tidak valid.');
    if (password.length < 6) throw new Fail('Password minimal 6 karakter.');
    // Pesan username & email dulu (atomik), baru buat UID, supaya pendaftaran gagal tidak menghabiskan nomor UID.
    if (await db('SET', 'uname:' + username, '0', 'NX') === null) throw new Fail('Username sudah dipakai.', 409);
    if (await db('SET', 'email:' + email, '0', 'NX') === null) { await db('DEL', 'uname:' + username); throw new Fail('Email sudah terdaftar.', 409); }
    const uid = 100000 + Number(await db('INCR', 'uidseq'));
    await db('SET', 'uname:' + username, uid);
    await db('SET', 'email:' + email, uid);
    const salt = crypto.randomBytes(16).toString('hex');
    const user = { uid, name, username, email, bio: '', avatar: '', salt, hash: hashPw(password, salt), created: Date.now() };
    await db('SET', 'u:' + uid, JSON.stringify(user));
    await startSession(ctx.req, ctx.res, uid);
    return { user: self(user) };
  },

  async login(b, ctx) {
    const email = String(b.email || '').trim().toLowerCase();
    const uid = await db('GET', 'email:' + email);
    const user = uid && await getUser(uid);
    const bad = new Fail('Email atau password salah.', 401);
    if (!user) throw bad;
    const a = Buffer.from(hashPw(String(b.password || ''), user.salt), 'hex'), c = Buffer.from(user.hash, 'hex');
    if (!crypto.timingSafeEqual(a, c)) throw bad;
    await startSession(ctx.req, ctx.res, user.uid);
    return { user: self(user) };
  },

  async logout(b, ctx) {
    const t = cookies(ctx.req).ernesto_s;
    if (t) { sessCache.delete(t); await db('DEL', 'sess:' + t); }
    setCookie(ctx.req, ctx.res, '', 0);
    return {};
  },

  async me(b, ctx) { return { user: self(ctx.user) }; },

  async updateProfile(b, ctx) {
    const u = await getUser(ctx.user.uid);
    sessCache.delete(cookies(ctx.req).ernesto_s);
    if (b.name !== undefined) { u.name = String(b.name).trim().slice(0, 40); if (!u.name) throw new Fail('Nama wajib diisi.'); }
    if (b.bio !== undefined) u.bio = String(b.bio).slice(0, 160);
    if (b.avatar !== undefined) {
      const a = String(b.avatar);
      if (a && (!/^data:image\/(jpeg|png|webp);base64,/.test(a) || a.length > 80000)) throw new Fail('Foto tidak valid atau terlalu besar.');
      u.avatar = a;
    }
    await db('SET', 'u:' + u.uid, JSON.stringify(u));
    return { user: self(u) };
  },

  async findUser(b) {
    const q=String(b.query ?? b.uid ?? '').trim().replace(/^@/, '').toLowerCase();
    let u=null;
    if(/^\d+$/.test(q)) u=await getUser(parseInt(q,10));
    else if(q) { const uid=await db('GET','uname:'+q); u=uid&&await getUser(uid); }
    if (!u) throw new Fail('Pengguna tidak ditemukan.', 404);
    return { user: pub(u) };
  },

  async directory(b,ctx) {
    const keys=await db('KEYS','u:*')||[];
    const users=(await Promise.all(keys.map(k=>getUser(String(k).slice(2))))).filter(Boolean).map(pub).filter(u=>u.uid!==ctx.user.uid);
    users.sort((a,b)=>a.name.localeCompare(b.name)); return {users};
  },

  async contacts(b, ctx) {
    const ids = await db('SMEMBERS', 'contacts:' + ctx.user.uid);
    const list = (await Promise.all(ids.map(getUser))).filter(Boolean).map(pub);
    list.sort((x, y) => x.name.localeCompare(y.name));
    return { contacts: list };
  },

  async addContact(b, ctx) {
    const uid = parseInt(b.uid, 10);
    if (uid === ctx.user.uid) throw new Fail('Kamu tidak bisa menambahkan diri sendiri.');
    const u = uid > 0 && await getUser(uid);
    if (!u) throw new Fail('UID tidak ditemukan.', 404);
    await db('SADD', 'contacts:' + ctx.user.uid, uid);
    return { user: pub(u) };
  },

  async removeContact(b, ctx) {
    await db('SREM', 'contacts:' + ctx.user.uid, parseInt(b.uid, 10));
    return {};
  },

  async chats(b, ctx) {
    const me = ctx.user.uid;
    const ids = await db('SMEMBERS', 'chats:' + me);
    const rows = await Promise.all(ids.map(async cid => {
      const peerId = cid.split('_').map(Number).find(n => n !== me);
      const [peer, last] = await Promise.all([getUser(peerId), db('LRANGE', 'msgs:' + cid, -1, -1)]);
      return peer && last[0] ? { peer: pub(peer), last: JSON.parse(last[0]) } : null;
    }));
    return { chats: rows.filter(Boolean).sort((x, y) => y.last.t - x.last.t) };
  },

  async messages(b, ctx) {
    const peer = parseInt(b.uid, 10), from = Math.max(0, parseInt(b.from, 10) || 0);
    if (!(peer > 0)) throw new Fail('UID tidak valid.');
    const raw = await db('LRANGE', 'msgs:' + chatId(ctx.user.uid, peer), from, -1);
    return { from, messages: raw.map(s => JSON.parse(s)) };
  },

  async send(b, ctx) {
    const peer = parseInt(b.uid, 10), me = ctx.user.uid;
    const text = String(b.text || '').trim().slice(0, 2000);
    if (!text) throw new Fail('Pesan kosong.');
    if (peer === me) throw new Fail('Pilih pengguna lain untuk diajak chat.');
    if (!(peer > 0) || !(await getUser(peer))) throw new Fail('UID tidak ditemukan.', 404);
    const cid = chatId(me, peer);
    const total = await db('RPUSH', 'msgs:' + cid, JSON.stringify({ from: me, text, t: Date.now() }));
    await Promise.all([db('SADD', 'chats:' + me, cid), db('SADD', 'chats:' + peer, cid)]);
    return { total: Number(total) };
  },

  async createGroup(b, ctx) {
    const me = ctx.user, name = String(b.name || '').trim().slice(0, 40);
    if (!name) throw new Fail('Nama grup wajib diisi.');
    const ids = await parseUids(b.uids, [me.uid]);
    if (!ids.length) throw new Fail('Undang minimal satu anggota lewat UID.');
    if (ids.length + 1 > MAX_MEMBERS) throw new Fail('Anggota grup maksimal ' + MAX_MEMBERS + ' orang.');
    const id = Number(await db('INCR', 'groupseq'));
    const g = { id, name, owner: me.uid, members: [me.uid, ...ids], created: Date.now() };
    await saveGroup(g);
    await Promise.all(g.members.map(u => db('SADD', 'groups:' + u, id)));
    await sysMsg(id, me.name + ' membuat grup');
    return { group: await groupPub(g) };
  },

  async groups(b, ctx) {
    const ids = await db('SMEMBERS', 'groups:' + ctx.user.uid);
    const rows = await Promise.all(ids.map(async gid => {
      const g = await getGroup(gid);
      if (!g || !g.members.includes(ctx.user.uid)) { await db('SREM', 'groups:' + ctx.user.uid, gid); return null; }
      const raw = await db('LRANGE', 'gmsgs:' + gid, -1, -1);
      const last = raw[0] ? JSON.parse(raw[0]) : { from: 0, text: '', t: g.created };
      if (last.from > 0) { const u = await getUser(last.from); last.name = u ? u.name : ''; }
      return { group: { id: g.id, name: g.name }, last };
    }));
    return { groups: rows.filter(Boolean) };
  },

  async group(b, ctx) { return { group: await groupPub(await needGroup(b.gid, ctx.user.uid)) }; },

  async addMembers(b, ctx) {
    const g = await needGroup(b.gid, ctx.user.uid);
    const ids = await parseUids(b.uids, g.members);
    if (!ids.length) throw new Fail('UID itu sudah jadi anggota grup.');
    if (g.members.length + ids.length > MAX_MEMBERS) throw new Fail('Anggota grup maksimal ' + MAX_MEMBERS + ' orang.');
    g.members.push(...ids);
    await saveGroup(g);
    await Promise.all(ids.map(u => db('SADD', 'groups:' + u, g.id)));
    const names = (await Promise.all(ids.map(getUser))).map(u => u.name).join(', ');
    await sysMsg(g.id, ctx.user.name + ' mengundang ' + names);
    return { group: await groupPub(g) };
  },

  async removeMember(b, ctx) {
    const g = await needGroup(b.gid, ctx.user.uid), uid = parseInt(b.uid, 10);
    if (g.owner !== ctx.user.uid) throw new Fail('Hanya pemilik grup yang bisa mengeluarkan anggota.', 403);
    if (uid === g.owner || !g.members.includes(uid)) throw new Fail('Anggota tidak valid.');
    const u = await getUser(uid);
    g.members = g.members.filter(x => x !== uid);
    await saveGroup(g);
    await db('SREM', 'groups:' + uid, g.id);
    await sysMsg(g.id, (u ? u.name : 'Anggota') + ' dikeluarkan');
    return { group: await groupPub(g) };
  },

  async renameGroup(b, ctx) {
    const g = await needGroup(b.gid, ctx.user.uid), name = String(b.name || '').trim().slice(0, 40);
    if (g.owner !== ctx.user.uid) throw new Fail('Hanya pemilik grup yang bisa mengganti nama.', 403);
    if (!name) throw new Fail('Nama grup wajib diisi.');
    g.name = name;
    await saveGroup(g);
    await sysMsg(g.id, 'Nama grup diganti menjadi ' + name);
    return { group: await groupPub(g) };
  },

  async leaveGroup(b, ctx) {
    const me = ctx.user, g = await needGroup(b.gid, me.uid);
    g.members = g.members.filter(x => x !== me.uid);
    await db('SREM', 'groups:' + me.uid, g.id);
    if (!g.members.length) { await db('DEL', 'g:' + g.id); await db('DEL', 'gmsgs:' + g.id); return {}; }
    if (g.owner === me.uid) g.owner = g.members[0];
    await saveGroup(g);
    await sysMsg(g.id, me.name + ' keluar dari grup');
    return {};
  },

  async deleteGroup(b,ctx){const g=await needGroup(b.gid,ctx.user.uid);if(g.owner!==ctx.user.uid)throw new Fail('Hanya pemilik grup yang dapat menghapus grup.',403);await Promise.all(g.members.map(uid=>db('SREM','groups:'+uid,g.id)));await db('DEL','g:'+g.id,'gmsgs:'+g.id);return {ok:true};},

  async gmessages(b, ctx) {
    const g = await needGroup(b.gid, ctx.user.uid), from = Math.max(0, parseInt(b.from, 10) || 0);
    const raw = await db('LRANGE', 'gmsgs:' + g.id, from, -1);
    return { from, messages: raw.map(s => JSON.parse(s)) };
  },

  async gsend(b, ctx) {
    const g = await needGroup(b.gid, ctx.user.uid), text = String(b.text || '').trim().slice(0, 2000);
    if (!text) throw new Fail('Pesan kosong.');
    const total = await db('RPUSH', 'gmsgs:' + g.id, JSON.stringify({ from: ctx.user.uid, text, t: Date.now() }));
    return { total: Number(total) };
  },
};

const PUBLIC = new Set(['status', 'register', 'login', 'logout']);
const ADMIN_LOGIN = new Set(['adminLogin']);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method !== 'POST') throw new Fail('Metode tidak didukung.', 405);
    let b = req.body;
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
    b = b || {};
    const fn = actions[b.a];
    if (!fn) throw new Fail('Aksi tidak dikenal.', 404);
    if (b.a !== 'status' && !(DB_URL() && DB_TOKEN()))
      throw new Fail('Penyimpanan belum terhubung. Di Vercel buka Storage, buat Upstash Redis, hubungkan ke project ini, lalu Redeploy.', 503, 'no_storage');
    const ctx = { req, res, user: null };
    if (!PUBLIC.has(b.a)) {
      const t = cookies(req).ernesto_s;
      ctx.user = t && await authUser(t);
      if (!ctx.user) throw new Fail('Sesi berakhir. Silakan login lagi.', 401, 'auth');
    }
    res.status(200).json(await fn(b, ctx));
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    const f = e instanceof Fail ? e : new Fail('Terjadi kesalahan di server. Coba lagi.', 500);
    res.status(f.status).json({ error: f.message, code: f.code });
  }
};
