// Dashboard login for the pages AND the live data sockets (2026-12-25).
// Node-RED's own httpNodeAuth protects only pages and endpoints; uibuilder's and the dashboard's Socket.IO
// connections would still give the live data to anyone. User and bcrypt hash stay in ~/.node-red/settings.js:
//   httpNodeAuth: require(".../dashboard_login.js")({ user: "...", pass: "<bcrypt hash>" }),
//   ui: { path: "ui", ioMiddleware: require(".../dashboard_login.js").io, ... }
// and uibuilder/.config/sioMiddleware.js (not in git): module.exports = require(".../dashboard_login.js").io;
// Not set up = every socket is refused. Tests: BCRYPT=<path to bcryptjs> node dashboard_login.test.js
const crypto = require('crypto');
const bcrypt = require(process.env.BCRYPT || '/usr/lib/node_modules/node-red/node_modules/bcryptjs');
const KEEP = 30 * 86400e3, NAME = 'shack_login';
let L = null, good = null;

function basic(h) {
    const m = /^Basic (.+)$/i.exec((h && h.authorization) || '');
    if (!m || !L) return false;
    if (good === m[1]) return true;
    const t = Buffer.from(m[1], 'base64').toString(), i = t.indexOf(':');
    if (i < 0 || t.slice(0, i) !== L.user || !bcrypt.compareSync(t.slice(i + 1), L.pass)) return false;
    good = m[1]; return true;
}
// A page opened with the password gets a signed cookie, and from then on the cookie is enough, for pages and sockets: phone
// browsers forget a Basic password with the tab. 30 days, renewed by use once half is gone. New password = old cookies dead.
// SameSite=Lax: another website cannot make the browser send it with a POST or a socket.
const sign = exp => exp + '.' + crypto.createHmac('sha256', L.pass).update(L.user + '|' + exp).digest('hex');
function cookie(h) {                                                                    // -> expiry, or 0
    const m = L && new RegExp('(?:^|; *)' + NAME + '=(\\d+)\\.([0-9a-f]{64})(?:;|$)').exec((h && h.cookie) || '');
    if (!m || +m[1] < Date.now()) return 0;
    return crypto.timingSafeEqual(Buffer.from(m[1] + '.' + m[2]), Buffer.from(sign(+m[1]))) ? +m[1] : 0;
}
function http(req, res, next) {
    if (req.method === 'OPTIONS') return next();                                        // as Node-RED's own login does
    const until = cookie(req.headers);
    if (!until && !basic(req.headers)) { res.set('WWW-Authenticate', 'Basic realm="Authorization Required"'); return res.sendStatus(401); }
    if (until < Date.now() + KEEP / 2) res.append('Set-Cookie', `${NAME}=${sign(Date.now() + KEEP)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${KEEP / 1000}`);
    next();
}
module.exports = login => { if (!login || !login.user || !login.pass) throw new Error('dashboard_login: user and pass needed'); L = login; good = null; return http; };
module.exports.io = (socket, next) => { const h = socket.handshake.headers; next(cookie(h) || basic(h) ? undefined : new Error('login needed')); };
