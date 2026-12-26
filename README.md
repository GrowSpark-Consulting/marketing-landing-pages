# Grow Spark marketing landing pages

All ad landing pages for **discover.growsparkconsulting.com**. Each campaign is one folder and one page address.

| Campaign | Address | Folder | Setup guide |
|---|---|---|---|
| Healthcare | `/healthcare` | `site/healthcare` | [docs/healthcare-setup.md](docs/healthcare-setup.md) |

The bare address, `discover.growsparkconsulting.com`, sends visitors to the main website.

## Folders

- `site/shared`: logo, fonts and a small script used by every campaign. A change here affects all pages.
- `site/<campaign>`: one campaign's page, design, photos, prices, settings and policy pages. A change here cannot break another campaign.
- `backend/<campaign>`: the booking system for that campaign. It runs in Google Apps Script, not on the website. Changing it here does nothing until it is pasted into Apps Script and deployed as a new version.
- `tests/<campaign>`: checks that run on a computer, with pretend Google and Razorpay accounts.

## Adding a campaign, for example real estate

1. Copy `site/healthcare` to `site/real-estate`. The folder name becomes the address: `/real-estate`.
2. In the new folder, change every `/healthcare/` link to `/real-estate/`.
3. In its `js/app.js`, rename the storage names that start with `gs_doctor`. All campaigns share one domain, so each needs its own.
4. Change the text, photos, form questions, prices and policy pages.
5. Copy `backend/healthcare` and `tests/healthcare` too. The form questions in `Code.gs` must match the new form.
6. Use a separate Google Sheet and Apps Script project for each campaign.
7. Add the campaign to the table above.

**If two campaigns share one calendar:** each sees the other's confirmed calls, but not its 10-minute payment holds. If two visitors pay for the same time in the same few minutes, the second is asked to choose another time without paying again.

## Preview and tests

Needs Node.js. No real money or account is used.

```
node tests/healthcare/preview.js
node --test tests/healthcare/backend.test.js
```

Then open http://localhost:4173/healthcare

## Never put in this repository

Razorpay secret keys, passwords, or lead data. Everything inside `site` is public.
