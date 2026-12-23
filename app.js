import { firebaseConfig, OWNER_UIDS, USE_EMULATOR, NET_CHECK } from './config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, sendEmailVerification, GoogleAuthProvider, signInWithPopup, signInWithRedirect, sendPasswordResetEmail, updateProfile, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, getDocFromCache, Timestamp, doc, getDoc, setDoc, addDoc, deleteDoc, collection, query, where, orderBy, limit, onSnapshot, serverTimestamp, writeBatch, getDocs, deleteField, connectFirestoreEmulator } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

// Never run inside another website's frame (stops click-tricks on the app).
if (window.top !== window.self) { document.documentElement.innerHTML = ''; try { window.top.location = window.location.href; } catch (e) { } throw new Error('framed'); }

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MK = { P: 'Present', H: 'Half day', L: 'Paid leave', A: 'Absent' };
const CYCLE = ['', 'P', 'H', 'L', 'A'];
const monthName = m => new Date(m + '-01T00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const hm = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dur = ms => { const m = Math.max(0, Math.round(ms / 60000)); return Math.floor(m / 60) + 'h\u00a0' + pad(m % 60) + 'm'; };
const fmtDist = m => m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m';
function newCode() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 6; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
function haversine(a, b, c, d) { const R = 6371000, r = x => x * Math.PI / 180; const x = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 3500); }
function shiftMonth(m, n) { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return ymd(d).slice(0, 7); }

/* ---------- setup check ---------- */
if (String(firebaseConfig.apiKey).startsWith('PASTE')) {
  $('#main').innerHTML = `<div class="auth"><h2>Almost ready</h2><p>This app isn't connected to its database yet. Fill in <b>config.js</b> with your Firebase project's settings, as described in SETUP.md.</p></div>`;
  $('#status').textContent = 'Setup needed';
  throw new Error('config.js not filled in');
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Keep a copy of the data on the device, so the app opens and marks can be taken with no internet;
// changes made offline are sent automatically when the internet comes back.
let db;
try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch (e) { console.warn('offline storage unavailable', e); db = getFirestore(app); }
const fns = getFunctions(app, 'asia-south1');
if (USE_EMULATOR) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8080); connectFunctionsEmulator(fns, '127.0.0.1', 5001); }

/* ---------- state ---------- */
const S = {
  user: null, owner: false, loaded: false, view: 'mark', date: ymd(new Date()), authMode: 'in',
  set: { biz: '', cur: '₹', off: [0], fullH: 6, halfH: 3, office: null, net: { on: false, ips: [] }, verify: { code: false, confirm: false, screen: '', pc: false } },
  emps: {}, att: {}, punches: [], links: {}, notices: [],
  me: { link: undefined, empId: undefined, emp: null, att: null, punches: [], month: ymd(new Date()).slice(0, 7), newIds: null },
  busy: null, geoMsg: '', geoBad: false, office: null
};
let subs = [], monthSubs = [], meSubs = [];
const month = () => S.date.slice(0, 7);
const emps = () => Object.values(S.emps).sort((a, b) => String(a.name).localeCompare(String(b.name)));
const fmt = (v, cur) => { cur = cur || S.set.cur; return cur + '\u00a0' + Math.round(v || 0).toLocaleString(cur === '₹' ? 'en-IN' : undefined); };
function fail(e) { console.error(e); toast(e && e.code === 'permission-denied' ? 'Not allowed: the server refused this change.' : 'Could not save. Check your connection and try again.'); }
function sub(ref, fn, list = subs, onErr) { list.push(onSnapshot(ref, fn, onErr || (e => { console.error(e); if (e.code === 'permission-denied') toast('Access refused for some records.'); }))); }
function stop(list) { list.splice(0).forEach(u => u()); }
function normSet(d) { return { biz: d.biz || '', cur: d.cur || '₹', off: Array.isArray(d.off) ? d.off.map(Number) : [0], fullH: +d.fullH || 6, halfH: d.halfH != null ? +d.halfH : 3, office: d.office || null, net: { on: !!(d.net && d.net.on), ips: (d.net && Array.isArray(d.net.ips)) ? d.net.ips : [] }, verify: { code: !!(d.verify && d.verify.code), confirm: !!(d.verify && d.verify.confirm), pc: !!(d.verify && d.verify.pc), screen: (d.verify && typeof d.verify.screen === 'string') ? d.verify.screen : '' } }; }
const DEV_KEY = 'att-office-computer';
const myDev = () => { try { return localStorage.getItem(DEV_KEY) || ''; } catch (e) { return ''; } };
const UA = navigator.userAgent;
const isDesktop = () => !/Android|iPhone|iPad|iPod|Mobile/i.test(UA) && !(/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
const devName = () => (/Windows/.test(UA) ? 'Windows computer' : /CrOS/.test(UA) ? 'Chromebook' : /Macintosh/.test(UA) ? 'Mac' : /Linux/.test(UA) ? 'Linux computer' : 'Computer') + ' · ' + (/Edg\//.test(UA) ? 'Edge' : /Chrome\//.test(UA) ? 'Chrome' : /Firefox\//.test(UA) ? 'Firefox' : /Safari\//.test(UA) ? 'Safari' : 'browser');
const randId = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
const hhmm = ms => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const isField = e => !!e && e.kind === 'field';
const rand6 = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
// Asks the server which internet connection this phone is on, and whether it is the office's.
async function checkNet() { const r = await httpsCallable(fns, 'checkNet')(); return r.data; }
// The day and month are worked out from the server's time, never from what the phone sent.
function punchFrom(d) { const x = d.data({ serverTimestamps: 'estimate' }), at = x.at && x.at.toMillis ? x.at.toMillis() : Date.now(), t = ymd(new Date(at)); return { ...x, id: d.id, at, sent: x.month, month: t.slice(0, 7), day: t.slice(8) }; }
const realPunches = (s, m) => s.docs.map(punchFrom).filter(p => p.month === m);

/* ---------- calculations ---------- */
function monthInfo(m) {
  const [y, mo] = m.split('-').map(Number); const n = new Date(y, mo, 0).getDate(); let w = 0; const days = [];
  for (let d = 1; d <= n; d++) { const wd = new Date(y, mo - 1, d).getDay(); const off = S.set.off.includes(wd); if (!off) w++; days.push({ d, wd, off }); }
  return { n, w, days };
}
// Pair check-ins and check-outs into sessions, grouped by day of month.
// A check-in that needs the owner's confirmation counts only once confirmed; a rejected one never.
// withPending also returns unconfirmed sessions (marked wait) for showing, not for counting.
function sessions(punches, withPending) {
  const days = {}; let open = null;
  for (const p of [...punches].sort((a, b) => a.at - b.at)) {
    if (p.type === 'in') {
      const wait = !!p.needOk && p.ok !== true;
      if (p.ok === false || (wait && !withPending)) { open = null; continue; }
      open = { i: p.at, o: 0, pin: p, pout: null, wait }; (days[p.day] || (days[p.day] = [])).push(open);
    }
    else if (open) { open.o = p.at; open.pout = p; open = null; }
  }
  return days;
}
const sumMs = (ses, live) => (ses || []).reduce((t, s) => t + Math.max(0, (s.o || (live ? Date.now() : s.i)) - s.i), 0);
const isOpen = ses => !!(ses && ses.length && !ses[ses.length - 1].o);
function derive(ses, live) {
  if (live && isOpen(ses)) return 'P';
  const h = sumMs(ses, false) / 36e5;
  if (h === 0 && isOpen(ses)) return '';
  return h >= S.set.fullH ? 'P' : h >= S.set.halfH ? 'H' : 'A';
}
function calc(e, attDoc, sbd, m) {
  const info = monthInfo(m), today = ymd(new Date()), c = { P: 0, H: 0, L: 0, A: 0 }, marks = []; let ms = 0;
  for (const x of info.days) {
    const dd = pad(x.d), man = attDoc && attDoc.days && attDoc.days[dd], ses = sbd[dd] || [], live = m + '-' + dd === today;
    const h = sumMs(ses, live); ms += h;
    let mk = man || '', auto = false;
    if (!man && ses.length) { mk = derive(ses, live); auto = !!mk; }
    if (mk in c) c[mk]++;
    marks.push({ ...x, dd, mk, auto, ses, h, live });
  }
  const sal = salaryFor(e, m), paid = c.P + c.H / 2 + c.L, rate = info.w ? sal / info.w : 0, adj = (attDoc && attDoc.adj) || {};
  const earned = rate * paid, net = earned + (+adj.bonus || 0) - (+adj.ded || 0);
  return { c, paid, rate, earned, adj, net, w: info.w, ms, marks, sal };
}
// Salary in force for month m: the starting salary, then every increment whose start month has arrived.
function salaryFor(e, m) { let s = +e.salary || 0; for (const r of [...(e.raises || [])].sort((a, b) => a.from < b.from ? -1 : 1)) if (r.from <= m) s = +r.salary || 0; return s; }
const curMonth = () => ymd(new Date()).slice(0, 7);
const empSessions = e => sessions(S.punches.filter(p => p.empId === e.id));

/* ---------- owner: data ---------- */
function startOwner() {
  sub(doc(db, 'settings', 'main'), s => { if (s.exists()) S.set = normSet(s.data()); render(); });
  sub(collection(db, 'employees'), s => {
    S.emps = {}; s.forEach(d => { S.emps[d.id] = { ...d.data(), id: d.id }; }); S.loaded = true;
    for (const e of emps()) if (!e.code) setDoc(doc(db, 'employees', e.id), { code: newCode() }, { merge: true }).catch(fail);
    doLinks(); render();
  });
  sub(collection(db, 'crews'), s => { S.crews = {}; s.forEach(d => { const x = d.data(); S.crews[d.id] = { uid: x.uid, staff: x.staff }; }); syncCrews(); }, subs, e => console.warn('crews', e.code));
  sub(collection(db, 'devices'), s => { S.devs = s.docs.map(d => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id })); render(); });
  sub(collection(db, 'links'), s => { S.links = {}; s.forEach(d => { S.links[d.id] = d.data(); }); doLinks(); render(); });
  sub(query(collection(db, 'notices'), orderBy('at', 'desc'), limit(50)), s => { S.notices = s.docs.map(d => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id })); render(); });
  watchMonth();
}
function watchMonth() {
  stop(monthSubs); const m = month(); S.att = {}; S.punches = [];
  S.attRaw = {}; S.site = {};
  sub(query(collection(db, 'att'), where('month', '==', m)), s => { S.attRaw = {}; s.forEach(d => { const x = d.data(); S.attRaw[x.empId] = x; }); mergeOwnerAtt(); render(); }, monthSubs);
  sub(query(collection(db, 'site'), where('month', '==', m)), s => { S.site = {}; s.forEach(d => { const x = d.data(); S.site[x.empId] = x; }); mergeOwnerAtt(); render(); }, monthSubs, e => console.warn('site marks', e.code));
  sub(query(collection(db, 'punches'), where('month', '==', m)), s => { S.punches = realPunches(s, m); render(); }, monthSubs);
}
// Marks from a site in-charge sit under the owner's own marks: the owner's mark always wins.
function mergeAtt(att, site) {
  const sd = (site && site.days) || {}; if (!Object.keys(sd).length) return att;
  return { ...(att || {}), days: { ...sd, ...((att && att.days) || {}) } };
}
function mergeOwnerAtt() {
  S.att = {}; for (const id of new Set([...Object.keys(S.attRaw || {}), ...Object.keys(S.site || {})])) S.att[id] = mergeAtt(S.attRaw[id], S.site[id]);
}
const fromSite = (id, dd) => !((S.attRaw[id] || {}).days || {})[dd] && !!((S.site[id] || {}).days || {})[dd];
// Keep each in-charge's list of field staff (names only) in step with the employee records.
let crewBusy = false;
async function syncCrews() {
  if (!S.loaded || !S.crews || crewBusy) return;
  const want = {};
  for (const e of emps()) { const ic = isField(e) && e.inch && S.emps[e.inch]; if (ic && ic.uid && ic.id !== e.id) { want[ic.id] = want[ic.id] || { uid: ic.uid, staff: {} }; want[ic.id].staff[e.id] = { name: e.name, uid: e.uid || '' }; } }
  const b = writeBatch(db); let n = 0;
  for (const id in want) if (JSON.stringify(S.crews[id] || null) !== JSON.stringify(want[id])) { b.set(doc(db, 'crews', id), want[id]); n++; }
  for (const id in S.crews) if (!want[id]) { b.delete(doc(db, 'crews', id)); n++; }
  if (!n) return; crewBusy = true;
  try { await b.commit(); } catch (err) { console.error(err); } crewBusy = false;
}
const linking = new Set();
async function doLinks() {
  if (!S.loaded) return;
  for (const uid in S.links) {
    const code = String(S.links[uid].code || '').toUpperCase().trim();
    if (!code || linking.has(uid) || emps().some(o => o.uid === uid)) continue;
    const e = emps().find(x => x.code === code && !x.uid); if (!e) continue;
    linking.add(uid);
    try {
      const b = writeBatch(db);
      b.set(doc(db, 'employees', e.id), { uid, linkedEmail: S.links[uid].email || '', linkedName: S.links[uid].name || '' }, { merge: true });
      b.set(doc(db, 'members', uid), { empId: e.id });
      const old = await getDocs(query(collection(db, 'att'), where('empId', '==', e.id)));
      old.forEach(d => b.set(d.ref, { uid }, { merge: true }));
      await b.commit(); toast(e.name + ' is now linked to their account.');
    } catch (err) { fail(err); }
    linking.delete(uid);
  }
}
async function setMark(e, dd, v) {
  const m = month();
  try { await setDoc(doc(db, 'att', e.id + '_' + m), { empId: e.id, uid: e.uid || '', month: m, days: { [dd]: v || deleteField() } }, { merge: true }); } catch (err) { fail(err); }
}

