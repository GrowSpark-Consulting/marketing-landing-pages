/**
 * GROW SPARK - DOCTORS LANDING PAGE BACKEND (Google Apps Script)
 *
 * Saves leads to Google Sheets, reads free times from Google Calendar, holds a slot,
 * takes the call fee with Razorpay, and books the call.
 *
 * You do not need to edit this file. Follow docs/healthcare-setup.md.
 *
 * Script Properties (Project Settings > Script Properties):
 *   SHEET_ID             the long code in your Google Sheet link
 *   CALENDAR_ID          your calendar ID (often your Gmail address)
 *   RAZORPAY_KEY_ID      rzp_test_... or rzp_live_...
 *   RAZORPAY_KEY_SECRET  the matching secret. It stays here and never goes to the page.
 *   OWNER_EMAIL          where booking notes and alerts are sent
 *   SETTINGS_URL         the public link of settings.js on your website
 */

var TZ = 'Asia/Kolkata';
var IST_MS = 330 * 60000; // India is UTC+5:30 all year, with no daylight saving.
var MIN = 60000;

var LEADS_TAB = 'Leads';
var LEAD_COLS = ['Lead ID', 'Date and time (India time)', 'Name', 'Business name', 'City', 'WhatsApp', 'Email',
  'Monthly visits', 'Appointment system', 'Patient details system', 'Challenges', 'Needs', 'Consent', 'Status',
  'Call type', 'Call date and time', 'Payment ID', 'Amount paid', 'Meet link',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'fbclid'];

// A second tab the system uses to remember holds and orders. Please do not edit it by hand.
var BOOKINGS_TAB = 'Bookings (system)';
var BOOKING_COLS = ['Hold ID', 'Order ID', 'Lead ID', 'Slot start', 'Slot (India time)', 'Call type', 'Call phone',
  'State', 'Hold ends', 'Created', 'Last checked', 'Payment ID', 'Amount paise', 'Event ID', 'Meet link',
  'Payment attempt failed', 'Alert sent'];

var STATUS = { STEP1: 'Step 1 done', HELD: 'Slot held', PAID: 'Booked and paid', FAILED: 'Payment failed', ATTENTION: 'Needs attention' };

// Booking states: creating > held > confirmed. Or released, expired, needs_slot, duplicate, order_failed.
var CHECKABLE = { creating: 1, held: 1, released: 1, expired: 1 };

var OPTIONS = {
  visits: ['Just starting', 'Below 50', '50 to 150', '151 to 300', '301 to 600', 'Above 600'],
  appointments: ['Notebook or register', 'Phone calls', 'WhatsApp', 'Excel or Google Sheets', 'Clinic software', 'Receptionist handles it', 'No fixed system'],
  records: ['Paper files', 'Excel or Google Sheets', 'Clinic software', 'WhatsApp or phone', 'We do not keep them'],
  challenges: ['Not enough new patients', 'Poor quality enquiries', 'Patients not turning up', 'No time to follow up', 'Low online presence', 'Ads did not work before', 'Managing appointments', 'Patients do not return', 'Other'],
  needs: ['Leads generation', 'CRM and appointment management', 'Personal branding', 'Social media management']
};

// Used only until settings.js has been read once.
var DEFAULTS = {
  businessName: 'Grow Spark Consulting', phoneDisplay: '+91 83040 49275', email: 'info@growsparkconsulting.com',
  callFee: 99, callDays: [1, 2, 3, 4, 5, 6], callStart: '10:00', callEnd: '19:00', callMinutes: 15,
  gapMinutes: 5, noticeHours: 2, daysAhead: 14, holdMinutes: 10
};

/* ============================== Web requests ============================== */

function doGet() {
  return json_({ ok: true, service: 'Doctors landing page booking' });
}

