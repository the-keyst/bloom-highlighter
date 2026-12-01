const fs = require('node:fs');
const path = require('node:path');
const { UniversalLoader } = require('../out/core/loader');
const schemas = require('../out/core/definitions.json');
const { analyzeCode } = require('../out/core/languageAnalysis');
const { readingCases, readingCasesForSchema, findTargets } = require('../out/ai/targetEngine');
const { targetFeatures, targetLanguageFamily } = require('../out/ai/targetRanker');
const { auc, trainLogisticRegression } = require('./train-target-ranker');

const root = path.join(__dirname, '..');
const samplesRoot = path.join(root, 'samples');
const sourceRoot = path.join(root, 'src');
const outputPath = path.join(root, 'out', 'ai', 'models', 'target-ranker.heuristic.json');
const modelSizeLimit = 250 * 1024 * 1024;
const minimumAgreement = 0.65;

const extensionLanguages = {
    '.asm': 'asm', '.nasm': 'asm', '.astro': 'astro', '.c': 'c', '.cc': 'cpp', '.clj': 'clojure', '.coffee': 'coffeescript',
    '.cpp': 'cpp', '.cs': 'csharp', '.cu': 'cuda-cpp', '.d': 'd', '.dart': 'dart',
    '.erl': 'erlang', '.ex': 'elixir', '.exs': 'elixir', '.frag': 'glsl', '.fs': 'fsharp',
    '.go': 'go', '.groovy': 'groovy', '.h': 'cpp', '.hlsl': 'hlsl', '.hs': 'haskell',
    '.java': 'java', '.jl': 'julia', '.js': 'javascript', '.jsx': 'javascriptreact',
    '.kt': 'kotlin', '.lisp': 'lisp', '.lua': 'lua', '.m': 'matlab', '.mm': 'objective-cpp',
    '.ml': 'ocaml', '.pas': 'pascal', '.pp': 'pascal', '.php': 'php', '.pl': 'perl', '.ps1': 'powershell', '.py': 'python',
    '.r': 'r', '.rb': 'ruby', '.rs': 'rust', '.scala': 'scala', '.scm': 'scheme',
    '.sh': 'shellscript', '.sol': 'solidity', '.sql': 'sql', '.svelte': 'svelte',
    '.swift': 'swift', '.ts': 'typescript', '.tsx': 'typescriptreact', '.vue': 'vue',
    '.zig': 'zig'
};

function sourceFiles(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) return sourceFiles(fullPath);
        return entry.isFile() ? [fullPath] : [];
    });
}

function languageForFile(filePath, text) {
    const extension = path.extname(filePath);
    if (extension === '.m') return /@(?:interface|implementation|protocol)\b/.test(text) ? 'objective-c' : 'matlab';
    return extensionLanguages[extension.toLowerCase()];
}

