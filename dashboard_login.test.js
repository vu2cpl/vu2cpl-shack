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
A(!io({ cookie: ck.cookie.replace(/=\d+\./, '=1.') }) && !go(f, ck).ok);   // expired; and the cookie opens sockets only
M({ user: 'me', pass: b.hashSync('two', 4) }); A(!io(ck));               // new password: old cookie dead
console.log('login checks passed');
