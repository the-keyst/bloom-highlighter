const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const corpus = require('./fixtures/target-engine-training-candidates.json');
const { LanguageId } = require('../out/core/languageIds');
const schemas = require('../out/core/definitions.json');
const { UniversalLoader } = require('../out/core/loader');
const { analyzeCode } = require('../out/core/languageAnalysis');
const { readingCases, findTargets } = require('../out/ai/targetEngine');
const { createGuideFeedback, feedbackTrainingCorpus, parseGuideFeedbackLog } = require('../out/ai/guideFeedback');
const { finalizeReview } = require('../scripts/target-review-consensus');
const { groupId, loadApprovedRows } = require('../scripts/train-target-ranker');
const { corpusCoverage, languageForFile, makePreferenceRows, trainingGroupForFile } = require('../scripts/distill-target-ranker');

const root = path.resolve(__dirname, '..');
const languageIds = new Set(Object.values(LanguageId));
const caseIds = new Set(readingCases.map(readingCase => readingCase.id));
const readingCaseById = new Map(readingCases.map(readingCase => [readingCase.id, readingCase]));
UniversalLoader.loadStatic(schemas);

function findLineRange(source, target) {
    const sourceLines = source.replace(/\r\n?/g, '\n').split('\n').map(line => line.trim());
    const targetLines = target.replace(/\r\n?/g, '\n').split('\n').map(line => line.trim());
    for (let firstLine = 0; firstLine <= sourceLines.length - targetLines.length; firstLine++) {
        if (targetLines.every((line, index) => sourceLines[firstLine + index] === line)) {
            return { firstLine, lastLine: firstLine + targetLines.length - 1 };
        }
    }
}

test('training candidates have valid labels and traceable local provenance', () => {
    assert.equal(corpus.schemaVersion, 1);
    assert.ok(corpus.entries.length > 0);
    const ids = new Set();

    for (const entry of corpus.entries) {
        assert.ok(!ids.has(entry.id), `Duplicate example ${entry.id}`);
        ids.add(entry.id);
        assert.ok(languageIds.has(entry.language), `Unsupported language ${entry.language}`);
        assert.ok(caseIds.has(entry.caseId), `Unsupported case ${entry.caseId}`);
        assert.ok(['positive', 'negative'].includes(entry.relevance), `Invalid label for ${entry.id}`);
        assert.ok(['needs-review', 'approved', 'rejected', 'disputed'].includes(entry.reviewStatus), `Invalid review status for ${entry.id}`);
        assert.ok(entry.annotator, `Missing annotator for ${entry.id}`);
        let source = entry.source.text;
        if (entry.source.kind === 'repo-sample') {
            assert.ok(entry.source.license, `Missing source license for ${entry.id}`);
            const sourcePath = path.resolve(root, entry.source.path);
            assert.ok(sourcePath.startsWith(root + path.sep), `Source escapes repository: ${entry.source.path}`);
            assert.ok(fs.existsSync(sourcePath), `Missing source ${entry.source.path}`);
            source = fs.readFileSync(sourcePath, 'utf8');
        } else if (entry.source.kind === 'user-provided') {
            assert.equal(entry.source.consent, true, `User-provided code lacks consent for ${entry.id}`);
        } else if (entry.source.kind === 'licensed-corpus') {
            assert.ok(entry.source.url, `Missing source URL for ${entry.id}`);
            assert.ok(entry.source.revision, `Missing source revision for ${entry.id}`);
            assert.ok(entry.source.license, `Missing license for ${entry.id}`);
            assert.ok(entry.source.attribution, `Missing attribution for ${entry.id}`);
            assert.ok(entry.source.groupId, `Missing repository group for ${entry.id}`);
            if (entry.source.path) {
                const sourcePath = path.resolve(root, entry.source.path);
                assert.ok(sourcePath.startsWith(root + path.sep), `Source escapes repository: ${entry.source.path}`);
                assert.ok(fs.existsSync(sourcePath), `Missing source ${entry.source.path}`);
                source = fs.readFileSync(sourcePath, 'utf8');
            }
        } else {
            assert.equal(entry.source.kind, 'synthetic', `Unexpected source kind for ${entry.id}`);
        }
        assert.ok(source, `Missing source text for ${entry.id}`);
        const targetRange = findLineRange(source, entry.targetText);
        assert.ok(targetRange, `Target text missing from ${entry.id}`);
        const analysis = analyzeCode(source, entry.language, true, entry.source.path ? path.basename(entry.source.path) :
            `synthetic.${entry.language}`);
        const candidates = findTargets(source, analysis, UniversalLoader.getSchema(entry.language),
            readingCaseById.get(entry.caseId), 1000);
        assert.ok(candidates.some(candidate =>
            targetRange.firstLine >= candidate.firstLine && targetRange.lastLine <= candidate.lastLine),
        `Engine did not propose the labeled region ${entry.id}`);
    }
});

