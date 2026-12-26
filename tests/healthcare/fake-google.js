/* Runs the real backend/healthcare/Code.gs with stand-ins for Google and Razorpay. No real account is touched. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const SECRET = 'fake_test_secret';

function create(opts = {}) {
  const w = {
    now: opts.now || null, sheets: {}, events: {}, busy: [], mails: [], orders: {}, payments: {}, cache: {}, triggers: [],
    locked: false, calls: { insert: 0, capture: 0, order: 0, freebusyWhileLocked: 0 }, breakCalendar: false, breakRazorpay: false, noMeet: false,
    settingsText: fs.readFileSync(path.join(__dirname, '../../site/healthcare/settings.js'), 'utf8'), settingsStatus: 200,
    props: { SHEET_ID: 'sheet', CALENDAR_ID: 'cal@test', RAZORPAY_KEY_ID: 'rzp_test_fake', RAZORPAY_KEY_SECRET: SECRET, OWNER_EMAIL: 'owner@example.com', SETTINGS_URL: 'https://site.test/settings.js' }
  };
  const clock = () => (w.now === null ? Date.now() : w.now);
  class FakeDate extends Date { constructor(...a) { a.length ? super(...a) : super(clock()); } static now() { return clock(); } }

  // A leading apostrophe means "plain text" in Google Sheets and is not part of the value. A leading = is a formula.
  const toCell = v => typeof v === 'string' && v[0] === "'" ? v.slice(1) : typeof v === 'string' && v[0] === '=' ? '#FORMULA_RAN!' : typeof v === 'string' && /^\+\d+$/.test(v) ? Number(v) : v;
  const sheet = rows => ({
    getLastRow: () => rows.length, setFrozenRows() {},
    getRange: (r, c, n = 1, m = 1) => ({
      getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => { const x = rows[r - 1 + i]; return x && x[c - 1 + j] !== undefined ? x[c - 1 + j] : ''; })),
      setValues(v) { v.forEach((line, i) => { const row = (rows[r - 1 + i] = rows[r - 1 + i] || []); line.forEach((x, j) => { row[c - 1 + j] = toCell(x); }); }); return this; },
      setFontWeight() { return this; }
    })
  });
  const iso = ms => new Date(ms).toISOString();
  const res = (code, o) => ({ getResponseCode: () => code, getContentText: () => (typeof o === 'string' ? o : JSON.stringify(o)) });

  const g = {
    console: opts.quiet === false ? console : { log() {}, error() {}, warn() {} }, JSON, Math, Date: FakeDate,
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => w.props[k] || null, setProperty: (k, v) => { w.props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => w.cache[k] || null, put: (k, v) => { w.cache[k] = v; }, remove: k => { delete w.cache[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (w.locked) return false; w.locked = true; return true; }, releaseLock: () => { w.locked = false; } }) },
    MailApp: { sendEmail: m => w.mails.push(m), getRemainingDailyQuota: () => 100 },
    ScriptApp: { getProjectTriggers: () => w.triggers, deleteTrigger: t => { w.triggers = w.triggers.filter(x => x !== t); }, newTrigger: f => ({ timeBased() { return this; }, everyMinutes() { return this; }, create: () => w.triggers.push({ getHandlerFunction: () => f }) }) },
    SpreadsheetApp: { flush() {}, openById: () => ({ setSpreadsheetTimeZone() {}, getSheetByName: n => (w.sheets[n] ? sheet(w.sheets[n]) : null), insertSheet: n => sheet((w.sheets[n] = [])) }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(), sleep() {}, base64Encode: s => Buffer.from(s).toString('base64'),
      computeHmacSha256Signature: (t, k) => [...crypto.createHmac('sha256', k).update(t).digest()].map(b => (b > 127 ? b - 256 : b)),
      formatDate: (d, tz, f) => {
        const x = new Date(d.getTime() + 330 * 60000), p = n => String(n).padStart(2, '0');
        const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x.getUTCDay()], M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][x.getUTCMonth()], h = x.getUTCHours();
        const day = `${x.getUTCFullYear()}-${p(x.getUTCMonth() + 1)}-${p(x.getUTCDate())}`;
        if (f === 'yyyy-MM-dd') return day;
        if (f === 'yyyy-MM-dd HH:mm:ss') return `${day} ${p(h)}:${p(x.getUTCMinutes())}:${p(x.getUTCSeconds())}`;
        return `${D}, ${x.getUTCDate()} ${M} ${x.getUTCFullYear()}, ${h % 12 || 12}:${p(x.getUTCMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
      }
    },
    Calendar: {
      Freebusy: { query: q => {
        if (w.breakCalendar) throw new Error('Calendar is down');
        const a = Date.parse(q.timeMin), b = Date.parse(q.timeMax);
        const list = w.busy.concat(Object.values(w.events).map(e => [Date.parse(e.start.dateTime), Date.parse(e.end.dateTime)]));
        return { calendars: { [q.items[0].id]: { busy: list.filter(x => x[0] < b && x[1] > a).map(x => ({ start: iso(x[0]), end: iso(x[1]) })) } } };
      } },
      Events: {
        get: (c, id) => { if (w.breakCalendar) throw new Error('Calendar is down'); if (!w.events[id]) throw new Error('Not Found'); return w.events[id]; },
        insert: (e, c, o) => {
          if (w.breakCalendar) throw new Error('Calendar is down');
          if (!/^[a-v0-9]{5,1024}$/.test(e.id)) throw new Error('Invalid event id');
          if (w.events[e.id]) throw new Error('409 already exists');
          w.calls.insert++;
          const made = { ...e, status: 'confirmed', invited: o.sendUpdates === 'all' };
          if (e.conferenceData && o.conferenceDataVersion === 1 && !w.noMeet) made.hangoutLink = 'https://meet.google.com/abc-defg-hij';
          return (w.events[e.id] = made);
        }
      }
    },
    UrlFetchApp: { fetch: (url, o = {}) => {
      if (url.startsWith('https://site.test/')) return res(w.settingsStatus, w.settingsText);
      if (w.breakRazorpay) return res(500, {});
      if (o.headers.Authorization !== 'Basic ' + Buffer.from('rzp_test_fake:' + SECRET).toString('base64')) return res(401, {});
      const p = url.replace('https://api.razorpay.com/v1', ''), body = o.payload && JSON.parse(o.payload);
      let m;
      if (p === '/orders' && o.method === 'post') { w.calls.order++; const id = 'order_' + crypto.randomBytes(7).toString('hex'); return res(200, (w.orders[id] = { id, amount: body.amount, currency: body.currency, receipt: body.receipt })); }
      if (p.startsWith('/orders?')) return res(200, { items: [] });
      if ((m = p.match(/^\/orders\/(\w+)\/payments$/))) return res(200, { items: Object.values(w.payments).filter(x => x.order_id === m[1]) });
      if ((m = p.match(/^\/payments\/(\w+)\/capture$/))) { w.calls.capture++; w.payments[m[1]].status = 'captured'; return res(200, w.payments[m[1]]); }
      if ((m = p.match(/^\/payments\/(\w+)$/))) return w.payments[m[1]] ? res(200, w.payments[m[1]]) : res(400, {});
      return res(404, {});
    } }
  };
  vm.createContext(g);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../backend/healthcare/Code.gs'), 'utf8'), g);

  w.g = g;
  w.setupLog = g.setup();
  w.post = o => JSON.parse(g.doPost({ postData: { contents: typeof o === 'string' ? o : JSON.stringify(o) } }).text);
  w.pay = (orderId, x = {}) => {
    const id = 'pay_' + crypto.randomBytes(7).toString('hex');
    w.payments[id] = { id, order_id: orderId, amount: 9900, currency: 'INR', status: 'captured', ...x };
    return { paymentId: id, signature: crypto.createHmac('sha256', SECRET).update(orderId + '|' + id).digest('hex') };
  };
  w.leads = () => { const [h, ...r] = w.sheets.Leads; return r.map(x => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };
  w.bookings = () => { const [h, ...r] = w.sheets['Bookings (system)']; return r.map(x => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };
  return w;
}
module.exports = { create };
