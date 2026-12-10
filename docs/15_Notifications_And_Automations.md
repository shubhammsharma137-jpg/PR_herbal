# Notifications and automations

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED · domain.js:135–177,334–338,625–721; server.js:58–66,120,188.** Notifications append per user/key and newest 100 appear in the projection. Job evaluation runs on authenticated API requests and via a scheduled Worker handler if invoked. A deployed unattended scheduler was not verified. Follow-up summary and report reminders are in-app.

| Event | Recipient | Timing and effect |
|---|---|---|
| Lead inactivity | Sales owner | Once per activity timestamp at >=25 days; recall at >=30 days with audit |
| Daily report due | Active Sales except approved leave | On workday evaluation >=17:30 IST if missing |
| Missing report | Active Admin | Workday >=18:00 IST |
| Overdue lead summary | Active Admin | >=18:00 IST; unrecalled follow-ups before now |
| Sales performance | Active Admin | Workday >=19:00 IST; submitted/eligible |
| Order stages | Related Sales and relevant department recipients selected by helper | On confirmation/approval/stage/courier/delivery transitions |
| Incoming IndiaMART | Assigned Sales scope | Durable lead and audit subject to provider payload validation |
 
**UNVERIFIED.** Hosted cron, provider retries and IndiaMART entitlement. Direct WhatsApp links open the associated client and do not imply Business API message synchronization. Calling uses dialer/request paths; native Android, recording, transcription, SMS and email delivery are not established as operating features.

**RECOMMENDED.** Independently schedule recurring IST duties even with no interactive sessions. Persist run keys, outbox delivery, bounded retry and alerting. Replay approved missed workday jobs deliberately and prevent duplicate notifications.