function doPost(e) {
  var out;
  try {
    var body = e && e.postData && e.postData.contents;
    if (!body || body.length > 20000) throw userError_('bad_request', 'We could not read that request.');
    var req;
    try { req = JSON.parse(body); } catch (err) { throw userError_('bad_request', 'We could not read that request.'); }
    var actions = {
      saveLead: apiSaveLead_, getSlots: apiGetSlots_, holdSlot: apiHoldSlot_, confirmBooking: apiConfirm_,
      bookingStatus: apiStatus_, paymentFailed: apiPaymentFailed_, chooseNewSlot: apiChooseNewSlot_
    };
    if (!req || !Object.prototype.hasOwnProperty.call(actions, req.action)) throw userError_('bad_request', 'Unknown request.');
    out = actions[req.action](req);
    out.ok = true;
  } catch (err) {
    if (err.code) {
      out = { ok: false, code: err.code, message: err.message, fields: err.fields };
    } else {
      console.error('Backend error: ' + (err.stack || err));
      out = { ok: false, code: 'server', message: 'Something went wrong on our side. Please try again.' };
    }
  }
  return json_(out);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function userError_(code, message, fields) {
  var e = new Error(message);
  e.code = code;
  e.fields = fields;
  return e;
}

/* ============================== Actions ============================== */

/** Step 1. Creates the row, or updates the same row when the Lead ID is already there. */
function apiSaveLead_(req) {
  if (isSpam_(req.lead)) return { leadId: String(req.lead.leadId || '') };
  var lead = cleanLead_(req.lead);
  withLock_(function () { upsertLead_(lead); });
  return { leadId: lead.leadId };
}

/** Free slots for the next 14 days. */
function apiGetSlots_() {
  var s = settings_();
  return { fee: s.callFee, callMinutes: s.callMinutes, days: freeDays_(s, Date.now()) };
}

/** Holds a slot for 10 minutes and creates the Razorpay order. */
function apiHoldSlot_(req) {
  if (isSpam_(req.lead)) throw userError_('bad_request', 'We could not read that request.');
  var s = settings_();
  var lead = cleanLead_(req.lead);
  var start = Number(req.start);
  var callType = callType_(req.callType);
  var phone = callType === 'Phone call' ? cleanPhone_(req.callPhone || lead.whatsapp) : lead.whatsapp;
  if (!phone) throw userError_('invalid', 'Please check the phone number.', { callPhone: 'Please enter a 10-digit mobile number.' });

  // If this visitor already paid (for example, paid and closed the page), never ask them to pay again.
  var settled = settleLead_(lead.leadId);
  if (settled) return settled;

  var held = withLock_(function () {
    upsertLead_(lead);
    var now = Date.now();
    var rows = readBookings_();
    var mine = rows.filter(function (b) { return b.leadId === lead.leadId; });
    var done = mine.filter(function (b) { return b.state === 'confirmed' || b.state === 'needs_slot'; })[0];
    if (done) return { done: publicView_(done, s) };

    // Same slot again, for example after a failed payment: reuse the hold and the order.
    var same = mine.filter(function (b) {
      return b.state === 'held' && b.orderId && b.start === start && b.holdEnds - now > 90000 && b.amount === s.callFee * 100;
    })[0];
    if (same) {
      same.callType = callType;
      same.phone = phone;
      writeBooking_(same);
      updateLead_(lead.leadId, { 'Status': STATUS.HELD, 'Call type': callType, 'Call date and time': slotText_(start) });
      return { row: same };
    }

    mine.forEach(function (b) {
      if (b.state === 'held' || b.state === 'creating') { b.state = 'released'; writeBooking_(b); }
    });
    if (!isOnGrid_(s, start, now) || !isFree_(s, start, null, now)) {
      throw userError_('slot_taken', 'That time was just taken. Please choose another time.');
    }
    var row = {
      holdId: 'H' + Utilities.getUuid().replace(/-/g, ''), orderId: '', leadId: lead.leadId, start: start,
      callType: callType, phone: phone, state: 'creating', holdEnds: now + s.holdMinutes * MIN, created: now,
      checked: 0, paymentId: '', amount: s.callFee * 100, eventId: '', meet: '', failed: '', alerted: ''
    };
    addBooking_(row);
    return { row: row, isNew: true };
  });

  if (held.done) return held.done;
  var row = held.row;

  if (held.isNew) {
    var order;
    try {
      order = razorpay_('post', '/orders', { amount: row.amount, currency: 'INR', receipt: row.holdId.slice(0, 40), notes: { lead_id: lead.leadId } });
      if (!order.id || order.amount !== row.amount) throw new Error('Razorpay returned an unexpected order');
    } catch (err) {
      withLock_(function () {
        var r = findBooking_('holdId', row.holdId);
        if (r) { r.state = 'order_failed'; writeBooking_(r); }
      });
      console.error('Order creation failed: ' + err);
      throw userError_('payment_down', 'We could not start the payment. Please try again in a minute.');
    }
    withLock_(function () {
      var r = findBooking_('holdId', row.holdId);
      r.orderId = order.id;
      if (r.state === 'creating') r.state = 'held';
      writeBooking_(r);
      updateLead_(lead.leadId, { 'Status': STATUS.HELD, 'Call type': row.callType, 'Call date and time': slotText_(start) });
      row = r;
    });
  }
  return {
    state: 'held', orderId: row.orderId, keyId: prop_('RAZORPAY_KEY_ID'), amount: row.amount, currency: 'INR',
    holdEnds: row.holdEnds, holdSeconds: Math.max(0, Math.floor((row.holdEnds - Date.now()) / 1000)), start: row.start
  };
}

/** Called after Razorpay Checkout succeeds. Nothing is booked until the signature and amount are checked here. */
function apiConfirm_(req) {
  var s = settings_();
  var row = ownBooking_(req);
  if (!row) throw userError_('not_found', 'We could not find that booking.');
  if (row.state === 'confirmed' || row.state === 'needs_slot') return publicView_(row, s);

  var expected = hmacHex_(row.orderId + '|' + String(req.paymentId || ''), prop_('RAZORPAY_KEY_SECRET'));
  if (!sameText_(expected, String(req.signature || ''))) throw userError_('bad_signature', 'We could not verify this payment.');

  var payment = settlePayment_(razorpay_('get', '/payments/' + encodeURIComponent(req.paymentId)), row);
  if (!payment) throw userError_('not_paid', 'Your bank has not confirmed the payment yet. We will keep checking.');
  return finalise_(row.holdId, payment);
}

/** Status of a booking. If it is still open, this also asks Razorpay whether it was paid. */
function apiStatus_(req) {
  var s = settings_();
  var row = ownBooking_(req);
  if (!row) return { state: 'none' };
  if (CHECKABLE[row.state] && row.orderId) {
    var payment = findPayment_(row);
    if (payment) return finalise_(row.holdId, payment);
  }
  return publicView_(row, s);
}

/** Records a failed try. The slot stays held for the rest of the 10 minutes. */
function apiPaymentFailed_(req) {
  withLock_(function () {
    var row = ownBooking_(req);
    if (!row || row.state !== 'held') return;
    row.failed = 'yes';
    writeBooking_(row);
    updateLead_(row.leadId, { 'Status': STATUS.FAILED });
  });
  return {};
}

/** The visitor has paid but the slot was gone. Books another slot with no second charge. */
function apiChooseNewSlot_(req) {
  var s = settings_();
  var fresh = false;
  var row = withLock_(function () {
    var r = ownBooking_(req);
    if (!r) throw userError_('not_found', 'We could not find that booking.');
    if (r.state === 'confirmed') return r;
    if (r.state !== 'needs_slot' || !r.paymentId) throw userError_('not_paid', 'We could not find a payment for this booking.');
    var start = Number(req.start), now = Date.now();
    if (!isOnGrid_(s, start, now) || !isFree_(s, start, r.holdId, now)) {
      throw userError_('slot_taken', 'That time was just taken. Please choose another time.');
    }
    r.start = start;
    if (req.callType) r.callType = callType_(req.callType);
    if (r.callType === 'Phone call' && req.callPhone) r.phone = cleanPhone_(req.callPhone) || r.phone;
    book_(s, r);
    fresh = true;
    return r;
  });
  if (fresh) sendTeamNote_(s, row);
  return publicView_(row, s);
}

/* ============================== Booking logic ============================== */

/**
 * Turns a verified payment into a booking. Safe to run many times for the same payment:
 * the lock, the saved state and a fixed calendar event ID stop a second event.
 */
function finalise_(holdId, payment) {
  var s = settings_();
  var after = null;
  var row = withLock_(function () {
    var r = findBooking_('holdId', holdId);
    if (r.state === 'confirmed' || r.state === 'needs_slot' || r.state === 'duplicate') return r;
    r.paymentId = payment.id;
    r.amount = payment.amount;

    var other = readBookings_().filter(function (b) {
      return b.leadId === r.leadId && b.holdId !== r.holdId && (b.state === 'confirmed' || b.state === 'needs_slot');
    })[0];
    if (other) {
      r.state = 'duplicate';
      writeBooking_(r);
      after = 'duplicate';
      return r;
    }

    writeBooking_(r); // Save the payment first, so it is never lost if the calendar has a problem.
    updateLead_(r.leadId, { 'Payment ID': payment.id, 'Amount paid': payment.amount / 100 });
    var now = Date.now();
    try {
      if (getEvent_(eventId_(r)) || (r.start > now && isFree_(s, r.start, r.holdId, now))) {
        book_(s, r);
        after = 'booked';
      } else {
        r.state = 'needs_slot';
        writeBooking_(r);
        updateLead_(r.leadId, { 'Status': STATUS.ATTENTION });
        after = 'needs_slot';
      }
    } catch (err) {
      console.error('Calendar problem after payment: ' + (err.stack || err));
      updateLead_(r.leadId, { 'Status': STATUS.ATTENTION });
      if (!r.alerted) { r.alerted = 'yes'; writeBooking_(r); after = 'calendar_error'; }
      r.calendarError = true;
    }
    return r;
  });

  if (after === 'booked') sendTeamNote_(s, row);
  if (after === 'needs_slot') alertOwner_(row, 'Paid, but the slot was gone', 'The visitor paid but the chosen time is no longer free. The page is asking them to pick another time at no charge. If they do not, please contact them.');
  if (after === 'duplicate') alertOwner_(row, 'Paid twice, please refund one', 'This visitor already has a booking and a second payment came in. Please refund this second payment in the Razorpay dashboard.');
  if (after === 'calendar_error') alertOwner_(row, 'Paid, but the calendar did not respond', 'The payment is safe. The system will try to book the call again every 5 minutes. Please check that a calendar event appears.');
  if (row.calendarError) throw userError_('not_ready', 'Your payment is safe. We are still confirming your call.');
  return publicView_(row, s);
}

/** Creates the calendar event and updates both tabs. Call only inside the lock. */
function book_(s, r) {
  var ev = createEvent_(s, r);
  r.eventId = ev.id;
  r.meet = r.callType === 'Video call' ? meetLink_(ev) : '';
  r.state = 'confirmed';
  r.checked = Date.now();
  writeBooking_(r);
  updateLead_(r.leadId, {
    'Status': STATUS.PAID, 'Call type': r.callType, 'Call date and time': slotText_(r.start),
    'Payment ID': r.paymentId, 'Amount paid': r.amount / 100, 'Meet link': r.meet
  });
}

/** Has any earlier order of this visitor been paid? If so, complete it and return the booking. */
function settleLead_(leadId) {
  var rows = readBookings_().filter(function (b) {
    return b.leadId === leadId && b.orderId && CHECKABLE[b.state];
  });
  for (var i = rows.length - 1; i >= 0; i--) {
    var p = findPayment_(rows[i]);
    if (p) return finalise_(rows[i].holdId, p);
  }
  return null;
}

function publicView_(row, s) {
  return {
    state: row.state === 'creating' ? 'held' : row.state,
    orderId: row.orderId, start: row.start, callMinutes: s.callMinutes, callType: row.callType,
    phone: row.callType === 'Phone call' ? row.phone : '', meet: row.meet, holdEnds: row.holdEnds,
    holdSeconds: Math.max(0, Math.floor((row.holdEnds - Date.now()) / 1000))
  };
}

/** Runs every 5 minutes: completes paid bookings, releases expired holds, fills late Meet links. */
function everyFiveMinutes() {
  var s = settings_();
  var now = Date.now();
  var rows = readBookings_();

  var due = rows.filter(function (b) {
    if (!b.orderId || !CHECKABLE[b.state]) return false;
    var age = now - b.created;
    if (age > 3 * 86400000) return false;            // Stop after 3 days.
    if (age < 60 * MIN) return true;                 // Every run for the first hour,
    return now - b.checked > 60 * MIN;               // then once an hour for late bank confirmations.
  }).sort(function (a, b) { return a.checked - b.checked; }).slice(0, 60);

  due.forEach(function (b) {
    try {
      var payment = findPayment_(b);
      if (payment) { finalise_(b.holdId, payment); return; }
      withLock_(function () {
        var r = findBooking_('holdId', b.holdId);
        if (!CHECKABLE[r.state]) return;
        r.checked = now;
        if (r.state === 'held' && r.holdEnds <= now && !r.paymentId) expire_(r);
        writeBooking_(r);
      });
    } catch (err) {
      console.error('Background check failed for one booking: ' + err);
    }
  });

  rows.filter(function (b) { return b.state === 'creating' && now - b.created > 2 * MIN; }).forEach(function (b) {
    withLock_(function () {
      var r = findBooking_('holdId', b.holdId);
      if (r.state === 'creating') { r.state = 'order_failed'; writeBooking_(r); }
    });
  });

  rows.filter(function (b) {
    return b.state === 'confirmed' && b.callType === 'Video call' && !b.meet && b.start > now;
  }).forEach(function (b) {
    var link = meetLink_(getEvent_(b.eventId) || {});
    if (!link) return;
    withLock_(function () {
      var r = findBooking_('holdId', b.holdId);
      r.meet = link;
      writeBooking_(r);
      updateLead_(r.leadId, { 'Meet link': link });
    });
  });
}

function expire_(r) {
  r.state = 'expired';
  var active = readBookings_().some(function (b) {
    return b.leadId === r.leadId && b.holdId !== r.holdId && (b.state === 'held' || b.state === 'creating' || b.state === 'confirmed' || b.state === 'needs_slot');
  });
  if (!active) updateLead_(r.leadId, { 'Status': r.failed ? STATUS.FAILED : STATUS.STEP1, 'Call date and time': '' });
}

/* ============================== Times ============================== */

function dayStart_(ms) { return Math.floor((ms + IST_MS) / 86400000) * 86400000 - IST_MS; }
function hm_(t) { var p = String(t).split(':'); return Number(p[0]) * 60 + Number(p[1]); }

/** Every slot start on one day inside the call hours. */
function dayGrid_(s, day0) {
  var weekday = new Date(day0 + IST_MS).getUTCDay() || 7; // 1 = Monday ... 7 = Sunday
  if (s.callDays.indexOf(weekday) < 0) return [];
  var out = [];
  for (var m = hm_(s.callStart); m + s.callMinutes <= hm_(s.callEnd); m += s.callMinutes + s.gapMinutes) out.push(day0 + m * MIN);
  return out;
}

/** Is this a slot we would offer right now, ignoring other bookings? */
function isOnGrid_(s, start, now) {
  if (!isFinite(start) || start < now + s.noticeHours * 60 * MIN) return false;
  var day0 = dayStart_(start);
  if (day0 > dayStart_(now) + (s.daysAhead - 1) * 86400000) return false;
  return dayGrid_(s, day0).indexOf(start) >= 0;
}

function freeDays_(s, now) {
  var first = dayStart_(now);
  var busy = calendarBusy_(first, first + s.daysAhead * 86400000).concat(heldTimes_(s, null, now));
  var out = [];
  for (var d = 0; d < s.daysAhead; d++) {
    var day0 = first + d * 86400000;
    out.push({
      day: Utilities.formatDate(new Date(day0), TZ, 'yyyy-MM-dd'),
      slots: dayGrid_(s, day0).filter(function (t) { return t >= now + s.noticeHours * 60 * MIN && !clashes_(s, t, busy); })
    });
  }
  return out;
}

function isFree_(s, start, ignoreHoldId, now) {
  var pad = (s.gapMinutes + s.callMinutes) * MIN;
  return !clashes_(s, start, calendarBusy_(start - pad, start + pad * 2).concat(heldTimes_(s, ignoreHoldId, now)));
}

/** A slot clashes when it is closer than the gap to any busy time. */
function clashes_(s, start, busy) {
  var from = start - s.gapMinutes * MIN, to = start + (s.callMinutes + s.gapMinutes) * MIN;
  return busy.some(function (b) { return b[0] < to && b[1] > from; });
}

function heldTimes_(s, ignoreHoldId, now) {
  return readBookings_().filter(function (b) {
    if (b.holdId === ignoreHoldId) return false;
    if (b.state === 'held' || b.state === 'creating') return b.holdEnds > now || !!b.paymentId;
    return b.state === 'confirmed' && now - b.checked < 10 * MIN; // The calendar can take a moment to show new events.
  }).map(function (b) { return [b.start, b.start + s.callMinutes * MIN]; });
}

function slotText_(ms) { return Utilities.formatDate(new Date(ms), TZ, 'EEE, d MMM yyyy, h:mm a'); }

/* ============================== Google Calendar ============================== */

function calendarBusy_(from, to) {
  var id = prop_('CALENDAR_ID');
  var res = Calendar.Freebusy.query({
    timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), timeZone: TZ, items: [{ id: id }]
  });
  var cal = res.calendars[id] || res.calendars[Object.keys(res.calendars)[0]];
  if (!cal || (cal.errors && cal.errors.length)) throw new Error('Cannot read the calendar. Check CALENDAR_ID.');
  return (cal.busy || []).map(function (b) { return [new Date(b.start).getTime(), new Date(b.end).getTime()]; });
}

