# PromoRelay

Send an approved WhatsApp template to a spreadsheet of customers through the official WhatsApp Cloud API, then track delivery and handle opt-outs.

1. **Upload** a `.csv` or `.xlsx` list. Numbers are normalized to `91XXXXXXXXXX`. Duplicates, invalid numbers and opted-out people are removed.
2. **Pick a template** and map each variable (`{{customer_name}}` or `{{1}}`) to a column or to fixed text. Upload the header image if the template has one.
3. **Preview** the real message row by row, **send a test** to your own phone, and launch.
4. **Track** each message live (accepted, sent, delivered, read, failed). Replies are collected. Anyone who replies STOP or blocks your marketing in WhatsApp is added to the opt-out list automatically.

One Node service does everything: the API, the Meta webhooks, the send loop and the React UI. The send queue lives in MongoDB, so there's no Redis and a restart resumes where it stopped.

```
promorelay/
├── client/   React 19 + Vite + Tailwind (built into client/dist, served by the server)
├── server/   Express 5 + Mongoose; src/services/dispatcher.ts is the send loop
└── IMPLEMENTATION_PLAN.md
../render.yaml   Render Blueprint, at the repository root (rootDir: promorelay)
```

---

## 1. What you need from Meta

You need five values. Keep them out of git.

| Value | Where to find it |
|---|---|
| `META_WABA_ID` | developers.facebook.com → your app → WhatsApp → API Setup. Meta now labels it **Messaging account ID** (formerly "WhatsApp Business Account ID") |
| `META_PHONE_NUMBER_ID` | developers.facebook.com → your app → WhatsApp → API Setup → "Phone number ID" (not the phone number itself) |
| `META_ACCESS_TOKEN` | A **permanent System User token** (the one on the API Setup page expires in 24 h). See below. |
| `META_APP_SECRET` | developers.facebook.com → your app → App settings → Basic → App secret |
| `META_WEBHOOK_VERIFY_TOKEN` | Any random string. Render generates one for you. |

**Permanent token:**
1. Go to business.facebook.com → Settings → Users → **System users** → Add, and choose the **Admin** role.
2. Click **Assign assets**: give it full control of your **app** and of your **WhatsApp account**.
3. Click **Generate token**, choose your app, set expiry to **Never**, and tick `whatsapp_business_messaging` and `whatsapp_business_management`.

## 2. Run it locally (optional)

```bash
cp server/.env.example server/.env   # fill in the values (MongoDB Atlas works for local too)
npm install
npm run dev                          # UI on http://localhost:5173, API on :5000
```

Production-like run: `npm run build && npm start`, then open http://localhost:5000.

## 3. Deploy for free (Render + MongoDB Atlas)

**a. Database: MongoDB Atlas M0 (free)**
1. Create an account at mongodb.com/atlas. Create a **Free (M0)** cluster on AWS **Mumbai** or **Singapore**.
2. Under **Database Access**, add a user with a long password.
3. Under **Network Access**, add `0.0.0.0/0`. Render's free plan has no fixed IP address, so the strong password is what protects the database.
4. Go to **Connect → Drivers** and copy the URI. Add the database name before the `?`:
   `mongodb+srv://user:pass@cluster0.xxxx.mongodb.net/promorelay?retryWrites=true&w=majority`

**b. Code: a private GitHub repo**
```bash
cd promorelay
git init && git add . && git commit -m "PromoRelay"
# create an empty PRIVATE repo on github.com, then:
git remote add origin https://github.com/<you>/promorelay.git
git branch -M main && git push -u origin main
```

**c. App: Render (free web service)**
1. On render.com, choose **New → Blueprint**, connect GitHub and pick the repo. Render reads `render.yaml` from the repository root; it must sit there, with `rootDir` pointing at the folder that holds this README.
2. Fill in `MONGODB_URI`, `APP_PASSWORD`, `META_WABA_ID`, `META_PHONE_NUMBER_ID`, `META_ACCESS_TOKEN` and `META_APP_SECRET`. `SESSION_SECRET` and `META_WEBHOOK_VERIFY_TOKEN` are generated for you.
3. Deploy. The first build takes a few minutes. Your app is then at `https://promorelay-xxxx.onrender.com`.
4. Open the app and sign in. The dashboard should show your business name and number under **Sending number**. If it shows an error, the token or phone number ID is wrong.

