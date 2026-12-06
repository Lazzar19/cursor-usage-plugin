# Installation and setup details

## Requirements

- [Grok Build](https://cursor.com) signed in on this machine. The extension targets VS Code engine `^1.85.0`. The app still stores its data under the Cursor folder.
- Node.js 20 or newer, only for building from source.

## Build the VSIX

```bash
git clone https://github.com/Lazzar19/cursor-usage-plugin.git
cd cursor-usage-plugin
npm install
npx @vscode/vsce package --allow-missing-repository
```

This writes `cursor-usage-plugin-0.1.0.vsix` in the repository root.

## Install in Cursor (local window)

1. Open Grok Build.
2. Open the Command Palette (`Ctrl+Shift+P`, or `Cmd+Shift+P` on macOS).
3. Run **Extensions: Install from VSIX...** and select the `.vsix`.
4. Run **Developer: Reload Window**.

The meters appear after the reload, once the signed-in session can be read. The first paint can take a moment while the database reader loads.

To confirm it worked, open **Extensions**, find **Grok Build Usage**, check that it is enabled, and look at the right side of the status bar. If it says `Grok Build: sign in`, this window has no `cursorAuth/accessToken`. Sign in on this machine and run **Grok Build Usage: Refresh**. `Grok Build: session locked` means the sealed session could not be unlocked. `Grok Build: session expired` means the usage service rejected it.

## WSL and remote windows

`extensionKind` is `["ui"]`, so the extension has to be installed in the window that owns the Grok Build UI, not in the remote extension host.

If you run the `cursor` command from a WSL terminal, it targets the remote host and Cursor refuses the package:

```text
Cannot install the 'lazzar20.cursor-usage-plugin' extension because it is declared to not run in this setup.
```

Use **Extensions: Install from VSIX...** in the Grok Build window instead. A workspace opened from WSL still shows the meters, because the UI extension runs on the Windows side and reads the Windows database:

```text
%APPDATA%\Cursor\User\globalStorage\state.vscdb
```

There is no separate copy under `~/.config/Cursor` inside WSL. If you need to install from a CLI, call the local Cursor executable, not the shell command that forwards into the remote host: run `Cursor.exe` with `ELECTRON_RUN_AS_NODE=1`, pointed at `resources\app\out\cli.js`, with `--install-extension <path-to-vsix> --force`.

## Database location

| OS | Default path |
| --- | --- |
| Windows | `%APPDATA%\Cursor\User\globalStorage\state.vscdb` |
| macOS | `~/Library/Application Support/Cursor/User/globalStorage/state.vscdb` |
| Linux | `~/.config/Cursor/User/globalStorage/state.vscdb` |

Override it with `cursorUsage.stateDbPath`. If Cursor has the database open, the extension copies it to a temp file and reads the copy. Access is read-only.

## What the meters mean

| Item | Color | Dashboard meaning |
| --- | --- | --- |
| **Build** | Blue (`#5B9DFF`) | Included usage of Build models, the auto bucket (`autoPercentUsed`). Hidden when the plan reports only one pool. |
| **Other** | Amber (`#E8A838`) | Included usage of named API models, labeled Other Models (`apiPercentUsed`). Hidden when that percent is absent. |

`▓` is used and `░` is remaining. Each pool is colored on its own. The included dollar spend limit and these percents are different numbers: the tooltip can say the dollar limit is used up while the model percents are still low. The bars follow the model percents. A missing percent is treated as unknown, not zero, while an explicit `0` is kept.

## Status text

| Text | Meaning |
| --- | --- |
| Blue and amber meters | The last successful read. |
| `Grok Build: sign in` | The database or access token is missing. Meters are cleared. |
| `Grok Build: session locked` | The saved session is sealed and could not be unlocked. Meters are cleared. |
| `Grok Build: session expired` | The usage service rejected the session (`401`/`403`). Sign in again. Meters are cleared. |
| `usage unavailable` after the last meters | Network error, timeout, or unexpected response shape. The last good meters stay up. |

A failed refresh never prints the token or the `Authorization` header.

## Source layout

- `src/extension.ts`: activation, the two status items, polling
- `src/auth.ts`: read-only token load from `state.vscdb`
- `src/usage.ts`: current-period request and parsing
- `src/status.ts`: meter text, pool colors, failure text
- `src/bar.ts`: the block meter

`npm run test:host` downloads a VS Code test build on first run and checks the live meters, a threshold change, and the missing-database sign-in state.