function trainingGroupForFile(filePath) {
    const relativePath = path.relative(root, filePath).split(path.sep).join('/');
    const onlineSource = relativePath.match(/^samples\/online\/([^/]+)\//);
    return onlineSource ? `online:${onlineSource[1]}` : relativePath;
}

function corpusCoverage(samples) {
    const coverage = new Map();
    for (const sample of samples) {
        const family = targetLanguageFamily(sample.language);
        if (!coverage.has(family)) {
            coverage.set(family, { files: 0, groups: new Set(), onlineGroups: new Set(), languages: {} });
        }
        const group = coverage.get(family);
        group.files++;
        group.groups.add(sample.group);
        if (sample.group.startsWith('online:')) group.onlineGroups.add(sample.group);
        group.languages[sample.language] = (group.languages[sample.language] ?? 0) + 1;
    }
    return Object.fromEntries([...coverage.entries()].sort(([left], [right]) => left.localeCompare(right))
        .map(([family, group]) => [family, {
            files: group.files,
            sourceGroups: group.groups.size,
            onlineRepositories: group.onlineGroups.size,
            languages: group.languages
        }]));
}

function shouldUseSourceFile(filePath) {
    const relativePath = path.relative(root, filePath).split(path.sep).join('/');
    return !relativePath.startsWith('src/ai/');
}

function difference(left, right) {
    const result = {};
    for (const [key, value] of Object.entries(left)) result[key] = value - (right[key] ?? 0);
    for (const [key, value] of Object.entries(right)) {
        if (left[key] === undefined) result[key] = -value;
        if (result[key] === 0) delete result[key];
    }
    return result;
}

function makePreferenceRows(samples) {
    const rows = [];
    const casesWithCandidates = new Set();
    for (const sample of samples) {
        const schema = UniversalLoader.getSchema(sample.language);
        if (!schema) continue;
        for (const readingCase of readingCasesForSchema(schema)) {
            const targets = findTargets(sample.text, sample.analysis, schema, readingCase, 5);
            if (targets.length < 2) continue;
            casesWithCandidates.add(readingCase.id);
            const features = targets.map(target => targetFeatures(target, readingCase.id, sample.language));
            for (let higher = 0; higher < targets.length; higher++) {
                for (let lower = higher + 1; lower < targets.length; lower++) {
                    const delta = difference(features[higher], features[lower]);
                    if (!Object.keys(delta).length) continue;
                    rows.push({ group: sample.group, caseId: readingCase.id, label: 1, features: delta });
                    rows.push({ group: sample.group, caseId: readingCase.id, label: 0,
                        features: Object.fromEntries(Object.entries(delta).map(([key, value]) => [key, -value])) });
                }
            }
        }
    }
    return { rows, casesWithCandidates };
}

function groupedValidation(rows, caseIds) {
    const groups = [...new Set(rows.map(row => row.group))].sort();
    if (groups.length < 5) throw new Error('Automatic distillation needs at least five independent source groups with rankable targets.');
    const folds = Array.from({ length: 5 }, () => []);
    groups.forEach((group, index) => folds[index % folds.length].push(group));
    const predictions = new Map(caseIds.map(caseId => [caseId, []]));
    for (const heldOutGroups of folds) {
        const heldOut = rows.filter(row => heldOutGroups.includes(row.group));
        const training = rows.filter(row => !heldOutGroups.includes(row.group));
        const foldCases = [...new Set(heldOut.map(row => row.caseId))];
        for (const caseId of foldCases) {
            const caseTraining = training.filter(row => row.caseId === caseId);
            if (!caseTraining.some(row => row.label === 0) || !caseTraining.some(row => row.label === 1)) {
                throw new Error(`Not enough independent source files to validate ${caseId}.`);
            }
        }
        const model = trainLogisticRegression(training);
        for (const row of heldOut) {
            const score = Object.entries(row.features).reduce((sum, [key, value]) =>
                sum + value * (model.weights[key] ?? 0), model.bias);
            predictions.get(row.caseId).push({ label: row.label, score });
        }
    }
    const metrics = {};
    for (const caseId of caseIds) {
        const agreement = auc(predictions.get(caseId));
        if (agreement === undefined) throw new Error(`No held-out teacher preferences available for ${caseId}.`);
        metrics[caseId] = agreement;
    }
    return metrics;
}

function main() {
    UniversalLoader.loadStatic(schemas);
    const samples = [];
    const sourceCounts = { samples: 0, src: 0 };
    for (const corpusRoot of [samplesRoot, sourceRoot]) {
        for (const filePath of sourceFiles(corpusRoot)) {
            if (corpusRoot === sourceRoot && !shouldUseSourceFile(filePath)) continue;
            const text = fs.readFileSync(filePath, 'utf8');
            const language = languageForFile(filePath, text);
            if (!language || !UniversalLoader.getSchema(language)) continue;
            samples.push({
                group: trainingGroupForFile(filePath),
                text,
                language,
                analysis: analyzeCode(text, language, true, path.basename(filePath))
            });
            sourceCounts[corpusRoot === sourceRoot ? 'src' : 'samples']++;
        }
    }
    const { rows, casesWithCandidates } = makePreferenceRows(samples);
    const caseIds = [...casesWithCandidates].sort();
    if (caseIds.length !== readingCases.length) {
        throw new Error(`Sample coverage is incomplete: rankable guide cases ${caseIds.join(', ')}.`);
    }
    if (!rows.length) throw new Error('No pairwise teacher preferences could be generated from repository samples.');
    const agreement = groupedValidation(rows, caseIds);
    const minimum = Math.min(...Object.values(agreement));
    if (minimum < minimumAgreement) {
        throw new Error(`Held-out agreement with the heuristic is below ${minimumAgreement} (${minimum.toFixed(3)}); model not written.`);
    }
    const model = trainLogisticRegression(rows);
    model.trainingMode = 'heuristic-distillation';
    const serialized = `${JSON.stringify(model, null, 2)}\n`;
    const size = Buffer.byteLength(serialized, 'utf8');
    if (size > modelSizeLimit) throw new Error(`Model exceeds the 250 MB limit (${size} bytes).`);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, serialized);
    console.log(`Generated ${rows.length / 2} engine-ranked preference pairs from ${samples.length} files ` +
        `(${sourceCounts.src} under src/, ${sourceCounts.samples} under samples/).`);
    console.log(`Corpus coverage by language family: ${JSON.stringify(corpusCoverage(samples))}`);
    console.log(`Five-fold held-out agreement with existing heuristic: ${JSON.stringify(agreement)}`);
    console.log('This measures imitation of the current ranking only, not correctness against human judgments.');
    console.log(`Model size: ${(size / 1024).toFixed(1)} KB; wrote ${outputPath}`);
}

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(`Target ranker distillation stopped: ${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { corpusCoverage, difference, groupedValidation, languageForFile, makePreferenceRows, trainingGroupForFile };
