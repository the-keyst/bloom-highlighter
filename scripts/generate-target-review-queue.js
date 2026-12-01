const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { UniversalLoader } = require('../out/core/loader');
const schemas = require('../out/core/definitions.json');
const { analyzeCode } = require('../out/core/languageAnalysis');
const { findTargets, readingCasesForSchema } = require('../out/ai/targetEngine');
const { languageForFile } = require('./distill-target-ranker');

const root = path.join(__dirname, '..');
const sourceRoot = path.join(root, 'samples', 'online');
const manifestPath = path.join(sourceRoot, 'manifest.json');
const defaultOutput = path.join(root, 'tests', 'fixtures', 'target-engine-review-queue.json');

function sourceUrl(repository, revision, filePath) {
    const encodedPath = filePath.split('/').map(segment => encodeURIComponent(segment)).join('/');
    return `https://github.com/${repository}/blob/${revision}/${encodedPath}`;
}

function preserveReview(existing) {
    if (!existing) return {};
    const fields = ['relevance', 'rationale', 'annotator', 'reviewStatus', 'reviewedBy', 'reviewedAt', 'split',
        'reviews', 'adjudication'];
    return Object.fromEntries(fields.filter(field => existing[field] !== undefined)
        .map(field => [field, existing[field]]));
}

function generateReviewQueue(manifest, outputPath = defaultOutput) {
    if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.repositories) || !manifest.repositories.length) {
        throw new Error('Online source manifest must contain repositories and use schema version 1.');
    }
    UniversalLoader.loadStatic(schemas);
    const existing = fs.existsSync(outputPath) ? JSON.parse(fs.readFileSync(outputPath, 'utf8')) : { entries: [] };
    if (!Array.isArray(existing.entries)) throw new Error('Existing review queue must contain an entries array.');
    const existingById = new Map(existing.entries.map(entry => [entry.id, entry]));
    const entries = [];

    for (const repository of manifest.repositories) {
        if (!repository.folder || !repository.repository || !repository.revision || !repository.license ||
            !Array.isArray(repository.files)) {
            throw new Error(`Invalid online source manifest entry: ${repository.folder || '(unnamed)'}.`);
        }
        for (const file of repository.files) {
            const relativePath = `samples/online/${repository.folder}/${file}`;
            const absolutePath = path.resolve(root, relativePath);
            if (!absolutePath.startsWith(sourceRoot + path.sep)) {
                throw new Error(`Source path escapes the online corpus: ${relativePath}`);
            }
            const text = fs.readFileSync(absolutePath, 'utf8');
            const language = languageForFile(absolutePath, text);
            const schema = language && UniversalLoader.getSchema(language);
            if (!schema) throw new Error(`No supported language schema for ${relativePath}.`);
            const analysis = analyzeCode(text, language, true, path.basename(file));

            for (const readingCase of readingCasesForSchema(schema)) {
                const candidates = findTargets(text, analysis, schema, readingCase, 5);
                for (const [index, target] of candidates.entries()) {
                    const targetText = text.slice(target.start, target.end);
                    if (!targetText.trim()) continue;
                    const idDigest = crypto.createHash('sha256')
                        .update(`${repository.revision}\n${relativePath}\n${readingCase.id}\n${target.start}\n${target.end}\n${targetText}`)
                        .digest('hex').slice(0, 16);
                    const id = `online-${idDigest}`;
                    const prior = existingById.get(id);
                    entries.push({
                        id,
                        language,
                        caseId: readingCase.id,
                        source: {
                            kind: 'licensed-corpus',
                            path: relativePath,
                            url: sourceUrl(repository.repository, repository.revision, file),
                            revision: repository.revision,
                            license: repository.license,
                            attribution: repository.repository,
                            groupId: repository.repository
                        },
                        targetText,
                        relevance: null,
                        rationale: '',
                        annotator: 'unreviewed',
                        reviewStatus: 'needs-review',
                        reviews: [],
                        candidate: {
                            firstLine: target.firstLine + 1,
                            lastLine: target.lastLine + 1,
                            heuristicRank: index + 1,
                            evidence: target.evidence
                        },
                        ...preserveReview(prior)
                    });
                }
            }
        }
    }

    const generatedIds = new Set(entries.map(entry => entry.id));
    for (const entry of existing.entries) {
        if (!generatedIds.has(entry.id)) entries.push(entry);
    }
    if (!entries.length) throw new Error('No review candidates were generated from the online source manifest.');

    const queue = {
        schemaVersion: 1,
        instructions: 'Independently review each candidate. Require two distinct reviewers; use positive, negative, or uncertain labels. Resolve disagreements with an independent adjudicator before approval. Unresolved entries are excluded from training.',
        entries
    };
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(queue, null, 2)}\n`);
    const coverage = {};
    for (const entry of entries) {
        if (!coverage[entry.caseId]) coverage[entry.caseId] = new Set();
        coverage[entry.caseId].add(entry.source.groupId);
    }
    console.log(`Generated ${entries.length} review candidates from ${manifest.repositories.length} pinned repositories.`);
    console.log(`Independent source groups available per case: ${JSON.stringify(
        Object.fromEntries(Object.entries(coverage).map(([caseId, groups]) => [caseId, groups.size]))
    )}`);
    console.log(`Review queue: ${outputPath}`);
    console.log('Candidates remain needs-review and are not used in training until explicitly approved.');
    return queue;
}

function main() {
    const outputPath = path.resolve(process.argv[2] ?? defaultOutput);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    generateReviewQueue(manifest, outputPath);
}

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(`Target review queue generation stopped: ${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { generateReviewQueue, preserveReview, sourceUrl };
