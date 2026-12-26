# Healthcare campaign: setup guide

This is for the page at `discover.growsparkconsulting.com/healthcare`.

You need about 45 minutes, your Google account, your Razorpay login, and your GitHub, Vercel and Hostinger logins.
Use **one** Google account for everything: the Sheet, the Calendar and the script.

Do the whole guide in Razorpay **Test Mode** first. Go live only after Part 6.

## Which files matter

| File | What it is |
|---|---|
| `site/healthcare/settings.js` | **The one file you edit**: prices, call hours, fee, links, tracking IDs. |
| `backend/healthcare/Code.gs` | The booking system. You paste it into Google Apps Script. |
| `backend/healthcare/appsscript.json` | A small settings file for Apps Script. |

## Part 1. Check your details

1. Open `site/healthcare/settings.js`.
2. Check the prices, GST line, call hours, refund rule and phone number.

To change this file later, open it on GitHub, press the pencil, edit, and press **Commit changes**. The page updates in about a minute.

## Part 2. Put the subdomain online (only once for all campaigns)

The code must be on GitHub first.

1. In Vercel, choose **Add New > Project** and import the repository. Keep every setting as it is and press **Deploy**.
2. In the new project, open **Settings > Domains** and add `discover.growsparkconsulting.com`.
3. Vercel shows a **CNAME** record. Copy its value.
4. In Hostinger, open **Domains > growsparkconsulting.com > DNS**. Add a record: Type `CNAME`, Name `discover`, and the value from Vercel. Do not change any other record.
5. Wait until Vercel shows the domain as valid. This can take a few minutes to a few hours.
6. Open `https://discover.growsparkconsulting.com/healthcare`. You should see the page.
7. Open `https://discover.growsparkconsulting.com/healthcare/settings.js`. You should see the text of the file.

## Part 3. Create the Sheet and get your IDs

1. Go to sheets.new. Name the Sheet `Doctor Leads`.
2. Look at its link: `docs.google.com/spreadsheets/d/`**`THIS LONG CODE`**`/edit`. Copy the long code. This is your **SHEET_ID**.
3. Open Google Calendar on a computer. Next to your calendar's name, choose the three dots, then **Settings and sharing**.
4. Scroll to **Integrate calendar** and copy the **Calendar ID**. For your main calendar, this is your Gmail address.
5. In the Razorpay dashboard, switch on **Test Mode**. Open **Account & Settings > API Keys** and generate a key. Copy the **Key ID** and **Key Secret**. The secret is shown only once.

## Part 4. Add the booking system

1. In your Sheet, choose **Extensions > Apps Script**.
2. Delete the text you see. Paste everything from `backend/healthcare/Code.gs`. Save.
3. Choose **Project Settings** (the gear icon). Tick **Show "appsscript.json" manifest file in editor**.
4. Go back to the **Editor**, open `appsscript.json`, and replace its text with `backend/healthcare/appsscript.json`. Save. This also switches on the Google Calendar service.
5. In **Project Settings**, go to **Script Properties** and add these six. Type the names exactly.

| Property | Value |
|---|---|
| `SHEET_ID` | From Part 3 |
| `CALENDAR_ID` | From Part 3 |
| `RAZORPAY_KEY_ID` | Starts with `rzp_test_` |
| `RAZORPAY_KEY_SECRET` | The secret. Never share it or put it in `settings.js`. |
| `OWNER_EMAIL` | Where you want booking notes and alerts |
| `SETTINGS_URL` | `https://discover.growsparkconsulting.com/healthcare/settings.js` |

6. In the **Editor**, choose `setup` from the function list and press **Run**.
7. Google asks for permission. Choose your account. If you see "Google hasn't verified this app", choose **Advanced**, then **Go to (project name)**. It is your own script.
8. Look at the log at the bottom. Every line should start with **OK**. If a line starts with **FIX**, correct that item and run `setup` again.

## Part 5. Connect the page

1. In Apps Script, choose **Deploy > New deployment**. Choose the gear icon, then **Web app**.
2. Set **Execute as** to **Me** and **Who has access** to **Anyone**. Press **Deploy**.
3. Copy the **Web app URL**. It ends in `/exec`.
4. Paste it next to `"backendUrl"` in `site/healthcare/settings.js` and save the change to GitHub.

**If you ever change Code.gs:** choose **Deploy > Manage deployments**, press the pencil, choose **New version**, and deploy. The link stays the same.

## Part 6. Test with your own accounts

Use Razorpay's test payment details from their website. No real money moves.

1. On an iPhone (Safari) and an Android phone (Chrome), tap every button. Each must open the keyboard on **Full name**.
2. Let the phone fill in your name, business, city, phone and email.
3. Finish step 1. Check that a row appears in the `Leads` tab before you pay.
4. Press **Back**, change the city, and submit again. The same row must change.
5. Add a busy event in your calendar tomorrow. That time must not be offered.
6. Open the page on two phones and choose the same time. Press Pay on both. Only one may continue.
7. Pay with the test details for a video call. Check for one calendar event, one invite, one updated row, and a Meet link. Do it again for a phone call.
8. Start a payment and close it. There must be no event. After about 15 minutes the time is offered again.
9. Open the page from a Facebook or Instagram message too, because most visitors will come through those apps.

## Part 7. Go live

1. In Razorpay, finish your business verification and switch to **Live Mode**. Generate live keys.
2. In **Payment capture** settings, choose automatic capture.
3. In Script Properties, change the two Razorpay values to the live ones. Run `setup` again. It should say **LIVE mode**.
4. Pay ₹99 once yourself, then refund it from the Razorpay dashboard.
5. Add your Meta Pixel ID and Google tag ID in `settings.js` and save it. In Meta Events Manager, keep **Automatic Advanced Matching** off, so form details are not sent.
6. Ask a lawyer or adviser to read the Privacy, Terms and Refund pages.

## Good to know

- **Changing hours, fee or prices:** edit `settings.js` and save it to GitHub. The booking system reads the same file within 10 minutes. If the file has a typing mistake, it keeps using the last good copy.
- **Blocking time:** add any event to your calendar and mark it **Busy**. All-day events are usually marked **Free**, so change them to **Busy** on holidays.
- **Slot times:** calls are 15 minutes with a 5-minute gap, so they start at 10:00, 10:20, 10:40 and so on.
- **Private notes:** the doctor's step 1 answers are emailed to you and kept in the Sheet. They are not in the calendar event, because the doctor can see everything there.
- **Needs attention:** you get an email if someone paid but their time was gone, paid twice, or your calendar did not respond.
- **Refunds:** make them in the Razorpay dashboard. The system never refunds by itself.
- **The Sheet:** you may add your own columns to the right in `Leads`. Do not rename, move or delete the existing columns, and do not edit the `Bookings (system)` tab.
- **Email limits:** a free Gmail account can send about 100 script emails a day. This affects only the notes to you, not the calendar invites.

## Photo and icon credits

Photos are from Unsplash under its free licence, which allows business use: Fotos (@fotospk), Usman Yousaf (@usmanyousaf) and Benyamin Bohlouli (@benyamin_bohlouli). Icons are from Lucide (ISC licence). Fonts are Inter and Inter Tight (Open Font License).
