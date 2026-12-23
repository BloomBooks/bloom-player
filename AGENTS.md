# Issue tracker
This project tracks work in **YouTrack**, at https://issues.bloomlibrary.org/youtrack (Kanban
boards). Ticket ids look like **`BL-16572`** (`BL-` plus a number). The skill that talks to it is
**`youtrack-api`**. Use it for every tracker operation: reading an issue, finding the id for the
current work, listing or posting comments, and setting an issue's State. The higher-level
`youtrack-*` skills build on it.

To find the ticket id for the branch you are on, look for a `BL-XXXXX` token in the branch name.
Not every branch has a card. Small cleanups and tooling work are often done without one, so
finding no id is a normal outcome and not a reason to go hunting.

Team-wide workflow skills that are not specific to this repo (the preflight → self-review →
peer-review pipeline, Devin and Reviewable review handling, YouTrack operations) live in
https://github.com/BloomBooks/bloom-team-skills. Install them per its README (clone + symlink
into `~/.claude/skills`).

# Browser support

bloom-player must run in the oldest browsers in `package.json`'s `browserslist` (BL-17113):

- **Chrome 54**, because Bloom Reader, and Reading App Builder's Android apps (Android 5+), run it
  in the phone's Android WebView, which can be old.
- **iOS 12.2** (`ios_saf 12.2`), because Reading App Builder's iOS apps run on iOS 12.2 or higher
  (app-builders' "Installing and Building on Mac" guide, https://github.com/sillsdev/appbuilder-docs).

Other hosts don't need entries. BloomDesktop requires WebView2 112 or later
(`kMinimumWebView2Version` in BloomDesktop's `WebView2Browser.cs`), well above Chrome 54, and
BloomPUB Viewer bundles its own recent Chromium (Electron). Bloom Library's visitors can use any
browser; nothing here sets a minimum for them, though the bundle's syntax parses in anything as new
as Chrome 54, Safari/iOS 10.3 or Firefox 52.

The build rewrites newer *syntax* automatically (JS for the Chrome entry, which parses the least; CSS,
with its `-webkit-` prefixes, for both), but adds no polyfills, so browser *APIs* must exist in
both. Before using a newer API (e.g. `Array.prototype.at`, `Object.fromEntries`, `structuredClone`,
`globalThis`, `ResizeObserver`, `AbortController`), check MDN's compatibility table and add a
fallback or a small polyfill if needed. A book-folder activity script needs ES modules, so Chrome
61+. `e2e/bundle-browser-support.spec.ts` checks the built bundle's syntax and APIs against both,
and `pnpm test:old-chromium` runs it in the real Chrome; see Preflight checks below.

Don't write an `async` arrow function inside a component that is itself an arrow function
(`const X = () => { const save = async () => ... }`): esbuild then wraps the whole bundle as a
module ending in `export default`, and the player never loads. The test "the built player bundle
parses in chrome 54" catches it. Use `.then`, or an `async function` outside the component.

`browserslist` is the one place the versions are set. The JS build target, the lint's syntax level
and the smoke test follow its Chrome entry; the CSS target and the API check follow every entry. To
change the Chrome version, change these together:

- `browserslist` in `package.json`. `vite.config.ts` builds for it (`minimumBrowserTarget`), and
  the e2e test names and the smoke test read it.
- `ecmaVersionForChrome` in `eslint.config.js`: the newest syntax that browser parses (ES2016 for
  Chrome 54). Lint stops with an error until it has a row for the new version.
- `branchPoints` in `scripts/old-chromium-smoke.mjs`: where to find that Chromium build. The smoke
  test stops with an error until it has a row for the new version.
- Bloom Reader's `ReaderActivity.haveCurrentWebView` (BloomReader repo), which tells users with an
  older WebView to update. It must not accept a WebView older than this.

To change the iOS version, change its `browserslist` entry; the CSS target and the API check follow it.

These mention the versions in prose; update their wording too: `README.md`, the comments in
`vite.config.ts`, `eslint.config.js` and `tsconfig.json`, and the comment on Bloom Reader's
`MINIMUM_CHROME_VERSION`.

# Preflight checks

Checks `preflight` runs in this repo, in addition to its own steps.

## The player still runs in the oldest supported Chrome

See Browser support above. The e2e spec named there checks the bundle statically; this check runs
the player in that real old Chromium.

- **When it applies:** the diff changes anything that goes into the built player: anything under
  `src/`, the `dependencies` in `package.json` (or their versions in `pnpm-lock.yaml`),
  `vite.config.ts`, or the `browserslist` entries.
- **What to run:** `pnpm build:standalone`, then `pnpm test:old-chromium`. The first run downloads
  that Chromium (about 50 MB) into `node_modules/.cache`; a run takes about a minute. It has been
  used on Windows; on Linux it needs a display or `xvfb-run` for a Chromium older than 59.
- **What passing means:** it ends with "All books ran in Chrome NN" and exits 0. A book fails if
  it never shows a page or a page turn doesn't happen, or if the old Chromium throws an error that
  current Chromium doesn't. Lines marked "note, from the book's own files" come from a test book's
  own scripts and don't fail the check.

This check isn't in CI, so a change that doesn't go through an agent's preflight (a human's PR,
a bot's dependency bump) skips it. We could consider also running `pnpm test:old-chromium` in
`.github/workflows/release.yml`, which already builds on Ubuntu; its Linux path (`xvfb-run`) hasn't
been tried yet.

# The nightly run

`.github/workflows/nightly.yml` builds the player each night and runs the vitest unit tests, the
end-to-end tests (`pnpm test:e2e`) and the game tests (`pnpm test:e2e:games`). The game tests run
nowhere else on GitHub: the release workflow runs only the first two. Every book that a test plays
is in `public/testBooks/`.

- **What starts it:** the Greenhouse Supervisor bot, each night after BloomDesktop's nightly, with
  `gh workflow run nightly.yml --repo BloomBooks/bloom-player --ref master -f post_report=true`.
  The workflow has no `schedule:` trigger, because GitHub started scheduled runs of BloomBooks
  workflows hours late. Anyone can run it by hand from the Actions tab.
- **Its report:** every night, pass or fail, goes to Slack's #bloom-team-developers, with each
  suite's counts and time, the tests that passed only on a retry, and a link to the run
  (`scripts/nightly-report.mjs` composes it; the organization secret `BLOOM_SLACK_BOT_TOKEN`
  posts it).
- **Where its failures are recorded:** the Greenhouse triages each run as
  `.claude/skills/nightly-triage/SKILL.md` says. Each failure goes on a YouTrack card tagged
  Nightly Failure, whose summary starts "Nightly (bloom-player):", and the Greenhouse posts what it
  found in the thread of the run's Slack report.

# Where a person tests a change

This is the list that the `add-human-test-ideas` skill asks for: what bloom-player's automated
suites cannot reach, and where a person should test the rest.

Bloom Reader, Reading App Builder's apps, BloomPUB Viewer, the BloomPUB preview in Bloom's Publish
tab, and Bloom Library all run the same bloom-player code. So when a change is in bloom-player's own
code, testing it in one host tests it in all of them. The Playwright suite in `e2e/` loads the built
`bloomplayer.htm` in Chromium and can emulate touch. When a person needs to look or listen, use the
BloomPUB preview or BloomPUB Viewer, which takes a minute instead of a phone and a Bloom Reader
build.

A phone or tablet running Bloom Reader or a Reading App Builder app is needed when the result
depends on something that only that host has:

- the host's own code, such as how it opens the book, what it does with the messages bloom-player
  sends it (`src/externalContext.ts`), the Android back button, or the analytics it reports;
- an old Android WebView behaving differently from current Chromium in ways that
  `pnpm test:old-chromium` does not check, such as speed on a slow phone;
- how real touch hardware feels: swipe sensitivity, long presses, and sound timing through a
  phone's speaker.
