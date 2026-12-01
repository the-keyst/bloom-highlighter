const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { UniversalLoader } = require('../out/core/loader');
const schemas = require('../out/core/definitions.json');
const { analyzeCode } = require('../out/core/languageAnalysis');
const { findTargets } = require('../out/ai/targetEngine');
const { TARGET_RANKER_SCHEMA_VERSION, TARGET_RANKER_FEATURE_VERSION,
    targetFeatures } = require('../out/ai/targetRanker');
const { validateApprovedReview } = require('./target-review-consensus');

const root = path.join(__dirname, '..');
const defaultInput = path.join(root, 'tests', 'fixtures', 'target-engine-training-candidates.json');
const defaultOutput = path.join(root, 'out', 'ai', 'models', 'target-ranker.supervised.json');
const epochs = 500;
const learningRate = 0.12;
const regularization = 0.01;

function sourceText(entry) {
    if (entry.source.kind === 'repo-sample') {
        if (typeof entry.source.license !== 'string' || !entry.source.license) {
            throw new Error(`Approved repository example ${entry.id} has no license.`);
        }
        const filePath = path.resolve(root, entry.source.path);
        if (!filePath.startsWith(root + path.sep)) throw new Error(`Source path escapes the repository: ${entry.source.path}`);
        return fs.readFileSync(filePath, 'utf8');
    }
    if (entry.source.kind === 'user-provided' && entry.source.consent !== true) {
        throw new Error(`Approved user-provided example ${entry.id} has no explicit training consent.`);
    }
    if (entry.source.kind === 'licensed-corpus' &&
        (!entry.source.url || !entry.source.revision || !entry.source.license || !entry.source.attribution ||
            !entry.source.groupId)) {
        throw new Error(`Approved external example ${entry.id} is missing provenance, license or repository-group metadata.`);
    }
    if (entry.source.kind === 'licensed-corpus' && entry.source.path) {
        const filePath = path.resolve(root, entry.source.path);
        if (!filePath.startsWith(root + path.sep)) throw new Error(`Source path escapes the repository: ${entry.source.path}`);
        return fs.readFileSync(filePath, 'utf8');
    }
    if (typeof entry.source.text === 'string') return entry.source.text;
    throw new Error(`Training source text is missing for ${entry.id}.`);
}

function lineRange(source, target) {
    const sourceLines = source.replace(/\r\n?/g, '\n').split('\n').map(line => line.trim());
    const targetLines = target.replace(/\r\n?/g, '\n').split('\n').map(line => line.trim());
    for (let firstLine = 0; firstLine <= sourceLines.length - targetLines.length; firstLine++) {
        if (targetLines.every((line, index) => line === sourceLines[firstLine + index])) {
            return { firstLine, lastLine: firstLine + targetLines.length - 1 };
        }
    }
}

function groupId(entry, text) {
    if (entry.source.groupId) return `${entry.source.kind}:${entry.source.groupId}`;
    if (entry.source.path) return `${entry.source.kind}:${entry.source.path}`;
    return `${entry.source.kind}:${crypto.createHash('sha256').update(text).digest('hex')}`;
}