/** One order always gives the same event ID, so Google itself refuses a second copy. */
function eventId_(row) { return 'gs' + row.holdId.slice(1).toLowerCase(); }

function getEvent_(id) {
  if (!id) return null;
  try {
    var ev = Calendar.Events.get(prop_('CALENDAR_ID'), id);
    return ev && ev.status !== 'cancelled' ? ev : null;
  } catch (err) {
    if (/not found|404/i.test(String(err))) return null;
    throw err;
  }
}

function createEvent_(s, row) {
  var id = eventId_(row);
  var existing = getEvent_(id);
  if (existing) return existing;
  var lead = readLead_(row.leadId);
  var video = row.callType === 'Video call';
  // The doctor can read everything below, so step 1 answers must never be added here.
  var ev = {
    id: id,
    summary: s.businessName + ': 15-minute 1-1 call with ' + lead['Name'],
    description: (video
      ? 'Please join with the Google Meet link in this invite at your call time.'
      : 'We will call you on ' + row.phone + ' at your call time.') +
      '\n\nNeed help? WhatsApp or call ' + s.phoneDisplay + ', or email ' + s.email + '.',
    start: { dateTime: new Date(row.start).toISOString(), timeZone: TZ },
    end: { dateTime: new Date(row.start + s.callMinutes * MIN).toISOString(), timeZone: TZ },
    attendees: [{ email: lead['Email'], displayName: lead['Name'] }],
    guestsCanInviteOthers: false, guestsCanModify: false,
    extendedProperties: { private: { leadId: row.leadId } },
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] }
  };
  if (video) {
    ev.conferenceData = { createRequest: { requestId: row.holdId, conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  } else {
    ev.location = 'Phone call: ' + row.phone;
  }
  var made = Calendar.Events.insert(ev, prop_('CALENDAR_ID'), { conferenceDataVersion: 1, sendUpdates: 'all' });
  for (var i = 0; video && !meetLink_(made) && i < 3; i++) {
    Utilities.sleep(700);
    made = getEvent_(id) || made;
  }
  return made;
}

function meetLink_(ev) {
  if (ev.hangoutLink) return ev.hangoutLink;
  var points = (ev.conferenceData && ev.conferenceData.entryPoints) || [];
  for (var i = 0; i < points.length; i++) if (points[i].entryPointType === 'video') return points[i].uri;
  return '';
}

/* ============================== Razorpay ============================== */

function razorpay_(method, path, payload) {
  var opt = {
    method: method, muteHttpExceptions: true,
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(prop_('RAZORPAY_KEY_ID') + ':' + prop_('RAZORPAY_KEY_SECRET')) }
  };
  if (payload) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  var res = UrlFetchApp.fetch('https://api.razorpay.com/v1' + path, opt);
  if (res.getResponseCode() >= 300) throw new Error('Razorpay said ' + res.getResponseCode() + ' for ' + method + ' ' + path.split('/')[1]);
  return JSON.parse(res.getContentText());
}

