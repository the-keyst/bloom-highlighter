# Bloom Syntax Highlighter

[Build status](https://github.com/the-keyst/bloom-highlighter/actions/workflows/ci.yml)

![Bloom Highlighter: Clearer code. Easier reading.](media/branding/bloom-gold-purple-banner.png)

Make code easier to read. Bloom brings flow, functions and structure into focus while you code in VS Code.

## Who Bloom Highlighter is for

- Students and beginners learning programming.
- Developers reading unfamiliar or complex code.
- People who find additional visual cues helpful for focus and navigation.

<!-- install-links:start -->
[Install from VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=theokeist-hcode-org.bloom-highlighter) · [Open in VS Code](vscode:extension/theokeist-hcode-org.bloom-highlighter) · [Releases](https://github.com/the-keyst/bloom-highlighter/releases) · [Installation guide](INSTALL.md)

Marketplace links activate after the listing is published.
<!-- install-links:end -->

## Pick your view

- **Operational** — follow conditions, returns and state changes.
- **Interfaces** — find functions, calls, contracts and components.
- **Structural** — spot declarations, imports and stable values.
- **Dangerous** — review potentially risky operations, with optional stronger focus.

Examples from framework and language samples:

| View | Framework example | Language example | What to notice |
| --- | --- | --- | --- |
| **Operational** | [React counter](samples/frameworks/Counter.tsx) | [Python task queue](samples/languages/task_queue.py) | Conditions, state changes, returns and effects. |
| **Interfaces** | [FastAPI routes](samples/frameworks/fastapi/tasks.py) | [Go task queue](samples/languages/task_queue.go) | Route handlers, functions, calls and component or API boundaries. |
| **Structural** | [Vue counter](samples/frameworks/Counter.vue) | [Java task queue](samples/languages/TaskQueue.java) | Imports, classes, declarations and stable values. |
| **Dangerous** | [Flutter counter](samples/frameworks/Counter.dart) | [Python task queue](samples/languages/task_queue.py) | Review cues include process execution, deletion and dynamic evaluation. For example, Python `subprocess.run(command)` is highlighted; this is a lexical cue, not a security finding. |

![Indented JavaScript and Python task runner examples showing Operational, Interfaces, Structural and Dangerous highlighting](media/store/bloom-javascript-views.png)

Open the Bloom icon in the Activity Bar. **Code Views** provides compact controls for the four highlight views and their settings. **Study Views** brings guided reading, language recipes and saved profiles together; choose a reading goal to find useful code or text passages, with experimental color focus and optional feedback kept secondary. **Quick Navigation** groups related highlighting features in a native tree. See the [study profile guide](docs/STUDY_PROFILES.md) and [usage guide](docs/USAGE.md) for details.

## Get started

Download the build artifact (GitHub sign-in may be required), unzip it, and run **Extensions: Install from VSIX…** in VS Code. Select the `.vsix`, then run **Developer: Reload Window** and **Bloom: Show Sidebar**.

Supports Dart/Flutter, JavaScript/TypeScript, Python, Rust, Go and many more. Includes local framework cues for FastAPI, React, Vue, Svelte, Express-family routers, NestJS, Angular, Next.js, Nuxt, SvelteKit and Astro. Browse the [language and framework examples](samples/README.md). Requires desktop VS Code 1.95+.

Bloom is a reading aid: lexical rules can be approximate, and Dangerous highlights are review cues.

Tags: syntax highlighting, code reading, functions, Dart, Flutter, JavaScript, TypeScript, React, Vue, Svelte.

[Usage](docs/USAGE.md) · [Study profiles](docs/STUDY_PROFILES.md) · [Roadmap](docs/ROADMAP.md) · [Improvements](docs/IMPROVEMENTS.md) · [Contributing](CONTRIBUTING.md)

The language independent analysis model and current framework recognition levels are documented in [Shared construct analysis](docs/CONSTRUCTS.md).


**Code Views** keeps the four view controls in a compact list. **Adjustments** is grouped in a collapsed dropdown and includes color themes, language controls, dimming, timing and framework cues. **Manual categories** keeps category switches and individual colors accessible. **Study Views** contains guided reading; **Quick Navigation** groups related categories and quick actions.
View switching is instant by default (`bloom.speed: 0`). If you configure a delay,
Bloom keeps the previous highlights visible until their replacements are ready.
Scrolling reuses analyzed category spans and scope layers; unchanged decoration
ranges are not sent to the editor again.


Run `npm run test:large` for the 3,600 / 6,000 / 12,000-line TypeScript,
Dart, and Python rendering stress suite. It exercises split editors, scrolling,
all views, delayed updates, stale edits, unchanged repaints, and category replacement.
Timing diagnostics describe cached decoration preparation and submission, not display frame times.

For native editor API checks, launch an isolated VS Code extension test host with
`--extensionDevelopmentPath=<repo> --extensionTestsPath=<repo>/tests/host`, a temporary
workspace, and separate `--user-data-dir` / `--extensions-dir` under `.vscode-test`.
The host test checks real scrolling and edits and writes `tests/host/result.json`.
An empty-decoration-state check is separate from visual frame capture; these tests
alone do not certify zero visible flicker.

### Pattern-based classification

Dart and JavaScript/TypeScript (including Vue/Svelte script regions) classify ordinary calls, constructors and callbacks without recognizing custom library names. Interfaces includes composition and callable boundaries; Operational shows decisions, flow and writes. Declaration initializers, named-argument colons, type brackets and arrow boundaries are excluded from misleading Operational matches. Flutter widget construction follows the same rules as custom DSL composition; nested callbacks retain their own operations. Optional framework enrichment distinguishes derived values from lifecycle effects. Dart uses bounded syntax heuristics rather than semantic type resolution; other languages retain their lexical profiles.
