# Bloom 0.16.4

## What's new

- **Local guided target engine:** Choose a case such as debugging behavior, tracing a request, reviewing side effects or understanding a component to get ranked, explained code targets. Recognition combines Bloom categories with language/framework constructs and runs without model calls or source-code uploads.
- **Saved recognition coverage:** Added a regression fixture for each of the 48 built-in language IDs and all four guide cases. This verifies the saved examples, not recognition accuracy for every program.

Study profiles, language recipes and saved color themes remain available. See [Study profiles](STUDY_PROFILES.md) and [usage](USAGE.md).

## Quick install

1. Download **bloom-highlighter-0.16.4.vsix** from the assets below.
2. In desktop VS Code, run **Extensions: Install from VSIX…** and select the file.
3. Run **Developer: Reload Window**, open a code file, then run **Bloom: Show Sidebar**.

Requires VS Code 1.95 or newer. [Full installation guide](https://github.com/the-keyst/bloom-highlighter/blob/main/INSTALL.md).

Highlights remain lexical reading aids. Framework recognition is not project-wide semantic analysis, and Dangerous view provides review cues rather than security findings.
