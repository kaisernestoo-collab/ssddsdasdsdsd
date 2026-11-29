// Backend Ernesto Chat: satu fungsi Vercel, tanpa library tambahan.
// Data disimpan permanen di Upstash Redis (dipasang lewat Vercel > Storage, kunci terpasang otomatis).
const crypto = require('crypto');

const DB_URL = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const DB_TOKEN = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SESSION_SECONDS = 60 * 60 * 24 * 90;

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

const actions = {
  async status() { return { storage: !!(DB_URL() && DB_TOKEN()) }; },

  async register(b, ctx) {
    const name = String(b.name || '').trim().slice(0, 40);
    const username = String(b.username || '').trim().toLowerCase();
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    if (!name) throw new Fail('Nama wajib diisi.');
    if (!/^[a-z0-9_.]{3,20}$/.test(username)) throw new Fail('Username 3-20 karakter: huruf kecil, angka, titik, atau garis bawah.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Fail('Format email tidak valid.');
    if (password.length < 6) throw new Fail('Password minimal 6 karakter.');
    const uid = 100000 + Number(await db('INCR', 'uidseq'));
    if (await db('SET', 'uname:' + username, uid, 'NX') === null) throw new Fail('Username sudah dipakai.', 409);
    if (await db('SET', 'email:' + email, uid, 'NX') === null) { await db('DEL', 'uname:' + username); throw new Fail('Email sudah terdaftar.', 409); }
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
    if (t) await db('DEL', 'sess:' + t);
    setCookie(ctx.req, ctx.res, '', 0);
    return {};
  },

  async me(b, ctx) { return { user: self(ctx.user) }; },

  async updateProfile(b, ctx) {
    const u = ctx.user;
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
    const uid = parseInt(b.uid, 10);
    const u = uid > 0 && await getUser(uid);
    if (!u) throw new Fail('UID tidak ditemukan.', 404);
    return { user: pub(u) };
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
};

const PUBLIC = new Set(['status', 'register', 'login', 'logout']);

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
      const uid = t && await db('GET', 'sess:' + t);
      ctx.user = uid && await getUser(uid);
      if (!ctx.user) throw new Fail('Sesi berakhir. Silakan login lagi.', 401, 'auth');
    }
    res.status(200).json(await fn(b, ctx));
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    const f = e instanceof Fail ? e : new Fail('Terjadi kesalahan di server. Coba lagi.', 500);
    res.status(f.status).json({ error: f.message, code: f.code });
  }
};
