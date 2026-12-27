// ============================================================
//  GROW SPARK - HEALTHCARE LANDING PAGE SETTINGS
//  This is the only file you need to edit for everyday changes.
//
//  Rules:
//   1. Change only the text or number after the colon ( : ).
//   2. Keep every double quote and comma as it is.
//   3. Save the change to GitHub. The website updates by itself.
//      The booking system reads this same file within 10 minutes.
//   4. Never put the Razorpay SECRET key in this file.
// ============================================================
window.GS_SETTINGS = {

  // ----- Connection. Paste the Apps Script web app link here (ends in /exec)
  "backendUrl": "https://script.google.com/macros/s/AKfycbxE9mev2dOtEuanfTSi1pCzGaavsvrWBTr4gOHzRZqKDURmd3IGZ3x0fVSzpnDUr0oF/exec",

  // ----- Business details
  "businessName": "Grow Spark Consulting",
  "phoneDisplay": "+91 83040 49275",
  "phoneDigits": "918304049275",
  "email": "info@growsparkconsulting.com",

  // ----- The consultation call. Days: 1 = Monday ... 7 = Sunday. Times in 24-hour India time.
  "callFee": 99,
  "callDays": [1, 2, 3, 4, 5, 6],
  "callStart": "10:00",
  "callEnd": "19:00",
  "callHoursText": "Monday to Saturday, 10:00 AM to 7:00 PM",
  "callMinutes": 15,
  "gapMinutes": 5,
  "noticeHours": 2,
  "daysAhead": 14,
  "holdMinutes": 10,

  // ----- Prices, in rupees a month
  "offerOldPrice": 19999,
  "offerNewPrice": 9999,
  "growthOldPrice": 100000,
  "growthNewPrice": 79999,
  "minimumAdsBudget": 10000,

  // ----- GST line under the prices: "GST extra" or "Inclusive of GST". Hidden while empty.
  "gstLine": "Inclusive of GST",

  // ----- Refund and reschedule rule for the call. While empty, the pages ask visitors to contact you.
  "refundRule": "The call fee is not refundable. You can reschedule your call once for free. Please message or email us before your call time.",

  // ----- Ads tracking. Leave empty to switch off.
  "metaPixelId": "",
  "googleTagId": "",

  // ----- Links
  "privacyLink": "/healthcare/privacy",
  "termsLink": "/healthcare/terms",
  "refundLink": "/healthcare/refund"
};
