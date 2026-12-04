# Bloom Syntax Highlighter

<!-- install-links:start -->
[Install from VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=theokeist-hcode-org.bloom-highlighter) · [Open in VS Code](vscode:extension/theokeist-hcode-org.bloom-highlighter) · [Releases](https://github.com/the-keyst/bloom-highlighter/releases) · [Installation guide](INSTALL.md)

Marketplace links activate after the listing is published.
<!-- install-links:end -->

[![Build status](https://github.com/the-keyst/bloom-highlighter/actions/workflows/ci.yml/badge.svg)](https://github.com/the-keyst/bloom-highlighter/actions/workflows/ci.yml)
[![GitHub release](https://img.shields.io/github/v/release/the-keyst/bloom-highlighter)](https://github.com/the-keyst/bloom-highlighter/releases)
[![Supported languages](https://img.shields.io/badge/languages-10-blue)](docs/USAGE.md#supported-languages)

**Bloom makes unfamiliar code easier to read.** Its compact, IDE-style views emphasize different aspects of source code, while the navigation sidebar groups related features for quick access.

## Four Cognitive Reading Views

| View | Focus | Example cues |
|---|---|---|
| **Structural** | Declarations, types, and member organization | Classes, functions, fields |
| **Operational** | Decisions, control flow, and writes | Branches, loops, assignments |
| **Interfaces** | Composition and callable boundaries | Calls, constructors, callbacks |
| **Dangerous** | Lexical cues for potentially risky operations | Dynamic evaluation, deletion, process execution |

![Bloom's four views applied to Dart code](media/store/bloom-views.png)

The compact **Code Views** panel provides traditional IDE-style access to the four views. **Study Views** includes **AI findings**: Bloom's built-in ranking engine surfaces specific code regions and explains the syntax clues behind its recommendations, alongside guided readings, recipes, and profiles. **Quick Navigation** groups view switching, current-file status, feature controls, and adjustments.

## Who It's For

- Developers exploring an unfamiliar codebase
- Reviewers who want to focus on control flow, composition, or structure
- Learners using guided readings to understand how code is organized

## Getting Started

Download the `.vsix` from [GitHub Releases](https://github.com/the-keyst/bloom-highlighter/releases), then install it in VS Code with **Extensions: Install from VSIX…**. Open a supported source file and use the activity bar's **Code Views**, **Study Views**, and **Quick Navigation** panels to choose a view, explore AI findings, or follow a guided reading.

Use the view selector in Quick Navigation to switch between Structural, Operational, Interfaces, and Dangerous. Bloom keeps the selected view available as you navigate between supported files.

## Supported Languages

Bloom supports ten language profiles, including JavaScript and TypeScript (with Vue and Svelte script regions), Dart, Python, Java, C#, Go, Rust, PHP, and Ruby. See [Usage](docs/USAGE.md#supported-languages) for details.

## Notes

Bloom is a visual aid, not a replacement for language-server semantics. Analysis is based on syntax patterns and language-specific heuristics.

## Documentation

- [Usage guide](docs/USAGE.md)
- [Study profiles](docs/STUDY_PROFILES.md)
- [Roadmap](docs/ROADMAP.md)
- [Shared construct analysis](docs/CONSTRUCTS.md)
- [Release notes](docs/RELEASE_NOTES.md)

## Architecture & Performance

- **Flicker-free updates:** Bloom keeps previous highlights visible until replacement decorations are ready.
- **Incremental scrolling:** Scrolling reuses analyzed category spans and scope layers; unchanged decoration ranges are not submitted again.
- **Pattern-based classification:** Dart and JavaScript/TypeScript (including Vue/Svelte script regions) classify ordinary calls, constructors, and callbacks without recognizing custom library names. Interface composition and callable boundaries are separated from operational decisions, flow, and writes. Declaration initializers, named-argument colons, type brackets, and arrow boundaries are excluded from misleading Operational matches. Nested callbacks retain their own operations.

## Testing & Benchmarks

### Large-file stress suite

Run the rendering benchmark across 3,600-, 6,000-, and 12,000-line TypeScript, Dart, and Python files:

```bash
npm run test:large
```

The suite exercises split editors, scrolling, all views, delayed updates, stale edits, unchanged repaints, and category replacement. Timing diagnostics describe cached decoration preparation and submission, not display frame times.

For native editor API checks, launch an isolated VS Code extension test host with `--extensionDevelopmentPath=<repo> --extensionTestsPath=<repo>/tests/host`, a temporary workspace, and separate `--user-data-dir` / `--extensions-dir` under `.vscode-test`. The host test checks real scrolling and edits and writes `tests/host/result.json`. An empty-decoration-state check is separate from visual frame capture; these tests alone do not certify zero visible flicker.
