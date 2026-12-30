# tg-gateway

The daily Telegram message: at each student's own learned hour it sends tomorrow's plan and the app
link. Separate from `telegram-report` (which still handles the bot conversation and `/report`) and
from `daily-nudge` (browser push, dormant).

- Cron: job `samir-telegram-gateway`, every 10 minutes, posts here with `x-gw-secret`.
- Secret: `app_config.tg_gateway_secret`.
- Dry run: `POST ?dry=1` returns the composed messages without sending. Add `&user=<uuid>` to narrow.
- Log: `tg_gateway_log`, keyed by chat and the student's own local date.
- Link line: every variant ends with the app address as an HTML anchor.
