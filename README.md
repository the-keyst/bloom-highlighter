# Bloom Syntax Highlighter

[![Build status](https://github.com/the-keyst/bloom-highlighter/actions/workflows/ci.yml/badge.svg)](https://github.com/the-keyst/bloom-highlighter/actions/workflows/ci.yml)
![VS Code Version](https://img.shields.io/badge/VS%20Code-1.95%2B-000000?style=flat-square&labelColor=333333)
![Languages](https://img.shields.io/badge/Languages-Dart%20%7C%20TS%2FJS%20%7C%20Python%20%7C%20Rust%20%7C%20Go%2B-000000?style=flat-square&labelColor=333333)

![Bloom Highlighter: Clearer code. Easier reading.](media/branding/bloom-gold-purple-banner.png)

**Read unfamiliar and complex code faster.** Bloom is a semantic reading lens for VS Code that dims visual noise and brings execution flow, interfaces, structure, or risky operations into sharp focus on demand.

<!-- install-links:start -->
[Install from VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=theokeist-hcode-org.bloom-highlighter) · [Open in VS Code](vscode:extension/theokeist-hcode-org.bloom-highlighter) · [Releases](https://github.com/the-keyst/bloom-highlighter/releases) · [Installation guide](INSTALL.md)

*(Marketplace links activate once the listing is published.)*
<!-- install-links:end -->

---

## 🎯 Four Cognitive Reading Views

Instead of static colors for every token, Bloom lets you switch between four focused lenses directly from the Activity Bar:

| View | Purpose | Framework Example | Language Example | What to Notice |
| :--- | :--- | :--- | :--- | :--- |
| **Operational** | Follow execution flow | [React counter](samples/frameworks/Counter.tsx) | [Python task queue](samples/languages/task_queue.py) | Conditions, state mutations, returns, and side effects. |
| **Interfaces** | Map boundaries & APIs | [FastAPI routes](samples/frameworks/fastapi/tasks.py) | [Go task queue](samples/languages/task_queue.go) | Route handlers, functions, calls, and component boundaries. |
| **Structural** | Scan architecture | [Vue counter](samples/frameworks/Counter.vue) | [Java task queue](samples/languages/TaskQueue.java) | Imports, classes, declarations, and stable values. |
| **Dangerous** | Audit risky operations | [Flutter counter](samples/frameworks/Counter.dart) | [Python task queue](samples/languages/task_queue.py) | Lexical review cues for process execution (e.g., `subprocess.run`), file deletion, and dynamic evaluation. |

![Indented JavaScript and Python task runner examples showing Operational, Interfaces, Structural and Dangerous highlighting](media/store/bloom-javascript-views.svg)

### Who It's For
* **Developers onboarding or reviewing PRs:** Quickly trace state changes or API surfaces in large, unfamiliar files.
* **Students & learners:** Separate control flow from boilerplate declarations while learning new languages.
* **Focus-driven workflows:** Reduce visual clutter using customizable dimming and targeted category cues.

---

## 🚀 Getting Started

### Installation (VSIX Preview)
1. Download the latest `.vsix` build from [Releases](https://github.com/the-keyst/bloom-highlighter/releases) or the latest CI build artifact.
2. In VS Code, open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and run **Extensions: Install from VSIX…**.
3. Select the downloaded `.vsix` file, then run **Developer: Reload Window**.
4. Click the **Bloom** icon in the Activity Bar (or run **Bloom: Show Sidebar**).

### Using the Sidebar
* **View Switcher (Top):** Toggle between *Operational*, *Interfaces*, *Structural*, and *Dangerous* instantly (`bloom.speed: 0`).
* **Adjustments:** Fine-tune background dimming, update timing delays, and local framework cues.
* **Manual Categories:** Expand **Categories and colors** to toggle specific syntax categories or customize highlight colors per language.

---

## 🌐 Supported Languages & Frameworks

* **Languages:** Dart/Flutter, TypeScript/JavaScript, Python, Rust, Go, Java, and more.
* **Framework Cues:** React, Vue, Svelte, Flutter, FastAPI, Express-family routers, NestJS, Angular, Next.js, Nuxt, SvelteKit, and Astro.

Browse the full collection of [language and framework samples](samples/README.md). Requires desktop **VS Code 1.95+**.

> **Note:** Bloom is a code-reading aid. Classification relies on fast lexical and syntactic heuristics rather than full semantic type resolution; **Dangerous** highlights serve as visual review cues, not static security audits.

---

## ⚙️ Architecture & Performance

* **Flicker-Free Updates:** View switching is instantaneous by default. If a delay (`bloom.speed`) is configured, Bloom keeps previous highlights visible until replacement decorations are computed.
* **Cached Incremental Scrolling:** Scrolling reuses analyzed category spans and scope layers—unchanged decoration ranges are never re-submitted to the editor.
* **Pattern-Based Classification:** For Dart and JS/TS (including Vue/Svelte `<script>` blocks), Bloom separates callable boundaries and widget/DSL composition (*Interfaces*) from decisions, control flow, and writes (*Operational*). Declaration initializers, named-argument colons, type brackets, and arrow boundaries are excluded from false *Operational* matches, while nested callbacks preserve their own internal operations.

See [Shared construct analysis](docs/CONSTRUCTS.md) for the language-independent analysis model and framework recognition tiers.

---

## 🧪 Testing & Benchmarks

### Large-File Stress Suite
Run the rendering benchmark across 3,600-, 6,000-, and 12,000-line TypeScript, Dart, and Python files:

```bash
npm run test:large
