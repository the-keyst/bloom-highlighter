const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const queue = require('./fixtures/target-engine-review-queue.json');
const manifest = require('../samples/online/manifest.json');
const { readingCases } = require('../out/ai/targetEngine');
const { preserveReview } = require('../scripts/generate-target-review-queue');
const { resolveReviewQueue } = require('../scripts/resolve-target-reviews');

const root = path.resolve(__dirname, '..');

test('review queue candidates retain pinned provenance and remain unapproved across every case', () => {
    assert.equal(queue.schemaVersion, 1);
    assert.ok(queue.entries.length > 0);
    const caseIds = new Set(readingCases.map(readingCase => readingCase.id));
    const groupsByCase = new Map([...caseIds].map(caseId => [caseId, new Set()]));
    const manifestByGroup = new Map(manifest.repositories.map(repository => [repository.repository, repository]));

    for (const entry of queue.entries) {
        assert.ok(caseIds.has(entry.caseId), `Unsupported reading case ${entry.caseId}`);
        assert.equal(entry.reviewStatus, 'needs-review', entry.id);
        assert.equal(entry.relevance, null, entry.id);
        assert.deepEqual(entry.reviews, [], `New candidates should have no pre-filled reviewer labels: ${entry.id}`);
        assert.equal(entry.source.kind, 'licensed-corpus');
        assert.ok(entry.source.url.includes(entry.source.revision));
        assert.ok(entry.source.license);
        assert.ok(entry.source.attribution);
        assert.ok(entry.source.groupId);
        const repository = manifestByGroup.get(entry.source.groupId);
        assert.ok(repository, `Unknown source group ${entry.source.groupId}`);
        assert.equal(entry.source.revision, repository.revision);

        const sourcePath = path.resolve(root, entry.source.path);
        assert.ok(sourcePath.startsWith(root + path.sep));
        const sourceLines = fs.readFileSync(sourcePath, 'utf8').replace(/\r\n?/g, '\n').split('\n');
        const candidateLines = sourceLines.slice(entry.candidate.firstLine - 1, entry.candidate.lastLine).join('\n');
        assert.equal(candidateLines, entry.targetText, `Source line range mismatch for ${entry.id}`);
        groupsByCase.get(entry.caseId).add(entry.source.groupId);
    }

    assert.equal(groupsByCase.size, 4);
    for (const [caseId, groups] of groupsByCase) {
        assert.equal(groups.size, manifest.repositories.length, `Insufficient source groups for ${caseId}`);
    }
});

test('queue regeneration preserves explicit reviewer decisions', () => {
    const review = {
        relevance: 'positive',
        rationale: 'Directly demonstrates the behavior.',
        annotator: 'reviewer',
        reviewStatus: 'approved',
        reviewedBy: 'reviewer',
        reviewedAt: '2026-02-01T00:00:00.000Z',
        split: 'train',
        reviews: [
            { reviewer: 'a', relevance: 'positive', rationale: 'Useful.', reviewedAt: '2026-02-01T00:00:00.000Z' },
            { reviewer: 'b', relevance: 'positive', rationale: 'Relevant.', reviewedAt: '2026-02-01T00:00:00.000Z' }
        ],
        adjudication: null
    };
    assert.deepEqual(preserveReview(review), review);
    assert.deepEqual(preserveReview(undefined), {});
});

test('review resolution command summarizes unresolved and agreed entries', () => {
    const corpus = { entries: [
        {
            id: 'agree',
            reviews: [
                { reviewer: 'a', relevance: 'positive', rationale: 'Useful.', reviewedAt: '2026-02-01T00:00:00.000Z' },
                { reviewer: 'b', relevance: 'positive', rationale: 'Relevant.', reviewedAt: '2026-02-01T00:00:00.000Z' }
            ]
        },
        {
            id: 'dispute',
            reviews: [
                { reviewer: 'a', relevance: 'positive', rationale: 'Useful.', reviewedAt: '2026-02-01T00:00:00.000Z' },
                { reviewer: 'b', relevance: 'negative', rationale: 'Not relevant.', reviewedAt: '2026-02-01T00:00:00.000Z' }
            ]
        },
        { id: 'pending', reviews: [] }
    ] };
    assert.deepEqual(resolveReviewQueue(corpus), {
        approved: 1,
        disputed: 1,
        needsReview: 1,
        independentlyReviewed: 2,
        initialAgreement: 1,
        initialAgreementRate: 0.5
    });
    assert.equal(corpus.entries[0].reviewStatus, 'approved');
    assert.equal(corpus.entries[1].reviewStatus, 'disputed');
    assert.equal(corpus.entries[2].reviewStatus, 'needs-review');
});
