# Watchpost

A small self-hosted uptime monitor with a public status page. It checks a list of URLs, keeps 90 days of history, logs incidents, and can send alerts to Telegram or a webhook. It is light enough for a Raspberry Pi.

![Status page, dark](docs/status-dark.png)

*Screenshots use demo data from `scripts/seed-demo.sql`. There is also a [light](docs/status-light.png) and a [mobile](docs/status-mobile.png) view.*

## How it works

| Part | Job |
|---|---|
| `app/` (Node, Express) | Checks each monitor on its own interval, records results, serves the JSON API |
| `db/` (Postgres) | Check results and incidents |
| `web/` (plain HTML, CSS, JS) | The status page, no build step |
| `nginx/` | Serves the page and passes API calls to the app |
| Cloudflare Tunnel (optional) | Public HTTPS address without opening a port |

- A monitor counts as down only after two failed checks in a row, so one dropped request is not an incident.
- The app container runs read-only, without Linux capabilities, and the page listens on localhost only.
- `scripts/deploy.sh` puts the previous image back if the new version does not come up healthy.
- `scripts/backup.sh` rejects dumps that are empty or cut short. `scripts/restore.sh` loads one back.

## Run it

```bash
cp .env.example .env          # set POSTGRES_PASSWORD
nano monitors.json            # the URLs to watch
docker compose up -d          # http://127.0.0.1:8080
```

With a Cloudflare Tunnel token in `.env`: `docker compose --profile tunnel up -d`.

## Deploying your own app

I also sell the [Small Server Deploy Kit](https://gumroad.com/l/azadv) ($19): a similar setup for your own app, with server setup, automatic HTTPS, rollback and backups. Watchpost itself is free and doesn't need it.

## Tests

```bash
cd app && npm install && npm test
```

## License

MIT
