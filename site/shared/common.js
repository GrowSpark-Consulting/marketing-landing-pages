/* Puts the values from settings.js into the page. Used by every page. */
(function () {
  'use strict';
  var S = window.GS_SETTINGS || {};
  var inr = function (n) { return '₹' + Number(n).toLocaleString('en-IN'); };
  var each = function (sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); };

  each('[data-set]', function (el) {
    var v = S[el.getAttribute('data-set')];
    if (v === undefined || v === '') return;
    var text = typeof v === 'number' ? inr(v) : String(v);
    if (el.textContent !== text) el.textContent = text;
  });
  // Blocks that depend on a detail which may not be filled in yet.
  each('[data-show-if]', function (el) { el.hidden = !S[el.getAttribute('data-show-if')]; });
  each('[data-hide-if]', function (el) { el.hidden = !!S[el.getAttribute('data-hide-if')]; });

  var links = {
    tel: 'tel:+' + S.phoneDigits,
    mail: 'mailto:' + S.email,
    wa: 'https://wa.me/' + S.phoneDigits,
    privacy: S.privacyLink, terms: S.termsLink, refund: S.refundLink
  };
  each('[data-link]', function (el) {
    var href = links[el.getAttribute('data-link')];
    if (href) el.setAttribute('href', href);
  });
  window.GS_INR = inr;
})();
