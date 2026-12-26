/* Run with: node --test tests/healthcare/backend.test.js */
'use strict';
const test = require('node:test'), assert = require('node:assert'), { create } = require('./fake-google.js');
const IST = (d, t) => Date.parse(`${d}T${t}:00+05:30`);
const NOW = IST('2026-12-28', '09:00'); // a Monday
const lead = (n = 'A', x = {}) => ({ leadId: 'GS-' + n.repeat(16), name: 'Dr Asha Rao', business: 'Rao Clinic', city: 'Pune', whatsapp: '098765 43210', email: 'asha@example.com', visits: '50 to 150', appointments: 'WhatsApp', records: 'Paper files', challenges: ['Patients not turning up'], needs: ['Leads generation'], consent: true, ...x });
const T = IST('2026-12-28', '12:00');
const start = (o = {}) => create({ now: NOW, ...o });
const hold = (w, l = lead(), x = {}) => w.post({ action: 'holdSlot', lead: l, start: T, callType: 'Video call', ...x });
const confirm = (w, l, h, p) => w.post({ action: 'confirmBooking', leadId: l.leadId, orderId: h.orderId, ...p });
const slots = w => w.post({ action: 'getSlots' }).days.flatMap(d => d.slots);

test('setup creates tabs, one trigger, and passes its own checks', () => {
  const w = start(); w.g.setup();
  assert.equal(w.triggers.length, 1);
  assert.ok(w.setupLog.every(l => l.startsWith('OK')), w.setupLog.join('\n'));
  assert.equal(w.sheets.Leads[0].length, 24);
});
test('step 1 is saved before payment, and saving again updates the same row', () => {
  const w = start();
  assert.ok(w.post({ action: 'saveLead', lead: lead('A', { tracking: { utm_source: 'meta', fbclid: 'x1' } }) }).ok);
  assert.ok(w.post({ action: 'saveLead', lead: lead('A', { city: 'Mumbai' }) }).ok);
  const L = w.leads();
  assert.equal(L.length, 1);
  assert.equal(L[0].City, 'Mumbai'); assert.equal(L[0].Status, 'Step 1 done'); assert.equal(L[0].WhatsApp, '+919876543210'); assert.equal(L[0].utm_source, 'meta'); assert.equal(L[0].fbclid, 'x1');
});
test('phone formats are cleaned', () => {
  const w = start();
  for (const p of ['9876543210', '+91 98765 43210', '919876543210', '09876543210', '+91-98765-43210', '0091 9876543210']) assert.equal(w.g.cleanPhone_(p), '+919876543210', p);
  for (const p of ['12345', '1234567890', '98765432101234', '']) assert.equal(w.g.cleanPhone_(p), '', p);
});
test('bad input, spam and formulas are handled', () => {
  const w = start();
  const r = w.post({ action: 'saveLead', lead: lead('A', { email: 'nope', visits: 'hack', needs: [], consent: false }) });
  assert.equal(r.code, 'invalid'); assert.deepEqual(Object.keys(r.fields).sort(), ['consent', 'email', 'needs', 'visits']);
  assert.ok(w.post({ action: 'saveLead', lead: lead('B', { trap: 'bot' }) }).ok);
  assert.equal(w.leads().length, 0);
  w.post({ action: 'saveLead', lead: lead('C', { name: '=IMPORTXML("x")', business: '-2+3', city: '@home', tracking: { utm_source: '=1+1' } }) });
  w.post({ action: 'saveLead', lead: lead('C', { name: '=IMPORTXML("x")', business: '-2+3', city: '@home' }) });
  const L = w.leads()[0];
  assert.equal(L.Name, '=IMPORTXML("x")'); assert.equal(L['Business name'], '-2+3'); assert.equal(L.utm_source, '=1+1');
  assert.equal(w.post('not json').code, 'bad_request'); assert.equal(w.post({ action: 'constructor' }).code, 'bad_request');
});
test('slots follow call hours, the gap, 2 hours notice, 14 days and Sundays off', () => {
  const w = start(), r = w.post({ action: 'getSlots' }), all = slots(w);
  assert.equal(r.days.length, 14); assert.equal(r.fee, 99);
  assert.equal(all[0], IST('2026-12-28', '11:00'));
  assert.equal(all[1] - all[0], 20 * 60000);
  assert.equal(r.days[0].slots.at(-1), IST('2026-12-28', '18:40'));
  assert.equal(r.days.find(d => d.day === '2027-01-03').slots.length, 0);
  assert.equal(r.days[1].slots[0], IST('2026-12-29', '10:00'));
});
test('busy calendar times are not offered, and 5 minutes are kept free around them', () => {
  const w = start(); w.busy.push([IST('2026-12-28', '12:00'), IST('2026-12-28', '12:20')]);
  const s = slots(w);
  assert.ok(!s.includes(T)); assert.ok(!s.includes(IST('2026-12-28', '12:20'))); assert.ok(s.includes(IST('2026-12-28', '11:40'))); assert.ok(s.includes(IST('2026-12-28', '12:40')));
  assert.equal(hold(w).code, 'slot_taken');
});
test('two people cannot hold the same slot, and an expired hold is released', () => {
  const w = start(), a = hold(w, lead('A'));
  assert.equal(a.state, 'held'); assert.equal(a.amount, 9900);
  assert.equal(hold(w, lead('B')).code, 'slot_taken'); assert.ok(!slots(w).includes(T));
  w.now += 11 * 60000; assert.equal(hold(w, lead('B')).state, 'held');
});
test('made-up times are refused', () => {
  const w = start();
  for (const t of [T + 60000, IST('2026-12-28', '09:20'), IST('2026-12-28', '10:20'), IST('2027-01-03', '12:00'), IST('2027-03-01', '12:00'), 'x']) assert.equal(hold(w, lead(), { start: t }).code, 'slot_taken', String(t));
});
test('a verified video payment creates one event, one invite, one row and a Meet link', () => {
  const w = start(), l = lead(); w.post({ action: 'saveLead', lead: l });
  const h = hold(w, l); assert.equal(w.leads()[0].Status, 'Slot held');
  const p = w.pay(h.orderId), r = confirm(w, l, h, p), again = confirm(w, l, h, p);
  w.g.everyFiveMinutes(); w.post({ action: 'bookingStatus', leadId: l.leadId, orderId: h.orderId });
  assert.equal(r.state, 'confirmed'); assert.match(r.meet, /^https:\/\/meet/); assert.deepEqual(again, r);
  assert.equal(w.calls.insert, 1); assert.equal(Object.keys(w.events).length, 1); assert.equal(w.leads().length, 1); assert.equal(w.mails.length, 1);
  const e = Object.values(w.events)[0], L = w.leads()[0];
  assert.ok(e.invited); assert.equal(e.attendees[0].email, l.email);
  assert.equal(L.Status, 'Booked and paid'); assert.equal(L['Payment ID'], p.paymentId); assert.equal(L['Amount paid'], 99); assert.equal(L['Meet link'], r.meet);
  const seen = JSON.stringify(e);
  for (const secret of ['Patients not turning up', '50 to 150', 'Paper files', 'Leads generation']) { assert.ok(!seen.includes(secret), secret); assert.ok(w.mails[0].body.includes(secret), secret); }
});
test('a phone call puts the number in the event and has no Meet link', () => {
  const w = start(), l = lead(), h = hold(w, l, { callType: 'Phone call', callPhone: '91234 56789' }), r = confirm(w, l, h, w.pay(h.orderId));
  assert.equal(r.phone, '+919123456789'); assert.equal(r.meet, '');
  const e = Object.values(w.events)[0]; assert.ok(e.location.includes('+919123456789')); assert.ok(!e.conferenceData);
});
test('fake signatures, wrong amounts and unpaid orders never book', () => {
  const w = start(), l = lead(), h = hold(w, l);
  assert.equal(confirm(w, l, h, { ...w.pay(h.orderId, { status: 'failed' }), signature: 'bad' }).code, 'bad_signature');
  assert.equal(confirm(w, l, h, w.pay(h.orderId, { amount: 100 })).code, 'not_paid');
  assert.equal(confirm(w, l, h, w.pay(h.orderId, { status: 'failed' })).code, 'not_paid');
  assert.equal(confirm(w, l, h, w.pay('order_other')).code, 'bad_signature');
  assert.equal(confirm(w, lead('B'), h, w.pay(h.orderId)).code, 'not_found');
  assert.equal(w.calls.insert, 0);
});
test('failed or abandoned payments do not book, and the hold is released', () => {
  const w = start(), l = lead(), h = hold(w, l);
  w.post({ action: 'paymentFailed', leadId: l.leadId, orderId: h.orderId });
  assert.equal(w.leads()[0].Status, 'Payment failed'); assert.ok(!slots(w).includes(T), 'still held');
  assert.equal(hold(w, l).orderId, h.orderId, 'try again uses the same order');
  hold(w, lead('B'), { start: T + 20 * 60000 });
  w.now += 11 * 60000; w.g.everyFiveMinutes();
  assert.deepEqual(w.bookings().map(b => b.State), ['expired', 'expired']);
  assert.deepEqual(w.leads().map(x => x.Status), ['Payment failed', 'Step 1 done']);
  assert.equal(w.calls.insert, 0); assert.ok(slots(w).includes(IST('2026-12-28', '12:20')));
});
test('paid and closed the page: the 5-minute check completes the booking, once', () => {
  const w = start(), l = lead(), h = hold(w, l); w.pay(h.orderId, { status: 'authorized' });
  w.g.everyFiveMinutes(); w.g.everyFiveMinutes();
  assert.equal(w.calls.capture, 1); assert.equal(w.calls.insert, 1); assert.equal(w.leads()[0].Status, 'Booked and paid');
});
test('paid, came back and taps pay again: no second order', () => {
  const w = start(), l = lead(), h = hold(w, l); w.pay(h.orderId);
  assert.equal(hold(w, l, { start: T + 40 * 60000 }).state, 'confirmed'); assert.equal(w.calls.order, 1); assert.equal(w.calls.insert, 1);
});
test('paid but slot gone: needs attention, one email, then a new slot with no second charge', () => {
  const w = start(), l = lead(), h = hold(w, l); w.busy.push([T, T + 60 * 60000]);
  const p = w.pay(h.orderId);
  assert.equal(confirm(w, l, h, p).state, 'needs_slot'); assert.equal(confirm(w, l, h, p).state, 'needs_slot');
  assert.equal(w.leads()[0].Status, 'Needs attention'); assert.equal(w.mails.length, 1); assert.match(w.mails[0].subject, /Needs attention/);
  assert.equal(hold(w, l).state, 'needs_slot');
  const n = s => w.post({ action: 'chooseNewSlot', leadId: l.leadId, orderId: h.orderId, start: s, callType: 'Video call' });
  assert.equal(n(T).code, 'slot_taken');
  assert.equal(n(IST('2026-12-28', '15:00')).state, 'confirmed'); assert.equal(n(IST('2026-12-28', '16:00')).start, IST('2026-12-28', '15:00'));
  assert.equal(w.calls.order, 1); assert.equal(w.calls.insert, 1); assert.equal(w.leads()[0].Status, 'Booked and paid');
});
test('late payment after the hold ended still books a free slot, or asks for attention if it was taken', () => {
  const w = start(), a = lead('A'), h = hold(w, a); w.now += 12 * 60000; w.g.everyFiveMinutes();
  const b = lead('B'), hb = hold(w, b); w.pay(h.orderId); w.now += 5 * 60000; w.g.everyFiveMinutes();
  assert.equal(w.leads()[0].Status, 'Needs attention');
  assert.equal(confirm(w, b, hb, w.pay(hb.orderId)).state, 'confirmed'); assert.equal(w.calls.insert, 1);
});
test('a second payment by the same visitor is flagged for refund and not booked', () => {
  const w = start(), l = lead(), h1 = hold(w, l), h2 = hold(w, l, { start: T + 40 * 60000 });
  assert.notEqual(h1.orderId, h2.orderId);
  confirm(w, l, h2, w.pay(h2.orderId)); w.pay(h1.orderId); w.g.everyFiveMinutes(); w.g.everyFiveMinutes();
  assert.equal(w.calls.insert, 1); assert.equal(w.mails.filter(m => /refund/.test(m.subject)).length, 1); assert.equal(w.leads()[0].Status, 'Booked and paid');
});
test('calendar down after payment: payment kept, slot kept, booked later, one alert', () => {
  const w = start(), l = lead(), h = hold(w, l), p = w.pay(h.orderId); w.breakCalendar = true;
  assert.equal(confirm(w, l, h, p).code, 'not_ready'); w.now += 15 * 60000; w.g.everyFiveMinutes();
  assert.equal(w.leads()[0].Status, 'Needs attention'); assert.equal(w.leads()[0]['Payment ID'], p.paymentId);
  w.breakCalendar = false; assert.equal(hold(w, lead('B')).code, 'slot_taken');
  w.g.everyFiveMinutes(); assert.equal(w.leads()[0].Status, 'Booked and paid'); assert.equal(w.mails.filter(m => /calendar/.test(m.subject)).length, 1); assert.equal(w.calls.insert, 1);
});
test('Razorpay down: clear message and the slot is freed', () => {
  const w = start(); w.breakRazorpay = true; assert.equal(hold(w).code, 'payment_down');
  w.breakRazorpay = false; assert.equal(hold(w, lead('B')).state, 'held');
});
test('settings.js changes are used, and a typing mistake keeps the last good copy', () => {
  const w = start(); slots(w);
  w.settingsText = w.settingsText.replace('"callFee": 99', '"callFee": 149').replace('"callStart": "10:00"', '"callStart": "15:00"'); w.cache = {};
  assert.equal(w.post({ action: 'getSlots' }).fee, 149); assert.equal(slots(w)[0], IST('2026-12-28', '15:00')); assert.equal(hold(w, lead(), { start: IST('2026-12-28', '15:00') }).amount, 14900);
  w.settingsText = 'oops {'; w.cache = {}; assert.equal(w.post({ action: 'getSlots' }).fee, 149);
});
test('the secret never leaves the backend', () => {
  const w = start(), l = lead(), h = hold(w, l), r = confirm(w, l, h, w.pay(h.orderId));
  assert.ok(!JSON.stringify([h, r, w.g.doGet().text, w.sheets]).includes('fake_test_secret'));
});
