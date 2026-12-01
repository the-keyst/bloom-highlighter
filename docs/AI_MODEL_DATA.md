# Offline target-model data

Bloom has two distinct offline guidance paths. The learned code reranker scores code regions already proposed by the deterministic engine; it does not generate code, find missing regions, or send source to a service. A separate prose prototype navigates Markdown and plain-text sections using headings, lists, and literal cue words. It is not a semantic language model.

## Annotation format

Candidate examples live in `tests/fixtures/target-engine-training-candidates.json`. Each record identifies:

- the language, guide case and exact candidate text;
- independent reviewer judgments with `positive`, `negative`, or `uncertain` labels and rationales;
- provenance (`repo-sample`, `synthetic`, `user-provided`, `licensed-corpus` or `user-feedback`);
- the license or consent basis and review status. An approved corpus label requires two distinct reviewers to agree, or an independent adjudicator to resolve disagreement. `source.groupId` keeps related files from an upstream repository together.

Reviewer judgments are evidence, not ground truth. One reviewer may be mistaken; disagreement and uncertainty are preserved rather than silently converted into a binary label. Only agreement or explicit independent adjudication can approve a corpus example for training. Keep training and evaluation splits grouped by upstream repository, not individual files.

Generate source-backed candidates for review with:

```powershell
npm run queue:target-model
```

This writes `tests/fixtures/target-engine-review-queue.json`, preserving source
paths and repository groups. Each entry starts with an empty `reviews` array.
Add at least two records with distinct reviewer IDs, a `positive`, `negative`,
or `uncertain` relevance, a rationale, and an ISO `reviewedAt` timestamp. Then
run:

```powershell
npm run resolve:target-reviews
```

Unanimous binary labels are approved; uncertainty or disagreement becomes
`disputed` and stays out of training until a separate adjudicator records a
binary decision and rationale. The command reports raw exact agreement, not a
chance-adjusted reliability statistic; reviewer IDs are recorded but are not
identity-verified. Assign approved entries to a `train` or
`evaluation` split, keeping whole repositories together. Train directly from
the reviewed queue with
`npm run train:target-model -- tests/fixtures/target-engine-review-queue.json`.
The queue only contains regions the current engine can already propose, so it
can assess reranking but cannot reveal targets missing from candidate generation.

After a user selects a guided-reading target, Bloom offers an optional helpful /
not-helpful rating. A rating is stored locally only after an explicit choice;
it contains the case, language, candidate feature values and a one-way hash for
grouping feedback from the same file. It does not store source text or file
paths. The local log is kept under VS Code's extension global-storage folder.
Use **Bloom: Export Guided Reading Feedback** to choose where to save a
training-corpus JSON file. These one-click ratings are explicitly tagged as
lower-weight feedback (weight 0.25), not approved review labels. They can augment training,
but cannot serve as evaluation evidence or satisfy the independent-review
validation gate by themselves. Merge the exported entries into a corpus that
also contains resolved review examples before training. Feedback does not
change the bundled model unless the user exports it and explicitly runs
`npm run train:target-model -- <file>`.

## Prose guidance prototype

Open any of the synthetic files under `samples/text-guidance/` in VS Code and
choose **Bloom: Guide Me Through Text** (or the guided-reading button). The
prototype supports Markdown and plain text and offers overview, actions,
decisions/risks, and evidence/details goals. It ranks sections from heading
names, lists, and a small set of literal terms. The work-type examples cover
technical documentation, project notes, support tickets, business memos, and
analysis reports. Unstructured Lorem Ipsum intentionally yields no suggestion:
filler content does not contain evidence of meaning. This feature is separate
from the code ranker, does not train a model, and does not claim semantic
understanding.

## Domain coverage

The corpus is being balanced around the two requested priorities:

| Priority | Language and framework coverage |
| --- | --- |
| Debugging compiled/native code | C, C++, Rust, Zig, x86 Assembly (NASM syntax), Objective-C, Pascal, and C# |
| Reviewing dynamic/framework side effects | Ruby/Rails, Python/Django, Perl, and JavaScript/TypeScript with React |

Bloom now supplies case-by-language-family and exact-language interactions for each candidate signal. This lets training learn, for example, different weights for error-path evidence in native debugging versus mutation/danger evidence in dynamic side-effect reviews; context by itself does not change order unless the candidate evidence differs. This is a ranking context, not a rule that disables other guide cases for a language. ASM support currently targets NASM-style x86 syntax; Pascal support is lexical and does not model every compiler dialect. Neither adapter replaces a compiler or debugger.

Count independent upstream repositories as the measure of corpus breadth; many files from one project are still one source group. External files are grouped by repository during distillation and can use `source.groupId` for supervised validation. The project-specific held-out scores remain heuristic agreement until reviewers provide relevance labels.

## Source policy

- Original synthetic snippets can be added without third-party source code, but still need label review.
- Repository examples must retain their relative source path and repository license.
- User-provided code is excluded until its author explicitly agrees to store and use it for training. Do not commit private or customer code by default.
- External examples require a source URL, exact revision, license identifier and attribution. A dataset's own license does not automatically relicense code it collected. Only add examples when both redistribution and model-training terms are clear.
- Public code corpora can broaden syntax coverage, but code/docstring pairs are not labels for Bloom's four reading cases. Do not treat them as target relevance labels without annotation.