/* ---------- owner: views ---------- */
function vMark() {
  const list = [...emps().filter(x => !isField(x)), ...emps().filter(isField)], m = month(), day = S.date.slice(8), d = new Date(S.date + 'T00:00'), isToday = S.date === ymd(new Date());
  const isOff = S.set.off.includes(d.getDay()); const c = { P: 0, H: 0, L: 0, A: 0 }; let inNow = 0;
  const rows = list.map((e, i) => {
    const all = isField(e) ? [] : sessions(S.punches.filter(p => p.empId === e.id), true)[day] || [], ses = all.filter(s => !s.wait), man = ((S.att[e.id] || {}).days || {})[day] || '';
    const mk = man || (ses.length ? derive(ses, isToday) : ''); if (mk in c) c[mk]++;
    const open = isOpen(all); if (isToday && open) inNow++;
    const st = all.map(s => {
      const away = s.pout && !s.pout.inside ? ` <span class="bad">(left from ${fmtDist(s.pout.dist)} away)</span>` : '';
      return `${hm(s.i)}–${s.o ? hm(s.o) : (isToday ? 'now' : '?')}${away}${s.pin.via === 'pc' ? ' <span class="pill">computer</span>' : ''}${s.pin.edited || (s.pout && s.pout.edited) ? ' <span class="pill">edited</span>' : ''}${s.wait ? ' <span class="pill">waiting</span>' : ''}`;
    }).join(', ');
    const ed = !isField(e) ? `<button type="button" class="link" data-act="editT" data-id="${esc(e.id)}">${S.editT === e.id ? 'Close' : all.length ? 'Edit times' : 'Add times'}</button>` : '';
    const ic = isField(e) && e.inch && S.emps[e.inch], selfSite = fromSite(e.id, day) && (S.site[e.id] || {}).inch === e.id;
    const sitePill = !fromSite(e.id, day) ? '' : selfSite ? ' <span class="pill">present · took site attendance</span>' : ' <span class="pill">marked by ' + esc(ic ? ic.name.split(' ')[0] : 'in-charge') + '</span>';
    const t = isField(e) ? `<span class="time">${ic ? 'Field · site in-charge: ' + esc(ic.name) : 'Field · marked by you'}${sitePill}</span>` : selfSite && !all.length ? `<span class="time">${sitePill.trim()}</span>` : all.length ? `<span class="time">${st} · ${dur(sumMs(ses, isToday))} ${open ? (isToday ? '<span class="live">● in office</span>' : '<span class="bad">no check-out</span>') : ''} ${ed}</span>` : ed ? `<span class="time">${ed}</span>` : '';
    return `${isField(e) && !isField(list[i - 1]) ? '<li class="grph">Field staff</li>' : ''}<li><div class="person"><span class="av" aria-hidden="true">${esc(String(e.name || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase())}</span><div class="who"><b>${esc(e.name)}</b><span>${esc(e.role || '—')}${e.uid ? '' : ' · not linked'}</span>${t}</div></div>
      <div class="marks" role="group" aria-label="Attendance for ${esc(e.name)}">${Object.keys(MK).map(k => `<button class="${k} ${!man && mk === k ? 'auto' : ''}" data-act="mark" data-id="${esc(e.id)}" data-v="${k}" aria-pressed="${man === k}" title="${!man && mk === k ? 'From check-in. Tap to confirm.' : ''}">${k}<small>${MK[k].split(' ')[0]}</small></button>`).join('')}</div></li>${S.editT === e.id ? vTimes(e, all) : ''}`;
  });
  const pend = S.punches.filter(p => p.type === 'in' && p.needOk && p.ok === undefined).sort((a, b) => b.at - a.at);
  const pendH = pend.length ? `<section class="card pend"><h2>Check-ins waiting for you <span class="pill">${pend.length}</span></h2><ul class="plist">${pend.map(p => { const pe = S.emps[p.empId]; return `<li><span><b>${esc(pe ? pe.name : 'Unknown')}</b><span class="sub">${new Date(p.at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · ${p.via === 'pc' ? 'on office computer' : fmtDist(p.dist) + ' from the office'}</span></span><span class="grp"><button class="pri" data-act="okP" data-id="${esc(p.id)}" data-v="1">Confirm</button><button data-act="okP" data-id="${esc(p.id)}" data-v="0">Reject</button></span></li>`; }).join('')}</ul></section>` : '';
  const waitDev = (S.devs || []).filter(x => !x.ok).length;
  return (waitDev ? `<p class="note warn">${waitDev} office computer${waitDev > 1 ? 's are' : ' is'} waiting for your approval. <a href="#staff">Review on the Employees page</a></p>` : '') + pendH + `<div class="bar"><div class="grp"><button data-act="day" data-v="-1" aria-label="Previous day">‹</button>
    <input type="date" id="date" value="${S.date}" aria-label="Date"><button data-act="day" data-v="1" aria-label="Next day">›</button><button data-act="today">Today</button></div>
    <div class="grp"><button data-act="allA" ${list.length ? '' : 'disabled'}>${S.ask === 'allA' ? 'Confirm: mark ' + restAbsent().length + ' absent' : 'Mark the rest absent'}</button><button class="pri" data-act="allP" ${list.length ? '' : 'disabled'}>Mark everyone present</button></div></div>
    ${S.set.office ? '' : '<p class="note warn">Set your office location in <a href="#settings">Settings</a> so employees can check in.</p>'}
    ${isOff ? `<p class="note warn">${DAYN[d.getDay()]} is a weekly off. You can still mark people who worked.</p>` : ''}
    <div class="kpis">${isToday ? `<div class="kpi live"><span><i style="background:var(--teal)"></i>In office now</span><b>${inNow}</b></div>` : ''}
    <div class="kpi"><span><i style="background:var(--P)"></i>Present</span><b>${c.P}</b></div><div class="kpi"><span><i style="background:var(--H)"></i>Half day</span><b>${c.H}</b></div>
    <div class="kpi"><span><i style="background:var(--L)"></i>On leave</span><b>${c.L}</b></div><div class="kpi"><span><i style="background:var(--A)"></i>Absent</span><b>${c.A}</b></div>
    <div class="kpi"><span><i style="background:var(--mute)"></i>Not marked</span><b>${list.length - c.P - c.H - c.L - c.A}</b></div></div>
    <ul class="roll">${rows.join('')}</ul>
    <p class="sub" style="margin-top:12px;font-size:14px">A dashed outline is the mark worked out from check-ins: ${S.set.fullH}h or more is present, ${S.set.halfH}h or more is a half day, less is absent. Tap any mark to set it yourself; your mark always wins. Tap it again to go back to automatic.</p>`;
}
function monthBar(extra) {
  return `<div class="bar"><div class="grp"><button data-act="mon" data-v="-1" aria-label="Previous month">‹</button><input type="month" id="month" value="${month()}" aria-label="Month"><button data-act="mon" data-v="1" aria-label="Next month">›</button></div>${extra || ''}</div>`;
}
function vRegister() {
  const m = month(), info = monthInfo(m), [y, mo] = m.split('-').map(Number), first = new Date(y, mo - 1, 1).getDay(), today = ymd(new Date());
  const toggle = `<div class="grp"><span class="sub">${info.w} working days</span><button data-act="regView" aria-pressed="${!S.regTable}">Calendar</button><button data-act="regView" data-v="t" aria-pressed="${!!S.regTable}">Table</button></div>`;
  if (S.regTable) return vRegTable(toggle);
  const cards = emps().map(e => {
    const r = calc(e, S.att[e.id], empSessions(e), m);
    return `<article class="mcard"><div class="mtop"><div><b>${esc(e.name)}</b><span class="sub">${esc(e.role || '')}</span></div><div class="mpay"><b>${fmt(r.net)}</b><span class="sub">${r.paid} / ${r.w} paid days</span></div></div>
      <div class="mcnt"><span class="P">${r.c.P} P</span><span class="H">${r.c.H} H</span><span class="L">${r.c.L} L</span><span class="A">${r.c.A} A</span><span class="hrs">${r.ms ? dur(r.ms) : '0h'}</span></div>
      <div class="mcal">${DAYN.map(d => `<i>${d[0]}</i>`).join('')}${'<span></span>'.repeat(first)}${r.marks.map(x => `<button class="mday ${x.mk || (x.off ? 'off' : '')} ${x.auto ? 'auto' : ''} ${m + '-' + x.dd === today ? 'today' : ''}" data-act="cyc" data-id="${esc(e.id)}" data-d="${x.dd}" title="${x.d}: ${x.mk ? MK[x.mk] : (x.off ? 'Weekly off' : 'Not marked')}${x.h ? ' · ' + dur(x.h) : ''}" aria-label="${esc(e.name)}, ${x.d}: ${x.mk ? MK[x.mk] : 'not marked'}">${x.d}</button>`).join('')}</div></article>`;
  }).join('');
  return monthBar(toggle) + `<div class="legend2"><span><i style="background:var(--P)"></i>Present</span><span><i style="background:var(--H)"></i>Half day</span><span><i style="background:var(--L)"></i>Paid leave</span><span><i style="background:var(--A)"></i>Absent</span><span>Dashed = from check-ins</span></div>
    <div class="mcards">${cards}</div><p class="sub" style="font-size:14px;margin-top:14px">Tap any day to change it: P → H → L → A → automatic. Hover or long-press a day to see the hours.</p>`;
}
function vRegTable(toggle) {
  const m = month(), info = monthInfo(m);
  return monthBar(toggle) + `<p class="sub" style="font-size:14px;margin:-4px 0 12px">Tap a box: P → H → L → A → automatic · underlined = from check-ins</p>` +
    `<div class="scroll"><table class="reg"><thead><tr><th>Employee</th>${info.days.map(x => `<th class="${x.off ? 'off' : ''}">${x.d}<br>${DAYN[x.wd][0]}</th>`).join('')}<th>P</th><th>H</th><th>L</th><th>A</th><th>Hours</th></tr></thead><tbody>
    ${emps().map(e => { const r = calc(e, S.att[e.id], empSessions(e), m); return `<tr><td>${esc(e.name)}</td>${r.marks.map(x => `<td><button class="cell ${x.mk || (x.off ? 'off' : '')} ${x.auto ? 'auto' : ''}" data-act="cyc" data-id="${esc(e.id)}" data-d="${x.dd}" title="${x.h ? dur(x.h) : ''}" aria-label="${esc(e.name)}, day ${x.d}: ${x.mk ? MK[x.mk] : 'not marked'}${x.h ? ', ' + dur(x.h) : ''}">${x.mk}</button></td>`).join('')}
    <td class="t">${r.c.P}</td><td class="t">${r.c.H}</td><td class="t">${r.c.L}</td><td class="t">${r.c.A}</td><td class="t">${r.ms ? dur(r.ms) : '—'}</td></tr>`; }).join('')}</tbody></table></div>`;
}
function vSalary() {
  const m = month(), info = monthInfo(m), tot = { g: 0, e: 0, b: 0, d: 0, n: 0 };
  const rows = emps().map(e => {
    const r = calc(e, S.att[e.id], empSessions(e), m); tot.g += r.sal; tot.e += r.earned; tot.b += +r.adj.bonus || 0; tot.d += +r.adj.ded || 0; tot.n += r.net;
    return `<tr><td>${esc(e.name)}<br><span class="sub" style="font-size:13px">${esc(e.role || '')}</span></td><td class="n">${fmt(r.sal)}${(e.raises || []).some(x => x.from === m) ? ' <span class="up">↑</span>' : ''}</td><td class="n">${r.paid} / ${r.w}</td><td class="n">${r.ms ? dur(r.ms) : '—'}</td><td class="n">${fmt(r.rate)}</td><td class="n">${fmt(r.earned)}</td>
    <td class="n money"><input type="number" min="0" step="1" inputmode="decimal" data-adj="bonus" data-id="${esc(e.id)}" value="${esc(r.adj.bonus || '')}" placeholder="0" aria-label="Bonus for ${esc(e.name)}"></td>
    <td class="n money"><input type="number" min="0" step="1" inputmode="decimal" data-adj="ded" data-id="${esc(e.id)}" value="${esc(r.adj.ded || '')}" placeholder="0" aria-label="Deduction for ${esc(e.name)}"></td><td class="n"><b>${fmt(r.net)}</b></td></tr>`;
  }).join('');
  return monthBar(`<button data-act="csv">Copy salary sheet</button>`) +
    `<p class="note">Pay per day = monthly salary ÷ ${info.w} working days (weekly offs are paid inside the salary). Paid days = present + half days × ½ + paid leave. Absent and unmarked days are not paid. Each employee sees their own line in their app.</p>
    <div class="scroll"><table><thead><tr><th>Employee</th><th class="n">Monthly salary</th><th class="n">Paid days</th><th class="n">Hours in office</th><th class="n">Per day</th><th class="n">Earned</th><th class="n">Bonus</th><th class="n">Deduction / advance</th><th class="n">Net pay</th></tr></thead>
    <tbody>${rows}</tbody><tfoot><tr><td>Total</td><td class="n">${fmt(tot.g)}</td><td></td><td></td><td></td><td class="n">${fmt(tot.e)}</td><td class="n">${fmt(tot.b)}</td><td class="n">${fmt(tot.d)}</td><td class="n">${fmt(tot.n)}</td></tr></tfoot></table></div><div id="csvbox"></div>`;
}
function vCalendar() {
  const m = month(), info = monthInfo(m), [y, mo] = m.split('-').map(Number), first = new Date(y, mo - 1, 1).getDay(), today = ymd(new Date());
  const who = S.calWho && S.emps[S.calWho] ? S.calWho : '';
  const head = `<div class="calhead"><div class="grp"><button data-act="mon" data-v="-1" aria-label="Previous month">‹</button><b style="font-size:18px">${monthName(m)}</b><button data-act="mon" data-v="1" aria-label="Next month">›</button></div>
    <select id="calWho" aria-label="Show calendar for"><option value="">Whole team</option>${emps().map(e => `<option value="${esc(e.id)}" ${e.id === who ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></div>`;
  const legend = `<div class="legend2"><span><i style="background:var(--P)"></i>Present</span><span><i style="background:var(--H)"></i>Half day</span><span><i style="background:var(--L)"></i>Paid leave</span><span><i style="background:var(--A)"></i>Absent</span></div>`;
  const grid = cells => `${DAYN.map(x => `<div class="h">${x}</div>`).join('')}${'<div class="x"></div>'.repeat(first)}${cells}`;
  if (!who) {
    const all = emps().map(e => calc(e, S.att[e.id], empSessions(e), m)), n = all.length;
    const cells = info.days.map((x, i) => {
      const c = { P: 0, H: 0, L: 0, A: 0 }; all.forEach(r => { const k = r.marks[i].mk; if (k in c) c[k]++; });
      const here = c.P + c.H / 2 + c.L, ds = m + '-' + pad(x.d);
      return `<button class="tday ${x.off ? 'off' : ''} ${ds === today ? 'today' : ''}" data-act="calDay" data-v="${ds}" aria-label="${x.d} ${monthName(m)}: ${c.P} present, ${c.A} absent"><b>${x.d}</b>
        <span class="cnt">${Object.keys(c).filter(k => c[k]).map(k => `<span class="${k}">${c[k]}${k}</span>`).join('')}</span>${n && !x.off ? `<span class="bar2"><i style="width:${Math.round(100 * here / n)}%"></i></span>` : ''}</button>`;
    }).join('');
    const tot = all.reduce((t, r) => { for (const k in t) t[k] += r.c[k]; return t; }, { P: 0, H: 0, L: 0, A: 0 });
    return head + `<ul class="chips"><li>Team of <b>${n}</b></li><li>Present days <b>${tot.P}</b></li><li>Half days <b>${tot.H}</b></li><li>Leave <b>${tot.L}</b></li><li>Absences <b>${tot.A}</b></li></ul>` + legend +
      `<div class="tcal">${grid(cells)}</div><p class="sub" style="font-size:14px">Each day shows how many people were present (P), on half day (H), on leave (L) or absent (A); the bar shows how much of the team was in. Tap a day to open that day's roll.</p>`;
  }
  const e = S.emps[who], r = calc(e, S.att[e.id], empSessions(e), m);
  const cells = r.marks.map(x => `<button class="pday ${x.mk || (x.off ? 'off' : '')} ${x.auto ? 'auto' : ''} ${m + '-' + x.dd === today ? 'today' : ''}" data-act="cyc" data-id="${esc(e.id)}" data-d="${x.dd}" aria-label="${x.d}: ${x.mk ? MK[x.mk] : 'not marked'}${x.h ? ', ' + dur(x.h) : ''}. Tap to change."><b>${x.d}</b><small>${x.mk ? MK[x.mk].split(' ')[0] : (x.off ? 'Off' : '')}${x.h ? '<br>' + dur(x.h) : ''}</small></button>`).join('');
  return head + `<div class="stats"><div><b>${r.c.P}</b><span>Present</span></div><div><b>${r.c.H}</b><span>Half days</span></div><div><b>${r.c.L}</b><span>Paid leave</span></div><div><b>${r.c.A}</b><span>Absent</span></div><div><b>${r.ms ? dur(r.ms) : '—'}</b><span>Time in office</span></div><div><b>${fmt(r.net)}</b><span>Net pay (salary ${fmt(r.sal)})</span></div></div>` + legend +
    `<div class="tcal">${grid(cells)}</div><p class="sub" style="font-size:14px">Tap a day to change it: P → H → L → A → automatic. A dashed border means the mark came from check-ins.</p>`;
}
function vRaise() {
  const e = S.raising && S.emps[S.raising]; if (!e) return '';
  const now = salaryFor(e, curMonth()), list = [...(e.raises || [])].sort((a, b) => a.from < b.from ? 1 : -1);
  return `<form class="card" id="raiseForm" style="border-color:var(--teal);box-shadow:var(--glow)"><h2>Salary increment for ${esc(e.name)}</h2>
    <p class="sub" style="margin-bottom:12px">Current salary <b style="color:var(--ink)">${fmt(now)}</b>. Months before the start month keep the old salary.</p>
    <div class="grid"><label>Increase by<select name="kind"><option value="pct">Percentage (%)</option><option value="amt">Amount (${esc(S.set.cur)})</option><option value="new">New salary (${esc(S.set.cur)})</option></select></label>
    <label>Value<input name="val" type="number" min="0" step="any" required placeholder="e.g. 10"></label>
    <label>Starts from month<input name="from" type="month" required value="${curMonth()}"></label>
    <label>Note (optional)<input name="note" maxlength="120" placeholder="e.g. Annual increment"></label></div>
    <p class="sub" id="raisePrev" style="margin:12px 0" role="status"></p>
    <div class="grp"><button class="pri">Save increment</button><button type="button" data-act="raiseClose">Close</button></div>
    ${list.length ? `<h2 style="margin-top:22px;font-size:18px">History</h2><ul class="raises"><li><span>Starting salary</span><b>${fmt(e.salary)}</b></li>${list.map(x => `<li><span>From ${monthName(x.from)}</span><b>${fmt(x.salary)}</b>${x.prev ? `<span class="up">+${fmt(x.salary - x.prev)} (${(100 * (x.salary - x.prev) / x.prev).toFixed(1)}%)</span>` : ''}${x.from > curMonth() ? '<span class="pill">upcoming</span>' : ''}${x.note ? `<span class="sub">${esc(x.note)}</span>` : ''}<button type="button" data-act="delRaise" data-id="${esc(e.id)}" data-v="${esc(x.from)}">${S.ask === 'r' + x.from ? 'Confirm delete' : 'Delete'}</button></li>`).join('')}</ul>` : ''}</form>`;
}
function raiseCalc(e, fd) {
  const from = String(fd.get('from') || ''), v = +fd.get('val'), kind = fd.get('kind');
  if (!/^\d{4}-\d{2}$/.test(from) || !(v >= 0)) return null;
  const prev = salaryFor({ ...e, raises: (e.raises || []).filter(x => x.from !== from) }, from);
  const salary = Math.round(kind === 'pct' ? prev * (1 + v / 100) : kind === 'amt' ? prev + v : v);
  return { from, prev, salary, note: String(fd.get('note') || '').trim() };
}
function vStaff() {
  const ed = S.editing ? S.emps[S.editing] : null;
  return vRaise() + `<form class="card" id="empForm"><h2>${ed ? 'Edit ' + esc(ed.name) : 'Add an employee'}</h2><div class="grid">
    <label>Full name<input name="name" required value="${esc(ed?.name)}"></label>
    <label>Role<input name="role" value="${esc(ed?.role)}" placeholder="e.g. Cashier"></label>
    <label>${ed && (ed.raises || []).length ? 'Starting salary' : 'Monthly salary'} (${esc(S.set.cur)})<input name="salary" type="number" min="0" step="1" required value="${esc(ed?.salary)}"></label>
    <label>Phone<input name="phone" type="tel" value="${esc(ed?.phone)}"></label>
    <label>Joining date<input name="joined" type="date" value="${esc(ed?.joined)}"></label>
    <label>Works<select name="kind"><option value="office">In the office (checks in)</option><option value="field" ${isField(ed) ? 'selected' : ''}>In the field (no check-in)</option></select></label>
    <label>Site in-charge <span class="sub">(field staff only)</span><select name="inch"><option value="">None: I mark them myself</option>${emps().filter(x => x.uid && (!ed || x.id !== ed.id)).map(x => `<option value="${esc(x.id)}" ${ed && ed.inch === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <div class="grp"><button class="pri">${ed ? 'Save changes' : 'Add employee'}</button>${ed ? '<button type="button" data-act="cancel">Cancel</button>' : ''}</div></div></form>
    ${emps().length ? `<p class="note"><b>Giving an employee the app:</b> send them this website's address and their link code. They create an account in the app, enter the code, and are connected to their record.</p>
    <div class="scroll"><table><thead><tr><th>Name</th><th>Role</th><th class="n">Current salary</th><th>Phone</th><th>App access</th><th></th></tr></thead><tbody>
    ${emps().map(e => `<tr><td><b>${esc(e.name)}</b>${e.joined ? `<br><span class="sub" style="font-size:13px">Joined ${esc(e.joined)}</span>` : ''}</td><td>${esc(e.role || '—')}<br><span class="pill">${isField(e) ? 'Field' : 'Office'}</span>${isField(e) && e.inch && S.emps[e.inch] ? `<br><span class="sub" style="font-size:13px">In-charge: ${esc(S.emps[e.inch].name)}</span>` : ''}${Object.values(S.emps).some(x => isField(x) && x.inch === e.id) ? ' <span class="pill">site in-charge</span>' : ''}</td><td class="n">${fmt(salaryFor(e, curMonth()))}${(e.raises || []).some(x => x.from > curMonth()) ? '<br><span class="pill">raise coming</span>' : ''}</td><td>${esc(e.phone || '—')}</td>
    <td>${e.uid ? `<span class="ok">Linked</span> <span class="sub" style="font-size:13px">${esc(e.linkedEmail || '')}</span> <button data-act="unlink" data-id="${esc(e.id)}">${S.ask === 'u' + e.id ? 'Confirm unlink' : 'Unlink'}</button>` : `Code <span class="code">${esc(e.code || '…')}</span>`}</td>
    <td><button data-act="raise" data-id="${esc(e.id)}">Increment</button> <button data-act="edit" data-id="${esc(e.id)}">Edit</button> <button data-act="del" data-id="${esc(e.id)}">${S.ask === 'd' + e.id ? 'Confirm remove' : 'Remove'}</button></td></tr>`).join('')}</tbody></table></div>` : ''}` + vDevs();
}
function vDevs() {
  const list = [...(S.devs || [])].sort((a, b) => (a.ok === b.ok ? 0 : a.ok ? 1 : -1));
  if (!list.length && !S.set.verify.pc) return '';
  return `<section class="card" style="margin-top:18px"><h2>Office computers</h2>
    <p class="sub" style="margin-bottom:10px">For computer check-in. An employee registers their office computer from the app on that computer; approve it here only if it is really their office computer.</p>
    ${list.length ? `<ul class="plist">${list.map(d => { const de = S.emps[d.empId]; return `<li><span><b>${esc(de ? de.name : 'Unknown')}</b><span class="sub">${esc(d.name || 'Computer')}${d.at && d.at.toDate ? ' · registered ' + d.at.toDate().toLocaleDateString() : ''}</span></span><span class="grp">${d.ok ? '<span class="ok">Approved</span>' : `<button class="pri" data-act="devOk" data-id="${esc(d.id)}">Approve</button>`}<button data-act="devDel" data-id="${esc(d.id)}">${S.ask === 'dv' + d.id ? 'Confirm remove' : 'Remove'}</button></span></li>`; }).join('')}</ul>` : '<p class="note">No computers registered yet.</p>'}</section>`;
}
function vNotices() {
  const linked = emps().filter(e => e.uid);
  return `<form class="card" id="noticeForm"><h2>Send a notice to your staff</h2><div style="display:grid;gap:12px">
    <label>Title<input name="title" required maxlength="120" placeholder="e.g. Office closed on Monday"></label>
    <label>Message<textarea name="body" maxlength="4000"></textarea></label>
    <label class="chk"><input type="checkbox" name="imp">Mark as important</label><div><button class="pri">Send to all employees</button></div></div></form>
    <p class="sub" style="margin-bottom:12px">Employees see notices at the top of their app, with new ones highlighted.</p>
    ${S.notices.length ? S.notices.map(n => {
      const seen = linked.filter(e => ((S.links[e.uid] || {}).seen || {})[n.id]);
      return `<article class="ncard ${n.imp ? 'imp' : ''}"><h3>${n.imp ? '<span class="tag">Important</span> ' : ''}${esc(n.title)}</h3>${n.body ? `<p>${esc(n.body)}</p>` : ''}
      <div class="meta"><span>${n.at ? n.at.toDate().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : ''}</span>${linked.length ? `<span>Seen by ${seen.length} of ${linked.length}${seen.length && seen.length < linked.length ? ': ' + esc(seen.map(e => e.name).join(', ')) : ''}</span>` : ''}
      <button data-act="delN" data-id="${esc(n.id)}">${S.ask === 'n' + n.id ? 'Confirm delete' : 'Delete'}</button></div></article>`;
    }).join('') : '<p class="empty">No notices sent yet.</p>'}`;
}
function vSettings() {
  const o = S.office || S.set.office || {};
  return `<form class="card" id="setForm"><h2>Office location</h2>
    <p class="sub" style="margin-bottom:12px">Employees can only check in when their phone's location is within this distance of the office. Stand inside your office and tap the button to use where you are now.</p>
    <div class="grid"><label>Latitude<input name="lat" type="number" step="any" value="${esc(o.lat ?? '')}" required></label><label>Longitude<input name="lng" type="number" step="any" value="${esc(o.lng ?? '')}" required></label>
    <button type="button" data-act="here">${S.busy === 'here' ? 'Finding you…' : 'Use my current location'}</button></div>
    ${o.lat != null ? `<p style="margin:10px 0 0"><a href="https://www.google.com/maps?q=${+o.lat},${+o.lng}" target="_blank" rel="noopener">Check this spot on Google Maps</a></p>` : ''}
    <div class="grid" style="margin-top:12px"><label>Allowed distance (metres)<input name="radius" type="number" min="30" max="5000" step="10" value="${esc(o.radius ?? 150)}"></label>
    <label>Worst GPS accuracy allowed (metres)<input name="maxAcc" type="number" min="10" max="1000" step="10" value="${esc(o.maxAcc ?? 150)}"></label></div>
    <h2 style="margin-top:24px">Pay and work rules</h2><div class="grid">
    <label>Business name<input name="biz" value="${esc(S.set.biz)}"></label><label>Currency symbol<input name="cur" value="${esc(S.set.cur)}" maxlength="4"></label>
    <label>Hours for a full day<input name="fullH" type="number" min="0.5" max="24" step="0.5" value="${S.set.fullH}"></label><label>Hours for a half day<input name="halfH" type="number" min="0" max="24" step="0.5" value="${S.set.halfH}"></label></div>
    <p class="sub" style="margin:14px 0 6px">Weekly off days (paid, not counted as working days)</p>
    <div class="days">${DAYN.map((n, i) => `<label><input type="checkbox" name="off" value="${i}" ${S.set.off.includes(i) ? 'checked' : ''}>${n}</label>`).join('')}</div>
    <p style="margin-top:16px"><button class="pri">Save settings</button></p></form>` + vChecks() + vNet();
}
// Check in or out on an approved office computer.
async function pcPunch(type) {
  if (S.busy) return; const pc = String(S.pcIn || '').replace(/\D/g, ''), needOk = type === 'in' && S.set.verify.confirm;
  if (type === 'in' && pc.length !== 6) { S.geoMsg = 'Type the 6-digit code from your phone. Tap Get code in the app on your phone at the office.'; S.geoBad = true; return render(); }
  S.busy = type; S.geoMsg = ''; S.geoBad = false; render(); const now = new Date();
  try {
    await addDoc(collection(db, 'punches'), { uid: S.user.uid, empId: S.me.empId, type, at: serverTimestamp(), month: ymd(now).slice(0, 7), day: ymd(now).slice(8), dev: myDev(), via: 'pc', inside: true, dist: 0, ...(type === 'in' ? { pc } : {}), ...(needOk ? { needOk: true } : {}) });
    S.pcIn = ''; S.geoBad = false; S.geoMsg = type === 'in' ? (needOk ? 'Checked in · waiting for your employer to confirm' : 'Checked in on your office computer') : 'Checked out';
  } catch (e) { console.error(e); S.geoBad = true; S.geoMsg = e.code === 'permission-denied' ? 'The server refused the check-in. The code is wrong or older than 5 minutes: tap Get code on your phone again.' : 'Could not save. Check your internet and try again.'; }
  S.busy = null; render();
}
// One-time setup on each device: phone (location + home screen) or office computer (register it).
const SETUP_KEY = 'att-device-setup';
const setupDone = () => { try { return !!localStorage.getItem(SETUP_KEY); } catch (e) { return true; } };
async function registerPc() {
  const idv = randId();
  S.regErr = '';
  try { await setDoc(doc(db, 'devices', idv), { uid: S.user.uid, empId: S.me.empId, name: devName(), at: serverTimestamp(), ok: false }); localStorage.setItem(DEV_KEY, idv); watchDev(); return true; }
  catch (err) {
    console.error(err);
    S.regErr = err && err.code === 'permission-denied' ? 'The server refused to register this computer. Ask your employer to publish the latest security rules in Firebase (Firestore Database → Rules), then try again.' : 'Could not reach the server. Check the internet connection, then try again.';
    toast(S.regErr); render(); return false;
  }
}
async function testLocation() {
  const o = S.set.office;
  if (!navigator.geolocation) return { bad: true, t: 'This browser cannot share its location. Use Chrome on Android or Safari on iPhone.' };
  try {
    const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));
    const { latitude, longitude, accuracy } = pos.coords;
    if (!o) return { t: 'Location works. Your employer has not set the office location yet.' };
    const d = Math.round(haversine(latitude, longitude, o.lat, o.lng));
    return { ok: true, t: `Location works. You are about ${fmtDist(d)} from the office (accuracy ±${Math.round(accuracy)} m).` };
  } catch (e) { return { bad: true, t: e.code === 1 ? 'Location is blocked. Open your phone Settings, find this browser (or the app), allow Location (Precise), then tap Try again.' : 'Could not find your location. Turn on Location (GPS) and tap Try again.' }; }
}
function vSetup() {
  const st = S.setup || { step: 'choose' }, desk = isDesktop(), pcOn = S.set.verify.pc;
  let b = '';
  if (st.step === 'choose') {
    b = `<p>This is a one-time step on each phone or computer you use for attendance.</p><p class="sub" style="margin-bottom:14px">What is this device?</p>
      <div class="choice"><button class="${desk ? '' : 'pri'}" data-act="setup" data-v="phone"><b>My phone</b><span>I check in here when I reach the office${pcOn ? ' and get my daily code' : ''}.</span></button>
      <button class="${desk ? 'pri' : ''}" data-act="setup" data-v="pc"><b>My office computer</b><span>${pcOn ? 'I type the code from my phone here each day.' : 'I use this computer at the office.'}</span></button></div>
      <p style="margin-top:14px"><button class="link" data-act="setup" data-v="skip">Skip for now</button></p>`;
  } else if (st.step === 'phone') {
    const l = st.loc || {};
    b = `<ol class="steps"><li><b>Allow location</b><p class="${l.bad ? 'bad' : l.ok ? 'ok' : 'sub'}">${esc(l.t || l)}</p>${l.bad ? '<button data-act="setup" data-v="retry">Try again</button>' : ''}</li>
      <li><b>Add the app to your home screen</b>${installEvt ? '<p class="sub">Tap the button to install it.</p><button class="pri" data-act="install">Install app</button>' : /iPhone|iPad/.test(UA) ? '<p class="sub">In Safari, tap the Share button (square with an arrow), then <b>Add to Home Screen</b>.</p>' : '<p class="sub">In Chrome, tap the ⋮ menu at the top right, then <b>Install app</b> or <b>Add to Home screen</b>.</p>'}</li></ol>
      <p style="margin-top:16px"><button class="pri" data-act="setup" data-v="done">Finish</button></p>`;
  } else {
    const d = S.me.dev;
    b = `<ol class="steps"><li><b>Register this computer</b><p class="${S.regErr ? 'bad' : d && d.ok ? 'ok' : 'sub'}">${S.regErr ? esc(S.regErr) + '</p><button data-act="setup" data-v="pc">Try again</button><p>' : !myDev() ? 'Registering…' : d === undefined ? 'Checking…' : d && d.ok ? 'Approved. You can check in on this computer.' : d ? 'Registered as "' + esc(d.name) + '". Your employer needs to approve it once.' : 'Not registered.'}</p></li>
      <li><b>Keep the app handy</b><p class="sub">${installEvt ? 'Install it so it opens from your desktop: <button data-act="install">Install app</button>' : 'Bookmark this page, or in Chrome/Edge use the install icon in the address bar.'}</p></li>
      ${pcOn ? '<li><b>Every day</b><p class="sub">At the office, tap <b>Get code</b> on your phone and type the code here within 5 minutes.</p></li>' : ''}</ol>
      <p style="margin-top:16px"><button class="pri" data-act="setup" data-v="done">Finish</button></p>`;
  }
  return `<section class="card setup"><h2>Set up this ${st.step === 'pc' ? 'computer' : st.step === 'phone' ? 'phone' : 'device'}</h2>${b}</section>`;
}
function pcLeftTxt() { const ms = Math.max(0, (S.pc ? S.pc.until : 0) - Date.now()), sec = Math.ceil(ms / 1000); return Math.floor(sec / 60) + ':' + pad(sec % 60); }
setInterval(() => { if (!S.pc) return; if (S.pc.until <= Date.now()) { S.pc = null; render(); return; } const el = $('#pcLeft'); if (el) el.textContent = pcLeftTxt(); }, 1000);
// The owner's editor for one employee's check-in and check-out times on the chosen day.
function vTimes(e, all) {
  const dl = new Date(S.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return `<li class="tedit"><form id="timesForm" data-id="${esc(e.id)}"><p style="margin:0 0 10px"><b>Times for ${esc(e.name)} · ${dl}</b></p>
    ${all.map((x, k) => `<div class="trow"><label>Came in<input type="time" name="i${k}" value="${hhmm(x.i)}" required></label><label>Left<input type="time" name="o${k}" value="${x.o ? hhmm(x.o) : ''}"></label><button type="button" data-act="delSes" data-id="${esc(e.id)}" data-v="${k}">${S.ask === 'ses' + k ? 'Confirm delete' : 'Delete'}</button></div>`).join('')}
    <div class="trow"><label>${all.length ? 'Add another: came in' : 'Came in'}<input type="time" name="ni"></label><label>Left<input type="time" name="no"></label><span></span></div>
    <p class="sub" style="margin:4px 0 10px">Leave "Left" empty if they have not left yet. Times you change are marked as edited for you and the employee.</p>
    <div class="grp"><button class="pri">Save times</button><button type="button" data-act="editT" data-id="${esc(e.id)}">Cancel</button></div></form></li>`;
}
const tsAt = hm => Timestamp.fromDate(new Date(S.date + 'T' + hm));
function punchBase(e, type, hm) { return { uid: e.uid || '', empId: e.id, type, at: tsAt(hm), month: S.date.slice(0, 7), day: S.date.slice(8), inside: true, dist: 0, edited: true }; }
async function saveTimes(f) {
  const e = S.emps[f.dataset.id]; if (!e) return;
  const all = sessions(S.punches.filter(p => p.empId === e.id), true)[S.date.slice(8)] || [], fd = new FormData(f), bt = writeBatch(db); let n = 0;
  const toMs = hm => new Date(S.date + 'T' + hm).getTime();
  for (let k = 0; k < all.length; k++) {
    const x = all[k], ni = String(fd.get('i' + k) || ''), no = String(fd.get('o' + k) || '');
    if (!ni) return toast('Each entry needs the time they came in.');
    if (no && toMs(no) < toMs(ni)) return toast('"Left" can\'t be before "Came in".');
    if (hhmm(x.i) !== ni) { bt.set(doc(db, 'punches', x.pin.id), { at: tsAt(ni), edited: true }, { merge: true }); n++; }
    if (x.pout && !no) { bt.delete(doc(db, 'punches', x.pout.id)); n++; }
    else if (x.pout && hhmm(x.o) !== no) { bt.set(doc(db, 'punches', x.pout.id), { at: tsAt(no), edited: true }, { merge: true }); n++; }
    else if (!x.pout && no) { bt.set(doc(collection(db, 'punches')), punchBase(e, 'out', no)); n++; }
  }
  const ni = String(fd.get('ni') || ''), no = String(fd.get('no') || '');
  if (no && !ni) return toast('Add the time they came in too.');
  if (ni) {
    if (no && toMs(no) < toMs(ni)) return toast('"Left" can\'t be before "Came in".');
    bt.set(doc(collection(db, 'punches')), punchBase(e, 'in', ni)); n++;
    if (no) { bt.set(doc(collection(db, 'punches')), punchBase(e, 'out', no)); n++; }
  }
  if (!n) { S.editT = null; return render(); }
  try { await bt.commit(); S.editT = null; toast('Times saved for ' + e.name + '.'); render(); } catch (err) { fail(err); }
}
// Office staff with no mark and no check-in on the chosen day.
function restAbsent() {
  const day = S.date.slice(8);
  return emps().filter(x => !((S.att[x.id] || {}).days || {})[day] && (isField(x) || !(sessions(S.punches.filter(p => p.empId === x.id), true)[day] || []).length));
}
function vChecks() {
  const v = S.set.verify;
  return `<section class="card" style="margin-top:18px"><h2>Check-in verification</h2>
    <p class="sub">Extra proof that employees are really at the office. All are free and can be switched on or off any time.</p>
    <div class="opt"><label class="tog"><input type="checkbox" data-act="vCode" ${v.code ? 'checked' : ''}> <b>Office code</b></label>
    <p class="sub">Employees type the 6-digit code shown on a screen at the office. It changes every 30 seconds, so only someone who can see the screen can use it.</p>
    <p class="grp" style="margin-top:10px"><a href="#code"><button type="button">Open the office code screen</button></a></p>
    <form id="screenForm" class="grid" style="margin-top:12px"><label>Office screen account (optional)<input name="screen" type="email" value="${esc(v.screen)}" placeholder="e.g. a spare Gmail for the office tablet"></label><button>Save</button></form>
    <p class="sub">To keep the code on a spare phone or tablet at the office, sign in there with this account using <b>Continue with Google</b>. That account can only show the code: no salaries, no staff details.</p></div>
    <div class="opt"><label class="tog"><input type="checkbox" data-act="vPc" ${v.pc ? 'checked' : ''}> <b>Computer check-in</b></label>
    <p class="sub">Office staff check in on their own office computer. At the office, they tap <b>Get code</b> on their phone (which checks their location) and type that code on their computer within 5 minutes. Each computer is registered once from the employee's app and you approve it on the Employees page. When this is on, the office code screen is not used.</p></div>
    <div class="opt"><label class="tog"><input type="checkbox" data-act="vConfirm" ${v.confirm ? 'checked' : ''}> <b>I confirm each check-in</b></label>
    <p class="sub">A check-in counts only after you tap Confirm on the Today page. Until then the employee sees "waiting for confirmation".</p></div></section>`;
}
function vCode() {
  const c = S.oc && S.oc.code;
  return `<div class="ocode"><img src="logo.png" alt="" class="oclogo"><p class="sub">${esc(S.set.biz || 'Office')} · Office code</p>
    <div class="ocnum" aria-live="polite">${c ? esc(c.slice(0, 3)) + '<span></span>' + esc(c.slice(3)) : '··· ···'}</div>
    <div class="ocbar"><i id="ocLeft"></i></div>
    <p>Type this code in the app when you check in.<br><span class="sub">It changes every 30 seconds.</span></p>
    ${S.set.verify.code ? '' : '<p class="note warn">The office code is switched off in Settings, so employees are not asked for it yet.</p>'}
    ${S.owner ? '<p><a href="#mark">← Back to the app</a></p>' : '<p class="sub">Keep this screen open at the office.</p>'}</div>`;
}
// The office code screen: shows the current code and makes a new one every 30 seconds.
let codeSubs = [], codeTimer = null, codeSeen = 0, codeWriting = false, wake = null;
function startCode() {
  if (codeTimer) return; codeSeen = 0; S.oc = undefined;
  sub(doc(db, 'officecode', 'current'), s => { const d = s.exists() ? s.data() : null; if (codeSeen && (!S.oc || !d || d.code !== S.oc.code)) codeSeen = Date.now(); S.oc = d; render(); }, codeSubs);
  codeTimer = setInterval(tickCode, 1000); keepAwake();
}
function stopCode() { stop(codeSubs); clearInterval(codeTimer); codeTimer = null; S.oc = undefined; if (wake) { wake.release().catch(() => {}); wake = null; } }
function keepAwake() { if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').then(w => { wake = w; }).catch(() => {}); }
document.addEventListener('visibilitychange', () => { if (codeTimer) keepAwake(); });
async function tickCode() {
  if (S.oc === undefined) return;
  const age = codeSeen ? Date.now() - codeSeen : Infinity;
  if (!codeWriting && age >= 30000) {
    codeWriting = true;
    try { await setDoc(doc(db, 'officecode', 'current'), { code: rand6(), prev: (S.oc && S.oc.code) || '', at: serverTimestamp() }); codeSeen = Date.now(); } catch (e) { console.error(e); }
    codeWriting = false;
  }
  const el = $('#ocLeft'); if (el) el.style.width = Math.max(0, 100 - (Date.now() - codeSeen) / 300) + '%';
}
async function checkScreen(u) {
  try {
    const r = doc(db, 'settings', 'main'), s = await (navigator.onLine ? getDoc(r) : getDocFromCache(r)), v = s.exists() && s.data().verify;
    if (S.user !== u) return;
    if (v && v.screen && v.screen === String(u.email || '').toLowerCase()) {
      S.screen = true; sub(doc(db, 'settings', 'main'), x => { if (x.exists()) S.set = normSet(x.data()); render(); }); return render();
    }
  } catch (e) { /* not the office screen */ }
  if (S.user !== u) return;
  S.screen = false; startEmployee(); render();
}
function vNet() {
  if (!NET_CHECK) return '';
  const n = S.set.net, ips = n.ips;
  return `<section class="card" style="margin-top:18px"><h2>Office internet check</h2>
    <p class="sub" style="margin-bottom:12px">When this is on, check-in also needs the phone to be on your office internet (Wi-Fi), not mobile data. Stand in the office, connect to the office Wi-Fi, and add its address. Add it from a phone and from a computer, as they can show different addresses.</p>
    ${ips.length ? `<ul class="raises">${ips.map(ip => `<li><span>Office internet</span><b style="font-family:ui-monospace,monospace;font-size:14px">${esc(ip)}</b><button type="button" data-act="delIp" data-v="${esc(ip)}">${S.ask === 'ip' + ip ? 'Confirm remove' : 'Remove'}</button></li>`).join('')}</ul>` : '<p class="note">No office internet added yet.</p>'}
    <div class="grp" style="margin-top:12px"><button type="button" data-act="addIp">${S.busy === 'ip' ? 'Checking…' : 'Add the internet I\'m on now'}</button>
    <label class="tog"><input type="checkbox" data-act="netOn" ${n.on ? 'checked' : ''} ${ips.length ? '' : 'disabled'}> Require the office internet for check-in</label></div>
    ${S.netMsg ? `<p class="sub" style="margin-top:10px" role="status">${esc(S.netMsg)}</p>` : ''}</section>`;
}

/* ---------- employee ---------- */
function startEmployee() {
  const uid = S.user.uid;
  sub(doc(db, 'links', uid), s => { S.me.link = s.exists() ? s.data() : null; markSeen(); render(); });
  sub(doc(db, 'members', uid), s => { const id = s.exists() ? s.data().empId : null; if (id !== S.me.empId) { S.me.empId = id; watchMe(); } render(); });
}
function watchMe() {
  stop(meSubs); S.me.emp = null; S.me.att = null; S.me.punches = []; const id = S.me.empId; if (!id) return;
  sub(doc(db, 'settings', 'main'), s => { if (s.exists()) S.set = normSet(s.data()); render(); }, meSubs);
  sub(doc(db, 'employees', id), s => { S.me.emp = s.exists() ? { ...s.data(), id } : null; render(); }, meSubs);
  watchDev();
  S.me.crew = null; stop(crewSubs);
  sub(doc(db, 'crews', id), s => { S.me.crew = s.exists() ? s.data() : null; watchCrew(); render(); }, meSubs, () => {});
  sub(query(collection(db, 'notices'), orderBy('at', 'desc'), limit(50)), s => { S.notices = s.docs.map(d => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id })); markSeen(); render(); }, meSubs);
  watchMeMonth();
}
let crewSubs = [];
function watchCrew() {
  stop(crewSubs); S.me.cmarks = {}; const c = S.me.crew; if (!c || !c.staff) return;
  const m = ymd(new Date()).slice(0, 7);
  S.me.cpend = {};
  for (const id in c.staff) crewSubs.push(onSnapshot(doc(db, 'site', id + '_' + m), { includeMetadataChanges: true }, s => { S.me.cmarks[id] = s.exists() ? (s.data().days || {}) : {}; S.me.cpend[id] = s.metadata.hasPendingWrites; render(); }, () => {}));
}
function vCrew() {
  const c = S.me.crew; if (!c || !c.staff || !Object.keys(c.staff).length) return '';
  const now = new Date(), dd = ymd(now).slice(8), list = Object.entries(c.staff).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const done = list.filter(([id]) => (S.me.cmarks[id] || {})[dd]).length, pend = list.filter(([id]) => S.me.cpend[id]).length;
  const net = !navigator.onLine ? `<p class="note warn"><b>No internet.</b> You can still mark attendance. It is saved on this phone and sent to your employer automatically when the internet comes back. Keep the app installed and don't clear its data until then.</p>`
    : pend ? '<p class="note">Sending saved marks to your employer…</p>' : '';
  return `<section class="card"><h2>Site attendance · ${now.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} <span class="pill">${done} of ${list.length} marked</span></h2>
    <p class="sub">You are the site in-charge for these field staff. Mark today's attendance. Your employer can see and change it. You are marked present when you take attendance.</p>${net}
    <ul class="roll">${list.map(([id, x]) => { const v = (S.me.cmarks[id] || {})[dd] || ''; return `<li><div class="person"><span class="av" aria-hidden="true">${esc(String(x.name || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase())}</span><div class="who"><b>${esc(x.name)}</b>${v ? `<span class="time">${S.me.cpend[id] ? '<span class="pill">saved on phone · not sent yet</span>' : '<span class="ok">✓ sent</span>'}</span>` : ''}</div></div>
      <div class="marks" role="group" aria-label="Attendance for ${esc(x.name)}">${['P', 'H', 'A'].map(k => `<button class="${k}" data-act="cmark" data-id="${esc(id)}" data-v="${k}" aria-pressed="${v === k}">${k}<small>${MK[k].split(' ')[0]}</small></button>`).join('')}</div></li>`; }).join('')}</ul></section>`;
}
async function crewMark(id, v) {
  const c = S.me.crew, x = c && c.staff && c.staff[id]; if (!x) return;
  const td = ymd(new Date()), m = td.slice(0, 7), dd = td.slice(8), cur = (S.me.cmarks[id] || {})[dd];
  const bad = err => { console.error(err); toast(err && err.code === 'permission-denied' ? 'A mark was refused: an in-charge can only mark their own field staff, within 3 days.' : 'Could not save a mark. Try again.'); };
  // Not awaited: with no internet the mark is saved on the phone straight away and sent later.
  setDoc(doc(db, 'site', id + '_' + m), { empId: id, uid: x.uid || '', month: m, inch: S.me.empId, days: { [dd]: cur === v ? deleteField() : v } }, { merge: true }).catch(bad);
  // Taking site attendance marks the in-charge present for the day.
  if (cur !== v && !((S.me.site || {}).days || {})[dd] && !((S.me.attRaw || {}).days || {})[dd] && m === S.me.month)
    setDoc(doc(db, 'site', S.me.empId + '_' + m), { empId: S.me.empId, uid: S.user.uid, month: m, inch: S.me.empId, days: { [dd]: 'P' } }, { merge: true }).catch(e => console.warn('self mark', e));
}
let devSubs = [];
function watchDev() {
  stop(devSubs); S.me.dev = undefined; const d = myDev(); if (!d) { S.me.dev = null; return; }
  sub(doc(db, 'devices', d), s => { S.me.dev = s.exists() ? s.data() : null; render(); }, devSubs);
}
let meMonthSubs = [];
function watchMeMonth() {
  stop(meMonthSubs); const m = S.me.month, uid = S.user.uid; S.me.att = null; S.me.punches = [];
  S.me.attRaw = null; S.me.site = null;
  sub(doc(db, 'att', S.me.empId + '_' + m), s => { S.me.attRaw = s.exists() ? s.data() : null; S.me.att = mergeAtt(S.me.attRaw, S.me.site); render(); }, meMonthSubs);
  sub(doc(db, 'site', S.me.empId + '_' + m), s => { S.me.site = s.exists() ? s.data() : null; S.me.att = mergeAtt(S.me.attRaw, S.me.site); render(); }, meMonthSubs, () => {});
  sub(query(collection(db, 'punches'), where('uid', '==', uid), where('month', '==', m)), s => { S.me.punches = realPunches(s, m); render(); }, meMonthSubs);
}
let seenBusy = false;
async function markSeen() {
  if (S.me.link === undefined || !S.me.empId || seenBusy) return;
  const seen = { ...((S.me.link && S.me.link.seen) || {}) };
  if (S.me.newIds === null && S.notices.length) S.me.newIds = new Set(S.notices.filter(n => !seen[n.id]).map(n => n.id));
  const un = S.notices.filter(n => !seen[n.id]); if (!un.length) return;
  un.forEach(n => { seen[n.id] = true; if (S.me.newIds) S.me.newIds.add(n.id); });
  seenBusy = true; try { await setDoc(doc(db, 'links', S.user.uid), { seen }, { merge: true }); } catch (e) { console.error(e); } seenBusy = false;
}
async function punch(type, getCode) {
  const o = S.set.office; if (S.busy) return;
  const oc = String(S.ocIn || '').replace(/\D/g, ''), needCode = type === 'in' && !getCode && S.set.verify.code && !S.set.verify.pc, needOk = type === 'in' && S.set.verify.confirm;
  if (needCode && oc.length !== 6) { S.geoMsg = 'Type the 6-digit code shown on the office screen.'; S.geoBad = true; return render(); }
  if (!o) { S.geoMsg = 'Your employer has not set the office location yet.'; S.geoBad = true; return render(); }
  if (!navigator.geolocation) { S.geoMsg = 'This phone or browser cannot share its location.'; S.geoBad = true; return render(); }
  S.busy = type; S.geoMsg = 'Getting your location…'; S.geoBad = false; render();
  let pos;
  try { pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 })); }
  catch (e) { S.busy = null; S.geoBad = true; S.geoMsg = e.code === 1 ? 'Location is blocked for this app. Allow location in your phone settings, then try again.' : 'Could not find your location. Turn on location (GPS) and try again.'; return render(); }
  const { latitude: lat, longitude: lng, accuracy } = pos.coords, acc = Math.round(accuracy);
  const dist = Math.round(haversine(lat, lng, o.lat, o.lng)), inside = dist <= o.radius && acc <= o.maxAcc;
  if (type === 'in' && !inside) {
    S.busy = null; S.geoBad = true;
    S.geoMsg = acc > o.maxAcc ? `Your location isn't precise enough (±${acc} m). Turn on precise location, step near a window, and try again.` : `You're about ${fmtDist(dist)} from the office. Check-in only works within ${o.radius} m.`;
    return render();
  }
  if (type === 'in' && NET_CHECK && S.set.net.on) {
    S.geoMsg = 'Checking the office internet…'; render();
    let r = null; try { r = await checkNet(); } catch (e) { console.error(e); }
    if (!r || !r.ok) {
      S.busy = null; S.geoBad = true;
      S.geoMsg = !r ? 'Could not check the office internet. Check your connection and try again.' : `You're not on the office internet. Turn off mobile data, connect to the office Wi-Fi, and try again. (Your internet address: ${r.ip || 'unknown'})`;
      return render();
    }
  }
  if (getCode) {
    const code = rand6();
    try { await setDoc(doc(db, 'pcode', S.user.uid), { code, at: serverTimestamp(), lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, acc }); S.pc = { code, until: Date.now() + 300000 }; S.geoBad = false; S.geoMsg = ''; }
    catch (e) { console.error(e); S.geoBad = true; S.geoMsg = e.code === 'permission-denied' ? 'The server refused the code. Make sure you are at the office.' : 'Could not save. Check your internet and try again.'; }
    S.busy = null; return render();
  }
  const now = new Date();
  try {
    await addDoc(collection(db, 'punches'), { uid: S.user.uid, empId: S.me.empId, type, at: serverTimestamp(), month: ymd(now).slice(0, 7), day: ymd(now).slice(8), lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, acc, dist, inside, ...(needCode ? { oc } : {}), ...(needOk ? { needOk: true } : {}) });
    S.ocIn = ''; S.geoBad = false; S.geoMsg = type === 'in' ? (needOk ? 'Checked in · waiting for your employer to confirm' : `Checked in · ${fmtDist(dist)} from the office`) : (inside ? 'Checked out' : `Checked out ${fmtDist(dist)} away from the office`);
  } catch (e) { console.error(e); S.geoBad = true; S.geoMsg = e.code === 'permission-denied' ? (needCode ? 'The server refused the check-in. Check the office code (it changes every 30 seconds) and that you are at the office.' : S.set.net.on ? 'The server refused the check-in. Make sure you are at the office and on the office Wi-Fi.' : 'The server refused the check-in. Make sure you are at the office.') : 'Could not save. Check your internet and try again.'; }
  S.busy = null; render();
}
function vMe() {
  if (S.me.empId === undefined) return '<p class="sub">Loading…</p>';
  if (!S.me.empId) {
    const l = S.me.link;
    return `<form class="card" id="linkForm" style="max-width:560px"><h2>Connect to your employee record</h2>
      <p class="sub" style="margin-bottom:12px">${l && l.code ? `You entered code <span class="code">${esc(l.code)}</span>. You'll be connected as soon as your employer opens their app. If the code was wrong, enter it again.` : 'Enter the 6-character link code your employer gave you.'}</p>
      <div class="grid"><label>Link code<input name="code" maxlength="6" autocomplete="off" style="text-transform:uppercase" required></label><button class="pri">Connect</button></div></form>`;
  }
  if (S.me.emp && !isField(S.me.emp) && (S.setup || !setupDone())) return vSetup();
  const now = new Date(), td = ymd(now), dd = td.slice(8), curM = td.slice(0, 7), m = S.me.month, e = S.me.emp;
  const sbd = sessions(S.me.punches), sbdAll = sessions(S.me.punches, true), ses = m === curM ? (sbdAll[dd] || []) : [], open = isOpen(ses), last = ses[ses.length - 1];
  const pcMode = S.set.verify.pc && !isField(e), onPc = pcMode && !!myDev() && !!S.me.dev && S.me.dev.ok === true, pcValid = S.pc && S.pc.until > Date.now();
  const rejected = m === curM && S.me.punches.some(p => p.type === 'in' && p.day === dd && p.ok === false);
  let h = '';
  if (m === curM && isField(e)) {
    h += `<section class="clock"><div><p class="sub">${now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p><p class="big">Marked by your ${e.inch ? 'site in-charge' : 'employer'}</p><p style="margin:0">You work outside the office, so you don't need to check in. Your ${e.inch ? 'site in-charge marks your attendance, and your employer can change it' : 'employer marks your attendance'}.</p></div></section>`;
  } else if (m === curM) {
    h += `<section class="clock"><div><p class="sub">${now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <p class="big">${open ? (last.wait ? 'Checked in · waiting for confirmation' : 'In office since ' + hm(last.i)) : ses.length ? 'Checked out' : 'Not checked in yet'}</p>
      <p style="margin:0">Time today: <b>${dur(sumMs(ses.filter(s => !s.wait), true))}</b></p>
      ${ses.length ? `<ul class="ses">${ses.map(s => `<li>${hm(s.i)} – ${s.o ? hm(s.o) : 'now'}${s.wait ? ' · waiting' : ''}${s.pin.edited || (s.pout && s.pout.edited) ? ' · changed by employer' : ''}</li>`).join('')}</ul>` : ''}
      ${rejected ? '<p class="msg">⚠ Your employer did not accept a check-in today.</p>' : ''}
      ${!open && pcMode && !onPc ? `<p class="msg">At the office, tap <b>Get code</b>, then type the code on your office computer within 5 minutes.</p>${pcValid ? `<div class="pccode">${esc(S.pc.code.slice(0, 3))}<span></span>${esc(S.pc.code.slice(3))}</div><p class="sub">Type this on your office computer · valid for <b id="pcLeft">${pcLeftTxt()}</b></p>` : ''}` : ''}
      ${!open && onPc ? `<label class="ocl">Code from your phone<input id="pcIn" inputmode="numeric" maxlength="7" autocomplete="off" placeholder="Tap Get code on your phone" value="${esc(S.pcIn || '')}"></label>` : ''}
      ${!open && !pcMode && S.set.verify.code ? `<label class="ocl">Office code<input id="ocIn" inputmode="numeric" maxlength="7" autocomplete="off" placeholder="6 digits on the office screen" value="${esc(S.ocIn || '')}"></label>` : ''}
      ${S.geoMsg ? `<p class="msg" role="status">${S.geoBad ? '⚠ ' : ''}${esc(S.geoMsg)}</p>` : ''}</div>
      <button data-act="${open ? (onPc ? 'pcout' : 'out') : (onPc ? 'pcin' : pcMode ? 'getpc' : 'in')}" ${S.busy ? 'disabled' : ''}>${S.busy ? (onPc ? 'Saving…' : 'Locating…') : open ? 'Check out' : pcMode && !onPc ? (pcValid ? 'New code' : 'Get code') : 'Check in'}</button></section>`;
    if (pcMode && !onPc && isDesktop()) h += S.me.dev && !S.me.dev.ok && myDev() ? '<p class="note">This computer is registered as your office computer and is waiting for your employer to approve it.</p>' : `<p class="note">Is this your office computer? <button data-act="regpc">Register this computer</button> Your employer approves it once, then you check in here with the code from your phone.</p>`;
    const stale = Object.keys(sbd).filter(k => k < dd && isOpen(sbd[k]));
    if (stale.length) h += `<p class="note warn">You didn't check out on ${stale.map(Number).join(', ')} ${monthName(m).split(' ')[0]}. Ask your employer to correct ${stale.length > 1 ? 'those days' : 'that day'}.</p>`;
  }
  if (m === curM) h += vCrew();
  if (S.notices.length) {
    const nw = S.me.newIds || new Set(), list = S.notices.slice(0, S.showAllN ? 50 : 3);
    h += `<section style="margin-bottom:20px"><div class="bar" style="margin-bottom:10px"><h2>Notices${nw.size ? `<span class="badge">${nw.size} new</span>` : ''}</h2>${S.notices.length > 3 ? `<button data-act="allN">${S.showAllN ? 'Show fewer' : 'Show all ' + S.notices.length}</button>` : ''}</div>
      ${list.map(n => `<article class="ncard ${n.imp ? 'imp' : ''} ${nw.has(n.id) ? 'new' : ''}"><h3>${n.imp ? '<span class="tag">Important</span> ' : ''}${esc(n.title)}</h3>${n.body ? `<p>${esc(n.body)}</p>` : ''}<div class="meta">${n.at ? n.at.toDate().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : ''}${nw.has(n.id) ? ' · new' : ''}</div></article>`).join('')}</section>`;
  }
  if (!e) return h + '<p class="sub">Loading your record…</p>';
  const r = calc(e, S.me.att, sbd, m), [y, mo] = m.split('-').map(Number), first = new Date(y, mo - 1, 1).getDay(), cur = S.set.cur;
  h += `<div class="bar"><h2>${esc(e.name)}${e.role ? ` <span class="sub" style="font:500 16px Inter,sans-serif">· ${esc(e.role)}</span>` : ''}</h2>
    <div class="grp"><button data-act="meMon" data-v="-1" aria-label="Previous month">‹</button><b>${monthName(m)}</b><button data-act="meMon" data-v="1" aria-label="Next month" ${m >= curM ? 'disabled' : ''}>›</button></div></div>
    <div class="stats"><div><b>${r.c.P}</b><span>Present</span></div><div><b>${r.c.H}</b><span>Half days</span></div><div><b>${r.c.L}</b><span>Paid leave</span></div><div><b>${r.c.A}</b><span>Absent</span></div><div><b>${dur(r.ms)}</b><span>Time in office</span></div><div><b>${fmt(r.net, cur)}</b><span>${m === curM ? 'Salary so far' : 'Salary'}</span></div></div>
    <div class="cal">${DAYN.map(x => `<div class="h">${x[0]}</div>`).join('')}${'<div class="d x"></div>'.repeat(first)}
    ${r.marks.map(x => `<div class="d ${x.mk}" title="${x.mk ? MK[x.mk] : 'Not marked'}"><b>${x.d}</b><small>${x.mk ? MK[x.mk].split(' ')[0] : ''}${x.h ? ' ' + dur(x.h) : ''}</small></div>`).join('')}</div>
    <div class="card"><h2>Salary for ${monthName(m).split(' ')[0]}</h2><table class="payt"><tbody>
    <tr><td>Monthly salary${(e.raises || []).some(x => x.from === m) ? ' <span class="up">↑ increment this month</span>' : ''}</td><td class="n">${fmt(r.sal, cur)}</td></tr><tr><td>Pay per working day (${r.w} working days)</td><td class="n">${fmt(r.rate, cur)}</td></tr>
    <tr><td>Paid days (present + half days × ½ + paid leave)</td><td class="n">${r.paid}</td></tr><tr><td>Earned</td><td class="n">${fmt(r.earned, cur)}</td></tr>
    ${r.adj.bonus ? `<tr><td>Bonus</td><td class="n">+ ${fmt(r.adj.bonus, cur)}</td></tr>` : ''}${r.adj.ded ? `<tr><td>Deduction / advance</td><td class="n">− ${fmt(r.adj.ded, cur)}</td></tr>` : ''}
    </tbody><tfoot><tr><td>Net pay</td><td class="n">${fmt(r.net, cur)}</td></tr></tfoot></table>
    <p class="sub" style="margin-top:12px;font-size:14px">Days are marked from your check-ins (${S.set.fullH}h or more = present, ${S.set.halfH}h or more = half day). Your employer can correct any day. Absent and unmarked days are not paid.</p></div>
    ${(e.raises || []).length ? `<div class="card"><h2>Salary history</h2><ul class="raises"><li><span>Starting salary</span><b>${fmt(e.salary, cur)}</b></li>
    ${[...e.raises].sort((a, b) => a.from < b.from ? 1 : -1).map(x => `<li><span>From ${monthName(x.from)}</span><b>${fmt(x.salary, cur)}</b>${x.prev ? `<span class="up">+${fmt(x.salary - x.prev, cur)} (${(100 * (x.salary - x.prev) / x.prev).toFixed(1)}%)</span>` : ''}${x.from > curM ? '<span class="pill">upcoming</span>' : ''}${x.note ? `<span class="sub">${esc(x.note)}</span>` : ''}</li>`).join('')}</ul></div>` : ''}`;
  return h + (isField(e) ? '' : '<p class="sub" style="margin-top:20px"><button class="link" data-act="setup" data-v="again">Set up this device again</button></p>');
}

/* ---------- auth ---------- */
function vAuth() {
  const md = S.authMode;
  return `<div class="auth"><div class="authbrand"><img src="logo.png" alt=""><div><b>Attendance &amp; Payroll</b><span>Sign in to check in, see attendance and salary</span></div></div><div class="card"><div class="tabs2"><button data-act="amode" data-v="in" aria-pressed="${md === 'in'}">Sign in</button><button data-act="amode" data-v="up" aria-pressed="${md === 'up'}">Create account</button></div>
    ${md !== 'reset' ? `<button type="button" class="gbtn" data-act="google"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>Continue with Google</button><div class="or"><span>or use email</span></div>` : ''}
    <form id="authForm">${md === 'up' ? '<label>Your full name<input name="name" required autocomplete="name"></label>' : ''}
    <label>Email<input name="email" type="email" required autocomplete="email"></label>
    ${md !== 'reset' ? `<label>Password${md === 'up' ? ' (at least 6 characters)' : ''}<input name="pw" type="password" required minlength="6" autocomplete="${md === 'up' ? 'new-password' : 'current-password'}"></label>` : ''}
    <button class="pri">${md === 'in' ? 'Sign in' : md === 'up' ? 'Create account' : 'Send reset link'}</button>
    ${md === 'in' ? '<p class="sub"><button type="button" class="link" data-act="amode" data-v="reset">Forgot password?</button></p>' : ''}
    ${md === 'reset' ? '<p class="sub"><button type="button" class="link" data-act="amode" data-v="in">Back to sign in</button></p>' : ''}
    <p class="sub" id="authErr" role="alert"></p></form></div></div>`;
}
function vVerify() {
  return `<div class="auth"><h2>Verify your email</h2><p>We sent a link to <b>${esc(S.user.email)}</b>. Open it, then come back and tap the button. This proves you are the owner.</p>
    <div class="grp"><button class="pri" data-act="verified">I've verified</button><button data-act="resend">Send the email again</button></div></div>`;
}
const authMsg = c => ({ 'auth/invalid-credential': 'Wrong email or password.', 'auth/wrong-password': 'Wrong email or password.', 'auth/user-not-found': 'No account with that email.', 'auth/email-already-in-use': 'That email already has an account. Sign in instead.', 'auth/weak-password': 'Use a password of at least 6 characters.', 'auth/invalid-email': 'That email address looks wrong.', 'auth/too-many-requests': 'Too many tries. Wait a minute and try again.', 'auth/network-request-failed': 'No internet connection.', 'auth/popup-closed-by-user': 'Google sign-in was closed before it finished.', 'auth/cancelled-popup-request': 'Google sign-in was closed before it finished.', 'auth/account-exists-with-different-credential': 'This email already has a password account. Sign in with your password.', 'auth/operation-not-allowed': 'Google sign-in is not switched on yet. Ask your employer.', 'auth/unauthorized-domain': 'This website is not allowed for Google sign-in yet. Ask your employer.' }[c] || 'Something went wrong. Try again.');

/* ---------- render ---------- */
function render() {
  const u = S.user, owner = S.owner && u;
  $('#who').textContent = u ? u.email : ''; $('#signout').hidden = !u;
  $('#nav').hidden = !owner; document.body.classList.toggle('owner', !!owner);
  if (u && ((owner && S.view === 'code') || S.screen === true)) startCode(); else if (codeTimer) stopCode();
  $('#brandName').textContent = S.set.biz || 'Attendance';
  document.querySelectorAll('#nav a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + S.view));
  const T = { mark: ['Today', new Date(S.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })], calendar: ['Calendar', monthName(month())], register: ['Monthly register', monthName(month())], salary: ['Salary', monthName(month()) + ' payroll'], staff: ['Employees', emps().length + ' on the team'], notices: ['Notices', 'Announcements to your staff'], settings: ['Settings', 'Office location and pay rules'], code: ['Office code', 'Show this screen at the office'] };
  const tt = owner ? (T[S.view] || T.mark) : !u ? ['Attendance & Payroll', 'Sign in to continue'] : S.owner ? ['Verify your email', 'Owner account'] : S.screen ? ['Office code', S.set.biz || 'Check-in code'] : ['My attendance', S.set.biz || 'Your check-ins and salary'];
  $('#title').textContent = tt[0]; $('#status').textContent = tt[1]; document.title = (owner ? tt[0] + ' · ' : '') + (S.set.biz || 'Attendance & Payroll');
  const f = document.activeElement && document.activeElement.id;
  let html;
  if (S.user === undefined) html = '<p class="sub">Loading…</p>';
  else if (!u) html = vAuth();
  else if (!S.owner) html = S.screen === undefined ? '<p class="sub">Loading…</p>' : S.screen ? vCode() : vMe();
  else if (!S.loaded) html = '<p class="sub">Loading…</p>';
  else if (!emps().length && !['staff', 'settings', 'notices'].includes(S.view)) html = `<div class="empty"><h2>No employees yet</h2><p>Set your office location, then add your staff and their monthly salary.</p><p class="grp" style="justify-content:center"><a href="#settings"><button class="pri">Office location</button></a><a href="#staff"><button>Add employees</button></a></p></div>`;
  else html = ({ calendar: vCalendar, register: vRegister, salary: vSalary, staff: vStaff, notices: vNotices, settings: vSettings, code: vCode })[S.view]?.() || vMark();
  const fe = document.activeElement, caret = fe && fe.form && fe.name && typeof fe.selectionStart === 'number' ? [fe.form.id, fe.name, fe.selectionStart, fe.selectionEnd] : null;
  $('#main').innerHTML = html;
  // Put back anything typed into a form that was not sent yet, so live updates never wipe it.
  for (const fid in typing) { const fm = document.getElementById(fid); if (!fm || fm.tagName !== 'FORM') continue; for (const n in typing[fid]) { const el = fm.elements[n]; if (!el || !el.tagName) continue; if (el.type === 'checkbox') el.checked = typing[fid][n]; else el.value = typing[fid][n]; } }
  if (f && !['date', 'month'].includes(f) && document.getElementById(f)) document.getElementById(f).focus();
  if (caret) { const fm = document.getElementById(caret[0]), el = fm && fm.elements[caret[1]]; if (el && el.focus) { el.focus(); try { el.setSelectionRange(caret[2], caret[3]); } catch (e) { } } }
}

/* ---------- events ---------- */
let typing = {};
const keepTyped = ev => { const t = ev.target, fm = t.form; if (!fm || !fm.id || !t.name || t.type === 'hidden') return; (typing[fm.id] = typing[fm.id] || {})[t.name] = t.type === 'checkbox' ? t.checked : t.value; };
document.addEventListener('input', keepTyped); document.addEventListener('change', keepTyped);
document.addEventListener('submit', ev => { delete typing[ev.target.id]; }, true);
document.addEventListener('click', ev => { if (ev.target.closest('[data-act]')) typing = {}; }, true);
addEventListener('hashchange', () => { typing = {}; });
function setDate(ds) { const old = month(); S.date = ds; if (month() !== old && S.owner) watchMonth(); render(); }
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act, id = b.dataset.id, e = S.emps[id];
  if (a === 'cmark') { crewMark(b.dataset.id, b.dataset.v); return; }
  if (a === 'amode') { S.authMode = b.dataset.v; render(); }
  else if (a === 'install') $('#install').click();
  else if (a === 'vCode' || a === 'vConfirm') {
    const k = a === 'vCode' ? 'code' : 'confirm', on = b.checked;
    try { await setDoc(doc(db, 'settings', 'main'), { verify: { [k]: on } }, { merge: true }); toast(k === 'code' ? (on ? 'Office code on. Keep the office code screen open at the office.' : 'Office code switched off.') : (on ? 'Check-ins now need your confirmation.' : 'Check-ins now count without confirmation.')); } catch (err) { fail(err); }
  }
  else if (a === 'vPc') {
    try { await setDoc(doc(db, 'settings', 'main'), { verify: { pc: b.checked } }, { merge: true }); toast(b.checked ? 'Computer check-in on. Approve each office computer on the Employees page.' : 'Computer check-in switched off.'); } catch (err) { fail(err); }
  }
  else if (a === 'getpc') punch('in', true);
  else if (a === 'pcin' || a === 'pcout') pcPunch(a === 'pcin' ? 'in' : 'out');
  else if (a === 'regpc') { if (await registerPc()) toast('Registered. Ask your employer to approve this computer.'); }
  else if (a === 'setup') {
    const v = b.dataset.v;
    if (v === 'phone') { S.setup = { step: 'phone', loc: 'Checking your location…' }; render(); S.setup.loc = await testLocation(); render(); }
    else if (v === 'pc') { S.setup = { step: 'pc' }; render(); if (!myDev() || S.me.dev === null) await registerPc(); render(); }
    else if (v === 'retry') { S.setup.loc = 'Checking your location…'; render(); S.setup.loc = await testLocation(); render(); }
    else if (v === 'again') { try { localStorage.removeItem(SETUP_KEY); } catch (e) { } S.setup = null; render(); }
    else { try { localStorage.setItem(SETUP_KEY, v === 'done' ? (S.setup && S.setup.step) || 'done' : 'skipped'); } catch (e) { } S.setup = null; render(); }
  }
  else if (a === 'devOk') { try { await setDoc(doc(db, 'devices', id), { ok: true }, { merge: true }); toast('Computer approved.'); } catch (err) { fail(err); } }
  else if (a === 'devDel') {
    if (S.ask !== 'dv' + id) { S.ask = 'dv' + id; return render(); } S.ask = null;
    try { await deleteDoc(doc(db, 'devices', id)); toast('Computer removed.'); } catch (err) { fail(err); }
  }
  else if (a === 'allA') {
    const rest = restAbsent(); if (!rest.length) return toast('Everyone is already marked or checked in.');
    if (S.ask !== 'allA') { S.ask = 'allA'; return render(); } S.ask = null;
    const m = month(), day = S.date.slice(8), bt = writeBatch(db);
    for (const x of rest) bt.set(doc(db, 'att', x.id + '_' + m), { empId: x.id, uid: x.uid || '', month: m, days: { [day]: 'A' } }, { merge: true });
    bt.commit().then(() => toast('Marked ' + rest.length + ' absent.')).catch(fail);
  }
  else if (a === 'editT') { S.editT = S.editT === id ? null : id; S.ask = null; render(); }
  else if (a === 'delSes' && e) {
    const k = +b.dataset.v; if (S.ask !== 'ses' + k) { S.ask = 'ses' + k; return render(); } S.ask = null;
    const x = (sessions(S.punches.filter(p => p.empId === e.id), true)[S.date.slice(8)] || [])[k]; if (!x) return;
    const bt = writeBatch(db); bt.delete(doc(db, 'punches', x.pin.id)); if (x.pout) bt.delete(doc(db, 'punches', x.pout.id));
    try { await bt.commit(); toast('Entry deleted.'); } catch (err) { fail(err); }
  }
  else if (a === 'okP') {
    const ok = b.dataset.v === '1';
    try { await setDoc(doc(db, 'punches', b.dataset.id), { ok }, { merge: true }); toast(ok ? 'Check-in confirmed.' : 'Check-in rejected.'); } catch (err) { fail(err); }
  }
  else if (a === 'addIp') {
    S.busy = 'ip'; S.netMsg = ''; render();
    try { const r = await checkNet(); const ip = r.ip; if (!ip) throw new Error('no ip');
      if (S.set.net.ips.includes(ip)) S.netMsg = `This internet (${ip}) is already on the list.`;
      else { await setDoc(doc(db, 'settings', 'main'), { net: { on: S.set.net.on, ips: [...S.set.net.ips, ip] } }, { merge: true }); S.netMsg = `Added ${ip}.`; } }
    catch (e) { console.error(e); S.netMsg = 'The internet check is not set up on the server yet. Follow "Office internet check" in SETUP.md.'; }
    S.busy = null; render();
  }
  else if (a === 'delIp') {
    const ip = b.dataset.v; if (S.ask !== 'ip' + ip) { S.ask = 'ip' + ip; return render(); } S.ask = null;
    const ips = S.set.net.ips.filter(x => x !== ip);
    try { await setDoc(doc(db, 'settings', 'main'), { net: { on: S.set.net.on && ips.length > 0, ips } }, { merge: true }); } catch (e) { fail(e); }
  }
  else if (a === 'netOn') {
    try { await setDoc(doc(db, 'settings', 'main'), { net: { on: b.checked && S.set.net.ips.length > 0, ips: S.set.net.ips } }, { merge: true }); toast(b.checked ? 'Check-in now needs the office internet.' : 'Office internet check switched off.'); } catch (e) { fail(e); }
  }
  else if (a === 'google') {
    const gp = new GoogleAuthProvider(); gp.setCustomParameters({ prompt: 'select_account' }); const er = $('#authErr'); if (er) er.textContent = '';
    try { await signInWithPopup(auth, gp); }
    catch (err) { if (err.code === 'auth/popup-blocked') { try { await signInWithRedirect(auth, gp); } catch (e2) { if (er) er.textContent = authMsg(e2.code); } } else if (er) er.textContent = authMsg(err.code); }
  }
  else if (a === 'verified') { await S.user.reload(); await S.user.getIdToken(true); if (S.user.emailVerified) { startOwner(); render(); } else toast('Not verified yet. Open the link in the email first.'); }
  else if (a === 'resend') { try { await sendEmailVerification(S.user); toast('Sent. Check your inbox and spam folder.'); } catch (err) { toast(authMsg(err.code)); } }
  else if (a === 'in' || a === 'out') punch(a);
  else if (a === 'meMon') { S.me.month = shiftMonth(S.me.month, +b.dataset.v); watchMeMonth(); render(); }
  else if (a === 'allN') { S.showAllN = !S.showAllN; render(); }
  else if (a === 'day') { const d = new Date(S.date + 'T00:00'); d.setDate(d.getDate() + +b.dataset.v); setDate(ymd(d)); }
  else if (a === 'today') setDate(ymd(new Date()));
  else if (a === 'mon') { const nm = shiftMonth(month(), +b.dataset.v); const [y, mo] = nm.split('-').map(Number); setDate(nm + '-' + pad(Math.min(+S.date.slice(8), new Date(y, mo, 0).getDate()))); }
  else if (a === 'mark' && e) { const day = S.date.slice(8), cur = ((S.attRaw[id] || {}).days || {})[day]; setMark(e, day, cur === b.dataset.v ? '' : b.dataset.v); }
  else if (a === 'cyc' && e) { const cur = ((S.attRaw[id] || {}).days || {})[b.dataset.d] || ''; setMark(e, b.dataset.d, CYCLE[(CYCLE.indexOf(cur) + 1) % CYCLE.length]); }
  else if (a === 'allP') {
    const m = month(), day = S.date.slice(8), bt = writeBatch(db); let n = 0;
    for (const x of emps()) if (!((S.att[x.id] || {}).days || {})[day]) { bt.set(doc(db, 'att', x.id + '_' + m), { empId: x.id, uid: x.uid || '', month: m, days: { [day]: 'P' } }, { merge: true }); n++; }
    if (n) bt.commit().then(() => toast('Marked ' + n + ' present.')).catch(fail);
  }
  else if (a === 'regView') { S.regTable = b.dataset.v === 't'; render(); }
  else if (a === 'calDay') { S.date = b.dataset.v; location.hash = 'mark'; }
  else if (a === 'raise') { S.raising = id; S.editing = null; S.ask = null; render(); scrollTo({ top: 0 }); }
  else if (a === 'raiseClose') { S.raising = null; render(); }
  else if (a === 'delRaise' && e) {
    const k = 'r' + b.dataset.v; if (S.ask !== k) { S.ask = k; return render(); } S.ask = null;
    try { await setDoc(doc(db, 'employees', id), { raises: (e.raises || []).filter(x => x.from !== b.dataset.v) }, { merge: true }); toast('Increment deleted.'); } catch (err) { fail(err); }
  }
  else if (a === 'edit') { S.editing = id; S.ask = null; render(); scrollTo({ top: 0 }); }
  else if (a === 'cancel') { S.editing = null; render(); }
  else if (a === 'del' && e) {
    if (S.ask !== 'd' + id) { S.ask = 'd' + id; return render(); } S.ask = null;
    try { const bt = writeBatch(db); bt.delete(doc(db, 'employees', id)); if (e.uid) { bt.delete(doc(db, 'members', e.uid)); bt.delete(doc(db, 'links', e.uid)); } await bt.commit(); toast('Employee removed.'); } catch (err) { fail(err); }
  }
  else if (a === 'unlink' && e) {
    if (S.ask !== 'u' + id) { S.ask = 'u' + id; return render(); } S.ask = null;
    try { const bt = writeBatch(db); bt.set(doc(db, 'employees', id), { uid: '', linkedEmail: '', linkedName: '', code: newCode() }, { merge: true }); bt.delete(doc(db, 'members', e.uid)); bt.delete(doc(db, 'links', e.uid)); await bt.commit(); toast('Unlinked. They need the new code to connect again.'); } catch (err) { fail(err); }
  }
  else if (a === 'delN') { if (S.ask !== 'n' + id) { S.ask = 'n' + id; return render(); } S.ask = null; deleteDoc(doc(db, 'notices', id)).then(() => toast('Notice deleted.')).catch(fail); }
  else if (a === 'here') {
    if (!navigator.geolocation) return toast('This browser cannot share its location.');
    S.busy = 'here'; render();
    navigator.geolocation.getCurrentPosition(p => {
      S.busy = null; const f = $('#setForm'); S.office = { ...(S.set.office || {}), lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }; f.lat.value = S.office.lat; f.lng.value = S.office.lng;
      toast(`Location found (±${Math.round(p.coords.accuracy)} m). Tap Save settings to keep it.`); $('button[data-act=here]').textContent = 'Use my current location';
    }, err => { S.busy = null; render(); toast(err.code === 1 ? 'Location is blocked. Allow it in your browser settings.' : 'Could not find your location.'); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }
  else if (a === 'csv') {
    const m = month(), rows = [['Employee', 'Role', 'Monthly salary', 'Present', 'Half days', 'Paid leave', 'Absent', 'Paid days', 'Working days', 'Hours in office', 'Per day', 'Earned', 'Bonus', 'Deduction', 'Net pay']];
    emps().forEach(x => { const r = calc(x, S.att[x.id], empSessions(x), m); rows.push([x.name, x.role || '', r.sal, r.c.P, r.c.H, r.c.L, r.c.A, r.paid, r.w, (r.ms / 36e5).toFixed(2), r.rate.toFixed(2), r.earned.toFixed(2), +r.adj.bonus || 0, +r.adj.ded || 0, r.net.toFixed(2)]); });
    const csv = rows.map(r => r.map(x => /[",\n]/.test(String(x)) ? '"' + String(x).replace(/"/g, '""') + '"' : x).join(',')).join('\n');
    const show = () => { $('#csvbox').innerHTML = '<p class="sub">Copy this and paste it into Excel or Google Sheets:</p><textarea readonly id="csvta" style="font:13px ui-monospace,monospace;min-height:140px"></textarea>'; $('#csvta').value = csv; $('#csvta').select(); };
    navigator.clipboard ? navigator.clipboard.writeText(csv).then(() => toast('Salary sheet copied. Paste it into Excel or Sheets.'), show) : show();
  }
});
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.form && t.form.id === 'raiseForm') { t.dispatchEvent(new Event('input', { bubbles: true })); return; }
  if (t.id === 'calWho') { S.calWho = t.value; render(); }
  else if (t.id === 'date' && t.value) setDate(t.value);
  else if (t.id === 'month' && t.value) setDate(t.value + '-01');
  else if (t.dataset.adj) { const e = S.emps[t.dataset.id], m = month(), v = Math.max(0, +t.value || 0); if (e) setDoc(doc(db, 'att', e.id + '_' + m), { empId: e.id, uid: e.uid || '', month: m, adj: { [t.dataset.adj]: v || deleteField() } }, { merge: true }).catch(fail); }
});
document.addEventListener('input', ev => {
  if (ev.target.id === 'ocIn') { S.ocIn = ev.target.value; return; }
  if (ev.target.id === 'pcIn') { S.pcIn = ev.target.value; return; }
  const f = ev.target.form; if (!f || f.id !== 'raiseForm') return; const e = S.emps[S.raising], r = e && raiseCalc(e, new FormData(f)), out = $('#raisePrev'); if (!out) return;
  out.textContent = r && f.val.value !== '' ? `New salary from ${monthName(r.from)}: ${fmt(r.salary)} (was ${fmt(r.prev)}, ${r.salary >= r.prev ? '+' : '−'}${fmt(Math.abs(r.salary - r.prev))}).` : '';
});
document.addEventListener('submit', async ev => {
  ev.preventDefault(); const f = ev.target, fd = new FormData(f);
  if (f.id === 'authForm') {
    const email = String(fd.get('email') || '').trim(), pw = String(fd.get('pw') || ''), err = $('#authErr'); err.textContent = '';
    try {
      if (S.authMode === 'in') await signInWithEmailAndPassword(auth, email, pw);
      else if (S.authMode === 'reset') { await sendPasswordResetEmail(auth, email); err.textContent = 'Reset link sent. Check your email.'; }
      else { const c = await createUserWithEmailAndPassword(auth, email, pw); await updateProfile(c.user, { displayName: String(fd.get('name') || '').trim() }); render(); }
    } catch (e) { err.textContent = authMsg(e.code); }
  } else if (f.id === 'empForm') {
    const name = String(fd.get('name') || '').trim(); if (!name) return;
    const id = S.editing || doc(collection(db, 'employees')).id, old = S.emps[id] || {};
    const data = { name, role: String(fd.get('role') || '').trim(), salary: Math.max(0, +fd.get('salary') || 0), phone: String(fd.get('phone') || '').trim(), joined: String(fd.get('joined') || ''), kind: fd.get('kind') === 'field' ? 'field' : 'office', code: old.code || newCode(), uid: old.uid || '' };
    data.inch = data.kind === 'field' && S.emps[fd.get('inch')] ? String(fd.get('inch')) : '';
    try { await setDoc(doc(db, 'employees', id), data, { merge: true }); toast(S.editing ? 'Saved.' : name + ' added. Their link code is ' + data.code + '.'); S.editing = null; render(); } catch (e) { fail(e); }
  } else if (f.id === 'raiseForm') {
    const e = S.emps[S.raising]; if (!e) return; const r = raiseCalc(e, fd); if (!r) return toast('Enter a value and a start month.');
    const raises = [...(e.raises || []).filter(x => x.from !== r.from), { ...r, at: Date.now() }];
    try { await setDoc(doc(db, 'employees', e.id), { raises }, { merge: true }); toast(`${e.name}: ${fmt(r.salary)} from ${monthName(r.from)}.`); f.reset(); } catch (err) { fail(err); }
  } else if (f.id === 'setForm') {
    const lat = +fd.get('lat'), lng = +fd.get('lng'), radius = Math.max(30, +fd.get('radius') || 150), maxAcc = Math.max(10, +fd.get('maxAcc') || 150);
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return toast('Enter a valid latitude and longitude.');
    const dLat = radius / 111320, dLng = radius / (111320 * Math.max(0.01, Math.cos(lat * Math.PI / 180)));
    const fullH = Math.max(0.5, +fd.get('fullH') || 6), halfH = Math.min(fullH, Math.max(0, +fd.get('halfH') || 0));
    const data = { biz: String(fd.get('biz') || '').trim(), cur: String(fd.get('cur') || '₹').trim() || '₹', off: fd.getAll('off').map(Number), fullH, halfH, office: { lat, lng, radius, maxAcc, dLat, dLng } };
    try { await setDoc(doc(db, 'settings', 'main'), { ...data, net: S.set.net, verify: S.set.verify }); S.office = null; toast('Settings saved.'); } catch (e) { fail(e); }
  } else if (f.id === 'noticeForm') {
    const title = String(fd.get('title') || '').trim(); if (!title) return;
    try { await addDoc(collection(db, 'notices'), { title, body: String(fd.get('body') || '').trim(), imp: !!fd.get('imp'), at: serverTimestamp() }); f.reset(); toast('Notice sent.'); } catch (e) { fail(e); }
  } else if (f.id === 'timesForm') { saveTimes(f);
  } else if (f.id === 'screenForm') {
    const screen = String(fd.get('screen') || '').trim().toLowerCase();
    if (screen && screen === String((S.user && S.user.email) || '').toLowerCase()) return toast('Use a different account from your own.');
    try { await setDoc(doc(db, 'settings', 'main'), { verify: { screen } }, { merge: true }); toast(screen ? 'Saved. Sign in with ' + screen + ' on the office screen.' : 'Office screen account removed.'); } catch (e) { fail(e); }
  } else if (f.id === 'linkForm') {
    const code = String(fd.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (code.length !== 6) return toast('The code has 6 letters and numbers.');
    try { await setDoc(doc(db, 'links', S.user.uid), { code, at: serverTimestamp(), name: S.user.displayName || '', email: S.user.email || '' }, { merge: true }); toast('Code sent. You\'ll be connected when your employer opens their app.'); } catch (e) { if (e.code === 'permission-denied') toast('Please wait a minute before trying another code.'); else fail(e); }
  }
});
$('#signout').addEventListener('click', () => signOut(auth));
function route() { const h = location.hash.slice(1); S.view = ['mark', 'calendar', 'register', 'salary', 'staff', 'notices', 'settings', 'code'].includes(h) ? h : 'mark'; S.editing = null; S.raising = null; S.ask = null; render(); }
addEventListener('hashchange', route);
addEventListener('online', () => render()); addEventListener('offline', () => render());
setInterval(() => { if (!document.activeElement || !document.activeElement.matches('input,textarea,select')) render(); }, 60000);

/* ---------- install button (Android / desktop Chrome) ---------- */
let installEvt = null;
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#install').style.display = 'inline-flex'; });
$('#install').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#install').style.display = 'none'; });

/* ---------- start ---------- */
S.user = undefined; route();
onAuthStateChanged(auth, u => { typing = {};
  stop(subs); stop(monthSubs); stop(meSubs); stop(meMonthSubs); stop(crewSubs);
  S.user = u; S.owner = !!(u && OWNER_UIDS.includes(u.uid));
  S.loaded = false; S.emps = {}; S.att = {}; S.attRaw = {}; S.site = {}; S.crews = undefined; S.punches = []; S.links = {}; S.notices = [];
  S.me = { link: undefined, empId: undefined, emp: null, att: null, punches: [], month: ymd(new Date()).slice(0, 7), newIds: null };
  S.screen = false; S.setup = null; S.ocIn = ''; S.pcIn = ''; S.pc = null; S.devs = []; stop(devSubs);
  if (u && S.owner) startOwner(); else if (u && !S.owner) { S.screen = undefined; checkScreen(u); }
  render();
});
