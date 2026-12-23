// Realm of Ages web server: serves the game and runs the multiplayer rooms.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const VIP_PASSWORD = process.env.VIP_PASSWORD || '';
const PUB = path.join(__dirname, 'public');
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/shim.js': ['shim.js', 'text/javascript; charset=utf-8'],
};
const TOPICS = new Set(['lobby', 'start', 'snap', 'blds', 'tiles', 'hud', 'ev', 'toast', 'ask', 'end']);
const MAX_ROOM = 16, MAX_ROOMS = 500, MAX_PRES = 16 * 1024, SLOW = 8 * 1024 * 1024;

function safeEq(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const vipTries = new Map(); // ip -> [count, windowStart]
function vipAllowed(ip) {
  const now = Date.now(), e = vipTries.get(ip);
  if (!e || now - e[1] > 60000) { vipTries.set(ip, [1, now]); return true; }
  e[0]++; return e[0] <= 10;
}

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const sec = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
  if (url === '/healthz') { res.writeHead(200, sec); return res.end('ok'); }
  if (url === '/api/vip' && req.method === 'POST') {
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    let body = '';
    req.on('data', c => { body += c; if (body.length > 2000) req.destroy(); });
    req.on('end', () => {
      let ok = false;
      if (vipAllowed(ip)) {
        try { const pw = JSON.parse(body).pw; ok = !!VIP_PASSWORD && typeof pw === 'string' && safeEq(pw, VIP_PASSWORD); } catch (e) {}
      }
      res.writeHead(200, { ...sec, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok }));
    });
    return;
  }
  const f = FILES[url];
  if (!f || req.method !== 'GET') { res.writeHead(404, sec); return res.end('Not found'); }
  fs.readFile(path.join(PUB, f[0]), (err, data) => {
    if (err) { res.writeHead(500, sec); return res.end('Error'); }
    res.writeHead(200, { ...sec, 'Content-Type': f[1], 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- multiplayer rooms
const rooms = new Map(); // name -> Map(id -> client)
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4 * 1024 * 1024 });
const pub = c => ({ peer: c.id, presence: c.pres || null });
function send(c, obj) {
  if (c.ws.readyState !== 1 || c.ws.bufferedAmount > SLOW) return;
  c.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
}
function others(c, obj) {
  const r = c.room && rooms.get(c.room); if (!r) return;
  const s = JSON.stringify(obj);
  for (const o of r.values()) if (o !== c) send(o, s);
}
function leave(c) {
  const r = c.room && rooms.get(c.room); if (!r) return;
  r.delete(c.id); others(c, { t: 'peers', left: [pub(c)] });
  if (!r.size) rooms.delete(c.room);
  c.room = null;
}

wss.on('connection', ws => {
  const c = { ws, id: crypto.randomBytes(8).toString('hex'), room: null, pres: null };
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join') {
      const name = String(m.room || '');
      if (!/^realm-[a-z0-9]{1,12}$/.test(name)) return send(c, { t: 'err', code: 'bad_room' });
      if (c.room) leave(c);
      let r = rooms.get(name);
      if (!r) { if (rooms.size >= MAX_ROOMS) return send(c, { t: 'err', code: 'full' }); r = new Map(); rooms.set(name, r); }
      if (r.size >= MAX_ROOM) return send(c, { t: 'err', code: 'room_full' });
      r.set(c.id, c); c.room = name;
      send(c, { t: 'joined', you: c.id, peers: [...r.values()].map(pub) });
      others(c, { t: 'peers', joined: [pub(c)] });
    } else if (m.t === 'pres') {
      if (!c.room) return;
      const s = JSON.stringify(m.p ?? null);
      if (s.length > MAX_PRES) return;
      c.pres = JSON.parse(s);
      const msg = JSON.stringify({ t: 'peers', updated: [pub(c)] });
      for (const o of rooms.get(c.room).values()) send(o, msg);
    } else if (m.t === 'emit') {
      if (!c.room || !TOPICS.has(m.tp)) return;
      others(c, { t: 'msg', tp: m.tp, d: m.d ?? null, peer: c.id });
    } else if (m.t === 'leave') leave(c);
  });
  ws.on('close', () => leave(c));
  ws.on('error', () => {});
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (ws._dead) { ws.terminate(); continue; }
    ws._dead = true; try { ws.ping(); } catch (e) {}
  }
}, 30000);
wss.on('connection', ws => ws.on('pong', () => { ws._dead = false; }));

server.listen(PORT, () => console.log('Realm of Ages running on port ' + PORT));
