# EVE Industry Ledger

A desktop industry planner for EVE Online: plan builds of ships and fits, see what to make or buy,
track blueprints, jobs and stock across your characters, and price everything against Jita.

Runs on **Windows, macOS and Linux**. Your data stays on your own computer.

## Install

Go to **[Releases](../../releases)** and download the file for your system:

| System | File |
| --- | --- |
| Windows | `..._x64-setup.exe` (or the `.msi`) |
| macOS (Apple Silicon, M1 and later) | `..._aarch64.dmg` |
| macOS (Intel) | `..._x64.dmg` |
| Linux | `.AppImage`, `.deb` or `.rpm` |

The app isn't code-signed yet, so the first launch shows a warning:

- **Windows:** "Windows protected your PC" → click **More info** → **Run anyway**.
- **macOS:** right-click the app → **Open** → **Open**. (Or System Settings → Privacy & Security → **Open Anyway**.)
- **Linux (AppImage):** make it executable (`chmod +x`), then run it.

## Who can use it

The app only works for members of the corporations listed in [`access.json`](access.json), plus any characters
listed there by name as exceptions. To change who's allowed, edit that file on GitHub (pencil icon → edit →
**Commit changes**). Installed apps pick up the change within an hour, and characters that leave the
corporation are removed at their next daily check.

## Adding your characters

Click **+ Add character** in the bar at the bottom of the window. Your browser opens EVE's own login page;
log in and pick the character. The app never sees your password; EVE gives it a token that only allows
reading assets, industry jobs, blueprints, skills, structure names and markets. Repeat for each alt.
Remove a character with the **×** next to its name.

## Markets

Jita 4-4 and Amarr prices are always read. Click **Markets…** in the bottom bar to add up to two more
markets you buy and sell at: the corporation's markets (listed under `markets` in [`access.json`](access.json))
or any station or structure where your characters have items or jobs.
Structure markets need a character with docking access there.

## Your data

Everything is saved as JSON files in the app's data folder (the **Where is my data?** button at the
bottom of the window shows it). **Export backup** saves all of it to one file; **Import backup** loads
such a file, for example to move to another computer.

## Status

- [x] Ledger: projects, fits, build steps, shopping list, structures, make-or-buy
- [x] Every blueprint, reaction formula and item from CCP's static data, refreshed weekly
- [x] EVE login and automatic sync of assets, jobs, blueprints and skills (every 30 minutes while the app is open; items fitted to ships or in ship holds aren't counted)
- [x] Live Jita / Amarr / structure market prices (hourly) and job cost indices (every 6 hours)
- [x] Updates itself: checks GitHub at startup and every 6 hours, installs new versions and restarts

## Releases: test first, then everyone

- Push to the **`test`** branch: GitHub builds it and publishes it to the `channel-test` release. Only apps with a
  character listed under `testers` in [`access.json`](access.json) install it.
- When it's good, merge `test` into **`main`**: it becomes the normal release and every app installs it.

## Shared prices

Every hour GitHub fetches Jita and Amarr prices for all ~5,000 items once (`scripts/fetch_prices.py`) and publishes
them as `prices.json` on the `prices` release. Each app downloads that one file instead of querying Fuzzwork itself,
so the load on Fuzzwork doesn't grow with the number of users. If the file is more than 3 hours old the app falls
back to asking Fuzzwork directly.

## Building it yourself

Needs [Node.js](https://nodejs.org) 20+ and [Rust](https://rustup.rs), plus the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system.

```
npm install
npm run tauri dev      # run it
npm run tauri build    # make an installer
```

Every push to `main` makes GitHub build installers for every system and publish them as the release for the
version in `src-tauri/tauri.conf.json`. Raise that version to start a new release.

EVE Online and all related materials are trademarks of CCP hf. This tool is not affiliated with CCP.

## Credits

The Forge look and its scene art come from Nexusys Forge by Martin Kliment (Expancion), used with permission. See `src/skin/CREDITS.md`.
