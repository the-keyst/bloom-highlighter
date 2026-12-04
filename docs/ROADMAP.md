# Bloom UI roadmap

The goal is to make Bloom feel like a small, familiar part of the VS Code
workbench: three distinct, compact views rather than one crowded dashboard.
Each view should use native-feeling controls, clear labels, keyboard access,
and the active editor for the actual code or reading.

These are proposed milestones, not a release commitment. The initial compact
Code Views, Study Views and Quick Navigation implementation is being delivered
together in 0.17.1; the milestone numbers describe feature groups, not strict
release boundaries.

## 0.17 target — Code Views

- **Code Views** has a compact home for Operational, Interfaces, Structural
  and Dangerous.
- Switching views and enabling or disabling highlighting is quick and
  obvious; move less-used settings out of the primary controls.
- The view follows familiar IDE patterns: concise rows or buttons, restrained icons,
  visible selected state, and no oversized explanatory cards.

## 0.18 target — Study Views

- **Study Views** has a separate, compact home for guided readings.
- Readers can choose a goal, review relevant code or text passages, understand
  why a passage was suggested, and navigate to it in the editor.
- Language recipes and saved study profiles are close to the reading workflow
  without overwhelming the initial view.
- Analysis remains local and optional feedback or experimental aids are
  secondary.

## 0.19 target — Quick Navigation

- **Quick Navigation** uses a focused, compact native tree with separate groups for Code Views,
  current-file status, related features, quick actions and adjustments.
- Related highlight categories are grouped under flow and state, APIs and types,
  program structure, and review risks.
- The hierarchy is easy to scan, with concise labels and direct access to
  category actions.
- It complements VS Code's existing file, symbol, and search
  navigation rather than duplicating a full explorer.

## After the initial views

Study Views can grow into optional, guided learning paths: ordered readings,
small comprehension prompts, and saved progress. These are exploratory ideas,
not part of the initial guided-reading milestone. Keep any future learning
content opt-in, easy to dismiss, and separate from the compact everyday
workflow.