/** Looks for a good payment on this order. */
function findPayment_(row) {
  var list = razorpay_('get', '/orders/' + encodeURIComponent(row.orderId) + '/payments').items || [];
  for (var i = 0; i < list.length; i++) {
    var p = settlePayment_(list[i], row);
    if (p) return p;
  }
  return null;
}

/** Returns the payment only when it is captured, for this order, and for the exact amount in rupees. */
function settlePayment_(p, row) {
  if (!p || p.order_id !== row.orderId || p.amount !== row.amount || p.currency !== 'INR') return null;
  if (p.status === 'authorized') {
    try {
      p = razorpay_('post', '/payments/' + p.id + '/capture', { amount: row.amount, currency: 'INR' });
    } catch (err) {
      p = razorpay_('get', '/payments/' + p.id); // It may have been captured a moment ago.
    }
  }
  return p.status === 'captured' ? { id: p.id, amount: p.amount } : null;
}

function hmacHex_(text, secret) {
  return Utilities.computeHmacSha256Signature(text, secret).map(function (b) {
    return ('0' + (b & 255).toString(16)).slice(-2);
  }).join('');
}

function sameText_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ============================== Input checks ============================== */

function isSpam_(lead) { return !!(lead && lead.trap); }

function text_(v, max) {
  return String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
}