function loadApprovedRows(corpus, split = 'train') {
    if (split !== 'train' && split !== 'evaluation') throw new Error(`Unknown corpus split: ${split}`);
    UniversalLoader.loadStatic(schemas);
    const readingCases = require('../out/ai/targetEngine').readingCases;
    const casesById = new Map(readingCases.map(readingCase => [readingCase.id, readingCase]));
    const rows = [];
    for (const entry of corpus.entries) {
        if (entry.source?.kind === 'user-feedback') {
            if (entry.reviewStatus !== 'feedback') continue;
            if (entry.split !== 'train') {
                throw new Error(`User feedback example ${entry.id} is training-only and cannot be used for evaluation.`);
            }
            if (split !== 'train') continue;
            if ((entry.rating !== 'helpful' && entry.rating !== 'not-helpful') ||
                entry.relevance !== (entry.rating === 'helpful' ? 'positive' : 'negative') ||
                entry.source.consent !== true || !/^[a-f0-9]{64}$/.test(entry.source.groupId ?? '') ||
                typeof entry.recordedAt !== 'string' || Number.isNaN(Date.parse(entry.recordedAt)) ||
                entry.featureVersion !== TARGET_RANKER_FEATURE_VERSION ||
                !entry.features || typeof entry.features !== 'object' || Array.isArray(entry.features) ||
                Object.keys(entry.features).length === 0 ||
                Object.entries(entry.features).some(([key, value]) => !key || typeof value !== 'number' || !Number.isFinite(value))) {
                throw new Error(`Feedback example ${entry.id} has invalid consent, provenance, rating or feature values.`);
            }
            const readingCase = casesById.get(entry.caseId);
            if (!readingCase || !UniversalLoader.getSchema(entry.language)) {
                throw new Error(`Unsupported case or language on feedback example ${entry.id}.`);
            }
            rows.push({
                id: entry.id,
                group: groupId(entry, ''),
                caseId: entry.caseId,
                label: entry.relevance === 'positive' ? 1 : 0,
                features: entry.features,
                weight: 0.25,
                sourceKind: 'user-feedback'
            });
            continue;
        }
        if (entry.reviewStatus !== 'approved') continue;
        if (entry.relevance !== 'positive' && entry.relevance !== 'negative') {
            throw new Error(`Approved example ${entry.id} has no valid relevance label.`);
        }
        if (!entry.rationale || !entry.reviewedBy || !entry.reviewedAt ||
            Number.isNaN(Date.parse(entry.reviewedAt))) {
            throw new Error(`Approved example ${entry.id} lacks human review metadata.`);
        }
        validateApprovedReview(entry);
        if (entry.split !== 'train' && entry.split !== 'evaluation') {
            throw new Error(`Approved example ${entry.id} must declare a train or evaluation split.`);
        }
        if (entry.split !== split) continue;
        const readingCase = casesById.get(entry.caseId);
        const schema = UniversalLoader.getSchema(entry.language);
        if (!readingCase || !schema) throw new Error(`Unsupported case or language on approved example ${entry.id}.`);
        if (entry.source.kind === 'user-feedback') {
            if (entry.source.consent !== true || !entry.source.groupId ||
                entry.featureVersion !== TARGET_RANKER_FEATURE_VERSION ||
                !entry.features || typeof entry.features !== 'object' || Array.isArray(entry.features) ||
                Object.entries(entry.features).some(([key, value]) => !key || typeof value !== 'number' || !Number.isFinite(value))) {
                throw new Error(`Approved feedback example ${entry.id} has invalid consent, provenance or feature values.`);
            }
            rows.push({
                id: entry.id,
                group: groupId(entry, ''),
                caseId: entry.caseId,
                label: entry.relevance === 'positive' ? 1 : 0,
                features: entry.features
            });
            continue;
        }
        const text = sourceText(entry);
        const target = lineRange(text, entry.targetText);
        if (!target) throw new Error(`Labeled target is not present in the source for ${entry.id}.`);
        const analysis = analyzeCode(text, entry.language, true, entry.source.path ? path.basename(entry.source.path) :
            `synthetic.${entry.language}`);
        const candidates = findTargets(text, analysis, schema, readingCase, 1000);
        const candidate = candidates.filter(item =>
            target.firstLine >= item.firstLine && target.lastLine <= item.lastLine)
            .sort((left, right) => left.lastLine - left.firstLine - (right.lastLine - right.firstLine))[0];
        if (!candidate) throw new Error(`Engine does not propose the labeled region for ${entry.id}.`);
        rows.push({
            id: entry.id,
            group: groupId(entry, text),
            caseId: entry.caseId,
            label: entry.relevance === 'positive' ? 1 : 0,
            features: targetFeatures(candidate, entry.caseId, entry.language)
        });
    }
    return rows;
}

function hasBothLabels(rows, caseId) {
    const labels = new Set(rows.filter(row => row.caseId === caseId).map(row => row.label));
    return labels.has(0) && labels.has(1);
}

function trainLogisticRegression(rows) {
    if (!rows.some(row => row.label === 0) || !rows.some(row => row.label === 1)) {
        throw new Error('Training requires both relevant and irrelevant approved examples.');
    }
    const featureNames = [...new Set(rows.flatMap(row => Object.keys(row.features)))].sort();
    const featureIndexes = new Map(featureNames.map((name, index) => [name, index]));
    const preparedRows = rows.map(row => {
        const weight = row.weight ?? 1;
        if (!Number.isFinite(weight) || weight <= 0) throw new Error(`Training row ${row.id} has an invalid weight.`);
        return {
            label: row.label,
            weight,
            features: Object.entries(row.features).map(([name, value]) => [featureIndexes.get(name), value])
        };
    });
    const weights = new Float64Array(featureNames.length);
    let bias = 0;
    const totalWeight = preparedRows.reduce((total, row) => total + row.weight, 0);
    for (let epoch = 0; epoch < epochs; epoch++) {
        const gradients = new Float64Array(featureNames.length);
        let biasGradient = 0;
        for (const row of preparedRows) {
            let logit = bias;
            for (const [index, value] of row.features) logit += value * weights[index];
            const probability = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, logit))));
            const error = (probability - row.label) * row.weight;
            biasGradient += error;
            for (const [index, value] of row.features) gradients[index] += error * value;
        }
        bias -= learningRate * biasGradient / totalWeight;
        for (let index = 0; index < featureNames.length; index++) {
            const gradient = gradients[index] / totalWeight + regularization * weights[index];
            weights[index] -= learningRate * gradient;
        }
    }
    const serializedWeights = {};
    featureNames.forEach((name, index) => {
        if (weights[index] !== 0) serializedWeights[name] = weights[index];
    });
    return {
        schemaVersion: TARGET_RANKER_SCHEMA_VERSION,
        featureVersion: TARGET_RANKER_FEATURE_VERSION,
        algorithm: 'sparse-logistic-regression',
        trainingMode: 'human-supervised',
        bias,
        weights: serializedWeights
    };
}