**d. Webhooks: delivery status, replies and STOP**
1. Go to developers.facebook.com → your app → **WhatsApp → Configuration → Webhook → Edit**:
   - Callback URL: `https://promorelay-xxxx.onrender.com/webhooks/whatsapp`
   - Verify token: the `META_WEBHOOK_VERIFY_TOKEN` value from Render's Environment tab
2. Under **Webhook fields**, subscribe to `messages` and `message_template_status_update`.
3. Connect the app to your WhatsApp account. This step is easy to miss, and without it no events arrive:
   ```bash
   curl -X POST "https://graph.facebook.com/v25.0/<META_WABA_ID>/subscribed_apps" \
     -H "Authorization: Bearer <META_ACCESS_TOKEN>"
   ```
4. Send a test from the app to your own phone and reply "hello". It should appear under **Replies** within seconds. If nothing arrives, set the Meta app to **Live** mode (App settings → Basic needs a privacy policy URL).

## 4. Free-tier behaviour

- **Render free sleeps after 15 minutes without traffic.** The next visit takes about a minute to wake it. Meta retries webhooks for up to 7 days, so statuses and STOPs aren't lost, but they can arrive late.
- **Large lists:** if more people are queued than your daily limit allows, the rest send automatically as the 24-hour window frees up. That only happens while the server is awake. To keep it awake, either add a free UptimeRobot monitor on `https://…onrender.com/healthz` every 5 minutes (750 free hours/month covers one service running all month), or switch to Render Starter ($7/month).
- **Memory:** free instances have 512 MB, which is plenty for lists of a few thousand rows. Split very large Excel files (tens of thousands of rows) before uploading.
- **MongoDB Atlas M0** holds 512 MB, roughly a few hundred thousand message records.

## 5. Settings

| Variable | Default | Meaning |
|---|---|---|
| `DAILY_UNIQUE_RECIPIENT_CAP` | 250 | Unique people per rolling 24 h. Match **WhatsApp Manager → Messaging limits**. Raise it after Business Verification. |
| `MAX_MESSAGES_PER_SECOND` | 20 | Send rate (Cloud API allows up to 80). |
| `DEFAULT_COUNTRY` | IN | Country assumed for numbers without a country code. |
| `COST_PER_MARKETING_MESSAGE` / `CURRENCY` | (unset) / INR | Shows a cost estimate before launch. Check Meta's current rate card. |
| `META_GRAPH_VERSION` | v25.0 | Graph API version. |
| `BUSINESS_NAME` / `CONTACT_EMAIL` | PromoRelay / (unset) | Shown on the public privacy policy at `/privacy`. Use `https://<your-app>.onrender.com/privacy` as the Meta app's **Privacy policy URL**. |

## 6. When something goes wrong

The app pauses a campaign, instead of failing every message, when Meta reports a problem that affects the whole account. The pause reason appears on the campaign page. Fix the cause, then click **Resume**.

| Code | Meaning | What to do |
|---|---|---|
| 190 | Token expired or invalid | Generate a System User token (section 1) and update `META_ACCESS_TOKEN` |
| 131042 | Payment problem | Add or fix the payment method in WhatsApp Manager |
| 132001 | Template not found in that language | Check the template is approved and the language code matches |
| 132015 / 132016 | Template paused or disabled for low quality | Wait, or edit and resubmit the template |
| 131048 | Spam rate limit | Stop and review list quality |
| 131030 | Recipient not on the test number's allowed list | You're sending from Meta's test number. Add the recipient under API Setup → To → Manage phone number list, or switch to your real number |
| 131026 | Undeliverable (not on WhatsApp, or old app) | Nothing; that row fails |
| 131049 | Meta limited marketing messages to that person | Try them again in a few days, not straight away |
| 131050 | Person stopped your marketing messages | Added to opt-outs automatically |

Excel's old `.xls` format isn't supported. Save the file as `.xlsx` or `.csv`.
