# PromoRelay: Implementation Plan (revised 8 Dec 2026)

Single-operator tool to send approved WhatsApp Cloud API templates to a spreadsheet of opted-in customers of **my own business**, with live delivery tracking and automatic opt-outs. Hosted on free tiers.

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
| `GET /api/overview`, `/api/usage`, `/api/config` | Dashboard, 24 h usage, settings |
| `GET /api/templates[?refresh=1]` | Parsed templates with fields to map |
| `POST /api/media` | Upload header media to Meta, returns media id |
| `POST /api/campaigns/inspect` | Parse file, guess phone column, classify rows |
| `POST /api/send-test` | Send one message to your own number |
| `POST /api/campaigns` | Create campaign (multipart: `file` + `payload`); `payload.dryRun` returns counts only |
| `GET /api/campaigns/:id`, `/messages`, `/export` | Detail, paged messages, CSV report |
| `POST /api/campaigns/:id/pause\|resume\|cancel` | Controls |
| `GET/POST /api/opt-outs`, `DELETE /api/opt-outs/:id` | Suppression list |
| `GET /api/replies` | Inbound messages |
| `GET/POST /webhooks/whatsapp` | Meta verification and events |

## Status

- Built: everything above.
- Tested: 68 end-to-end checks against a fake Graph API and in-memory MongoDB, plus a manual browser walkthrough of the full wizard. Not yet tested against the real Meta API; the first real step is a test send from the deployed app.

## Next (not built)

1. **Reply from the app** inside the 24-hour customer service window (free-form text), since the Cloud API number can't be used from the WhatsApp phone app.
2. **Scheduled sends** (pick a start time).
3. **Marketing Messages API for WhatsApp** (formerly MM Lite) for marketing templates; Meta claims better delivery. Same templates, different endpoint.
4. **Multiple businesses**: only if this becomes a service for other businesses. Each client then needs their own WhatsApp Business Account (Tech Provider + Embedded Signup); store WABA id, phone number id and token per client.
