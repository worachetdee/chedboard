# Chedboard

A local dashboard for AI coding sessions, terminals and project priorities across your computers.

See which projects have work in progress, what each agent is doing and where the last seven days went. Group related sessions under one project, then compare that activity with the next three milestones on your list.

**macOS and Linux** · **Node.js 22.13+** · **No runtime npm dependencies** · **MIT**

**[Open the interactive demo](https://worachetdee.github.io/chedboard/)** · No installation or sign-in required.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/images/overview-dark.png">
  <img src="./docs/images/overview-light.png" width="1280" alt="Chedboard demo showing active AI and CLI sessions, the next three milestones, weekly token usage and progress toward a sample revenue goal.">
</picture>

View the demo at full size in [light mode](./docs/images/overview-light.png) or [dark mode](./docs/images/overview-dark.png).

## Run the full dashboard on your computer

Install Git and Node.js 22.13 or newer on macOS or Linux. Clone the repository and start the dashboard. The interface, icons, font and QR generator are included. You can skip `npm install` unless you are developing Chedboard.

```sh
git clone https://github.com/worachetdee/chedboard.git
cd chedboard
npm run doctor
npm start
```

Open **[Chedboard on this computer](http://127.0.0.1:4785)**. A new workspace starts empty. Choose **Enable tracking** on Overview to discover your own AI sessions, terminals and development servers. You can pause discovery in **Settings → Local activity** or add individual folders manually.

1. **Check your activity.** Open a supported coding tool or run a command in a project folder. Select **Refresh projects** or wait for the next 15-second scan. Usage history can take longer to index.
2. **Plan work.** Open a project and add a milestone. In **Priorities**, set a goal, link projects and enter your own revenue assumptions. A blocked milestone stays out of the next-action list.
3. **Review the week.** Compare time on your current top three projects with the broader goal-linked view in **AI analysis**.

Keep the server running while using the dashboard. Press Ctrl+C to stop it. Next time, run `npm start` in the same folder. On macOS you can also double-click **Start Chedboard.command**. Your settings and plans are stored outside the checkout in `~/.local/share/chedboard` by default.

The optional `npm run doctor` check reads no project history. Terminal discovery uses `ps`. On macOS it also needs `lsof`. Linux can detect ports through `lsof` or `/proc`. Pairing requires the `openssl` command on the host and a trusted private network. See [setup troubleshooting](docs/guide.md#setup-troubleshooting) if a check fails.

## Try it with sample projects

In the [browser demo](https://worachetdee.github.io/chedboard/), complete a milestone in **Priorities** or change the revenue goal. The demo uses four fictional projects. Edits stay in your tab until you reload or select **Reset demo** on Overview.

To try the same sample locally, run `npm run demo` from the repository and open [the sample dashboard](http://127.0.0.1:4788). Changes last until you stop the demo server. Both demo modes disable discovery and pairing.

## What you can see

| View | What it helps you do |
| --- | --- |
| **Overview** | Separate active AI and CLI work from servers that were left running. See upcoming work, completion, usage and estimates. |
| **Projects and sessions** | Find a folder by name, branch, tool, device, PID or port. Rename projects, add notes and review possible duplicates. |
| **Priorities** | Compare milestones with your goals. Keep one leading action per project and expand related work when needed. |
| **AI analysis** | Compare recorded tokens, file edits, model usage and estimated active time. Long-running agents can work while you are away. |
| **Value & usage** | Model expected income, remaining effort, token budgets and recurring revenue. API equivalents are estimates. |

Chedboard can read local records from Codex, Claude Code, Claude Desktop, Gemini CLI, Cursor, Windsurf, Antigravity and OpenCode where available. Coverage depends on the tool, OS and local data format. Some tools expose only a workspace or process. The app does not require an AI API key.

### Seeing only Terminal on a Mac?

Choose **Enable tracking** on Overview. Under **Open desktop apps**, select ChatGPT or Claude to see what Chedboard can identify. Open a project folder in Codex or Claude Code and send a task. The project list shows the tool and its model when the app records one. A regular chat window alone cannot tell Chedboard which project or model you are using.

For an older clone, stop the running dashboard with Ctrl+C and run these commands in its folder.

```sh
git pull --ff-only
npm run doctor -- --sources
npm start
```

The optional source check makes one read-only scan. It prints open app names and session counts by tool, including how many have model IDs. See [how detection works](docs/guide.md#identify-an-ai-app-and-model) for details.

## Other devices

- [Connect another computer](docs/guide.md#connect-another-laptop) with a downloadable Node.js companion. It sends activity summaries to your host. Each download contains a private device credential.
- [Pair a phone](docs/guide.md#open-chedboard-on-a-phone) for read-only access over a trusted private network. You can revoke access from the desktop.

The desktop server listens on loopback. Pairing is optional. **Keep the app data directory, downloaded companions, pairing screens and real activity reports out of Git.** Read [Privacy and security](SECURITY.md) before enabling device access.

## Configuration

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4785` (`4788` in the demo) | Local web interface |
| `CHEDBOARD_HOME` | `~/.local/share/chedboard` | Private data directory, outside the repository |
| `CHEDBOARD_SYNC_PORT` | `PORT + 1` | Optional laptop report receiver |
| `CHEDBOARD_PHONE_PORT` | `PORT + 2` | Optional read-only phone interface |
| `CHEDBOARD_HOST` | Address in the companion | Override the receiver address on a paired laptop |

## Development

```sh
npm ci
npm test
npm run check:privacy
```

See the [user guide](docs/guide.md) for calculations and pairing, and [Contributing](CONTRIBUTING.md) for browser tests, project structure and the release checklist.

## License

Chedboard’s original code is distributed under the [MIT License](LICENSE). Bundled components retain their [third-party notices](licenses/). Product names and icons identify the tools the dashboard can recognize.
