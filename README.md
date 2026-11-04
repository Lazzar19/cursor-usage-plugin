# Cursor Usage

[![CI](https://github.com/Lazzar19/cursor-usage-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/Lazzar19/cursor-usage-plugin/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

See how much of your Cursor plan you have used this billing period, right in the status bar.


![Cursor Usage status bar](docs/statusbar.png)

```text
Cursor ▓░░░░░░░ 16%    Other ░░░░░░░░ 0%
```

## Install

The extension is not on the Marketplace. Build the VSIX, then install it in the local Cursor window. Node.js 20 or newer is required only for the build.

```bash
git clone https://github.com/Lazzar19/cursor-usage-plugin.git
cd cursor-usage-plugin
npm install
npx @vscode/vsce package --allow-missing-repository
```

That writes `cursor-usage-plugin-0.1.0.vsix` in the repository root.

1. Open Cursor and sign in on this machine.
2. Open the Command Palette (`Ctrl+Shift+P`, or `Cmd+Shift+P` on macOS).
3. Run **Extensions: Install from VSIX...** and select the `.vsix`.
4. Run **Developer: Reload Window**.

The meters show up on the right side of the status bar. The first paint can take a moment while the database reader loads. If the status says `Cursor: sign in`, this window cannot see `cursorAuth/accessToken`. Sign in and run **Cursor Usage: Refresh**.

Do not install with the `cursor` command from a WSL terminal. That command targets the remote extension host, and Cursor refuses this package because `extensionKind` is `["ui"]`. A WSL workspace still shows the meters once the VSIX is installed in the Windows Cursor window. Paths, the local CLI, status messages, and troubleshooting are in [docs/Installation.md](docs/Installation.md).

## Features

- Two meters: **Cursor** (Cursor model pool, blue) and **Other** (the pool the dashboard calls *Other Models*, amber).
- Warning and critical backgrounds per pool (80% / 95% by default).
- Tooltip with dollar amounts, billing-cycle dates, and the dashboard's wording.
- Click a meter or run **Cursor Usage: Refresh** to update. **Cursor Usage: Show Details** opens the output channel.
- Refreshes automatically on startup and every 5 minutes.
- The session token stays in memory. It is never shown in the status bar, the tooltip, or the logs.

## Configuration

| Setting | Default | Description |
| --- | --- | --- |
| `cursorUsage.pollIntervalSeconds` | `300` | Seconds between refreshes (minimum 60). |
| `cursorUsage.warningPercent` | `80` | Warning background at or above this percent. |
| `cursorUsage.criticalPercent` | `95` | Critical background at or above this percent. |
| `cursorUsage.barSegments` | `8` | Characters in each meter (4–40). |
| `cursorUsage.stateDbPath` | empty | Absolute path to Cursor's `state.vscdb`. Empty uses the platform default. |

## Limitations & disclaimer

- **Unofficial.** This project is not affiliated with or endorsed by Cursor.
- **Relies on Cursor internals.** It reads the session token from Cursor's local SQLite database (`state.vscdb`) and calls the undocumented `GetCurrentPeriodUsage` dashboard endpoint. Either can change at any time without notice, which would break the extension.
- It does not list individual requests, and it does not add anything to the Agents window.
- Tested with Cursor **3.22.7** on **Windows 10 Pro (WSL 2, Ubuntu 24.04)**.

## Development

```bash
npm install
npm run compile    # build TypeScript
npm run watch      # rebuild on save
npm test           # compile + token, parser, status and view checks
npm run test:host  # Extension Development Host test against your signed-in Cursor DB
```

Press **F5** (**Run Extension**) to open an Extension Development Host.

For WSL/remote setup, database locations, status messages, and troubleshooting, see [docs/Installation.md](docs/Installation.md).

## License

[MIT](LICENSE)