function cleanPhone_(v) {
  var d = String(v || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 12 && d.indexOf('91') === 0) d = d.slice(2);
  return /^[6-9]\d{9}$/.test(d) ? '+91' + d : '';
}

function callType_(v) {
  if (v === 'Video call' || v === 'Phone call') return v;
  throw userError_('invalid', 'Please choose a video call or a phone call.');
}

function cleanLead_(x) {
  x = x || {};
  var bad = {};
  var lead = {
    leadId: String(x.leadId || ''), name: text_(x.name, 100), business: text_(x.business, 150), city: text_(x.city, 80),
    whatsapp: cleanPhone_(x.whatsapp), email: text_(x.email, 150).toLowerCase(),
    visits: x.visits, appointments: x.appointments, records: x.records, tracking: {}
  };
  if (!/^GS-[A-Z2-7]{16}$/.test(lead.leadId)) bad.leadId = 'Missing Lead ID.';
  if (lead.name.length < 2) bad.name = 'Please enter your full name.';
  if (lead.business.length < 2) bad.organization = 'Please enter your clinic, hospital or business name.';
  if (lead.city.length < 2) bad.city = 'Please enter your city.';
  if (!lead.whatsapp) bad.tel = 'Please enter a 10-digit mobile number.';
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(lead.email)) bad.email = 'Please check your email address.';
  ['visits', 'appointments', 'records'].forEach(function (k) {
    if (OPTIONS[k].indexOf(lead[k]) < 0) bad[k] = 'Please choose one option.';
  });
  ['challenges', 'needs'].forEach(function (k) {
    var v = Array.isArray(x[k]) ? x[k].filter(function (o, i, all) { return OPTIONS[k].indexOf(o) >= 0 && all.indexOf(o) === i; }) : [];
    if (!v.length) bad[k] = 'Please choose at least one.';
    lead[k] = v;
  });
  var other = text_(x.challengeOther, 200);
  if (lead.challenges.indexOf('Other') >= 0) {
    if (!other) bad.challengeOther = 'Please tell us your challenge.';
    lead.challenges = lead.challenges.map(function (c) { return c === 'Other' ? 'Other: ' + other : c; });
  }
  if (x.consent !== true) bad.consent = 'Please tick this box so we can contact you.';
  var t = x.tracking || {};
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'fbclid'].forEach(function (k) { lead.tracking[k] = text_(t[k], 500); });
  if (Object.keys(bad).length) throw userError_('invalid', 'Please check the details you entered.', bad);
  return lead;
}

