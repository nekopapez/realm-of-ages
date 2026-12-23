// Lets Realm of Ages run on its own website: multiplayer rooms through this
// site's server, and VIP for the owner through a secret password.
(function () {
  if (window.claude) return;
  // Owner unlock: open the site once as  https://<site>/#vip=YOUR_PASSWORD
  try {
    const m = location.hash.match(/vip=([^&]+)/);
    if (m) {
      localStorage.setItem('realm-vip-pw', decodeURIComponent(m[1]));
      history.replaceState(null, '', location.pathname + location.search);
    }
  } catch (e) {}

  const wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';

  function room() {
    return {
      join: name => new Promise((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        const peers = new Map(), subs = {};
        let me = null, peerCb = null, left = false, done = false;
        const P = p => ({ peer: p.peer, kind: 'viewer', presence: p.presence, sameTab: p.peer === me });
        const fire = (j, l, u) => { if (peerCb) try { peerCb({ peers: [...peers.values()].map(P), joined: j.map(P), left: l.map(P), updated: u.map(P) }); } catch (e) { console.error(e); } };
        const handle = {
          onPeers(cb) { peerCb = cb; },
          on(tp, cb) { (subs[tp] = subs[tp] || []).push(cb); },
          peers() { return [...peers.values()].map(P); },
          async emit(tp, d) {
            if (ws.readyState !== 1) throw new Error('closed');
            if (ws.bufferedAmount > 4e6) return; // drop when the connection is backed up
            ws.send(JSON.stringify({ t: 'emit', tp, d }));
          },
          async presence(p) {
            if (ws.readyState !== 1) throw new Error('closed');
            ws.send(JSON.stringify({ t: 'pres', p }));
          },
          async leave() { left = true; try { ws.send(JSON.stringify({ t: 'leave' })); ws.close(); } catch (e) {} },
        };
        ws.onopen = () => ws.send(JSON.stringify({ t: 'join', room: name }));
        ws.onerror = () => { if (!done) { done = true; reject(new Error('Could not reach the game server')); } };
        ws.onclose = () => {
          if (!done) { done = true; reject(new Error('Could not reach the game server')); return; }
          if (left) return;
          const gone = [...peers.values()].filter(p => p.peer !== me);
          for (const p of gone) peers.delete(p.peer);
          fire([], gone, []);
        };
        ws.onmessage = ev => {
          let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
          if (m.t === 'joined') {
            me = m.you; for (const p of m.peers) peers.set(p.peer, p);
            done = true; resolve(handle); fire(m.peers, [], []);
          } else if (m.t === 'err' && !done) {
            done = true; reject(new Error(m.code === 'room_full' ? 'That game is full' : 'Could not join'));
          } else if (m.t === 'peers') {
            const j = m.joined || [], l = m.left || [], u = m.updated || [];
            for (const p of j) peers.set(p.peer, p);
            for (const p of u) peers.set(p.peer, p);
            for (const p of l) peers.delete(p.peer);
            fire(j, l, u);
          } else if (m.t === 'msg') {
            const f = subs[m.tp];
            if (f) for (const cb of f) try { cb({ data: m.d, peer: m.peer, sameTab: m.peer === me }); } catch (e) { console.error(e); }
          }
        };
      }),
    };
  }

  const user = {
    async isOwner() {
      let pw = null;
      try { pw = localStorage.getItem('realm-vip-pw'); } catch (e) {}
      if (!pw) return false;
      try {
        const r = await fetch('/api/vip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pw }) });
        return !!(await r.json()).ok;
      } catch (e) { return false; }
    },
  };

  window.claude = { use: async n => (n === 'room' ? room() : n === 'user' ? user : null) };
})();
