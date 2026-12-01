const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { TARGET_RANKER_SCHEMA_VERSION, TARGET_RANKER_FEATURE_VERSION,
    loadTargetRankerModel, parseTargetRankerModel, rerankTargets, scoreTarget, targetCategoryContributions,
    targetFeatures } = require('../out/ai/targetRanker');
const { evaluateRows } = require('../scripts/evaluate-target-ranker');
const { auc, groupedCrossValidation, trainLogisticRegression } = require('../scripts/train-target-ranker');

function target(overrides = {}) {
    return {
        start: 0,
        end: 10,
        firstLine: 0,
        lastLine: 0,
        cueCount: 1,
        categoryCounts: { alert: 1 },
        constructCounts: { 'error-handling': 1 },
        evidence: [{ source: 'construct', key: 'error-handling', count: 1, priority: 5 }],
        excerpt: 'if (!ready) throw error;',
        ...overrides
    };
}

test('feature extraction records bounded candidate evidence and case', () => {
    const features = targetFeatures(target({
        cueCount: 8,
        categoryCounts: { alert: 5 },
        constructCounts: { 'error-handling': 2 },
        firstLine: 0,
        lastLine: 3
    }), 'debug-behavior', 'rust');

    assert.equal(features['case:debug-behavior'], 1);
    assert.equal(features['case-family:debug-behavior:native:construct:error-handling'], 2 / 3);
    assert.equal(features['language:rust:construct:error-handling'], 2 / 3);
    assert.equal(features['lines:4+'], 1);
    assert.equal(features['cues:4+'], 1);
    assert.equal(features['category:alert'], 1);
    assert.equal(features['construct:error-handling'], 2 / 3);
    assert.equal(features['priority:construct:error-handling'], 1);
});

test('language family features separate native debugging from dynamic frameworks', () => {
    for (const language of ['asm', 'c', 'cpp', 'rust', 'zig', 'objective-c', 'pascal', 'csharp']) {
        assert.equal(targetFeatures(target(), 'debug-behavior', language)
            ['case-family:debug-behavior:native:construct:error-handling'], 1 / 3, language);
    }
    for (const language of ['ruby', 'python', 'perl', 'typescriptreact']) {
        assert.equal(targetFeatures(target(), 'review-side-effects', language)
            ['case-family:review-side-effects:dynamic:construct:error-handling'], 1 / 3, language);
    }
    const model = parseTargetRankerModel({
        schemaVersion: TARGET_RANKER_SCHEMA_VERSION,
        featureVersion: TARGET_RANKER_FEATURE_VERSION,
        algorithm: 'sparse-logistic-regression',
        trainingMode: 'human-supervised',
        bias: 0,
        weights: { 'case-family:debug-behavior:native:construct:error-handling': 1 }
    });
    const withoutError = target({ constructCounts: {}, categoryCounts: {}, evidence: [] });
    assert.ok(scoreTarget(target(), 'debug-behavior', 'rust', model) >
        scoreTarget(withoutError, 'debug-behavior', 'rust', model));
    assert.equal(scoreTarget(target(), 'debug-behavior', 'python', model),
        scoreTarget(withoutError, 'debug-behavior', 'python', model));
});

test('model category contributions include case-conditioned features for temporary visual focus', () => {
    const candidate = target({
        categoryCounts: { alert: 3, guards: 3 },
        evidence: [
            { source: 'category', key: 'alert', count: 3, priority: 5 },
            { source: 'category', key: 'guards', count: 3, priority: 3 }
        ]
    });
    const model = parseTargetRankerModel({
        schemaVersion: TARGET_RANKER_SCHEMA_VERSION,
        featureVersion: TARGET_RANKER_FEATURE_VERSION,
        algorithm: 'sparse-logistic-regression',
        trainingMode: 'heuristic-distillation',
        bias: 0,
        weights: {
            'category:alert': 1,
            'case:debug-behavior:category:alert': 2,
            'language:rust:category:alert': 1,
            'category:guards': -2
        }
    });

    assert.deepEqual(targetCategoryContributions(candidate, 'debug-behavior', 'rust', model), {
        alert: 4,
        guards: -2
    });
});

test('learned model reorders candidates and preserves stable ties', () => {
    const preferred = target();
    const other = target({ categoryCounts: {}, constructCounts: {}, evidence: [], excerpt: 'plain value' });
    const model = parseTargetRankerModel({
        schemaVersion: TARGET_RANKER_SCHEMA_VERSION,
        featureVersion: TARGET_RANKER_FEATURE_VERSION,
        algorithm: 'sparse-logistic-regression',
        trainingMode: 'human-supervised',
        bias: 0,
        weights: { 'construct:error-handling': 2 }
    });

    assert.ok(scoreTarget(preferred, 'debug-behavior', 'c', model) >
        scoreTarget(other, 'debug-behavior', 'c', model));
    assert.deepEqual(rerankTargets([other, preferred], 'debug-behavior', 'c', model), [preferred, other]);
    assert.deepEqual(rerankTargets([other, preferred], 'debug-behavior', 'c', parseTargetRankerModel({
        ...model, weights: {}
    })), [other, preferred]);
});

test('model validation rejects unsupported versions and non-finite weights', () => {
    const valid = {
        schemaVersion: TARGET_RANKER_SCHEMA_VERSION,
        featureVersion: TARGET_RANKER_FEATURE_VERSION,
        algorithm: 'sparse-logistic-regression',
        trainingMode: 'human-supervised',
        bias: 0,
        weights: {}
    };

    assert.throws(() => parseTargetRankerModel({ ...valid, featureVersion: 999 }), /unsupported or invalid format/);
    assert.throws(() => parseTargetRankerModel({ ...valid, weights: { broken: Infinity } }), /invalid weight/);
    assert.equal(loadTargetRankerModel(path.join(__dirname, '..', 'out', 'missing-target-ranker.json')), undefined);
});

test('grouped validation measures a separable synthetic ranker', () => {
    const rows = [];
    for (let group = 0; group < 3; group++) {
        rows.push({ group: `source-${group}`, caseId: 'debug-behavior', label: 1, features: { relevant: 1 } });
        rows.push({ group: `source-${group}`, caseId: 'debug-behavior', label: 0, features: { relevant: 0 } });
    }

    const metrics = groupedCrossValidation(rows, ['debug-behavior']);
    assert.equal(metrics['debug-behavior'], 1);
});

test('trainer refuses to train without both labels', () => {
    assert.throws(() => trainLogisticRegression([
        { label: 1, features: { relevant: 1 } }
    ]), /both relevant and irrelevant/);
    assert.equal(auc([{ label: 1, score: 1 }, { label: 0, score: 0 }]), 1);
});

test('human evaluation reports only a multi-repository holdout with both labels', () => {
    const rows = [];
    for (let group = 0; group < 3; group++) {
        rows.push({ group: `repo-${group}`, caseId: 'review-side-effects', label: 1, features: { relevant: 1 } });
        rows.push({ group: `repo-${group}`, caseId: 'review-side-effects', label: 0, features: { relevant: 0 } });
    }
    const result = evaluateRows(rows, { bias: 0, weights: { relevant: 2 } });
    assert.deepEqual(result, {
        metrics: { 'review-side-effects': 1 },
        exampleCount: 6,
        sourceGroupCount: 3
    });
    assert.throws(() => evaluateRows(rows.slice(0, 4), { bias: 0, weights: { relevant: 2 } }),
        /at least three independent source groups/);
});