/** Text that starts with = + - or @ is saved as plain text, so the Sheet never runs it as a formula. */
function safeCell_(v) {
  return typeof v === 'string' && /^\s*[=+\-@]/.test(v) ? "'" + v : v;
}

/* ============================== Google Sheet ============================== */

function spreadsheet_() { return SpreadsheetApp.openById(prop_('SHEET_ID')); }

function tab_(name) {
  var sh = spreadsheet_().getSheetByName(name);
  if (!sh) throw new Error('The tab "' + name + '" is missing. Run setup.');
  return sh;
}

/** Row number for a value in column A, or 0. Newest rows are checked first. */
function findRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) if (ids[i][0] === id) return i + 2;
  return 0;
}

function upsertLead_(lead) {
  var sh = tab_(LEADS_TAB);
  var fields = {
    'Name': lead.name, 'Business name': lead.business, 'City': lead.city, 'WhatsApp': lead.whatsapp, 'Email': lead.email,
    'Monthly visits': lead.visits, 'Appointment system': lead.appointments, 'Patient details system': lead.records,
    'Challenges': lead.challenges.join(', '), 'Needs': lead.needs.join(', '), 'Consent': 'Yes'
  };
  Object.keys(lead.tracking).forEach(function (k) { if (lead.tracking[k]) fields[k] = lead.tracking[k]; });
  if (findRow_(sh, lead.leadId)) { updateLead_(lead.leadId, fields); return; }
  fields['Lead ID'] = lead.leadId;
  fields['Date and time (India time)'] = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
  fields['Status'] = STATUS.STEP1;
  sh.getRange(sh.getLastRow() + 1, 1, 1, LEAD_COLS.length)
    .setValues([LEAD_COLS.map(function (c) { return safeCell_(fields[c] === undefined ? '' : fields[c]); })]);
}

