# kw-userscript-harness

Create a Bun userscript project and review changes with a coding agent in **one visible Chromium tab**. Tampermonkey runs the script. The agent can pause updates, let you reproduce a problem, inspect the same page, and apply its fix.

The first release creates new projects. It targets Chromium with Tampermonkey and has been exercised on Windows. The example adds a highlight button to [Example Domain](https://example.com/).

## Quick start

Install Bun 1.3.5 or newer and Node.js 22 or newer. The first browser run downloads Playwright Chromium and Tampermonkey. Live development needs a graphical desktop.

**Install from the [v0.1.0 release](https://github.com/Kenya-West/kw-userscript-harness/releases/tag/v0.1.0).** Start in a new empty parent folder. These PowerShell commands use the tested package directly while npm registry publication is pending.

```powershell
$package = 'https://github.com/Kenya-West/kw-userscript-harness/releases/download/v0.1.0/kw-userscript-harness-0.1.0.tgz'
bun add --dev $package
bun run kw-userscript-harness create my-userscript
Set-Location my-userscript
bun pm pkg set "devDependencies.kw-userscript-harness=$package"
bun install
bun run dev
```

Once the package is on npm, you can use the shorter registry workflow.

```sh
bunx kw-userscript-harness create my-userscript
cd my-userscript
bun install
bun run dev
```

For a local package before npm publication, see [Testing a packed copy](#testing-a-packed-copy).

1. Open the generated `AGENTS.md` with your agent. Set your script's name, unique namespace, description, exact URL matches, grants and license in `userscript.json`. Metadata keys omit the leading `@`. Arrays repeat a directive. Use a numeric dotted version in `package.json`.
2. Replace `src/index.ts`. Use relative imports for local modules. Launch a concrete matching URL with `bun run dev https://example.com/` when the first match contains wildcards. Sign in yourself if the target needs an account.
3. Leave the development terminal open. On a successful change the harness updates the installed script and reloads its tab. Run the commands below from a second terminal. An agent with short-lived shells can call `bun run dev --once` at startup and after edits.
4. When a change is ready, ask the agent to hand over the tab. Reproduce the issue and leave the page as it is. After inspecting the page the agent can resume and apply the latest edit.

| Command | Result |
| --- | --- |
| `bun run status` | Identify the browser and target, then check the installed build's execution marker. |
| `bun run review` | Wait for any current update to finish and hold subsequent edits. The agent must also stop browser actions. |
| `bun run resume` | Build from the latest source, apply changes once, then resume watching. |
| `bun run stop` | Stop the project run and watcher, remove its temporary installation and retain the dedicated profile. |
| `bun run test` | Run the generated Node browser tests in a separate headless Chromium with Tampermonkey. |
| `bun run build` | Write one readable installable script to `dist/<package-name>.user.js`. |
| `bun run release direct` | Build and preview a direct release. Publication requires `--submit`. |

Use `bun run test` in generated projects. The shorter `bun test` bypasses the launcher that sets up the test browser.

## Working with agents

The CLI prints a Chrome DevTools MCP connection command and the tab's target ID. Configure your MCP client to launch `chrome-devtools-mcp` with the printed `--browserUrl=http://127.0.0.1:PORT`. Restart that server if it already owns a different browser. List pages and select the matching URL explicitly. The extension welcome page may be first. Check the feature itself after verifying the marker.

The harness uses [SourceMonkey's sm-dev](https://github.com/jshute96/SourceMonkey/blob/v0.6.0/docs/user-guide/sm-dev-reference.md) with its Tampermonkey backend. The script is installed through the manager during development. No separate loader or local file grant is needed. A successful build and a URL match alone cannot prove a script ran. The harness checks a per-build marker on the document element.

Review pauses the harness. It cannot prevent unrelated browser tools from clicking or reloading. The generated agent instructions describe that handoff. A build error leaves the last working script installed. Keep scripts idempotent on sites with dynamic navigation.

### Profiles and recovery

- `.kw/` holds local run information, build output and the verified publication record. Never commit it. The development profile is stored under `~/.kw-userscript-harness/<project-path-hash>/`. Publishing uses another profile to keep scripts under development away from the signed-in Greasy Fork page.
- The debugging endpoint binds to loopback. Keep access local and close the dedicated browser when done. Use only trusted projects and dependencies. Your normal browser profile stays separate.
- Pressing Ctrl+C stops the watcher. The detached run can outlive the terminal. Use `bun run stop` before moving the directory, changing the target or renaming the package. If the browser has closed, use stop followed by dev. If an interrupted update left `.kw/applying`, check its recorded process ID before removing the stale file.
- If installation fails, inspect the error, Tampermonkey's **Allow User Scripts** permission and its **Easy Save** setting in the dedicated profile. If the marker is missing, check redirects, login, actual URL matches and console errors. The harness never reports an expected match as verified execution.

## Testing and building

The generated test uses `withFixture("tests/article.html", async page => { … })` from `kw-userscript-harness/testing`. It drives Playwright in an isolated browser using the actual test build. Replace the sample with a minimal HTML reproduction and assertions that exercise your script. Test metadata matches loopback instead of the production site. Keep test data synthetic. A script or external dependency that makes requests may still need network access.

Bun bundles browser TypeScript into an IIFE. Import styles or HTML as text, for example `import css from "./style.css" with { type: "text" }`, then insert them from the script. Use permitted, pinned `@require` entries for third-party scripts. The bundler rejects bare package imports. If a library must be included as a local source module, include its source, version and license as required and check the resulting bundle.

Release builds omit the development marker and preserve readable code. Before publishing, inspect the artifact for third-party attribution, correct matches, description, version and permissions. The 2 MB and development-reference checks cover only part of [Greasy Fork's rules](https://greasyfork.org/en/help/code-rules).

## Publishing a userscript

Choose one release path per script. Both commands are dry runs until you add `--submit`. Keep the script ID with your release notes. A verified release saves the ID and URL locally in `.kw/publication.json`. On another machine supply `--id N` for an existing listing. Always check the destination before submitting.

### Direct

```sh
bun run release direct
bun run release direct --submit
bun run release direct --id 12345 --submit
bun run release verify --id 12345
```

Use the second command for a new script and the third for an update, replacing the example ID. The harness opens Greasy Fork, uses its [prefilled form](https://greasyfork.org/en/help/api) and attempts submission in the browser. Complete any required login, first-time notices, checks or warnings in that browser. If login prevented the form from opening, retry after login. If submission is uncertain, inspect the listing and verify its version before retrying.

### GitHub releases and synchronization

Use a public GitHub repository for the userscript with a default branch and an authenticated GitHub CLI. Push the intended source revision first. A GitHub release creates a tag on the repository's default branch unless the tag exists. Keep that branch consistent with your build.

```sh
bun run release github OWNER/REPO
bun run release github OWNER/REPO --submit
bun run release webhook OWNER/REPO --submit
bun run release verify --id 12345
```

The first submission creates a GitHub release with the compiled file as an asset. The harness checks that the latest download matches the build and opens Greasy Fork's automatic import form. If the release is already present and import has not happened, add `--import-only` to skip uploading. Check for an existing listing first.

For faster updates use the release webhook. Get the GitHub payload URL and secret from [Greasy Fork's webhook page](https://greasyfork.org/en/users/webhook-info), set `KW_GF_WEBHOOK_URL` and `KW_GF_WEBHOOK_SECRET` in your private shell and run the webhook command once with repository admin access. Clear those variables afterward. You can also configure the hook in GitHub settings using JSON and release events. Never paste secrets in chat or commit them.

For later versions increment the version, push source, then run `bun run release github OWNER/REPO --id 12345 --submit`. Keep the asset name stable. Webhook delivery can precede synchronization. If verification still shows the old version, run only `verify` again later. An error after GitHub publication does not undo the release.

## Testing a packed copy

From this repository run the following commands to check the harness. The form tests use intercepted traffic. No sample userscript is submitted.

```sh
bun install --frozen-lockfile
bun run check
bun run test
node node_modules/playwright-core/cli.js install chromium --no-shell
bun run test:forms
npm pack
node tests/packed.mjs kw-userscript-harness-0.1.0.tgz
```

Set `KW_LIVE_TEST=1` for the additional live test against Example Domain. This opens a visible test browser and exercises review, resume, restart and installation of the production file.

To create a project before registry publication, install the tarball in an empty parent directory with `bun add /absolute/path/to/kw-userscript-harness-0.1.0.tgz`. Run `bun run kw-userscript-harness create my-userscript`. In the generated project's `package.json`, point the harness dependency at the same tarball using a `file:` path. Then run `bun install` and `bun run dev` in that project.
