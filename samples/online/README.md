# Pinned online training sources

These are selected, explicitly licensed source files used as unlabeled inputs
to target-ranker distillation. Each repository folder preserves upstream paths,
includes its upstream license, and records the exact commit and file URLs in its
README. Repository metadata and selected files are mirrored in [manifest.json](manifest.json).
The trainer groups files by repository so files from one project do not count as
independent validation sources.

| Repository folder | Languages | License |
| --- | --- | --- |
| [libuv](libuv/README.md) | C | MIT |
| [thealgorithms-cpp](thealgorithms-cpp/README.md) | C++ | MIT |
| [thealgorithms-rust](thealgorithms-rust/README.md) | Rust | MIT |
| [thealgorithms-zig](thealgorithms-zig/README.md) | Zig | MIT |
| [nasm](nasm/README.md) | x86 Assembly | BSD-2-Clause |
| [afnetworking](afnetworking/README.md) | Objective-C | MIT |
| [pascalcoin](pascalcoin/README.md) | Pascal | MIT |
| [aspnetcore](aspnetcore/README.md) | C# | MIT |
| [rails](rails/README.md) | Ruby / Rails | MIT |
| [django](django/README.md) | Python / Django | BSD-3-Clause |
| [mojolicious](mojolicious/README.md) | Perl | Artistic-2.0 |
| [react](react/README.md) | JavaScript / React | MIT |

The [Express selection](express/README.md) is another pinned MIT-licensed
source group. None of these files are human relevance labels; their
distillation targets come from Bloom's existing heuristic.

Generate a separate, unlabelled review queue from these sources with
`npm run queue:target-model`. It never marks candidates relevant or approved.
