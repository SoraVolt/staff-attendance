// Office internet check.
// A phone calls this just before checking in. It sees which internet connection
// the request came from and, if that is one of the office's addresses, leaves a
// short-lived pass that the security rules require for a check-in.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

initializeApp();
const db = getFirestore();

// The caller's public internet address, as Google's servers saw it.
function callerIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return normal(fwd || req.ip || (req.socket && req.socket.remoteAddress) || '');
}
function normal(ip) {
  ip = String(ip).trim().toLowerCase();
  if (ip.startsWith('::ffff:') && ip.includes('.')) ip = ip.slice(7);
  return ip;
}
// IPv6 addresses change within a network, so compare the network part (first 4 groups).
function expand6(ip) {
  const [a, b = ''] = ip.split('::');
  const L = a ? a.split(':') : [], R = b ? b.split(':') : [];
  const mid = ip.includes('::') ? Array(8 - L.length - R.length).fill('0') : [];
  return [...L, ...mid, ...R].map(x => x.padStart(4, '0'));
}
function sameNet(saved, ip) {
  saved = normal(saved); if (!saved || !ip) return false;
  if (saved.includes(':') !== ip.includes(':')) return false;
  if (!ip.includes(':')) return saved === ip;
  return expand6(saved).slice(0, 4).join(':') === expand6(ip).slice(0, 4).join(':');
}

exports.checkNet = onCall({ region: 'asia-south1' }, async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const uid = request.auth.uid, ip = callerIp(request.rawRequest);
  const set = (await db.doc('settings/main').get()).data() || {};
  const ips = (set.net && Array.isArray(set.net.ips)) ? set.net.ips : [];
  const ok = ips.some(x => sameNet(x, ip));
  if (ok && (await db.doc('members/' + uid).get()).exists) {
    await db.doc('netpass/' + uid).set({ at: FieldValue.serverTimestamp(), ip });
  }
  return { ip, ok };
});