test('draft corpus is excluded from training until examples are approved', () => {
    assert.equal(corpus.entries.filter(entry => entry.reviewStatus === 'approved').length, 0);
    assert.deepEqual(loadApprovedRows(corpus), []);
});

test('approved examples require recorded human review metadata', () => {
    const example = {
        ...corpus.entries[0],
        reviewStatus: 'approved'
    };
    assert.throws(() => loadApprovedRows({ entries: [example] }), /lacks human review metadata/);
});

test('independent agreement is required and unresolved disagreement stays out of training', () => {
    const example = {
        ...corpus.entries[0],
        split: 'train',
        reviews: [
            { reviewer: 'reviewer-a', relevance: 'positive', rationale: 'Directly addresses the case.', reviewedAt: '2026-02-01T10:00:00.000Z' },
            { reviewer: 'reviewer-b', relevance: 'negative', rationale: 'Only incidental evidence.', reviewedAt: '2026-02-01T11:00:00.000Z' }
        ]
    };
    const resolution = finalizeReview(example);
    assert.equal(resolution.status, 'disputed');
    assert.equal(example.reviewStatus, 'disputed');
    assert.deepEqual(loadApprovedRows({ entries: [example] }), []);

    example.adjudication = {
        reviewer: 'adjudicator',
        relevance: 'negative',
        rationale: 'The region does not answer the selected reading question.',
        reviewedAt: '2026-02-01T12:00:00.000Z'
    };
    const adjudicated = finalizeReview(example);
    assert.equal(adjudicated.status, 'adjudicated');
    assert.equal(example.reviewStatus, 'approved');
    assert.equal(example.relevance, 'negative');
    assert.equal(loadApprovedRows({ entries: [example] }).length, 1);
});

test('unanimous review requires distinct reviewers and uncertainty cannot be approved by itself', () => {
    const example = {
        ...corpus.entries[0],
        split: 'train',
        reviews: [
            { reviewer: 'reviewer-a', relevance: 'positive', rationale: 'Directly answers the case.', reviewedAt: '2026-02-01T10:00:00.000Z' },
            { reviewer: 'reviewer-b', relevance: 'positive', rationale: 'Useful evidence for the case.', reviewedAt: '2026-02-01T11:00:00.000Z' }
        ]
    };
    assert.equal(finalizeReview(example).status, 'agreement');
    assert.equal(loadApprovedRows({ entries: [example] }).length, 1);
    assert.throws(() => finalizeReview({
        ...example,
        reviews: [example.reviews[0], { ...example.reviews[0] }]
    }), /duplicate reviews/);
    assert.equal(finalizeReview({
        ...example,
        reviews: example.reviews.map(review => ({ ...review, relevance: 'uncertain' }))
    }).status, 'disputed');
});

test('feature-only user feedback exports as lower-weight training signals without source paths or text', () => {
    const feedback = createGuideFeedback('debug-behavior', 'typescript', 'not-helpful',
        'file:///private/project/src/app.ts', { 'case:debug-behavior': 1, 'construct:branch': 0.6 },
        new Date('2026-02-01T12:00:00.000Z'));
    const log = parseGuideFeedbackLog(`${JSON.stringify(feedback)}\n`);
    const corpusFromFeedback = feedbackTrainingCorpus(log);
    const [entry] = corpusFromFeedback.entries;

    assert.equal(entry.source.kind, 'user-feedback');
    assert.equal(entry.source.consent, true);
    assert.equal(entry.relevance, 'negative');
    assert.equal(entry.split, 'train');
    assert.equal(entry.reviewStatus, 'feedback');
    assert.equal('reviewedBy' in entry, false);
    assert.equal(entry.featureVersion, feedback.featureVersion);
    assert.deepEqual(entry.features, feedback.features);
    assert.equal('path' in entry.source, false);
    assert.equal('text' in entry.source, false);
    assert.equal(JSON.stringify(corpusFromFeedback).includes('/private/project'), false);

    const [row] = loadApprovedRows(corpusFromFeedback);
    assert.equal(row.label, 0);
    assert.equal(row.weight, 0.25);
    assert.equal(row.sourceKind, 'user-feedback');
    assert.deepEqual(row.features, feedback.features);
    assert.equal(row.group, `user-feedback:${feedback.groupId}`);
});

