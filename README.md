# <picture><source media="(prefers-color-scheme: dark)" srcset="docs/github/header-dark.svg"><img src="docs/github/header-light.svg" alt="Groceries"></picture>

Created by Justin Baffico.

A shared grocery list for one household. It keeps stores and aisles in the order you walk them, remembers where every item belongs, plans the week's meals, and keeps working in the back of the store when the signal drops. Each phone keeps its own copy and syncs queued edits when it reconnects.

- **Try the demo:** [groceries-demo.baffico.me](https://groceries-demo.baffico.me) (sample list, no sign-up; your changes stay in your browser)
- **Project write-up:** [baffico.me/projects/groceries](https://baffico.me/projects/groceries/)
- **Host your own:** [SELF-HOSTING.md](SELF-HOSTING.md)

![Three phone screens: the aisle-sorted list, the item picker, and the meal planner](docs/screenshots/phones-shopping.webp)

## What it does

- **Aisle order.** Items appear in the order you walk the store. Add something new once, pick its aisle, and it goes there every time after.
- **Meal planning.** Pick this week's meals and their ingredients land on the list, tagged with the meal that needs them. Meals you haven't made in a while float to the top.
- **Offline first.** Every edit is saved on the device and queued. Check things off with no signal; the list syncs when the phone reconnects.
- **Store mode.** Bigger rows, swipe to check off, pinned aisle names, and the screen stays on.

  ![Store mode in the dark theme, with larger rows and the aisle name pinned above them](docs/screenshots/phone-store-mode-dark.webp)

- **"List is ready" notifications.** Tell the other phones when the plan is done (needs HTTPS and your own server).
- **Two-pane desktop view.** List on one side, meals or aisles on the other.

  ![Desktop view with this week's list beside the meal library](docs/screenshots/desktop-list-and-meals.webp)

There are no accounts. One server holds one household's list. You decide who can reach it (the guide uses Cloudflare Access with an email allowlist).

## Quick start (local test)

Install [Node.js 24 or newer](https://nodejs.org/en/download) and Git, then:

```sh
git clone https://github.com/justinbaffico-svg/groceries.git
cd groceries
npm ci
npm run build
npm start
```

Open <http://127.0.0.1:4850>. The first start creates `data/grocery.db` with a sample store, aisles, items, and meals. Check the server with `curl http://127.0.0.1:4850/api/health` (expect `{"ok":true,...}`).

To use it on your phones every day, follow [SELF-HOSTING.md](SELF-HOSTING.md). It covers running it as a service on macOS, Linux, or Windows, a private HTTPS address with Cloudflare Tunnel and Access, installing it on phones, backups, and updates.

## Configuration

All settings are environment variables. None are required.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Address the server listens on. Keep it on loopback behind a tunnel or proxy. |
| `PORT` | `4850` | Port the server listens on. |
| `DATA_DIR` | `./data` | Folder for `grocery.db` and `backups/`. Use an absolute path outside the checkout in production. |
| `VAPID_SUBJECT` | `mailto:groceries@example.com` | Contact address sent to push services with notifications. Set it to your own `mailto:` or `https:` URL. |

The server has no login of its own. Anyone who can reach it can read and change the list, so never expose the port directly to the internet.

## Development

```sh
npm run dev          # Vite on :5173; /api proxies to a server running on :4850
npm run typecheck
npm test             # shopping, meals, sync, server and notification tests
npm run build        # production app and offline service worker in dist/
npm run test:e2e     # offline browser checks in WebKit and Chromium
npm run build:demo   # server-free demo in dist-demo/ (what groceries-demo.baffico.me runs)
```

Browser tests use `playwright-core`. Install the engines first with `npx playwright-core install chromium webkit`. Tests use temporary databases. For manual experiments, run a second server with a throwaway `DATA_DIR` and `PORT` so you never touch your real list.

### Project layout

- `src/`: React UI, on-device storage (IndexedDB), sync, and notification registration.
- `shared/`: list and meal actions, aisle guessing, suggestions, data model, and sync merge rules.
- `server/`: Node HTTP server, SQLite storage, migrations, web push, and daily backups.
- `seed/`: sample starting data for a new database (`seed/sample-data.ts`).
- `scripts/`: service-worker build, demo headers, and icon generation. `test/`: unit and browser tests.

### How sync works

Every edit becomes an operation that is applied on the device right away and placed in an outbox. Sync sends queued operations and receives changed documents. Newer changes win field by field, and sending the same operation twice is safe. The outbox survives lost connections, expired sign-ins, and app restarts.

The server uses SQLite in WAL mode. It writes a consistent snapshot to `DATA_DIR/backups` once per UTC day (checked at startup and hourly) and keeps the newest 14.

### The demo build

`npm run build:demo` builds the same app with `VITE_DEMO=1` (from `.env.demo`). The demo loads the sample data into the browser, confirms edits locally instead of syncing, and hides notification and sync settings. `npm run deploy:demo` publishes it as a static Cloudflare Worker using `wrangler.jsonc`. Your own server does not need either.

## License

Dual-licensed under your choice of the [MIT License](LICENSE-MIT) or the [Apache License 2.0](LICENSE-APACHE).

The bundled Fraunces and Nunito fonts are under the SIL Open Font License 1.1 (see [`licenses/`](licenses/)).