function predict(row, model) {
    return Object.entries(row.features).reduce((sum, [key, value]) =>
        sum + value * (model.weights[key] ?? 0), model.bias);
}

function auc(rows) {
    const positives = rows.filter(row => row.label === 1);
    const negatives = rows.filter(row => row.label === 0);
    if (!positives.length || !negatives.length) return undefined;
    let wins = 0;
    for (const positive of positives) for (const negative of negatives) {
        if (positive.score > negative.score) wins++;
        else if (positive.score === negative.score) wins += 0.5;
    }
    return wins / (positives.length * negatives.length);
}

function groupedCrossValidation(rows, caseIds) {
    const groups = [...new Set(rows.map(row => row.group))];
    if (groups.length < 3) throw new Error('Grouped validation requires examples from at least three independent source groups.');
    const predictions = new Map(caseIds.map(id => [id, []]));
    for (const group of groups) {
        const training = rows.filter(row => row.group !== group);
        const heldOut = rows.filter(row => row.group === group);
        const foldCases = [...new Set(heldOut.map(row => row.caseId))];
        for (const caseId of foldCases) {
            if (!hasBothLabels(training, caseId)) {
                throw new Error(`Grouped validation lacks positive and negative training examples for ${caseId}; add independent approved source groups.`);
            }
        }
        const model = trainLogisticRegression(training);
        for (const row of heldOut) {
            predictions.get(row.caseId).push({ label: row.label, score: predict(row, model) });
        }
    }
    const results = {};
    for (const caseId of caseIds) {
        const score = auc(predictions.get(caseId));
        if (score === undefined) throw new Error(`Grouped validation needs both labels for ${caseId}.`);
        results[caseId] = score;
    }
    return results;
}

function main() {
    const inputPath = path.resolve(process.argv[2] ?? defaultInput);
    const outputPath = path.resolve(process.argv[3] ?? defaultOutput);
    const corpus = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    if (!Array.isArray(corpus.entries)) throw new Error('Training corpus must contain an entries array.');
    const rows = loadApprovedRows(corpus);
    if (!rows.length) {
        throw new Error('No eligible training examples. Resolve human reviews or export explicit user feedback before training.');
    }
    const reviewedRows = rows.filter(row => row.sourceKind !== 'user-feedback');
    if (!reviewedRows.length) {
        throw new Error('User feedback is a weak training signal, not evaluation evidence. Add resolved independent reviews before fitting.');
    }
    const caseIds = [...new Set(reviewedRows.map(row => row.caseId))].sort();
    for (const caseId of caseIds) {
        if (!hasBothLabels(reviewedRows, caseId)) {
            throw new Error(`Training requires positive and negative approved examples for ${caseId}.`);
        }
    }
    const validation = groupedCrossValidation(reviewedRows, caseIds);
    const weakestCase = Math.min(...Object.values(validation));
    if (weakestCase < 0.6) {
        throw new Error(`Held-out grouped AUC is below 0.60 (${weakestCase.toFixed(3)}). Improve the corpus before packaging a model.`);
    }
    const model = trainLogisticRegression(rows);
    model.trainingMode = rows.some(row => row.sourceKind === 'user-feedback') ? 'mixed-feedback' : 'human-supervised';
    const serialized = `${JSON.stringify(model, null, 2)}\n`;
    const modelBytes = Buffer.byteLength(serialized, 'utf8');
    if (modelBytes > 250 * 1024 * 1024) throw new Error(`Model exceeds the 250 MB limit (${modelBytes} bytes).`);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, serialized);
    console.log(`Trained with ${rows.length} examples (${reviewedRows.length} resolved reviews, ` +
        `${rows.length - reviewedRows.length} lower-weight user ratings) from ${new Set(rows.map(row => row.group)).size} source groups.`);
    console.log(`Grouped leave-one-source-out AUC: ${JSON.stringify(validation)}`);
    console.log(`Model size: ${(modelBytes / 1024).toFixed(1)} KB; wrote ${outputPath}`);
}

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(`Target ranker training stopped: ${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { auc, groupId, groupedCrossValidation, loadApprovedRows, trainLogisticRegression };
