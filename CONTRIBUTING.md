# Contributing to Chedboard

Use Node.js 22.13 or later on macOS or Linux. Run `npm run doctor` to check local prerequisites. Integration tests use `ps`, `openssl` and either `lsof` or Linux procfs. Python 3 enables the optional pseudo-terminal test.

## Local development

```sh
npm ci
npm run demo
```

The demo serves fictional projects at [127.0.0.1:4788](http://127.0.0.1:4788). Restart it to reset changes. Use this mode for screenshots and examples. Normal mode uses a private directory and requires an explicit choice to enable local discovery.

For README previews, capture only the demo page in light and dark mode. Check both images and their metadata for private details before updating the SHA-256 hashes in `scripts/check-privacy.mjs`. Run `shasum -a 256 docs/images/overview-*.png` to get the new hashes.

| Area | Files |
| --- | --- |
| HTTP API, storage and scanning | `server.mjs` |
| Local app and process readers | `lib/collector.mjs`, `lib/history.mjs` |
| Pairing and network boundaries | `lib/network.mjs`, `lib/sender.txt`, `lib/phone.mjs`, `lib/web.mjs` |
| Planning and grouping | `lib/planning.mjs`, `lib/duplicates.mjs`, `public/focus.js` |
| Interface and calculations | `public/` |
| Sample activity | `lib/demo.mjs` |
| Shared dashboard model and editing | `lib/workspace.mjs` |
| In-browser demo and static build | `lib/browser-demo.mjs`, `scripts/build-demo.mjs` |

The companion combines the collector, generated credentials and a sender template into one standalone file. Keep the collector free of runtime packages and relative imports. Never commit a generated companion.

## Preview the GitHub Pages demo

Run `npm run build:demo` to generate a static site in `dist/demo/`. Serve it over localhost or HTTPS. For example, run `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist` and open [the demo preview](http://127.0.0.1:8080/demo/).

The build includes only the files listed in `scripts/build-demo.mjs`. Keep the static entry point independent of the local API. Check editing and reset in the browser and confirm that no requests go to `/api/`. GitHub Pages serves the contents of the build directory at the root of the separate `gh-pages` branch. A change on `main` needs a fresh build and a separate update to that branch.

## Checks

- `npm test` runs directly in a fresh checkout. The discovery tests exercise the production readers and the downloaded companion using temporary home directories, fictional app databases and synthetic logs. Test servers use loopback. The terminal test inspects process metadata and filters its results to the temporary test folder.
- `npm run assets` rebuilds the icon sprite, app icons, Inter font and bundled QR generator from locked development packages. Check third-party notices when updating these packages.
- For browser integration tests, install Chromium with `npx playwright install chromium`, then run `npm run check:ui` and `npm run check:phone`. For the optional WebKit pass, install it with `npx playwright install webkit` and run `WEBKIT=1 npm run check:phone`.
- `npm run check:privacy` inspects the Git index. Stage intended changes before running it. Review the staged diff yourself, including sample values and filenames. Automated checks can miss personal details.

## Before a pull request

1. Keep the change focused and add tests for new behavior. Use synthetic fixtures and avoid production session logs.
2. Verify that manual mode stays private, demo mode uses no local data, and the phone surface stays read-only.
3. Check `git diff --cached --stat` and `git diff --cached`. Exclude credentials, profile data, private screenshots and generated reports.
4. Describe the change, the checks you ran and any limitations in the pull request. Use the [private reporting instructions](SECURITY.md) for security concerns.
