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

## Try it with sample projects

In the [browser demo](https://worachetdee.github.io/chedboard/), complete a milestone in **Priorities** or change the revenue goal. The demo uses four fictional projects. Edits stay in your tab until you reload or select **Reset demo** on Overview. Local tracking and pairing are disabled.

To run the sample workspace locally, clone this repository and run the following command in the project directory.

```sh
npm run demo
```

Open [the sample dashboard](http://127.0.0.1:4788). The demo uses fictional work and usage numbers. It skips local discovery, disables device pairing and keeps changes in memory. Press Ctrl+C to stop it.

## Start your own workspace

```sh
npm start
```

Open [Chedboard](http://127.0.0.1:4785). The app includes the web interface, icons, font and QR generator. On macOS, double-clicking **Start Chedboard.command** starts the server and opens the dashboard.

1. **Choose what to track.** Add a folder manually or select **Enable tracking** to discover local projects, terminals and supported AI app sessions. Tracking starts off. You can pause it in Settings.
2. **Pick the work that matters.** Open a project and add a milestone. In **Priorities**, set a goal and link related projects. A blocked milestone stays out of the next-action list.
3. **Review the week.** Compare activity on your current top three projects with the broader goal-linked view in **AI analysis**.

Keep the server running while using the dashboard. The local collector uses `ps` and `lsof`. Pairing requires the `openssl` command on the host. Launch with `node --no-warnings server.mjs` if you prefer to run without npm.

## What you can see

| View | What it helps you do |
| --- | --- |
| **Overview** | Separate active AI and CLI work from servers that were left running. See upcoming work, completion, usage and estimates. |
| **Projects and sessions** | Find a folder by name, branch, tool, device, PID or port. Rename projects, add notes and review possible duplicates. |
| **Priorities** | Compare milestones with your goals. Keep one leading action per project and expand related work when needed. |
| **AI analysis** | Compare recorded tokens, file edits, model usage and estimated active time. Long-running agents can work while you are away. |
| **Value & usage** | Model expected income, remaining effort, token budgets and recurring revenue. API equivalents are estimates. |

Chedboard can read local records from Codex, Claude Code, Claude Desktop, Gemini CLI, Cursor, Windsurf, Antigravity and OpenCode where available. Coverage depends on the tool, OS and local data format. Some tools expose only a workspace or process. The app does not require an AI API key.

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
