# PromoRelay: Implementation Plan (revised 9 Dec 2026)

Single-operator tool to send approved WhatsApp Cloud API templates to spreadsheets of opted-in customers, with live delivery tracking and automatic opt-outs. Started for **my own business**; since 9 Dec 2026 it also sends for **client businesses**, each from its own WhatsApp number (organizations). Hosted on free tiers.

## Decisions (and why they changed from the first draft)

| Topic | First draft | Now | Why |
|---|---|---|---|
| Hosting | Vercel (UI) + Render (API) + Redis | **One Render web service** serving UI, API, webhooks and the send loop | Vercel Hobby forbids commercial use; one service means no CORS and one URL |
| Queue | Redis + BullMQ | **MongoDB is the queue** (`CampaignMessage.status = QUEUED`) with an in-process loop | Render's free Redis loses data on restart and has no free background workers; hundreds of messages a day don't need BullMQ |
| Database | MongoDB | MongoDB Atlas M0 (free) | — |
| Template variables | `{{1}}`, `{{2}}` only | **Named and positional**; named params sent with `parameter_name` | `lab_booking_launch_v1` uses `{{headline}}`, `{{customer_name}}`, `{{offer_details}}` |
| Header media | Optional URL | **Required for media templates**: uploaded once to Meta (media id, 30 days) or an https link | Meta doesn't reuse the sample image submitted for approval |
| `.xls` files | exceljs | **Rejected with a clear message**; `.xlsx` and `.csv` only | exceljs can't read the legacy binary format |
| Auth | None | **Password login**, HMAC-signed httpOnly cookie, rate-limited | The app holds the Meta token and is public on the internet |
| Failures | Retry 429/5xx; fail 131049/131026 | Classified by **Meta error code**: retry (130429, 131000, 131056, 5xx, network), **pause campaign** (190, 131042, 132015/6, 132001, 131048, 368…), fail one recipient (everything else) | Account-level errors would otherwise fail the whole list one message at a time |
| Async failures | Not covered | Status webhooks carry 131026/131049/131050; **131050 adds to opt-outs** | A 200 from the send API only means "accepted" |
| Opt-out detection | Text "STOP" | Text **and quick-reply button taps** (`type: button`), plus START to opt back in; bsuid stored | Marketing opt-out buttons arrive as button messages; username users may have no phone in webhooks |
| Stats | `$inc` counters | **Aggregated from message statuses** on read | Counters can't drift; statuses move forward only (`statusRank`) |
| Daily cap | Checked at creation | **Checked every batch**; extra recipients wait and send automatically when the 24 h window frees up | Lists larger than the limit drip out instead of being rejected |

### Organizations (added 9 Dec 2026)

| Topic | Decision | Why |
|---|---|---|
| Tenancy | **Organization** = one WhatsApp Business Account + one phone number + its token and app secret. `orgId` on campaigns, messages, contacts and replies; every API route is `/api/orgs/:orgId/...` and checks the record belongs to that organization | Clients send under their own name and number; their opt-outs, replies and limits must never mix |
| Connecting a client | **Manual**: I set up a Meta app and System User token in the client's own Business portfolio and paste WABA id, phone number id, token and app secret. Checked with Meta before saving (number readable, number belongs to that WABA, templates readable, app secret via `appsecret_proof`) | Embedded Signup needs Tech Provider status and App Review; not worth it for a handful of clients |
| Secrets | Token and app secret **encrypted at rest** (AES-256-GCM, key derived from `SESSION_SECRET` with HKDF); the browser only sees the last 4 characters of the token | The database holds credentials for several businesses |
| Webhooks | **One callback URL and one verify token** for every organization. Events are routed by the WABA id in `entry[].id`; a request is accepted only if the signature matches the app secret of an organization named in it, and statuses only touch that organization's messages | No per-client URL to manage; one client's app can't write into another's data |
| Linking | PromoRelay calls `POST /{WABA}/subscribed_apps` when an organization is created or its IDs/token change | The step most often missed during setup |
| Daily limit | **Per organization** (each number has its own Meta messaging limit); organizations send side by side and one waiting on its limit doesn't block others | Matches how Meta enforces limits |
| Migration | On start, if there are no organizations and `META_*` are set, they become the first organization; records without `orgId` are assigned to the first organization; one-business unique indexes on contacts are dropped. Safe to run on every start | The existing deployment upgrades with no manual steps |
| Deleting | Only an organization **without campaigns** can be deleted (its opt-outs and replies go with it) | Sending history is never lost by accident |
| Addresses | UI pages live under `/o/<slug>`; the slug never changes, even on rename. Privacy page per organization at `/privacy/<slug>` | Bookmarks and the privacy URL in each Meta app keep working |
| Login | Still a single password (only I use it) | Client logins are a separate project |