The current candidate file contains 30 draft labels from original synthetic examples and Bloom's MIT-licensed samples. They cover three languages and all four guide cases; every example is still marked `needs-review`, and none are eligible for supervised training. No user-submitted code has been supplied. The pinned repositories under `samples/online/` are licensed weak-distillation inputs, not human-labeled target examples. They add independent groups for C, C++, Rust, Zig, x86 Assembly, Objective-C, Pascal, C#, Ruby/Rails, Python/Django, Perl, and React; Express remains an additional JavaScript group. The source index records the exact revisions, files, and licenses. Their teacher-generated labels only teach imitation. GPL-3 C examples, CC-BY .NET samples, and a Pascal source with ambiguous file-level terms were excluded from this import. CodeSearchNet was considered but not imported: its function/docstring pairs do not match Bloom's guide-case labels, and its code requires per-repository license review. The 192 entries in `target-engine-cases.json` remain recognition regression fixtures; they are not model training data.

## Training and runtime

The CPU-only trainer is `scripts/train-target-ranker.js`, using sparse logistic regression over candidate evidence (guide case, region size, cue count, categories, constructs and engine priorities). It does not embed raw source text in model features. Curated examples need two independent agreeing reviewers or independent adjudication. User feedback can contribute at lower weight, but only resolved review labels are used for grouped validation; every case needs positive and negative training labels, and held-out AUC must reach 0.60.

For automatic bootstrapping without human labels, `npm run distill:target-model` creates pairwise preferences from the existing heuristic's top-five target ordering across supported code files under `src/` and `samples/`, then trains the same small model. It excludes `src/ai/` to avoid distilling the ranker against its own implementation. Online files are grouped by upstream repository for held-out validation. The latest run generated 2,355 preference pairs from 112 files (27 under `src/`, 85 under `samples/`), with five-fold held-out teacher agreement of 0.846 debug, 0.862 side-effect review, 0.784 request tracing, and 0.909 component understanding. The corpus contains eight online native repositories and five online dynamic/framework repositories; the remaining online source groups are covered by the pinned-source index in `samples/online/`. These scores measure imitation of the heuristic teacher only—not correctness, usefulness or improvement. The model is explicitly marked `heuristic-distillation`; do not present its score as human-reviewed recognition.

After resolving reviews and assigning the `train` split:

```powershell
npm run train:target-model
```

The trainer uses approved `train` examples and writes
`out/ai/models/target-ranker.supervised.json`. If user ratings are included,
the artifact is marked `mixed-feedback`; otherwise it is marked
`human-supervised` (neither label means ground truth). The separate `evaluation` split
stays out of fitting; score it with:

```powershell
npm run evaluate:target-model
```

Evaluation requires both labels and at least three independent source groups
per case. Automatic distillation writes the separate
`out/ai/models/target-ranker.heuristic.json` artifact. During packaging,
`scripts/build-target-ranker.js` selects which artifact becomes the runtime
`target-ranker.json`:

```powershell
# Default build: distill and package the heuristic imitation model.
npm run package

# Explicitly package a previously trained supervised artifact instead.
$env:BLOOM_TARGET_RANKER = 'supervised'
npm run package
Remove-Item Env:BLOOM_TARGET_RANKER
```

Supervised selection fails if the artifact is missing or has the wrong training
mode; it never silently falls back. Distillation and supervised training write
different files, so packaging cannot overwrite a supervised artifact. The
extension loads only the selected runtime model to rerank existing code
candidates. Without a selected model, it uses deterministic heuristic ranking.
For local development, run `npm run select:target-model` with the same
`BLOOM_TARGET_RANKER` setting before launching the extension.
The generated JSON contains only feature weights, not snippets.

The optional **Model color focus** sidebar control uses the selected candidate's
positive category-feature contributions to brighten category colors only within
that candidate's source range. It is disabled by default, does not change saved
themes or ordinary syntax highlighting, and clears when the source document is
edited. With the default heuristic-distilled model, this visualizes the
heuristic teacher's preferences; it does not independently establish that a
category or region is relevant or correct.

## Parameters to know

The current values are code defaults, not user-facing settings or CLI flags:

| Parameter | Current value | Meaning |
| --- | ---: | --- |
| Teacher candidates | Top 5 | Each file/case contributes pairwise preferences among the heuristic's five highest-ranked regions. |
| Distillation folds | 5 | Independent source groups (upstream repositories for online files) are held out in five folds. |
| Minimum distillation AUC | 0.65 | Stops packaging if the small model cannot imitate teacher ordering well enough; this is not an accuracy threshold. |
| Logistic-regression epochs | 500 | Full-batch optimization passes over the training rows. More passes can improve fit but may overfit. |
| Learning rate | 0.12 | Update step size during optimization. Too high can destabilize training; too low can underfit. |
| L2 regularization | 0.01 | Shrinks weights to reduce overfitting. Larger values constrain the model more. |
| Model budget | 250 MiB | Packaging guard; the current distilled model is 114.2 KB. |

The supervised trainer has a separate 0.60 grouped AUC gate. Do not tune these values to improve teacher agreement alone: that only makes the model copy current behavior more closely. The important quality parameters are the quality, diversity and human review of relevance labels.

## Acceptance targets

The model must remain offline, CPU-capable, bundled within a 250 MB model budget, and complete candidate reranking in under 250 ms per file after analysis. Both trainers check the model-size budget. On this Windows/Node 26 development machine, the current 114.2 KB model reranked five candidates from a repetitive synthetic 228 KB TypeScript file in 0.469 ms median across seven warmed batches of 200 calls. Candidate generation for that synthetic file took 870 ms median and is separate from the reranking target. This local microbenchmark is not a hardware-wide guarantee; measure on supported desktop hardware and real files. Teacher agreement does not establish recognition accuracy.

Before training, review the draft labels and expand coverage across languages, cases, positive targets and hard negatives. Keep the existing deterministic engine available as a fallback and compare the learned ranking against it on the same held-out corpus.
