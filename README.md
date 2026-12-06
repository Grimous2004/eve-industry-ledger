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

## Your data

Everything is saved as JSON files in the app's data folder (the **Where is my data?** button at the
bottom of the window shows it). **Export backup** saves all of it to one file; **Import backup** loads
such a file, for example to move to another computer.

## Status

- [x] Ledger: projects, fits, build steps, shopping list, structures, make-or-buy
- [ ] EVE login and automatic sync of assets, jobs, blueprints and skills
- [ ] Live Jita / Amarr / structure market prices and job cost indices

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