/** Changes only the named columns, so notes your team adds in other columns stay untouched. */
function updateLead_(leadId, fields) {
  var sh = tab_(LEADS_TAB);
  var row = findRow_(sh, leadId);
  if (!row) return;
  var range = sh.getRange(row, 1, 1, LEAD_COLS.length);
  var now = range.getValues()[0];
  range.setValues([LEAD_COLS.map(function (c, i) { return safeCell_(fields[c] === undefined ? now[i] : fields[c]); })]);
}

function readLead_(leadId) {
  var sh = tab_(LEADS_TAB);
  var row = findRow_(sh, leadId);
  if (!row) throw new Error('Lead row not found');
  var v = sh.getRange(row, 1, 1, LEAD_COLS.length).getValues()[0];
  var out = {};
  LEAD_COLS.forEach(function (c, i) { out[c] = v[i]; });
  return out;
}

var BOOKING_KEYS = ['holdId', 'orderId', 'leadId', 'start', 'slotText', 'callType', 'phone', 'state', 'holdEnds', 'created',
  'checked', 'paymentId', 'amount', 'eventId', 'meet', 'failed', 'alerted'];

function readBookings_() {
  var sh = tab_(BOOKINGS_TAB);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var from = Math.max(2, last - 1999); // The latest 2,000 bookings are plenty.
  return sh.getRange(from, 1, last - from + 1, BOOKING_KEYS.length).getValues().map(function (v, i) {
    var b = { row: from + i };
    BOOKING_KEYS.forEach(function (k, n) { b[k] = v[n]; });
    ['start', 'holdEnds', 'created', 'checked', 'amount'].forEach(function (k) { b[k] = Number(b[k]) || 0; });
    return b;
  });
}

function findBooking_(key, value) {
  return readBookings_().filter(function (b) { return b[key] === value; })[0] || null;
}

/** A booking is returned only when both the order and the private Lead ID match. */
function ownBooking_(req) {
  if (!req.orderId || !req.leadId) return null;
  var b = findBooking_('orderId', String(req.orderId));
  return b && b.leadId === req.leadId ? b : null;
}

function bookingValues_(b) {
  b.slotText = slotText_(b.start);
  return [BOOKING_KEYS.map(function (k) { return safeCell_(b[k] === undefined ? '' : b[k]); })];
}

function addBooking_(b) {
  var sh = tab_(BOOKINGS_TAB);
  b.row = sh.getLastRow() + 1;
  sh.getRange(b.row, 1, 1, BOOKING_KEYS.length).setValues(bookingValues_(b));
}

function writeBooking_(b) {
  tab_(BOOKINGS_TAB).getRange(b.row, 1, 1, BOOKING_KEYS.length).setValues(bookingValues_(b));
}

/* ============================== Emails to the team ============================== */

/** The private note for the team. The doctor never sees this. */
function sendTeamNote_(s, row) {
  var lead = readLead_(row.leadId);
  mail_('New call booked: ' + lead['Name'] + ', ' + slotText_(row.start), leadLines_(lead, row));
}

function alertOwner_(row, title, what) {
  mail_('Needs attention: ' + title, what + '\n\n' + leadLines_(readLead_(row.leadId), row));
}

function leadLines_(lead, row) {
  return ['PRIVATE NOTE FOR THE TEAM', '', 'Call: ' + slotText_(row.start) + ' (India time)',
    'Type: ' + row.callType + (row.callType === 'Phone call' ? ', call ' + row.phone : ''),
    row.meet ? 'Meet: ' + row.meet : '', 'Payment: ' + row.paymentId + ', Rs ' + row.amount / 100, '']
    .concat(['Name', 'Business name', 'City', 'WhatsApp', 'Email', 'Monthly visits', 'Appointment system',
      'Patient details system', 'Challenges', 'Needs', 'utm_campaign', 'Lead ID'].map(function (c) { return c + ': ' + lead[c]; }))
    .join('\n');
}

