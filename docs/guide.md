# Chedboard guide

[Getting started](../README.md) · [Privacy and security](../SECURITY.md)

## Choose what to track

A new workspace starts empty. Use **Add project** to plan work in one folder at a time, or use **Enable tracking** to discover activity across this computer. **Settings → Local activity → Pause tracking** stops new local scans. Manual folders, plans and reports from paired devices remain available. The sample workspace runs in memory, without local tracking or pairing.

## Setup troubleshooting

Run `npm run doctor` from the repository. It checks the runtime, bundled files, storage permissions and optional tools without starting the dashboard or collecting activity.

| Symptom | What to check |
| --- | --- |
| The dashboard shows fictional projects | Run `npm start` in the clone and open [the local workspace](http://127.0.0.1:4785). The hosted page and `npm run demo` use sample data. |
| The workspace is empty | Choose **Enable tracking** on Overview. Open an existing project in an AI tool or terminal, then refresh. You can also add its folder manually. |
| Only Terminal appears on a Mac | Check **Open desktop apps** on Overview and run `npm run doctor -- --sources` in the clone. Clear source, CLI and live-only filters. See [Identify an AI app and model](#identify-an-ai-app-and-model). |
| Terminal sessions or ports are missing | Run Chedboard as the same OS user as the tools. Check `ps` and `lsof` on macOS. On Linux, install `procps` for `ps` and use `lsof` if access to `/proc` is restricted. Keep the process running for a scan. |
| Some model or usage details are missing | Allow the usage index to finish. Coverage depends on the app and available records. Start Chedboard from a shell with the same `CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `XDG_CONFIG_HOME` or `XDG_DATA_HOME` overrides you use for those tools. |
| Startup reports a busy port | Check for a running instance. To choose another port, run `PORT=5800 npm start` and open [port 5800](http://127.0.0.1:5800). The laptop receiver and phone listener default to the next two ports. |
| Pairing is unavailable | Check that `openssl version` works on the host and that both devices can reach each other over a trusted private network. See the phone and laptop sections below. |

## Identify an AI app and model

**Open desktop apps** on the computer shows supported apps found in the current process list. Select an app to see its device, recorded desktop sessions and last reported model if available. Chedboard never assigns a window to the terminal beside it. Opening an app alone adds no projects, tokens or work time.

- **ChatGPT and Codex.** Open a local project in Codex and start a task. Chedboard looks for Codex thread metadata and local session logs. If there is no usable thread index, it can read the dated rollout files under the Codex sessions directory. Ordinary ChatGPT conversations do not supply model or project details to this collector.
- **Claude.** Open a project in Claude Code or select a folder in Cowork. Chedboard uses the model ID attached to local desktop session metadata or an assistant record in a Claude Code log. It skips regular chat history.
- **Terminal.** An ordinary shell or development server stays labeled Terminal. An open terminal can outlast an AI task. In that case **Last** in the project source refers to the last recorded AI session. Open **Sessions**, turn off **Live only**, and expand the group to see each session. The full provider model ID is in session details. **Model unavailable** means Chedboard could not find a model ID.

To check one Mac without starting a server, run `npm run doctor -- --sources` as the same OS user who runs the apps. This explicitly requests a local discovery pass, even when tracking is paused. It skips full usage indexing and prints only setup status, open app names, warnings and counts. An initial scan can find fewer models than the dashboard eventually indexes. Keep your data folders and app paths consistent with the shell that starts Chedboard.

After updating the host with `git pull --ff-only`, restart it with `npm start` and refresh the browser. If a paired laptop uses a downloaded companion, replace its old copy from the host's device settings. A standalone clone only needs the update and restart.

## Open Chedboard on a phone

1. Connect your phone and this computer to the same trusted Wi-Fi. Keep this computer awake and Chedboard running.
2. On this computer, open [Phone access](http://127.0.0.1:4785/#phone) in the sidebar or Settings. If there are several network addresses, choose the one your phone can reach. Select **Pair phone**.
3. Scan the QR code with your phone or type the displayed HTTPS address into its browser. The QR is made on this computer and contains only the address.
4. This computer generates a local HTTPS certificate. If your phone shows a warning, expand **Verify the local certificate** in Chedboard on this computer. Check that the address and SHA-256 fingerprint match the certificate details in your browser. Stop if you cannot verify the certificate.
5. Enter the eight digits displayed on this computer. Keep the pairing window open until your browser appears in **Paired browsers**. A code works once and expires in five minutes. Closing the window, generating another code or entering five incorrect codes cancels it.

Bookmark the HTTPS address in the same browser. Phone access is read-only and includes visible projects, task labels, notes, sessions, goals, usage and finances from both computers. Use the bottom tabs to switch views and **More** for AI analysis, Value & usage, Activity, device filters and Settings. Workspace changes and companion downloads stay on the host computer.

Each browser stays paired for up to 30 days. On the phone, choose **More → Settings → Sign out**. On the host, use **Phone access → Revoke** for one browser or **Turn off** for all of them. Chedboard closes the phone listener when there are no active pairings or valid browser sessions. Pairing codes stay in memory. Only session verifiers and browser metadata persist in `~/.local/share/chedboard/phones.json`. The separate phone certificate and key live in the same private directory.

If the page cannot open, check that you are on the same Wi-Fi, that devices can communicate on that network, and that the address matches **Phone access**. A Wi-Fi address change can require turning phone access off and pairing again. The default phone port is TCP 4787 on the selected private IPv4 address. The desktop controls stay on loopback. Access over mobile data requires a separately configured private VPN with a reachable address. Keep the ports private.

## Using the dashboard

- **Overview** combines live project activity, the next three ranked milestones, tracked completion, seven days of token usage and planned value. **Working now** counts busy AI tools and foreground commands. Expand **Servers only** for projects whose only live activity is a listening server. **View all** includes both. Search hides the summary so results are immediately visible.
- Dark mode is the default. The sun or moon button switches themes. **Settings → Appearance** also supports following the system. The choice is saved in your browser.
- Select **Running now** to see projects with a busy AI tool, foreground command, or listening server. **Idle** means Chedboard saw an open terminal without a running task. **Inactive** means only saved records or a manually added folder remain. **Offline** means the device has stopped reporting.
- Select **CLI sessions** for open terminals. Use **Sessions → CLI** with **Live only** off for recorded CLI activity. Select a row for its terminal, process name, PID, start time, folder, and ports when available. Links to ports open a local HTTP address. Some servers use another protocol.
- Sessions are grouped by project. Expand a group to see individual tasks and their devices. **Group by project** switches back to a flat list. Project names are derived from folders and short editor titles. The live task label uses the best available session label, branch, process or port. It can describe an older goal for a long-running thread. Use **Add session note** to set a clearer task name. Manual names and notes take precedence.
- Select **AI sessions** for AI desktop and command-line records. A CLI agent can appear in both the AI and CLI counts. Editor workspaces count as records when the editor exposes only workspace metadata. These counts include past sessions.
- The small charts count project or session starts and updates in the displayed group. The first three cover 16 weeks in weekly intervals. The CLI chart shows four weeks of live and past CLI records in 16 intervals. They reflect available timestamps.
- Search with **⌘K** or **Ctrl+K** by project, path, branch, source, note, device, PID, port, or terminal. The sidebar, **All devices**, and **Filter** narrow the results.
- Use **Add project** to track an existing folder directly. Opening a project shows its branch, sessions, and notes. The row menu supports starring, renaming, copying a path, and hiding a project. Restore hidden projects in **Settings**.
- The **Activity** page shows the latest recorded update per session. Earlier changes and command output are omitted.
- Reloading the current tab restores your section, subtab, search, filters, sort, pagination, expanded session groups, project details and scroll position using session storage. New visits start on Overview. Save edits before reloading. Form drafts are excluded.

## Duplicate projects

The dashboard checks visible folders whenever it refreshes. Open **Possible duplicates** from Overview, All projects or Notifications. **Settings → Duplicate projects → Review** also shows previous decisions.

**Priorities** groups related work for display. Each row starts with the highest-ranked milestone for that project. Expand the row to see additional actions or related folders. The tab counts refer to groups. A matching title, a distinctive brand shared with a planned project, a shared income folder or a duplicate suggestion may put folders under a common heading. This leaves each project and milestone independently editable. **Keep separate** decisions take precedence. Unplanned chat workspaces, general directories and inactive projects older than 30 days have collapsible lists.

**Automatic Git audit** runs on each scan and incoming device report when enabled. Only matching Git origins and linked worktrees on reporting devices are eligible. Named, starred, manually added or planned projects, notes, explicit groupings and previously split folders stay under manual review. Turn it off to pause further automatic grouping. **Grouped** labels automatic decisions and lets you undo them.

- Matching Git origins and linked worktrees provide stronger evidence than similar names. The collector compares fingerprints and discards remote URLs and credentials. A branch or checkout may have a separate purpose. Short generic names and generated chat folders are skipped for name matching.
- Review both paths, devices, branches, activity and saved plans. **Keep separate** dismisses that pair. **Separate → Review again** restores it for consideration. More comparisons can appear as you resolve earlier matches.
- Choose a primary project and select **Group as one** to count it once. Its display name, notes, star and estimate stay active. All folders contribute sessions and milestones. Chedboard counts a mirrored AI thread once using its largest reported token counter and retains separate terminals. New milestones belong to the primary folder. A goal linked to any member applies to the group.
- **Grouped → Ungroup folders** restores the individual projects and their saved settings. No files, branches, session logs or source repositories are changed. Grouping does not sync code.

## AI analysis

Open **AI analysis** for a local summary of model usage, generated output, edits and completed milestones across available history. Use **By model** to select a model and inspect its projects. **By project** shows the activity beside the project's completed milestones. The device selector restricts the analysis to one laptop. Project search matches model identifiers too. The dashboard uses local calculations without sending work to an external model.

Model usage is split by log record when available. A multi-model session can appear in several rows. For sessions with just a token counter and model name, model attribution is an estimate. Unknown includes missing IDs and unmatched usage. Without a detailed log, a total can be available even when output, edit counts or pricing are missing.

Output tokens can include reasoning. An edit means a recorded successful Codex file change or a confirmed Claude edit, write or notebook operation. A single operation can change several files. Shell edits, older agents and incomplete records can leave gaps. These counts indicate activity. Track finished work with milestones. The dashboard does not credit a specific model for completing a milestone.

**Time & efficiency** estimates activity from consecutive Codex and Claude log events up to five minutes apart. Recorded turn boundaries break the intervals. For ordinary foreground CLI processes, two consecutive busy scans up to 45 seconds apart count when no listening port is detected. Only CLI activity observed after this feature was installed contributes. Activity intervals are combined across sessions and machines so overlap counts once per view. Component rows can overlap. Hourly rates use output, edits and API equivalents from timed AI records only. Old agents, missing logs and incomplete timestamps limit coverage. Automated work can run unattended, so these hours cannot establish personal time or billable effort.

**Time on the current top 3** compares the last seven days of recorded activity to the leading groups in [Priorities → Next up](http://127.0.0.1:4785/#priorities). Each group includes the related folders shown when you expand it. Each second is shared equally among simultaneous projects, regardless of session count. The comparison uses up to three groups with open milestones and shows the largest other group. Hours on a project may include other work in the same folders. Activity never increases a milestone’s rank.

**Time on goal-linked projects** in AI analysis uses the same time allocation across a broader set of projects. It includes current focus links, projects with ARR milestones or planned subscriptions, and the shared revenue source. Folders grouped only by name in Priorities do not inherit those links. The current period covers the previous six days and today so far. The earlier period ends at the same time one week ago. Both use today's links. Editing links can change both percentages without changing the recorded activity. The change is measured in percentage points. For example, a change from 50% to 60% adds 10 points. The average time per edit uses all timed AI history. These figures describe activity and cannot establish quality or personal productivity.

## Long-term revenue

Open **Priorities → Edit plan** to change the annual recurring revenue (ARR) goal, date, confirmed monthly recurring revenue (MRR) and customer scenario. The revenue goal is separate from your current focus. A milestone marked as directly supporting ARR gets an additional 80 points while the goal exists. Marking a task complete never increases revenue.

Current ARR includes the shared source once. Enter other MRR without that source. The shared amount can use a different currency. Enter units of the source currency per unit of the target currency, along with an optional rate date. For example, with 1.25 CAD per USD, 1,500 CAD per month contributes 1,200 USD per month. The rate stays fixed until you edit it. Clearing the monthly amount removes the shared source. Under **Value & usage**, the shared-income link finds folders with that source name in their path. Changing your estimate currency leaves an existing ARR plan unchanged.

The checkpoint and final customer counts are separate end-state scenarios. Monthly offers are multiplied by 12, annual offers by one. One-time work and speculative income do not enter current ARR. Net new MRR per month spreads the remaining gap evenly over the time to the target date. The scenarios are editable planning assumptions, with no automatic billing reconciliation, churn, tax or delivery capacity model.

## Planning and measured usage

**Priorities** ranks open milestones locally. Edit the goal and link the projects you want to focus on. Every completed milestone has equal weight. Blocked milestones and completed work stay out of the next-action list. Dates are local calendar dates. The Overview progress bar covers all visible projects. The goal progress bar in Priorities covers linked projects when any are selected.

An explicit goal link adds 50 points. Otherwise shared words in a project name, notes or milestone title add up to 36. Urgency adds up to 30, high priority adds 16 and low priority subtracts 10. Smaller tasks get up to 8, the last unfinished milestone gets 6, and starred projects get 4. Ties use deadline and estimated net per hour when available. You can change any of these inputs. A project can be running at any completion percentage.

**Value & usage** separates historical token usage from prospective project economics. Usage comes from Codex thread counters and deduplicated Claude Code assistant records. The background indexer streams available logs once and resumes at saved byte offsets. Missing records, app retention, model switches and provider-specific accounting can affect totals. The seven-day chart requires dated records, so a total can exist without a matching chart entry. Each reporting device uses its own calendar day.

The USD API equivalent uses the static rate table in `lib/collector.mjs`. The estimate includes known input, cached input and output rates. Missing coverage and changing prices can affect it. Use your provider’s billing records for actual costs. You can compare rates with [OpenAI pricing](https://developers.openai.com/api/docs/pricing) and [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing).

Each editable estimate multiplies potential income by the likelihood of earning it. Planned cost adds time at your hourly value, other costs, and token costs at the entered blended price. Turn off **Include past tokens** for a forward-looking estimate. Net per hour uses the hours in that estimate. Estimated net excludes anything you leave out, including taxes and fees. Settings changes the currency label without converting amounts.

## Connect another laptop

1. Put both computers on the same trusted private network or a private VPN that allows device-to-device connections.
2. Choose **Devices → Add device**. Name the laptop and select the host's address reachable from that laptop. Choose **Create companion**. This enables a separate report receiver on TCP port 4786 by default. Desktop controls stay on loopback. Phone pairing is independent.
3. Download `chedboard-agent.mjs` and transfer it privately to the laptop. It includes a unique device credential. Keep it out of repositories and public file shares.
4. On the other Mac or Linux laptop, install Node.js 22.13+ and check the terminal tools listed in [setup troubleshooting](#setup-troubleshooting). Run the companion in its download folder.

```sh
node chedboard-agent.mjs
```

Leave the companion running for updates every 20 seconds. Use `--once` for a single report. After 75 seconds without a report, the laptop appears offline and no longer contributes to live counts. Its last snapshot remains available. **Settings → Devices** lets you download the companion again or revoke access and remove the last report.

If the host address changes, replace `host.example` with the new private address and restart the companion.

```sh
CHEDBOARD_HOST=host.example node chedboard-agent.mjs
```

If the local firewall asks, allow incoming connections from the trusted network for the report receiver. No internet port forwarding is needed.

Use the pencil beside any laptop in **Settings → Devices** to rename it in Chedboard. The pairing and history stay intact. To update an older companion, use **AI analysis → Get companion** or the download icon under Devices. Transfer the new file privately, stop the old process with Control+C, replace its file and run the same command. This adds per-model reporting, activity intervals, edit counts and Git matching to an existing pairing.
