# Host your own Groceries server

This guide takes you from a fresh clone to a private grocery list on every phone in your household. Budget about an hour the first time.

```
Phones and laptops (installed web app, HTTPS)
        │
        ▼
Cloudflare Access  ── only the email addresses you allow get in (one-time PIN)
        │
Cloudflare Tunnel  ── outbound connection from your machine, no router ports opened
        │
Your always-on machine (Mac, Linux box, or Windows PC)
  └── Groceries server on 127.0.0.1:4850  →  DATA_DIR/grocery.db + daily backups
```

You need:

- An always-on computer: a Mac mini, a Linux mini PC or Raspberry Pi 4/5, or a Windows 10/11 PC. The server uses very little memory and CPU.
- [Node.js 24 or newer](https://nodejs.org/en/download) and [Git](https://git-scm.com/downloads) on that machine.
- For phone access away from home: a free [Cloudflare account](https://dash.cloudflare.com/sign-up) with a domain you've added to it. Without a domain you can still try it on your phone with a temporary link (step 4A).

> **Why HTTPS matters.** Offline mode, "Add to Home Screen" as an app, and notifications only work on an `https://` address (or `localhost`). The tunnel in step 4 gives you HTTPS without certificates or port forwarding.

> **Security.** The server has no login of its own. Anyone who can reach it can read and edit the list. Keep `HOST=127.0.0.1` and put Cloudflare Access (or another sign-in proxy) in front of it.

---

## 1. Clone, build and test

**macOS / Linux** (Terminal):

```sh
cd ~
git clone https://github.com/justinbaffico-svg/groceries.git
cd groceries
node --version        # must print v24 or newer
npm ci
npm test
npm run build
npm start
```

**Windows** (PowerShell). The examples use `npm.cmd` so PowerShell's script policy doesn't block `npm`:

```powershell
New-Item -ItemType Directory -Force -Path 'C:\Apps' | Out-Null
git clone https://github.com/justinbaffico-svg/groceries.git C:\Apps\Groceries
Set-Location C:\Apps\Groceries
node --version
npm.cmd ci
npm.cmd test
npm.cmd run build
npm.cmd start
```

Open <http://127.0.0.1:4850> on that machine. You should see "This week" with a sample list. In a second terminal, check the health endpoint:

```sh
curl http://127.0.0.1:4850/api/health
# {"ok":true,"serverId":"..."}
```

Stop the server with **Ctrl+C**. This test created `data/grocery.db` inside the checkout. Delete the `data` folder now so your real list starts fresh in step 3.

If npm prints `allow-scripts` warnings during `npm ci`, they are safe to ignore. The app needs no install scripts.

## 2. Make it yours (optional)

A brand-new database is filled from [`seed/sample-data.ts`](seed/sample-data.ts): stores, aisles in walking order, items, a meal library, and a starting list. You have two options:

- **Edit in the app (easiest).** Start with the sample, then rename stores and aisles in **Aisles and items**, delete what you don't buy, and add your own meals. Everything you change is saved in the database.
- **Edit the seed before the first start.** Replace the stores, sections, items, and meals in `seed/sample-data.ts`, run `npm test` to catch typos (every meal ingredient must be an item in some store), then start the server against an empty `DATA_DIR`.

The seed is only read when the database is empty. After that you can undo your seed edits (`git checkout seed/sample-data.ts`) so future `git pull` updates stay clean.

To start over before anyone depends on the list, stop the server and delete the contents of `DATA_DIR`.

## 3. Keep it running as a service

Pick the section for your machine. Each one starts the server at boot (no desktop login needed), restarts it if it crashes, and keeps your data outside the code folder so updates can't touch it.

### 3A. macOS (launchd)

Clone into your home folder (for example `~/groceries`), not Desktop, Documents, or Downloads. macOS privacy rules block background services from reading those folders.

Paste this whole block into Terminal from inside the `groceries` folder. It fills in your username, Node path, and folders automatically:

```sh
mkdir -p ~/GroceriesData
cat > /tmp/local.groceries.plist <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.groceries</string>
  <key>UserName</key><string>$(whoami)</string>
  <key>WorkingDirectory</key><string>$(pwd)</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(command -v node)</string>
    <string>server/index.ts</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOST</key><string>127.0.0.1</string>
    <key>PORT</key><string>4850</string>
    <key>DATA_DIR</key><string>$HOME/GroceriesData</string>
    <key>NODE_ENV</key><string>production</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/GroceriesData/server.log</string>
  <key>StandardErrorPath</key><string>$HOME/GroceriesData/server.log</string>
</dict>
</plist>
EOF
plutil -lint /tmp/local.groceries.plist
sudo cp /tmp/local.groceries.plist /Library/LaunchDaemons/local.groceries.plist
sudo chown root:wheel /Library/LaunchDaemons/local.groceries.plist
sudo chmod 644 /Library/LaunchDaemons/local.groceries.plist
sudo launchctl bootstrap system /Library/LaunchDaemons/local.groceries.plist
sleep 2 && curl http://127.0.0.1:4850/api/health
```

Day-to-day commands:

| Task | Command |
| --- | --- |
| Status | `sudo launchctl print system/local.groceries \| grep -E "state\|pid"` |
| Restart | `sudo launchctl kickstart -k system/local.groceries` |
| Stop and remove | `sudo launchctl bootout system/local.groceries` |
| Logs | `tail -f ~/GroceriesData/server.log` |

Keep the Mac awake: **System Settings → Energy** (or **Battery → Options** on a laptop), turn on **Prevent automatic sleeping when the display is off** and **Start up automatically after a power failure**.

### 3B. Linux (systemd)

From inside the `groceries` folder:

```sh
mkdir -p ~/groceries-data
sudo tee /etc/systemd/system/groceries.service > /dev/null <<EOF
[Unit]
Description=Groceries
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$(whoami)
WorkingDirectory=$(pwd)
Environment=HOST=127.0.0.1 PORT=4850 DATA_DIR=$HOME/groceries-data NODE_ENV=production
ExecStart=$(command -v node) server/index.ts
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now groceries
sleep 2 && curl http://127.0.0.1:4850/api/health
```

Status: `systemctl status groceries`. Logs: `journalctl -u groceries -f`. Restart: `sudo systemctl restart groceries`.

### 3C. Windows (WinSW service)

1. Install Node.js for all users with the official Windows installer so `C:\Program Files\nodejs\node.exe` exists before anyone signs in. Don't use a per-user version manager for the service.
2. In an **Administrator** PowerShell window, create the data, log, and service folders:

   ```powershell
   New-Item -ItemType Directory -Force -Path 'C:\ProgramData\Groceries\data', 'C:\ProgramData\Groceries\logs', 'C:\ProgramData\Groceries\service' | Out-Null
   ```

3. Download `WinSW.NET461.exe` from [WinSW v2.12.0](https://github.com/winsw/winsw/releases/tag/v2.12.0) and save it as `C:\ProgramData\Groceries\service\GroceriesService.exe`.
4. Save this as `C:\ProgramData\Groceries\service\GroceriesService.xml` (same folder, same name before the extension):

   ```xml
   <service>
     <id>Groceries</id>
     <name>Groceries</name>
     <description>Shared household grocery list</description>
     <executable>C:\Program Files\nodejs\node.exe</executable>
     <arguments>"C:\Apps\Groceries\server\index.ts"</arguments>
     <workingdirectory>C:\Apps\Groceries</workingdirectory>
     <env name="NODE_ENV" value="production" />
     <env name="HOST" value="127.0.0.1" />
     <env name="PORT" value="4850" />
     <env name="DATA_DIR" value="C:\ProgramData\Groceries\data" />
     <startmode>Automatic</startmode>
     <onfailure action="restart" delay="10 sec" />
     <stoptimeout>20 sec</stoptimeout>
     <serviceaccount>
       <domain>NT AUTHORITY</domain>
       <user>LocalService</user>
     </serviceaccount>
     <logpath>C:\ProgramData\Groceries\logs</logpath>
     <log mode="roll-by-size">
       <sizeThreshold>10240</sizeThreshold>
       <keepFiles>8</keepFiles>
     </log>
   </service>
   ```

5. Still in Administrator PowerShell, give the service account access, then install and start it. The SIDs are SYSTEM (`S-1-5-18`), Administrators (`S-1-5-32-544`), and Local Service (`S-1-5-19`):

   ```powershell
   icacls 'C:\Apps\Groceries' /grant '*S-1-5-19:(OI)(CI)RX' /T
   icacls 'C:\ProgramData\Groceries' /inheritance:r
   icacls 'C:\ProgramData\Groceries' /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-19:(OI)(CI)RX'
   icacls 'C:\ProgramData\Groceries\data' /grant '*S-1-5-19:(OI)(CI)M' /T
   icacls 'C:\ProgramData\Groceries\logs' /grant '*S-1-5-19:(OI)(CI)M' /T
   Set-Location C:\ProgramData\Groceries\service
   .\GroceriesService.exe install
   .\GroceriesService.exe start
   .\GroceriesService.exe status
   Invoke-RestMethod http://127.0.0.1:4850/api/health
   ```

If it doesn't start, check `C:\ProgramData\Groceries\logs` and confirm the Node path in the XML. In **Settings → System → Power**, set sleep to **Never** when plugged in.

## 4. Reach it from your phones

### 4A. Quick test link (no domain, temporary)

Good for trying it on a phone tonight. **Anyone who has this link can see and edit your list**, so use sample data and stop it when you're done.

Install `cloudflared` ([downloads](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/); on a Mac: `brew install cloudflared`), then:

```sh
cloudflared tunnel --url http://127.0.0.1:4850
```

Open the `https://….trycloudflare.com` address it prints on your phone. Press **Ctrl+C** to shut it off. The address changes every time, and each address is a separate app install on the phone.

### 4B. Permanent private address (recommended)

This gives you something like `https://groceries.yourdomain.com` that only your household can open. It uses Cloudflare's free Zero Trust plan.

**Create the tunnel**

1. Open the Cloudflare Zero Trust dashboard: <https://one.dash.cloudflare.com/>. Pick your account. If asked, choose the **Free** plan and a team name.
2. Go to **Networks → Tunnels → Create a tunnel**. Choose **Cloudflared**, name it (for example `home`), and save.
3. Pick your machine's operating system. Copy the install command it shows (it contains your tunnel token) and run it on the Groceries machine. It installs `cloudflared` as a service that starts at boot.
   - macOS/Linux: `sudo cloudflared service install <TOKEN>`
   - Windows (Administrator): `cloudflared.exe service install <TOKEN>`
   Keep the token private. Don't commit it or paste it into chats.
4. Wait for the connector status to show **Healthy**, then click **Next**.
5. Add a route for the app. Cloudflare labels this **Published application routes** (older dashboards say **Public Hostname**):
   - Subdomain: `groceries`. Domain: your domain.
   - Service type: **HTTP**. URL: `127.0.0.1:4850`.
   Save the tunnel.

**Lock it to your household**

Do this right away. Until the Access policy exists, anyone who guesses the address can open the list.

1. In Zero Trust, go to **Access → Applications → Add an application → Self-hosted**.
2. Name it `Groceries`. Add the same hostname (`groceries.yourdomain.com`) and leave the path empty so the **whole hostname**, including `/api/*` and `/sw.js`, is protected.
3. Set **Session duration** to something comfortable for phones, such as **1 month**.
4. Add a policy: Action **Allow**, rule **Include → Emails**, and list each household member's email address. Don't add an "Everyone" or **Bypass** rule.
5. Under login methods, keep **One-time PIN**. Save.

**Check it**

- In a private browser window, open `https://groceries.yourdomain.com`. You should get a Cloudflare sign-in page, not the list.
- Sign in with an allowed email and the PIN Cloudflare emails you. The list loads.
- Try an email that isn't on the list. It should be refused.

When a sign-in expires, the app shows **Sign in**. Edits made meanwhile stay queued on the phone and sync after you sign in again.

## 5. Install it on each phone

1. Open your address on the phone, sign in, and enter your name when the app asks (so the list shows who checked what).
2. **iPhone/iPad:** in Safari, tap **Share → Add to Home Screen**, then open the app from that icon from now on. **Android:** in Chrome, tap **⋮ → Install app** (or **Add to Home screen**). **Windows/Mac:** Chrome or Edge can install it from the address bar.
3. Notifications: in the app, open **☰ → Notifications → Turn on**. On iPhone this only works from the Home Screen app. When the list is planned, tap **☰ → Tell the others the list is ready** (or the bell on a computer).
4. Before you leave for the store, open the app once while online. It syncs when it opens, after edits, when you come back to it, and every 20 seconds while it's on screen. iPhones don't sync home-screen apps in the background.

Don't clear the browser's site data to fix a sign-in problem. That deletes any edits still waiting on that phone. Use **Sign in** instead.

## 6. Backups

The server writes a consistent snapshot to `DATA_DIR/backups/grocery-YYYY-MM-DD.db` once a day and keeps the newest 14. Those copies live on the same disk, so also copy the `backups` folder somewhere else on a schedule (a NAS, cloud drive, or USB disk). Don't copy only the live `grocery.db`; its recent changes may still be in the `-wal` file.

Check a backup (works on any OS with Node 24, nothing else to install):

```sh
node -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.argv[1], { readOnly: true }); console.log(db.prepare('PRAGMA integrity_check').all()); console.log(db.prepare('SELECT c, COUNT(*) AS count FROM docs GROUP BY c ORDER BY c').all()); db.close();" /path/to/grocery-2026-01-01.db
```

Expect `[ { integrity_check: 'ok' } ]` and counts for stores, sections, items, meals, and entries.

**Restore:** stop the service, move the current `DATA_DIR` aside (keep it), create an empty `DATA_DIR`, copy the snapshot in as `grocery.db`, and start the service. Phones pick up the restored list on their next sync. Changes made after that snapshot are gone from the server, so restore only when you need to.

## 7. Updates

Sync your phones first, then on the server machine:

**macOS / Linux:**

```sh
cd ~/groceries
git status --short          # should print nothing; if seed/sample-data.ts shows up, run: git checkout seed/sample-data.ts
git rev-parse HEAD          # note this commit in case you need to roll back
git pull --ff-only
npm ci
npm test
npm run build
sudo launchctl kickstart -k system/local.groceries    # macOS
sudo systemctl restart groceries                      # Linux
curl http://127.0.0.1:4850/api/health
```

**Windows** (Administrator PowerShell):

```powershell
C:\ProgramData\Groceries\service\GroceriesService.exe stopwait
Set-Location C:\Apps\Groceries
git status --short
git rev-parse HEAD
git pull --ff-only
npm.cmd ci
npm.cmd test
npm.cmd run build
C:\ProgramData\Groceries\service\GroceriesService.exe start
Invoke-RestMethod http://127.0.0.1:4850/api/health
```

Phones show **A new version of the app is ready → Reload** the next time they open it.

**Roll back:** stop the service, `git checkout <the commit you noted>`, run `npm ci` and `npm run build`, and start the service again. Your data stays in `DATA_DIR`.

## 8. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `App not built yet. Run npm run build.` | Run `npm run build` in the checkout, then restart the service. |
| `curl` can't connect | The service isn't running. Check its logs (step 3). Confirm nothing else uses port 4850. |
| `SyntaxError` or `ERR_UNKNOWN_FILE_EXTENSION` on start | Node is older than 24. Run `node --version`, upgrade, and point the service at the new `node`. |
| macOS service exits with "Operation not permitted" | The checkout or `DATA_DIR` is in Desktop, Documents, or Downloads. Move it to your home folder and update the plist. |
| `quick tunnel provisioning failed with status 429` | Cloudflare is rate-limiting quick tunnels. Wait a few minutes and retry. Quick tunnels also refuse to start if `~/.cloudflared/config.yml` exists; rename it while testing. |
| Phone says **Offline** at home | The tunnel connector is down. Check **Networks → Tunnels** in Zero Trust and the `cloudflared` service on the machine. |
| Phone keeps asking to sign in | The Access session expired. Tap **Sign in**. Raise the Access application's session duration if it happens often. |
| Notifications never arrive on iPhone | Open the app from the Home Screen icon (not Safari), turn notifications on there, and allow them in iOS Settings. |
| Two phones show different lists | Open the app on both while online and tap the status pill to sync. Edits stay queued until a sync succeeds. |

## Let an AI coding agent do it

Paste this into Claude Code, Codex, or another terminal coding agent running on the machine that will host the app:

```text
Help me self-host the Groceries app from https://github.com/justinbaffico-svg/groceries on this machine so my household can use it on our phones.

1. Check my OS and whether Git, Node.js 24 or newer, and cloudflared are installed. Tell me what is missing and how to install it before continuing.
2. Clone the repo into my home folder (on macOS, not Desktop/Documents/Downloads; on Windows, C:\Apps\Groceries) and read README.md and SELF-HOSTING.md. Follow SELF-HOSTING.md exactly.
3. Run npm ci, npm test and npm run build. Start it once with a throwaway DATA_DIR, confirm http://127.0.0.1:4850/api/health returns ok, then stop it and delete that test data.
4. Ask whether I want to keep the sample stores and items or replace them with my own before the first real start.
5. Install it as a service using the section of SELF-HOSTING.md for my OS, with DATA_DIR outside the checkout and HOST=127.0.0.1. Verify the health check after a restart of the service.
6. Ask whether I want (A) a temporary trycloudflare.com test link or (B) a permanent hostname on my own domain. For B, walk me through the Cloudflare Zero Trust tunnel and the Access application click by click. Let me run the cloudflared service install command with my token myself; never ask me to paste the token into chat and never write it to a file in the repo. Make sure the Access policy covers the whole hostname and allows only the household emails I give you.
7. Verify from outside: a private browser window must get the Cloudflare sign-in page, an allowed email must load the list, and /api/health must not be reachable without signing in.
8. Finish with a short summary: my app address, how to install it on iPhone and Android, how to turn on notifications, where the daily backups are, and the exact update and restart commands for my OS.
```
