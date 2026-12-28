# Privacy and security

## Data boundaries

| Mode | What happens |
| --- | --- |
| Browser demo on GitHub Pages | Loads static files from GitHub. Each tab has its own fictional workspace in memory. Edits reset on reload. The browser can remember the selected theme and the current view. |
| Local demo | Uses fictional examples in memory until the demo server stops. Skips profile files, local discovery, pairing and companion downloads. |
| Manual (default) | Reads metadata for folders you add, including filenames for the folder and Git metadata when present. You can enter notes, milestones and financial assumptions. |
| Local tracking | Every 15 seconds, inspects supported AI app records, open desktop app names, foreground terminals, working directories and listening development servers. |
| Paired laptop | A companion running on the other computer submits reports about that computer every 20 seconds to the host you selected. |
| Paired browser | A read-only HTTPS interface shows visible projects, notes, usage, goals and financial information on a paired phone. |

The browser demo has no dashboard API. It computes changes in your browser and does not upload edits. Use fictional details when trying it.

The local dashboard uses no hosted backend or analytics service. Its web assets are bundled. The local interface has no password. Other processes and users able to access the host's loopback interface may reach it. Run Chedboard only on a computer you trust. Do not forward its ports to the public internet.

## Local records

`npm run doctor` checks setup without scanning activity. Supplying `-- --sources` explicitly requests a one-time read-only scan, even when tracking is paused. Its output includes supported app names, counts of discovered sessions and model coverage. It skips usage indexing and omits project paths, model IDs and session content.

Desktop presence uses a fixed list of application process names. A paired companion can send these names with its activity report. Chedboard does not inspect window contents, read browser tabs or use Accessibility permissions to identify apps. Opening ChatGPT or Claude alone gives no evidence of the model selected in a regular chat.

Tracking reads local app databases and portions of session files. The usage indexer can read complete log files to compute totals and resume from a saved offset. Metadata includes project names, paths, branches, Git fingerprints, short task labels, model names, timestamps, session identifiers, executable names, PIDs, ports, token counts, estimated costs, edit counts and activity intervals. Short titles, paths and imported labels can contain private information.

Reports omit raw transcripts, source files, terminal output, command arguments and environment variables. The collector compares Git remote identifiers using fingerprints and omits the underlying remote URLs. Tool providers control the retention of their own logs.

The host stores settings, plans, local activity history, usage summaries, device credentials, keys and paired reports in `~/.local/share/chedboard` by default. The companion can store its usage index in the same location on its own machine. Set `CHEDBOARD_HOME` to choose a different **private directory outside the checkout**. Browser storage also retains appearance, filters and other view state.

## Pairing and removal

- Use a trusted private network. The optional laptop receiver listens on all IPv4 interfaces and accepts authenticated reports. Its default TCP port is 4786. The optional phone interface binds to the chosen private address on port 4787 by default.
- Keep the downloaded companion private. It contains a per-device credential and the host certificate. In **Settings → Devices**, remove the device to revoke access and remove its report. Stop the companion on the other laptop and discard the downloaded file.
- Verify the phone certificate on the host and phone before entering the one-time code. The QR image contains the address. Keep the pairing screen private. Revoke individual phone browsers or turn off phone access on the host.
- **Pause tracking** stops new local discovery. It leaves existing plans, history and usage indexes on disk. Connected laptops run independently. Closing a browser tab leaves the server running.
- To retire a workspace, stop companions, revoke pairings and stop the host. Back up anything you need before removing the private data directories and clearing site data in each browser. Original project files and AI app logs remain under their respective applications.

## Reporting a problem

Use **Security → Report a vulnerability** on GitHub to report a security issue privately. Describe the affected version, operating system, impact and a minimal reproduction with fictional data. Never post device credentials, raw reports, pairing codes, local paths, session logs or financial details in a public issue.
