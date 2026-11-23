# Rumi for Windows

A Windows installer for Rumi. Whoever installs it needs nothing else on their
machine: no Node, no Redis, no database and no git. Rumi opens in its own window
on the setup wizard, and after **Launch** the same window shows the console.

## What the person installing it sees

1. They run `Rumi-Setup-<version>.exe`. It installs for their user only, so no
   administrator rights are needed, and adds Start-menu and desktop shortcuts.
2. Rumi opens on the **setup wizard** (the same one Pinokio uses).
3. They press **Launch**. Rumi starts, and the window switches to the **console**.
4. From then on, opening Rumi starts it and goes straight to the console.

## What's inside

| Part | Where it is in the installed app |
|---|---|
| The app window (Electron) | `app.asar` |
| Rumi itself: `bin/`, `bot/`, `infrastructure/`, `pinokio/` and their packages | `resources/rumi/` |
| Node.js 22, which runs Rumi | `resources/vendor/node/` |
| Redis 7.2 for Windows (BSD licence) | `resources/vendor/redis/` |
| The built-in Postgres | inside `resources/rumi/node_modules` |

Redis's download comes without licence files, so its BSD licence and the
licences of the DLLs it needs (MSYS2 runtime, OpenSSL, GCC runtime) are kept
in `licenses/redis/`. `scripts/fetch-vendor.js` copies them next to
`redis-server.exe`, with a `THIRD-PARTY-NOTICES.txt` that lists each part.

Everything the person saves is kept in `%APPDATA%\Rumi`, so app updates never
touch it:

| | |
|---|---|
| `.env` | their settings; a copy is kept in sync with the app's own `.env` |
| `db/` | the built-in database |
| `channel-state/` | the linked WhatsApp session |
| `logs/` | one log per process: `wizard`, `rumi`, `worker`, `redis` |

The **Rumi** menu has *Restart Rumi*, *Open logs folder* and *Open data folder*.

## How it works

`main.js` does the following:

- puts the saved `.env` back in place;
- writes the data folders into `.env`;
- starts Redis (`pinokio/scripts/local-redis.js`);
- starts either the wizard (`pinokio/onboarding/server.js`) or Rumi (`bin/rumi.js start` and the worker).

Every Rumi process runs on the bundled `node.exe`, not on Electron's own Node,
so Rumi's native modules need no rebuild.

The wizard knows it is inside the app because `RUMI_DESKTOP=1` is set. When the
person presses Launch, it sends the bot's port to the app over IPC instead of
asking Pinokio to start Rumi (`pinokio/onboarding/launch.js`).

On quit, Rumi is stopped first. The built-in database is then given time to shut
down cleanly before anything is forced (`lib/shutdown.js`).

## This repo and Rumi

This repo is only the desktop app. Rumi itself (`bin/`, `bot/`, `infrastructure/`,
`pinokio/`) comes from the public
[rumi-platform](https://github.com/Orenda-Project/rumi-platform) repo, and the app
expects to sit at `desktop/` inside a checkout of it: `scripts/stage.js` copies
Rumi from the folder above.

The Launch hand-off (`RUMI_DESKTOP=1` in `pinokio/onboarding/launch.js`) lives in
rumi-platform. Bundle a rumi-platform ref that has it, or Launch in the app falls
back to "start Rumi by hand".

To work on it locally:

```bash
git clone https://github.com/Orenda-Project/rumi-platform.git
cd rumi-platform
git clone https://github.com/Alishba431/rumi-desktop.git desktop
echo desktop/ >> .git/info/exclude   # keep it out of rumi-platform's git
```

## Building

### On GitHub (the normal way)

The **Windows installer** workflow (`.github/workflows/desktop-installer.yml`)
checks out rumi-platform, puts this repo at `desktop/` inside it, and builds.
It runs on PRs, on `desktop-v*` tags, and by hand from the Actions tab, where
you can choose the rumi-platform branch, tag or commit to bundle (default
`main`). Download `Rumi-Setup-windows-x64` from the run's artifacts.

### On a Windows machine

From the rumi-platform checkout, with this repo at `desktop/`:

```bash
npm ci --omit=dev
(cd bot && npm ci --omit=dev)
(cd pinokio && npm ci --omit=dev)
cd desktop
npm ci
npm test
npm run dist:win                     # dist/Rumi-Setup-<version>.exe
node scripts/smoke.js dist/win-unpacked
```

### Trying it on Linux or macOS

There is no installer for these. To package the app without one and run it:

```bash
cd desktop && npm ci
npm run dist:dir                     # dist/linux-unpacked (or mac)
node scripts/smoke.js dist/linux-unpacked
```

Or run it straight from the checkout with `npm start`. This uses your
checkout's own `.env`, database and WhatsApp session, and Node and
`redis-server` from your PATH. In this mode the app never moves your data.

If you start it from a VS Code terminal, run `env -u ELECTRON_RUN_AS_NODE npm start`.
VS Code sets that variable, and it makes Electron run as plain Node.

## Updating the installer

Rumi changes go to rumi-platform as usual. To ship them: raise `version` in
`package.json`, push a `desktop-v<version>` tag (or run the workflow by hand),
and put the new `.exe` on the website.

## Known limits

- **Unsigned.** Windows SmartScreen shows "Windows protected your PC" the first
  time; click *More info → Run anyway*. Signing needs a code-signing certificate
  added to the workflow as a secret.
- **No auto-update yet.** To update, install the newer version over the old one;
  data in `%APPDATA%\Rumi` is kept.
- **Size.** The installer is several hundred MB, because Rumi's packages,
  Chromium and Postgres are all inside.
- The console's own *Restart Rumi* button is off in the app; use the
  **Rumi → Restart Rumi** menu instead.
