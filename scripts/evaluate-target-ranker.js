const fs = require('node:fs');
const path = require('node:path');
const { parseTargetRankerModel } = require('../out/ai/targetRanker');
const { auc, loadApprovedRows } = require('./train-target-ranker');

const root = path.join(__dirname, '..');
const defaultCorpus = path.join(root, 'tests', 'fixtures', 'target-engine-training-candidates.json');
const defaultModel = path.join(root, 'out', 'ai', 'models', 'target-ranker.supervised.json');

function evaluateRows(rows, model) {
    if (!rows.length) throw new Error('No approved evaluation examples.');
    const caseIds = [...new Set(rows.map(row => row.caseId))].sort();
    const metrics = {};
    for (const caseId of caseIds) {
        const caseRows = rows.filter(row => row.caseId === caseId);
        const groups = new Set(caseRows.map(row => row.group));
        if (groups.size < 3) {
            throw new Error(`Evaluation for ${caseId} needs examples from at least three independent source groups.`);
        }
        const scores = caseRows.map(row => ({
            label: row.label,
            score: Object.entries(row.features).reduce((sum, [key, value]) =>
                sum + value * (model.weights[key] ?? 0), model.bias)
        }));
        const score = auc(scores);
        if (score === undefined) throw new Error(`Evaluation for ${caseId} needs both relevance labels.`);
        metrics[caseId] = score;
    }
    return { metrics, exampleCount: rows.length, sourceGroupCount: new Set(rows.map(row => row.group)).size };
}

function main() {
    const corpusPath = path.resolve(process.argv[2] ?? defaultCorpus);
    const modelPath = path.resolve(process.argv[3] ?? defaultModel);
    const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
    if (!Array.isArray(corpus.entries)) throw new Error('Training corpus must contain an entries array.');
    const rows = loadApprovedRows(corpus, 'evaluation');
    const model = parseTargetRankerModel(JSON.parse(fs.readFileSync(modelPath, 'utf8')));
    const result = evaluateRows(rows, model);
    console.log(`Human-reviewed holdout: ${result.exampleCount} examples from ${result.sourceGroupCount} source groups.`);
    console.log(`Per-case held-out AUC: ${JSON.stringify(result.metrics)}`);
}

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(`Target ranker evaluation stopped: ${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { evaluateRows };
