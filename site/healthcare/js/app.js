/* Grow Spark doctors landing page: buttons, two-step form, booking, payment and tracking. */
(function () {
  'use strict';
  var S = window.GS_SETTINGS || {};
  var $ = function (id) { return document.getElementById(id); };
  var all = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MIN = 60000;

  /* ---------- Storage that never breaks the page (private mode, in-app browsers) ---------- */
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  var KEY = 'gs_doctor_form', BOOKED = 'gs_doctor_booked';

  function newLeadId() {
    var abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    var b = crypto.getRandomValues(new Uint8Array(16));
    return 'GS-' + Array.prototype.map.call(b, function (n) { return abc[n & 31]; }).join('');
  }

  /* ---------- State ---------- */
  var state = store.get(KEY);
  if (!state || Date.now() - state.at > 7 * 86400000) state = null;
  state = state || { leadId: newLeadId(), step: 1, form: {}, pending: false, order: null };
  var days = null;          // free slots from the server
  var pick = { type: '', day: '', start: 0 };
  var paidNoSlot = false;   // paid, but must choose another time
  var locked = false;       // payment received and being confirmed
  var view = 'step1';

  function remember() { state.at = Date.now(); store.set(KEY, state); }

  /* ---------- Campaign details from the ad link ---------- */
  var TRACK = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'fbclid'];
  (function () {
    var q = new URLSearchParams(location.search), t = {}, found = false;
    TRACK.forEach(function (k) { var v = q.get(k); if (v) { t[k] = v.slice(0, 500); found = true; } });
    if (found) { state.tracking = t; remember(); }
  })();

  /* ---------- Server ---------- */
  function api(action, data, ms) {
    if (!S.backendUrl) return Promise.reject({ code: 'no_backend' });
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 40000);
    var body = JSON.stringify(Object.assign({ action: action }, data));
    // text/plain keeps this a "simple" request, so the browser sends no preflight.
    return fetch(S.backendUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body, redirect: 'follow', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json(); })
      .catch(function () { throw { code: 'network' }; })
      .then(function (d) { if (!d.ok) throw d; return d; })
      .finally(function () { clearTimeout(timer); });
  }

  /* ---------- Tracking. Only event names, the fee and random IDs are sent, never form answers. ---------- */
  function loadTags() {
    if (S.metaPixelId) {
      /* eslint-disable */
      !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments) }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s) }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      /* eslint-enable */
      fbq('set', 'autoConfig', false, S.metaPixelId); // Stops Meta reading buttons and form fields by itself.
      fbq('init', S.metaPixelId);
      fbq('track', 'PageView');
    }
    if (S.googleTagId) {
      var g = document.createElement('script');
      g.async = true;
      g.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(S.googleTagId);
      document.head.appendChild(g);
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { dataLayer.push(arguments); };
      gtag('js', new Date());
      gtag('config', S.googleTagId, { allow_enhanced_conversions: false });
    }
  }
  function track(meta, google, data, id) {
    if (window.fbq) fbq('track', meta, data || {}, { eventID: id });
    if (window.gtag) gtag('event', google, Object.assign({ transaction_id: id }, data));
  }
  function once(key, fn) {
    var sent = store.get('gs_events') || [];
    if (sent.indexOf(key) >= 0) return;
    store.set('gs_events', sent.concat(key).slice(-20));
    fn('e' + newLeadId().slice(3)); // A random event ID that has no link to the lead.
  }

  /* ---------- Buttons ---------- */
  all('.cta').forEach(function (b) {
    b.insertAdjacentHTML('beforeend', '<svg class="i arrow" aria-hidden="true"><use href="#i-arrow-right"/></svg><span class="shine" aria-hidden="true"></span>');
  });

  function headerSpace() { return $('topbar').offsetHeight + 16; }
  function bringIntoView(el, smooth) {
    var y = el.getBoundingClientRect().top + window.pageYOffset - headerSpace();
    window.scrollTo({ top: Math.max(0, y), behavior: smooth && !calm ? 'smooth' : 'auto' });
  }
  /** Focus first, inside the tap itself, so the iPhone keyboard opens. Then scroll. */
  function goTo(target, labelEl) {
    target.focus({ preventScroll: true });
    bringIntoView(labelEl, true);
    // Opening the keyboard can move the page. Put the label back below the top bar if that happened.
    setTimeout(function () {
      if (document.activeElement !== target) return;
      var top = labelEl.getBoundingClientRect().top;
      if (top < $('topbar').offsetHeight || top > window.innerHeight * 0.45) bringIntoView(labelEl, false);
    }, 900);
  }
  all('[data-cta]').forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.preventDefault();
      if (view === 'step1') goTo($('name'), document.querySelector('label[for=name]'));
      else if (view === 'step2') goTo(document.querySelector('input[name=callType]'), $('type-group'));
      else goTo($('h-done'), $('formcard'));
    });
  });

  // Only one button pulses at a time: the page button nearest the middle, or the floating bar.
  (function () {
    var bar = $('bar-cta'), seen = [], current;
    function choose() {
      var mid = innerHeight / 2, best = bar, gap = Infinity;
      seen.forEach(function (b) {
        var r = b.getBoundingClientRect(), d = Math.abs((r.top + r.bottom) / 2 - mid);
        if (d < gap) { gap = d; best = b; }
      });
      if (best === current) return;
      if (current) current.classList.remove('pulse');
      best.classList.add('pulse');
      current = best;
    }
    if (window.IntersectionObserver) {
      var io = new IntersectionObserver(function (list) {
        list.forEach(function (x) {
          seen = seen.filter(function (b) { return b !== x.target; });
          if (x.isIntersecting) seen.push(x.target);
        });
        choose();
      }, { rootMargin: '-60px 0px -80px 0px', threshold: 0.6 });
      all('.cta').forEach(function (b) { if (b !== bar && !b.classList.contains('cta-small')) io.observe(b); });

      var flow = new IntersectionObserver(function (l) { $('flow').classList.toggle('run', l[0].isIntersecting); });
      flow.observe($('flow'));

      if (!calm) {
        var rise = new IntersectionObserver(function (l) {
          l.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('in'); rise.unobserve(x.target); } });
        }, { rootMargin: '0px 0px -6% 0px' });
        all('.problems li,.card,.ads,.price,.faq details').forEach(function (el) {
          if (el.getBoundingClientRect().top > innerHeight) { el.classList.add('rise'); rise.observe(el); }
        });
      }
    }
    choose();
  })();

  /* ---------- Step 1 fields ---------- */
  var CHALLENGES = ['Not enough new patients', 'Poor quality enquiries', 'Patients not turning up', 'No time to follow up', 'Low online presence', 'Ads did not work before', 'Managing appointments', 'Patients do not return', 'Other'];
  var CITIES = 'Agra,Ahmedabad,Ajmer,Aligarh,Amravati,Amritsar,Asansol,Aurangabad,Bareilly,Belagavi,Bengaluru,Bhavnagar,Bhilai,Bhiwandi,Bhopal,Bhubaneswar,Bikaner,Chandigarh,Chennai,Coimbatore,Cuttack,Dehradun,Delhi,Dhanbad,Dharmapuri,Dindigul,Durgapur,Erode,Faridabad,Firozabad,Gaya,Ghaziabad,Gorakhpur,Greater Noida,Guntur,Gurugram,Guwahati,Gwalior,Hosur,Howrah,Hubballi,Hyderabad,Imphal,Indore,Jabalpur,Jaipur,Jalandhar,Jammu,Jamnagar,Jamshedpur,Jhansi,Jodhpur,Kakinada,Kalaburagi,Kannur,Kanpur,Karimnagar,Karur,Kochi,Kolhapur,Kolkata,Kollam,Kota,Kottayam,Kozhikode,Kumbakonam,Kurnool,Lucknow,Ludhiana,Madurai,Malappuram,Mangaluru,Meerut,Moradabad,Mumbai,Mysuru,Nagercoil,Nagpur,Namakkal,Nanded,Nashik,Navi Mumbai,Nellore,Nizamabad,Noida,Palakkad,Panaji,Patiala,Patna,Prayagraj,Puducherry,Pune,Raipur,Rajahmundry,Rajkot,Ranchi,Rourkela,Saharanpur,Salem,Sangli,Shillong,Shimla,Shivamogga,Siliguri,Solapur,Srinagar,Surat,Thane,Thanjavur,Thiruvananthapuram,Thoothukudi,Thrissur,Tiruchirappalli,Tirunelveli,Tirupati,Tiruppur,Udaipur,Ujjain,Vadodara,Varanasi,Vellore,Vijayawada,Visakhapatnam,Warangal'.split(',');
  var addOption = function (c) { var o = document.createElement('option'); o.value = c; $('cities').appendChild(o); };
  CITIES.forEach(addOption);

  var TEXT = ['name', 'organization', 'city', 'tel', 'email', 'visits', 'appointments', 'records', 'challengeOther'];
  var ORDER = ['name', 'organization', 'city', 'tel', 'email', 'visits', 'appointments', 'records', 'challenges', 'challengeOther', 'needs', 'consent'];

  function cleanPhone(v) {
    var d = String(v || '').replace(/\D/g, '').replace(/^0+/, '');
    if (d.length === 12 && d.indexOf('91') === 0) d = d.slice(2);
    return /^[6-9]\d{9}$/.test(d) ? '+91' + d : '';
  }
  function autofilled(el) {
    try { return el.matches(':autofill'); } catch (e) {}
    try { return el.matches(':-webkit-autofill'); } catch (e) { return false; }
  }
  var chosen = function (name) { return all('input[name=' + name + ']:checked', $('step1')).map(function (i) { return i.value; }); };
  var val = function (id) { return $(id).value.trim(); };

  var CHECK = {
    name: function () { return val('name').length > 1 ? '' : 'Please enter your full name.'; },
    organization: function () { return val('organization').length > 1 ? '' : 'Please enter your clinic, hospital or business name.'; },
    city: function () { return val('city').length > 1 ? '' : 'Please enter your city.'; },
    tel: function () { return cleanPhone(val('tel')) ? '' : (val('tel') ? 'Please check this. We need a 10-digit mobile number.' : 'Please enter your WhatsApp number.'); },
    email: function () { return /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(val('email')) ? '' : (val('email') ? 'Please check your email address.' : 'Please enter your email.'); },
    visits: function () { return val('visits') ? '' : 'Please choose one option.'; },
    appointments: function () { return val('appointments') ? '' : 'Please choose one option.'; },
    records: function () { return val('records') ? '' : 'Please choose one option.'; },
    challenges: function () { return chosen('challenges').length ? '' : 'Please choose at least one.'; },
    challengeOther: function () { return chosen('challenges').indexOf('Other') < 0 || val('challengeOther') ? '' : 'Please tell us your challenge.'; },
    needs: function () { return chosen('needs').length ? '' : 'Please choose at least one.'; },
    consent: function () { return $('consent').checked ? '' : 'Please tick this box so we can contact you.'; }
  };
  function showError(key, msg) {
    var box = document.querySelector('[data-field=' + key + ']'), p = $(key + '-error');
    if (box) box.classList.toggle('bad', !!msg);
    if (p && p.textContent !== msg) p.textContent = msg;
    var el = $(key);
    if (el) { if (msg) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); }
  }
  function check(key) {
    var msg = CHECK[key]();
    // Some browsers hide autofilled values until the visitor taps. Never call those empty.
    if (msg && $(key) && $(key).value === '' && autofilled($(key))) msg = '';
    showError(key, msg);
    return !msg;
  }

  // Challenges dropdown
  var panel = $('challenges-panel'), multi = $('challenges');
  panel.innerHTML = CHALLENGES.map(function (c) { return '<label><input type="checkbox" name="challenges" value="' + c + '"><span>' + c + '</span></label>'; }).join('') +
    '<button type="button" class="multi-done">Done</button>';
  function openPanel(open) { panel.hidden = !open; multi.setAttribute('aria-expanded', String(open)); }
  multi.addEventListener('click', function () { openPanel(panel.hidden); if (panel.hidden) check('challenges'); });
  function closePanel() { openPanel(false); multi.focus(); check('challenges'); }
  panel.querySelector('.multi-done').addEventListener('click', closePanel);
  panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePanel(); });
  function drawChallenges() {
    var list = chosen('challenges');
    $('challenges-value').textContent = list.length ? list.length + ' chosen' : 'Choose one or more';
    $('challenges-tags').innerHTML = list.map(function (c) {
      return '<li><button type="button" data-remove="' + c + '" aria-label="Remove ' + c + '">' + c + '<svg class="i" aria-hidden="true"><use href="#i-x"/></svg></button></li>';
    }).join('');
    $('other-wrap').hidden = list.indexOf('Other') < 0;
  }
  $('challenges-tags').addEventListener('click', function (e) {
    var b = e.target.closest('[data-remove]');
    if (!b) return;
    all('input[name=challenges]').forEach(function (i) { if (i.value === b.getAttribute('data-remove')) i.checked = false; });
    drawChallenges(); saveForm(); check('challenges'); multi.focus();
  });

  function saveForm() {
    var f = {};
    TEXT.forEach(function (k) { f[k] = $(k).value; });
    f.challenges = chosen('challenges'); f.needs = chosen('needs'); f.consent = $('consent').checked;
    f.callPhone = $('callPhone').value;
    state.form = f;
    remember();
  }
  function fillForm() {
    var f = state.form;
    TEXT.concat('callPhone').forEach(function (k) { if (f[k]) $(k).value = f[k]; });
    ['challenges', 'needs'].forEach(function (n) {
      all('input[name=' + n + ']').forEach(function (i) { i.checked = (f[n] || []).indexOf(i.value) >= 0; });
    });
    $('consent').checked = !!f.consent;
    drawChallenges();
  }

  var saveSoon;
  function changed(e) {
    var n = e.target.name;
    if (n === 'challenges') { drawChallenges(); }
    if (document.querySelector('.bad[data-field="' + n + '"]')) check(n);
    if (n === 'needs' || n === 'consent' || n === 'challenges') check(n);
    clearTimeout(saveSoon);
    saveSoon = setTimeout(saveForm, 250);
  }
  $('step1').addEventListener('input', changed);
  $('step1').addEventListener('change', changed);
  TEXT.forEach(function (k) { $(k).addEventListener('blur', function () { check(k); }); });

  // The keyboard's Next key moves to the next field. It does not send the form.
  $('step1').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !e.target.matches('input[type=text],input[type=tel],input[type=email]')) return;
    e.preventDefault();
    var f = all('input,select,button', $('step1')).filter(function (x) { return x.offsetParent && x.tabIndex >= 0; });
    var n = f[f.indexOf(e.target) + 1];
    if (n) n.focus();
  });

  /* ---------- Saving the lead ---------- */
  function leadData() {
    var f = state.form;
    return {
      leadId: state.leadId, name: f.name, business: f.organization, city: f.city, whatsapp: f.tel, email: f.email,
      visits: f.visits, appointments: f.appointments, records: f.records, challenges: f.challenges, challengeOther: f.challengeOther,
      needs: f.needs, consent: f.consent, tracking: state.tracking || {}, trap: $('gs_ref_note').value
    };
  }
  var tries = 0, retryTimer, saving = null;
  function leadSaved() {
    state.pending = false; tries = 0; clearTimeout(retryTimer); remember();
    once('lead-' + state.leadId, function (id) { track('Lead', 'generate_lead', {}, id); });
  }
  function saveLead() {
    clearTimeout(retryTimer);
    var send = function () {
      return api('saveLead', { lead: leadData() }).then(leadSaved, function (err) {
        if (err.code === 'invalid') { state.pending = false; remember(); throw err; }
        retryTimer = setTimeout(function () { if (state.pending) saveLead().catch(function () {}); }, [3, 8, 20, 45, 90][Math.min(tries++, 4)] * 1000);
        throw err;
      });
    };
    // One save at a time, so an older copy can never land on top of a newer one.
    saving = saving ? saving.then(send, send) : send();
    return saving;
  }
  addEventListener('online', function () { if (state.pending) saveLead().catch(function () {}); });
  addEventListener('pagehide', function () {
    if (state.pending && S.backendUrl && navigator.sendBeacon) navigator.sendBeacon(S.backendUrl, JSON.stringify({ action: 'saveLead', lead: leadData() }));
  });

  function busy(btn, on, text) {
    var use = btn.querySelector('.arrow use');
    if (on) {
      btn.setAttribute('aria-busy', 'true');
      use.setAttribute('href', '#i-loader-circle');
      if (text) $('live').textContent = text;
    } else {
      btn.removeAttribute('aria-busy');
      use.setAttribute('href', '#i-arrow-right');
    }
  }

  $('step1').addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('next').getAttribute('aria-busy')) return;
    var bad = ORDER.filter(function (k) { return !check(k); });
    if (bad.length) { focusError(bad[0]); $('live').textContent = bad.length + (bad.length === 1 ? ' detail needs' : ' details need') + ' your attention.'; return; }
    saveForm();
    state.pending = true;
    remember();
    busy($('next'), true, 'Saving your details');
    loadSlots();
    var wait = new Promise(function (ok) { setTimeout(ok, 9000); });
    Promise.race([saveLead(), wait]).catch(function (err) {
      if (err.code !== 'invalid') return;
      var keys = Object.keys(err.fields || {}).filter(function (k) { return ORDER.indexOf(k) >= 0; });
      if (!keys.length) return;
      keys.forEach(function (k) { showError(k, err.fields[k]); });
      return keys[0];
    }).then(function (badKey) {
      busy($('next'), false);
      if (badKey) { focusError(badKey); return; }
      openStep2(true);
    });
  });
  function focusError(key) {
    var box = document.querySelector('[data-field=' + key + ']');
    var el = key === 'needs' ? box.querySelector('input') : $(key);
    el.focus({ preventScroll: true });
    bringIntoView(box, true);
  }

  /* ---------- Moving between views ---------- */
  function show(name, move) {
    view = name;
    $('step1').hidden = name !== 'step1';
    $('step2').hidden = name !== 'step2';
    $('done').hidden = name !== 'done';
    $('progress').hidden = name === 'done';
    var n = name === 'step2' ? 2 : 1;
    $('progress').setAttribute('aria-valuenow', n);
    $('progress').setAttribute('aria-valuetext', 'Step ' + n + ' of 2');
    $('progress-text').textContent = 'Step ' + n + ' of 2';
    $('progress-bar').style.transform = 'scaleX(' + n / 2 + ')';
    if (move) {
      $({ step1: 'h-step1', step2: 'h-step2', done: 'h-done' }[name]).focus({ preventScroll: true });
      bringIntoView($('formcard'), true);
    }
  }
  function openStep2(move) {
    state.step = 2;
    remember();
    var n = state.form.name.trim();
    $('hello').textContent = 'Hello ' + n + ', choose a time that suits you.';
    if (!$('callPhone').value) $('callPhone').value = cleanPhone(state.form.tel) || state.form.tel;
    show('step2', move);
    loadRazorpay();
    if (!days) loadSlots();
  }
  $('back').addEventListener('click', function () {
    if (locked || paidNoSlot) return;
    state.step = 1;
    remember();
    show('step1', true);
  });

  /* ---------- Step 2: times ---------- */
  // India time is always UTC+5:30, whatever the phone is set to.
  var ist = function (ms) { return new Date(ms + 330 * MIN); };
  var DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function timeText(ms) {
    var d = ist(ms), h = d.getUTCHours(), m = d.getUTCMinutes();
    return (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' AM' : ' PM');
  }
  function dateText(ms) { var d = ist(ms); return LONG[d.getUTCDay()] + ', ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); }

  var slotsLoading = null;
  function loadSlots() {
    if (slotsLoading) return slotsLoading;
    if (!days) $('times').innerHTML = '<span class="sr">Loading free times</span><div class="loading">' + new Array(7).join('<i></i>') + '</div>';
    slotsLoading = api('getSlots', {}).then(function (d) {
      days = d.days;
      if (d.fee && !paidNoSlot) { $('pay-fee').textContent = $('sum-fee').textContent = window.GS_INR(d.fee); }
      drawDates();
    }, function () {
      if (days) return;
      $('dates').innerHTML = '';
      $('times').innerHTML = '<div class="notice warn"><b>We could not load the free times</b>Your details are safe on this device. Please try again, or message us on WhatsApp and we will book your call.<br><button type="button" class="btn2" id="slots-retry">Try again</button> <a class="btn2" target="_blank" rel="noopener" href="' + waLink('Hello, I want to book a 1-1 call.') + '">WhatsApp us</a></div>';
      $('slots-retry').addEventListener('click', loadSlots);
    }).then(function () { slotsLoading = null; });
    return slotsLoading;
  }

  function drawDates() {
    var open = days.filter(function (d) { return d.slots.length; });
    if (pick.start && !days.some(function (d) { return d.slots.indexOf(pick.start) >= 0; })) pick.start = 0;
    if (!open.some(function (d) { return d.day === pick.day; })) pick.day = open.length ? open[0].day : '';
    $('dates').innerHTML = days.map(function (d) {
      var p = d.day.split('-').map(Number), wd = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(), off = !d.slots.length;
      return '<label class="date' + (off ? ' off' : '') + '"><input type="radio" name="day" value="' + d.day + '"' + (off ? ' disabled' : '') + (d.day === pick.day ? ' checked' : '') +
        ' aria-label="' + LONG[wd] + ' ' + p[2] + ' ' + MON[p[1] - 1] + (off ? ', no free times' : '') + '"><span aria-hidden="true">' + DAY[wd] + '</span><b aria-hidden="true">' + p[2] + '</b><span aria-hidden="true">' + (off ? 'No slots' : MON[p[1] - 1]) + '</span></label>';
    }).join('');
    // Weekly holidays say "Closed" instead.
    days.forEach(function (d, i) {
      var p = d.day.split('-').map(Number), wd = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay() || 7;
      if (!d.slots.length && (S.callDays || []).indexOf(wd) < 0) $('dates').children[i].lastChild.textContent = 'Closed';
    });
    drawTimes();
  }
  function drawTimes() {
    var d = (days || []).filter(function (x) { return x.day === pick.day; })[0];
    if (!d) {
      $('times').innerHTML = '<div class="notice warn"><b>No free times in the next ' + (days || []).length + ' days</b>Please message us on WhatsApp and we will find a time for you.<br><a class="btn2" target="_blank" rel="noopener" href="' + waLink('Hello, I want to book a 1-1 call.') + '">WhatsApp us</a></div>';
      drawSummary();
      return;
    }
    var hour = function (t) { return ist(t).getUTCHours(); };
    $('times').innerHTML = [['Morning', 0, 12], ['Afternoon', 12, 17], ['Evening', 17, 24]].map(function (g) {
      var list = d.slots.filter(function (t) { return hour(t) >= g[1] && hour(t) < g[2]; });
      return list.length ? '<h3>' + g[0] + '</h3><div class="slots">' + list.map(function (t) {
        return '<label class="time"><input type="radio" name="slot" value="' + t + '"' + (t === pick.start ? ' checked' : '') + '><span>' + timeText(t) + '</span></label>';
      }).join('') + '</div>' : '';
    }).join('');
    drawSummary();
  }
  function drawSummary() {
    $('sum-date').textContent = pick.start ? dateText(pick.start) : 'Not chosen yet';
    $('sum-time').textContent = pick.start ? timeText(pick.start) + ' India time' : 'Not chosen yet';
    $('sum-type').textContent = pick.type ? (pick.type === 'Video call' ? 'Video call (Google Meet)' : 'Phone call') : 'Not chosen yet';
  }
  function setErr(id, msg) { $(id).textContent = msg; }

  $('step2').addEventListener('change', function (e) {
    var t = e.target;
    if (t.name === 'callType') { pick.type = t.value; $('phone-wrap').hidden = t.value !== 'Phone call'; setErr('type-error', ''); drawSummary(); }
    if (t.name === 'day') { pick.day = t.value; pick.start = 0; drawTimes(); }
    if (t.name === 'slot') { pick.start = Number(t.value); setErr('time-error', ''); hideNotice(); drawSummary(); }
    if (t.name === 'callPhone') { saveForm(); checkCallPhone(); }
  });
  function checkCallPhone() {
    var ok = pick.type !== 'Phone call' || !!cleanPhone($('callPhone').value);
    setErr('callPhone-error', ok ? '' : 'Please enter a 10-digit mobile number.');
    $('phone-wrap').classList.toggle('bad', !ok);
    return ok;
  }

  /* ---------- Step 2: hold and pay ---------- */
  var razorpayReady = null;
  function loadRazorpay() {
    if (window.Razorpay) return Promise.resolve();
    if (!razorpayReady) {
      razorpayReady = new Promise(function (ok, no) {
        var s = document.createElement('script');
        s.src = 'https://checkout.razorpay.com/v1/checkout.js';
        s.async = true;
        s.onload = ok;
        s.onerror = function () { razorpayReady = null; s.remove(); no({ code: 'network' }); };
        document.head.appendChild(s);
      });
      razorpayReady.catch(function () {});
    }
    return razorpayReady;
  }

  function notice(title, text, warn, button, onTap) {
    var n = $('notice');
    n.className = 'notice' + (warn ? ' warn' : '');
    n.textContent = '';
    var b = document.createElement('b');
    b.textContent = title;
    n.appendChild(b);
    n.appendChild(document.createTextNode(text));
    if (button) {
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn2'; btn.textContent = button; btn.id = 'notice-btn';
      btn.addEventListener('click', onTap);
      n.appendChild(document.createElement('br'));
      n.appendChild(btn);
    }
    n.hidden = false;
    bringIntoView(n, true);
  }
  function hideNotice() { if (!locked && !paidNoSlot) $('notice').hidden = true; }

  $('step2').addEventListener('submit', function (e) { e.preventDefault(); pay(); });

  function pay() {
    if (locked || $('pay').getAttribute('aria-busy')) return;
    if (!pick.type) { setErr('type-error', 'Please choose a video call or a phone call.'); goTo(document.querySelector('input[name=callType]'), $('type-group')); return; }
    if (!checkCallPhone()) { goTo($('callPhone'), $('phone-wrap')); return; }
    if (!pick.start) {
      setErr('time-error', 'Please choose a time.');
      goTo(document.querySelector('input[name=slot]') || $('back'), $('times'));
      return;
    }
    busy($('pay'), true, 'Checking that your time is still free');
    var choice = { start: pick.start, callType: pick.type, callPhone: $('callPhone').value };
    var ask = paidNoSlot
      ? api('chooseNewSlot', Object.assign({ leadId: state.leadId, orderId: state.order.orderId }, choice))
      : Promise.all([api('holdSlot', Object.assign({ lead: leadData() }, choice)), loadRazorpay()]).then(function (r) { return r[0]; });
    ask.then(function (d) {
      busy($('pay'), false);
      if (state.pending) leadSaved(); // holdSlot saves the lead too.
      if (settled(d)) return;
      state.order = { orderId: d.orderId, start: d.start, until: Date.now() + d.holdSeconds * 1000 };
      remember();
      openCheckout(d);
    }, function (err) {
      busy($('pay'), false);
      if (err.code === 'slot_taken') {
        pick.start = 0;
        notice('That time was just taken', paidNoSlot ? 'Please choose another time. You will not pay again.' : 'Please choose another time. You have not been charged.', true);
        loadSlots();
      } else {
        notice('Please try again', (err.message || 'Your internet may be slow, so we could not continue.') + (paidNoSlot ? ' Your payment is safe.' : ' You have not been charged.'), true, 'Try again', pay);
      }
    });
  }

  function openCheckout(d) {
    var f = state.form, over = false;
    var rzp = new window.Razorpay({
      key: d.keyId, amount: d.amount, currency: d.currency, order_id: d.orderId,
      name: S.businessName, description: '15-minute 1-1 call, ' + timeText(d.start),
      prefill: { name: f.name, email: f.email, contact: cleanPhone(f.tel) },
      theme: { color: '#1B6E70' },
      timeout: Math.max(60, d.holdSeconds),
      retry: { enabled: true },
      handler: function (r) {
        over = true;
        state.order.payment = { paymentId: r.razorpay_payment_id, signature: r.razorpay_signature };
        remember();
        confirmPayment(0);
      },
      modal: { confirm_close: true, ondismiss: function () { if (!over) notPaid(); } }
    });
    rzp.on('payment.failed', function () {
      api('paymentFailed', { leadId: state.leadId, orderId: d.orderId }).catch(function () {});
    });
    rzp.open();
  }

  /** The visitor closed the payment window. The time stays held, and we quietly check if a payment came through. */
  function notPaid() {
    var o = state.order;
    if (o.until - Date.now() > 90000) {
      notice('Payment not completed', 'We are holding ' + timeText(o.start) + ' for you until ' + timeText(o.until) + '. If you did pay, please wait a moment while we check.', true, 'Try again', pay);
    } else {
      notice('Your time was released', 'The payment was not completed in time. Please choose a time again.', true);
      loadSlots();
    }
    [2, 8, 20, 45].forEach(function (s) {
      setTimeout(function () {
        if (locked || view !== 'step2' || state.order !== o || $('pay').getAttribute('aria-busy') || document.querySelector('.razorpay-container[style*="display: block"]')) return;
        api('bookingStatus', { leadId: state.leadId, orderId: o.orderId }).then(settled, function () {});
      }, s * 1000);
    });
  }

  function lock(on) {
    locked = on;
    $('pay').disabled = on;
    $('back').hidden = on || paidNoSlot;
  }

  /** Asks the server to check the payment. Keeps trying, and never asks the visitor to pay again. */
  function confirmPayment(n) {
    var o = state.order;
    lock(true);
    notice('Payment received', n < 5 ? 'We are confirming your call. Please keep this page open. Do not pay again.'
      : 'This is taking longer than usual. Your payment is safe, so do not pay again. We will email your invite as soon as it is confirmed. You can also WhatsApp us on ' + S.phoneDisplay + '.', n >= 5);
    var ask = n === 0 || n % 2 === 0
      ? api('confirmBooking', { leadId: state.leadId, orderId: o.orderId, paymentId: o.payment.paymentId, signature: o.payment.signature })
      : api('bookingStatus', { leadId: state.leadId, orderId: o.orderId });
    ask.then(function (d) { if (!settled(d)) throw d; }).catch(function (err) {
      if (err && (err.code === 'bad_signature' || err.code === 'not_found')) n = Math.max(n, 5);
      if (n < 40) setTimeout(function () { confirmPayment(n + 1); }, Math.min(3000 + n * 2000, 30000));
    });
  }

  /** Shows the right screen when the booking has reached a final state. */
  function settled(d) {
    if (d.state === 'confirmed') { booked(d); return true; }
    if (d.state === 'needs_slot') {
      state.order = { orderId: d.orderId };
      remember();
      paidNoSlot = true;
      lock(false);
      pick.start = 0;
      $('pay').querySelector('.t').textContent = 'Confirm My New Time';
      $('sum-fee').textContent = 'Already paid';
      notice('Your payment is safe', 'That time is no longer free. Please choose another time. You will not pay again.', true);
      loadSlots();
      return true;
    }
    if (d.state === 'duplicate') {
      lock(true);
      notice('We received a second payment', 'You already have a booking with us. Our team has been told and will contact you about the extra payment.', true);
      return true;
    }
    return false;
  }

  /* ---------- Confirmation ---------- */
  function waLink(text) { return 'https://wa.me/' + S.phoneDigits + '?text=' + encodeURIComponent(text); }
  function booked(d) {
    var fee = Number(S.callFee) || 0;
    once('paid-' + d.orderId, function (id) {
      track('Schedule', 'schedule', {}, 's' + id);
      track('Purchase', 'purchase', { value: fee, currency: 'INR' }, id);
    });
    try { sessionStorage.setItem(BOOKED, JSON.stringify(d)); } catch (e) {}
    // Clear the answers from this device. A later enquiry starts as a new lead.
    clearTimeout(saveSoon); clearTimeout(retryTimer);
    store.del(KEY);
    state = { leadId: newLeadId(), step: 1, form: {}, pending: false, order: null, tracking: state.tracking };
    $('step1').reset(); $('step2').reset(); drawChallenges();
    locked = false; paidNoSlot = false;
    drawBooked(d);
    show('done', true);
  }
  function drawBooked(d) {
    var video = d.callType === 'Video call', end = d.start + d.callMinutes * MIN;
    $('done-date').textContent = dateText(d.start);
    $('done-time').textContent = timeText(d.start) + ' to ' + timeText(end) + ' India time';
    $('done-type').textContent = video ? 'Video call (Google Meet)' : 'Phone call';
    $('done-where-label').textContent = video ? 'Meet link' : 'We will call';
    var w = $('done-where');
    w.textContent = '';
    if (video && /^https:\/\//.test(d.meet)) {
      var a = document.createElement('a');
      a.href = d.meet; a.textContent = d.meet.replace('https://', ''); a.target = '_blank'; a.rel = 'noopener';
      w.appendChild(a);
    } else {
      w.textContent = video ? 'In your email invite' : d.phone;
    }
    var stamp = function (ms) { return new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, ''); };
    $('add-cal').href = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('1-1 call with ' + S.businessName) +
      '&dates=' + stamp(d.start) + '/' + stamp(end) + '&details=' + encodeURIComponent(video ? 'Join: ' + (d.meet || 'see your email invite') : 'We will call you on ' + d.phone);
    $('done-wa').href = waLink('Hello, I have booked a 1-1 call for ' + dateText(d.start) + ' at ' + timeText(d.start) + '.');
  }

  /* ---------- Start ---------- */
  fillForm();
  var last = null;
  try { last = JSON.parse(sessionStorage.getItem(BOOKED)); } catch (e) {}
  if (last && last.start > Date.now() && !state.form.name) {
    drawBooked(last);
    show('done');
  } else if (state.step === 2 && state.form.name) {
    openStep2(false);
    if (state.order && state.order.payment) confirmPayment(0);
    else if (state.order) {
      // They may have paid and closed the page.
      api('bookingStatus', { leadId: state.leadId, orderId: state.order.orderId }).then(settled, function () {});
    }
  }
  if (state.pending) saveLead().catch(function () {});
  if (!S.backendUrl) console.warn('Setup needed: paste the Apps Script link into "backendUrl" in settings.js.');
  if (document.readyState === 'complete') loadTags(); else addEventListener('load', loadTags);
})();
