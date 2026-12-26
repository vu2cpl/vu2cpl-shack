// BCRYPT=<path to bcryptjs> node dashboard_login.test.js   (made-up passwords only)
const A = require('assert'), b = require(process.env.BCRYPT || '/usr/lib/node_modules/node-red/node_modules/bcryptjs'), M = require('./dashboard_login.js');
const au = (u, p) => ({ authorization: 'Basic ' + Buffer.from(u + ':' + p).toString('base64') });
const io = headers => { let e; M.io({ handshake: { headers } }, x => e = x); return !e; };
const go = (f, headers, method = 'GET') => { const r = { ok: false }; f({ headers, path: '/shack/', method }, { set() {}, append: (k, v) => r.ck = v, sendStatus: c => r.code = c }, () => r.ok = true); return r; };
A(!io({}) && !io(au('me', 'one')));                                   // not set up: refused
A.throws(() => M({ user: 'me' }));
let f = M({ user: 'me', pass: b.hashSync('one', 4) });
A(go(f, {}).code === 401 && !go(f, au('me', 'no')).ok && !go(f, au('x', 'one')).ok && go(f, {}, 'OPTIONS').ok && !go(f, {}, 'POST').ok);
const r = go(f, au('me', 'one')); A(r.ok && /HttpOnly/.test(r.ck));
const ck = { cookie: 'a=1; ' + r.ck.split(';')[0] }, last = ck.cookie.slice(-1);
A(io(ck) && io(au('me', 'one')) && !io({}) && !io(au('me', 'no')) && !io({ cookie: ck.cookie.slice(0, -1) + (last === '0' ? '1' : '0') }));
const bad = [{ cookie: ck.cookie.replace(/=\d+\./, '=1.') }, { cookie: ck.cookie.slice(0, -1) + (last === '0' ? '1' : '0') }, { cookie: ck.cookie.replace('shack_login', 'shack_dash') }];
A(bad.every(h => !io(h) && !go(f, h).ok));                            // expired, forged, the old socket-only cookie
const c = go(f, ck); A(c.ok && c.ck === undefined && go(f, ck, 'POST').ok);   // the cookie alone opens pages; a fresh one is not renewed
const now = Date.now; Date.now = () => now() + 16 * 86400e3; const n = go(f, ck);
A(n.ok && n.ck && n.ck.split(';')[0] !== r.ck.split(';')[0]);          // half gone: renewed without the password
Date.now = () => now() + 31 * 86400e3; A(!go(f, ck).ok && go(f, { cookie: n.ck.split(';')[0] }).ok); Date.now = now;
f = M({ user: 'me', pass: b.hashSync('two', 4) }); A(!io(ck) && !go(f, ck).ok);   // new password: old cookie dead
console.log('login checks passed');