test('feedback log parsing rejects malformed and non-finite feature records', () => {
    assert.throws(() => parseGuideFeedbackLog('not json'), /not valid JSON/);
    const feedback = createGuideFeedback('debug-behavior', 'typescript', 'helpful',
        'file:///project/app.ts', { 'case:debug-behavior': 1 });
    assert.throws(() => parseGuideFeedbackLog(JSON.stringify({
        ...feedback, features: { invalid: Infinity }
    })), /invalid format/);
});

test('supervised training and independent human evaluation use separate approved splits', () => {
    const example = {
        ...corpus.entries[0],
        split: 'evaluation',
        reviews: [
            { reviewer: 'reviewer-a', relevance: corpus.entries[0].relevance, rationale: 'Reviewed for the independent holdout.', reviewedAt: '2026-01-01T00:00:00.000Z' },
            { reviewer: 'reviewer-b', relevance: corpus.entries[0].relevance, rationale: 'Agrees with the holdout label.', reviewedAt: '2026-01-02T00:00:00.000Z' }
        ]
    };
    finalizeReview(example);
    const source = { entries: [example] };
    assert.deepEqual(loadApprovedRows(source), []);
    assert.equal(loadApprovedRows(source, 'evaluation').length, 1);
    assert.throws(() => loadApprovedRows({ entries: [{ ...example, split: undefined }] }), /must declare a train or evaluation split/);
});

test('pinned online Express samples retain their MIT attribution and generate weak preferences', () => {
    const expressRoot = path.join(root, 'samples', 'online', 'express');
    const readme = fs.readFileSync(path.join(expressRoot, 'README.md'), 'utf8');
    const license = fs.readFileSync(path.join(expressRoot, 'LICENSE-EXPRESS.txt'), 'utf8');
    const files = [
        'route-separation/index.js',
        'route-separation/site.js',
        'route-separation/user.js',
        'route-separation/post.js',
        'error-pages/index.js',
        'route-map/index.js'
    ];
    const revision = '43fca52d28a422c8be48fd489cbd4f2d6152bab6';
    assert.ok(readme.includes(revision));
    assert.match(license, /Copyright \(c\) 2009-2014 TJ Holowaychuk/);

    const samples = files.map(file => {
        const filePath = path.join(expressRoot, file);
        const text = fs.readFileSync(filePath, 'utf8');
        const language = languageForFile(filePath, text);
        assert.equal(language, 'javascript');
        return {
            group: `samples/online/express/${file}`,
            language,
            text,
            analysis: analyzeCode(text, language, true, path.basename(filePath))
        };
    });
    const result = makePreferenceRows(samples);
    assert.ok(result.rows.length > 0);
    assert.ok(result.rows.some(row => Object.keys(row.features).some(key => key.startsWith('case-family:'))));
    assert.ok([...result.casesWithCandidates].length > 0);
});

test('native NASM and Pascal sources are recognized by the distiller', () => {
    assert.deepEqual(['module.asm', 'module.nasm', 'module.pas', 'module.pp']
        .map(file => languageForFile(file, '')), ['asm', 'asm', 'pascal', 'pascal']);
});

test('all examples from one external repository stay in the same validation group', () => {
    assert.equal(groupId({
        source: { kind: 'licensed-corpus', path: 'samples/online/project/a.rs', groupId: 'owner/project' }
    }, 'fn a() {}'), 'licensed-corpus:owner/project');
    assert.equal(trainingGroupForFile(path.join(root, 'samples', 'online', 'express', 'a.js')), 'online:express');
    assert.equal(trainingGroupForFile(path.join(root, 'samples', 'languages', 'task_queue.rs')),
        'samples/languages/task_queue.rs');
});

test('distillation coverage reports independent online repositories by training family', () => {
    const coverage = corpusCoverage([
        { language: 'c', group: 'online:libuv' },
        { language: 'rust', group: 'online:rustlings' },
        { language: 'python', group: 'online:django' },
        { language: 'typescriptreact', group: 'online:react' }
    ]);
    assert.equal(coverage.native.onlineRepositories, 2);
    assert.equal(coverage.dynamic.onlineRepositories, 2);
    assert.equal(coverage.native.files, 2);
});
