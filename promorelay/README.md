# PromoRelay

Send an approved WhatsApp template to a spreadsheet of customers through the official WhatsApp Cloud API, then track delivery and handle opt-outs.

1. **Upload** a `.csv` or `.xlsx` list. Numbers are normalized to `91XXXXXXXXXX`. Duplicates, invalid numbers and opted-out people are removed.
2. **Pick a template** and map each variable (`{{customer_name}}` or `{{1}}`) to a column or to fixed text. Upload the header image if the template has one.
3. **Preview** the real message row by row, **send a test** to your own phone, and launch.
4. **Track** each message live (accepted, sent, delivered, read, failed). Replies are collected. Anyone who replies STOP or blocks your marketing in WhatsApp is added to the opt-out list automatically.

**Organizations.** One PromoRelay can send for several businesses. Each organization is connected to its own WhatsApp Business Account and number (its own Meta app and token) and has its own templates, campaigns, replies, opt-out list and daily limit. Switch between them from the menu at the top of the sidebar. Every organization uses the same webhook address and verify token.

One Node service does everything: the API, the Meta webhooks, the send loop and the React UI. The send queue lives in MongoDB, so there's no Redis and a restart resumes where it stopped.

```
promorelay/
├── client/   React 19 + Vite + Tailwind (built into client/dist, served by the server)
├── server/   Express 5 + Mongoose; src/services/dispatcher.ts is the send loop
└── IMPLEMENTATION_PLAN.md
../render.yaml   Render Blueprint, at the repository root (rootDir: promorelay)
```

---

## 1. What you need from Meta (for each organization)

Each organization needs four values from **that business's own** Meta account. You type them into PromoRelay under **Create organization** (or the organization's **Settings**). They're checked with Meta before they're saved, and the token and secret are stored encrypted. Keep them out of git.

| Value | Where to find it |
|---|---|
| WhatsApp Business Account ID | developers.facebook.com → the app → Use cases → Customize → Step 1. Meta now labels it **Messaging account ID** |
| Phone number ID | Same page, "Phone Number ID" (not the phone number itself) |
| Access token | A **permanent System User token** (the one on the setup page expires in 24 h). See below. |
| App secret | The app → App settings → Basic → App secret |

**Permanent token:**
1. Go to business.facebook.com → Settings → Users → **System users** → Add, and choose the **Admin** role.
2. Click **Assign assets**: give it full control of the **app** and of the **WhatsApp account**.
3. Click **Generate token**, choose the app, set expiry to **Never**, and tick `whatsapp_business_messaging` and `whatsapp_business_management`.