## Architecture

```
Browser ──► Express (Render)
             ├── /api/*            password-protected JSON API
             ├── /webhooks/whatsapp  HMAC-verified Meta webhooks
             ├── /*                 React build (client/dist)
             └── dispatcher loop    every 1 s: next N QUEUED → Graph API → ACCEPTED/FAILED
                        │
                        ▼
                 MongoDB Atlas: campaigns, campaignmessages, contacts (opt-outs),
                 inboundmessages, webhookevents (14-day TTL), orphanstatuses (2-day TTL)
```

### Message lifecycle

`QUEUED → SENDING → ACCEPTED → SENT → DELIVERED → READ`, or `FAILED` / `SKIPPED`.

- Rows are skipped at creation when the number is invalid, a duplicate, opted out, missing a variable, or the filled message is longer than 1024 characters.
- A status webhook that arrives before the message id is saved is parked in `orphanstatuses` and applied once the id is stored.
- Messages caught mid-request by a restart are marked FAILED (code -1, "delivery unknown") rather than risking a duplicate send.
- A campaign pauses automatically after 25 consecutive recipient failures.

## API

| Method & path | Purpose |
|---|---|
| `POST /api/login`, `POST /api/logout`, `GET /api/session` | Auth |
| `GET /api/orgs`, `POST /api/orgs/check`, `POST /api/orgs` | List organizations, check credentials, create |
| `GET/PATCH /api/orgs/:orgId/settings`, `POST …/check`, `POST …/link`, `DELETE /api/orgs/:orgId` | Organization settings, re-check, re-link app, delete |

Everything below is under `/api/orgs/:orgId`:

| Method & path | Purpose |
|---|---|
| `GET /overview`, `/usage`, `/config` | Dashboard, 24 h usage, settings |
| `GET /templates[?refresh=1]` | Parsed templates with fields to map |
| `POST /media` | Upload header media to Meta, returns media id |
| `POST /campaigns/inspect` | Parse file, guess phone column, classify rows |
| `POST /send-test` | Send one message to your own number |
| `POST /campaigns` | Create campaign (multipart: `file` + `payload`); `payload.dryRun` returns counts only |
| `GET /campaigns/:id`, `/messages`, `/export` | Detail, paged messages, CSV report |
| `POST /campaigns/:id/pause\|resume\|cancel` | Controls |
| `GET/POST /opt-outs`, `DELETE /opt-outs/:id` | Suppression list |
| `GET /replies` | Inbound messages |

Public: `GET/POST /webhooks/whatsapp` (Meta verification and events, all organizations), `GET /privacy[/:slug]`, `GET /healthz`.

## Status

- Built: everything above.
- Live on Render since 8 Dec 2026 on Meta's test number: test campaign delivered, replies received.
- Tested: 163 end-to-end checks against a fake Graph API with three businesses and in-memory MongoDB. They cover migration of single-business data, keeping organizations apart, webhook routing and signatures, per-organization limits, settings, deleting, restarts, and a changed `SESSION_SECRET`. Also a browser walkthrough of creating, switching, settings and deleting organizations.

## Next (not built)

1. **Reply from the app** inside the 24-hour customer service window (free-form text), since the Cloud API number can't be used from the WhatsApp phone app.
2. **Scheduled sends** (pick a start time).
3. **Marketing Messages API for WhatsApp** (formerly MM Lite) for marketing templates; Meta claims better delivery. Same templates, different endpoint.
4. **Embedded Signup** (Tech Provider) so a client connects their own number by logging in to Facebook, instead of me setting up their Meta app and token.
5. **Client logins**: let a client see only their own organization.