function mail_(subject, body) {
  try {
    MailApp.sendEmail({ to: prop_('OWNER_EMAIL'), subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 200), body: body });
  } catch (err) {
    console.error('Email not sent: ' + err); // A booking must never fail because of an email.
  }
}

/* ============================== Settings and helpers ============================== */

function prop_(name) {
  var v = PropertiesService.getScriptProperties().getProperty(name);
  if (!v) throw new Error('Script Property missing: ' + name);
  return v.trim();
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw userError_('busy', 'Many people are booking right now. Please try again.');
  try {
    var out = fn();
    SpreadsheetApp.flush(); // Everything must be saved before the next person gets the lock.
    return out;
  } finally {
    lock.releaseLock();
  }
}

/** Reads settings.js from the website. Keeps the last good copy if the file is missing or has a typing mistake. */
function settings_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('settings');
  if (hit) return JSON.parse(hit);
  var props = PropertiesService.getScriptProperties();
  var out;
  try {
    out = fetchSettings_();
    props.setProperty('LAST_GOOD_SETTINGS', JSON.stringify(out));
  } catch (err) {
    console.error('Using the last good settings. ' + err);
    var last = props.getProperty('LAST_GOOD_SETTINGS');
    out = last ? JSON.parse(last) : DEFAULTS;
  }
  cache.put('settings', JSON.stringify(out), 600);
  return out;
}

function fetchSettings_() {
  var url = prop_('SETTINGS_URL');
  var res = UrlFetchApp.fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('settings.js could not be opened. Check SETTINGS_URL.');
  return parseSettings_(res.getContentText());
}

function parseSettings_(js) {
  js = js.split('\n').filter(function (l) { return !/^\s*\/\//.test(l); }).join('\n');
  var raw = JSON.parse(js.slice(js.indexOf('{'), js.lastIndexOf('}') + 1).replace(/,(\s*})/g, '$1'));
  var s = {};
  Object.keys(DEFAULTS).forEach(function (k) { s[k] = raw[k] === undefined ? DEFAULTS[k] : raw[k]; });
  var whole = function (k, lo, hi) {
    if (Math.floor(s[k]) !== s[k] || s[k] < lo || s[k] > hi) throw new Error('settings.js: please check "' + k + '".');
  };
  whole('callFee', 1, 50000); whole('callMinutes', 5, 120); whole('gapMinutes', 0, 120);
  whole('noticeHours', 0, 72); whole('daysAhead', 1, 60); whole('holdMinutes', 3, 60);
  if (!/^\d\d?:\d\d$/.test(s.callStart) || !/^\d\d?:\d\d$/.test(s.callEnd) || hm_(s.callStart) >= hm_(s.callEnd)) throw new Error('settings.js: please check the call hours.');
  if (!Array.isArray(s.callDays) || !s.callDays.length) throw new Error('settings.js: please check "callDays".');
  return s;
}

/* ============================== Run these by hand ============================== */

/** Run once from the editor. It creates the tabs and the 5-minute check, then tests every connection. */
function setup() {
  var log = [];
  var check = function (name, fn) {
    try { log.push('OK    ' + name + (fn() || '')); } catch (err) { log.push('FIX   ' + name + ': ' + err.message); }
  };
  check('Google Sheet', function () {
    var ss = spreadsheet_();
    ss.setSpreadsheetTimeZone(TZ);
    [[LEADS_TAB, LEAD_COLS], [BOOKINGS_TAB, BOOKING_COLS]].forEach(function (t) {
      var sh = ss.getSheetByName(t[0]) || ss.insertSheet(t[0]);
      if (sh.getLastRow() === 0) {
        sh.getRange(1, 1, 1, t[1].length).setValues([t[1]]).setFontWeight('bold');
        sh.setFrozenRows(1);
      } else if (String(sh.getRange(1, 1, 1, t[1].length).getValues()[0]) !== String(t[1])) {
        throw new Error('the headings in the tab "' + t[0] + '" are different. Rename that tab and run setup again.');
      }
    });
  });
  check('Google Calendar', function () { calendarBusy_(Date.now(), Date.now() + 86400000); });
  check('Razorpay', function () {
    razorpay_('get', '/orders?count=1');
    return /^rzp_live/.test(prop_('RAZORPAY_KEY_ID')) ? ' (LIVE mode)' : ' (TEST mode)';
  });
  check('Owner email', function () { prop_('OWNER_EMAIL'); return ' (emails left today: ' + MailApp.getRemainingDailyQuota() + ')'; });
  check('settings.js', function () {
    var s = fetchSettings_();
    CacheService.getScriptCache().remove('settings');
    return ' (call fee Rs ' + s.callFee + ', ' + s.callStart + ' to ' + s.callEnd + ')';
  });
  check('5-minute check', function () {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'everyFiveMinutes') ScriptApp.deleteTrigger(t);
    });
    ScriptApp.newTrigger('everyFiveMinutes').timeBased().everyMinutes(5).create();
  });
  console.log(log.join('\n'));
  return log;
}