The four `META_*` settings on the server are optional. If they're set when PromoRelay starts with no organizations, they become the first organization; after that they're ignored. (That's how a PromoRelay set up before organizations existed carries on: its number, campaigns, replies and opt-outs move into the first organization automatically.)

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
2. Fill in `MONGODB_URI` and `APP_PASSWORD`. `SESSION_SECRET` and `META_WEBHOOK_VERIFY_TOKEN` are generated for you. The `META_*` IDs, token and secret can be left empty (section 1).
3. Deploy. The first build takes a few minutes. Your app is then at `https://promorelay-xxxx.onrender.com`.
4. Open the app, sign in and create your first organization (section 4).

**Never change `SESSION_SECRET` after this.** It also encrypts the saved tokens: with a different one, every organization shows "token needs re-entering" until you paste its token and app secret again.

## 4. Adding a business (organization)

Do this once per business, in **that business's** Meta Business portfolio, so messages go out under its name and its number:

1. **In the business's Meta account:** create a Business app with the WhatsApp use case, add and verify its phone number, add a payment method in WhatsApp Manager, and create a permanent System User token (section 1). Templates are created in that business's WhatsApp Manager, and PromoRelay reads them from there.
2. **In PromoRelay:** sidebar menu → **Create organization**. Paste the four values, click **Check connection**, then **Create organization**. PromoRelay links the app to the WhatsApp account for you (Meta's `subscribed_apps`).
3. **Webhook:** in the business's Meta app → Use cases → Customize → Step 2. Production setup → **Configure Webhooks**, paste the **Callback URL** and **Verify token** shown in PromoRelay (the same for every organization), click Verify and save, and subscribe to `messages` and `message_template_status_update`.
4. **Publish:** App settings → Basic → **Privacy Policy URL**: paste the URL shown in PromoRelay (`/privacy/<organization>`), save, then **Publish** the app. Until it's published Meta sends no real delivery updates or replies.
5. Send a test to your own phone and reply "hello". It should appear under that organization's **Replies** within seconds.

All of this is also shown, with copy buttons, on the organization's **Settings** page.

## 5. Free-tier behaviour

- **Render free sleeps after 15 minutes without traffic.** The next visit takes about a minute to wake it. Meta retries webhooks for up to 7 days, so statuses and STOPs aren't lost, but they can arrive late.
- **Several organizations** share the one free service. Each has its own daily limit and they send side by side; one waiting on its limit doesn't hold up the others.
- **Large lists:** if more people are queued than an organization's daily limit allows, the rest send automatically as the 24-hour window frees up. That only happens while the server is awake. To keep it awake, either add a free UptimeRobot monitor on `https://…onrender.com/healthz` every 5 minutes (750 free hours/month covers one service running all month), or switch to Render Starter ($7/month).
- **Memory:** free instances have 512 MB, which is plenty for lists of a few thousand rows. Split very large Excel files (tens of thousands of rows) before uploading.
- **MongoDB Atlas M0** holds 512 MB, roughly a few hundred thousand message records.

## 6. Settings

Each organization's daily limit, privacy-page name and contact email are set on its **Settings** page. Server settings:

| Variable | Default | Meaning |
|---|---|---|
| `SESSION_SECRET` | (generated) | Signs the login cookie and encrypts saved tokens. Never change it once organizations exist. |
| `META_WEBHOOK_VERIFY_TOKEN` | (generated) | The verify token every organization's Meta app uses. Shown on each organization's Settings page. |
| `DAILY_UNIQUE_RECIPIENT_CAP` | 250 | Starting daily limit for new organizations (unique people per rolling 24 h). Change it per organization afterwards to match **WhatsApp Manager → Messaging limits**. |
| `MAX_MESSAGES_PER_SECOND` | 20 | Send rate (Cloud API allows up to 80). |
| `DEFAULT_COUNTRY` | IN | Country assumed for numbers without a country code. |
| `COST_PER_MARKETING_MESSAGE` / `CURRENCY` | (unset) / INR | Shows a cost estimate before launch. Check Meta's current rate card. |
| `META_GRAPH_VERSION` | v25.0 | Graph API version. |
| `META_WABA_ID`, `META_PHONE_NUMBER_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET` | (unset) | Optional: become the first organization on first start (section 1). |
| `BUSINESS_NAME` / `CONTACT_EMAIL` | (unset) | Name and privacy contact for that first organization. `/privacy` shows the first organization; every organization also has `/privacy/<organization>`. |

## 7. When something goes wrong

The app pauses a campaign, instead of failing every message, when Meta reports a problem that affects the whole account. The pause reason appears on the campaign page. Fix the cause, then click **Resume**.

| Code | Meaning | What to do |
|---|---|---|
| 190 | Token expired or invalid | Generate a System User token (section 1) and paste it in the organization's **Settings** |
| 131042 | Payment problem | Add or fix the payment method in WhatsApp Manager |
| 132001 | Template not found in that language | Check the template is approved and the language code matches |
| 132015 / 132016 | Template paused or disabled for low quality | Wait, or edit and resubmit the template |
| 131048 | Spam rate limit | Stop and review list quality |
| 131030 | Recipient not on the test number's allowed list | You're sending from Meta's test number. Add the recipient under Use cases → Customize → Step 1 → Recipient, or switch to a real number |
| 131026 | Undeliverable (not on WhatsApp, or old app) | Nothing; that row fails |
| 131049 | Meta limited marketing messages to that person | Try them again in a few days, not straight away |
| 131050 | Person stopped your marketing messages | Added to opt-outs automatically |

If an organization's webhooks are rejected (Render logs show 401s for `/webhooks/whatsapp`), its saved app secret doesn't match its Meta app: paste the right one in its Settings.

Excel's old `.xls` format isn't supported. Save the file as `.xlsx` or `.csv`.
