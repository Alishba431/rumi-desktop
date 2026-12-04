# Rumi for Windows and Ubuntu

Installers for Rumi. Whoever installs one needs nothing else on their machine:
no Node, no Redis, no database and no git. Rumi opens in its own window on the
setup wizard, and after **Launch** the same window shows the console.

| | Download | Installs with |
|---|---|---|
| Windows 10/11 | `Rumi-Setup-<version>.exe` | double-click (no admin rights needed) |
| Ubuntu 22.04+ | `Rumi-<version>-amd64.deb` | double-click, or `sudo apt install ./Rumi-<version>-amd64.deb` |
| Ubuntu / other Linux | `Rumi-<version>-x86_64.AppImage` | `chmod +x`, then run it (needs `libfuse2`, see below) |

## What the person installing it sees

1. They install Rumi. On Windows it installs for their user only and adds
   Start-menu and desktop shortcuts; on Ubuntu the `.deb` adds Rumi to the
   app menu.
2. Rumi opens on the **setup wizard** (the same one Pinokio uses).
3. They press **Launch**. Rumi starts, and the window switches to the **console**.
4. From then on, opening Rumi starts it and goes straight to the console.

## What's inside

| Part | Where it is in the installed app |
|---|---|
| The app window (Electron) | `app.asar` |
| Rumi itself: `bin/`, `bot/`, `infrastructure/`, `pinokio/` and their packages | `resources/rumi/` |
| Node.js 22, which runs Rumi | `resources/vendor/node/` |
| Redis 7.2 (BSD licence) | `resources/vendor/redis/` |
| The built-in Postgres | inside `resources/rumi/node_modules` |

Redis comes from a different place per platform, pinned to 7.2, the last Redis
line under the BSD licence:

- **Windows:** the redis-windows msys2 build.
- **Linux:** there is no official binary, so `scripts/fetch-vendor.js` builds it
  from the official 7.2.16 source release (`make`, without TLS, since Rumi's
  Redis only listens on this computer). The result needs only the system C
  library. It needs that library at least as new as the build machine's, so
  CI builds on Ubuntu 22.04.

Neither download comes with licence files, so the licences for Redis and
everything it bundles are kept in `licenses/redis/` (Windows: the MSYS2,
OpenSSL and GCC runtime DLLs) and `licenses/redis-linux/` (Linux: jemalloc,
hiredis, Lua, linenoise, hdr_histogram, fpconv). `fetch-vendor.js` copies them
next to `redis-server`, with a `THIRD-PARTY-NOTICES.txt` that lists each part.

Everything the person saves is kept outside the install folder, so app updates
never touch it. That is `%APPDATA%\Rumi` on Windows and `~/.config/Rumi` on
Ubuntu:

| | |
|---|---|
| `.env` | their settings; a copy is kept in sync with the app's own `.env` |
| `db/` | the built-in database |
| `channel-state/` | the linked WhatsApp session |
| `logs/` | one log per process: `wizard`, `rumi`, `worker`, `redis` |

The **Rumi** menu has *Restart Rumi*, *Open logs folder* and *Open data folder*.

## How it works

`main.js` does the following:

- on Linux, makes a writable copy of Rumi in `~/.config/Rumi/app`
  (`lib/writable-root.js`). Rumi writes its `.env` and some state into its own
  folder, but a `.deb` installs to `/opt` (owned by root) and an AppImage runs
  from a read-only image. Only Rumi's own code is copied (about 30 MB); its
  `node_modules` folders are links back to the installed ones. The copy is
  made again only after an update. Windows installs per user, so it runs
  Rumi from the install folder;
- puts the saved `.env` back in place;
- writes the data folders into `.env`;
- starts Redis (`pinokio/scripts/local-redis.js`). If a Redis is already
  running on the port, Rumi uses that one;
- starts either the wizard (`pinokio/onboarding/server.js`) or Rumi (`bin/rumi.js start` and the worker).

Every Rumi process runs on the bundled `node`, not on Electron's own Node,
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

The **Desktop installers** workflow (`.github/workflows/desktop-installer.yml`)
checks out rumi-platform, puts this repo at `desktop/` inside it, and builds
the Windows installer on Windows and the Ubuntu packages on Ubuntu 22.04.
It runs on PRs, on `desktop-v*` tags, and by hand from the Actions tab, where
you can choose the rumi-platform branch, tag or commit to bundle (default
`main`) and which platforms to build. Download `Rumi-Setup-windows-x64`, `Rumi-linux-x64-deb` or
`Rumi-linux-x64-AppImage` from the run's artifacts.

### On your own machine

From the rumi-platform checkout, with this repo at `desktop/`, on the platform
you are building for (Linux also needs `build-essential` to compile Redis):

```bash
npm ci --omit=dev
(cd bot && npm ci --omit=dev)
(cd pinokio && npm ci --omit=dev)
cd desktop
npm ci
npm test
npm run dist:win                     # Windows: dist/Rumi-Setup-<version>.exe
npm run dist:linux                   # Linux:   dist/Rumi-<version>-x86_64.AppImage and -amd64.deb
node scripts/smoke.js dist/win-unpacked     # or dist/linux-unpacked
```

`npm run dist:dir` packages the app into a folder without an installer, which
is quicker for trying a change.

Or run it straight from the checkout with `npm start`. This uses your
checkout's own `.env`, database and WhatsApp session, and Node and
`redis-server` from your PATH. In this mode the app never moves your data.

If you start it from a VS Code terminal, run `env -u ELECTRON_RUN_AS_NODE npm start`.
VS Code sets that variable, and it makes Electron run as plain Node.

## Updating the installers

Rumi changes go to rumi-platform as usual. To ship them: raise `version` in
`package.json`, push a `desktop-v<version>` tag (or run the workflow by hand),
and put the new installers on the website.

## Known limits

- **Unsigned.** Windows SmartScreen shows "Windows protected your PC" the first
  time; click *More info → Run anyway*. Signing needs a code-signing certificate
  added to the workflow as a secret.
- **AppImage on Ubuntu 24.04 needs FUSE 2**, which Ubuntu no longer installs:
  `sudo apt install libfuse2t64` (on 22.04: `libfuse2`). The `.deb` needs
  nothing extra, so it is the one to point Ubuntu users to.
- **No auto-update yet.** To update, install the newer version over the old one;
  saved data is kept.
- **Size.** Each installer is several hundred MB, because Rumi's packages,
  Chromium and Postgres are all inside.
- The console's own *Restart Rumi* button is off in the app; use the
  **Rumi → Restart Rumi** menu instead.
