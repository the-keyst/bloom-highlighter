const fs = require('node:fs');
const path = require('node:path');
const { finalizeReview } = require('./target-review-consensus');

const root = path.join(__dirname, '..');
const defaultInput = path.join(root, 'tests', 'fixtures', 'target-engine-review-queue.json');

function resolveReviewQueue(corpus) {
    if (!corpus || !Array.isArray(corpus.entries)) {
        throw new Error('Review queue must contain an entries array.');
    }
    const counts = { approved: 0, disputed: 0, needsReview: 0, independentlyReviewed: 0, initialAgreement: 0 };
    for (const entry of corpus.entries) {
        const resolution = finalizeReview(entry);
        if (resolution.status === 'agreement' || resolution.status === 'adjudicated') counts.approved++;
        else if (resolution.status === 'disputed') counts.disputed++;
        else counts.needsReview++;
        if (entry.reviews.length >= 2) {
            counts.independentlyReviewed++;
            const labels = new Set(entry.reviews.map(review => review.relevance));
            if (labels.size === 1 && !labels.has('uncertain')) counts.initialAgreement++;
        }
    }
    counts.initialAgreementRate = counts.independentlyReviewed ?
        counts.initialAgreement / counts.independentlyReviewed : undefined;
    return counts;
}

function main() {
    const inputPath = path.resolve(process.argv[2] ?? defaultInput);
    const corpus = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    const counts = resolveReviewQueue(corpus);
    fs.writeFileSync(inputPath, `${JSON.stringify(corpus, null, 2)}\n`);
    console.log(`Resolved reviews in ${inputPath}`);
    console.log(`Approved by independent agreement or adjudication: ${counts.approved}`);
    console.log(`Disputed and withheld: ${counts.disputed}`);
    console.log(`Awaiting a second reviewer or adjudicator: ${counts.needsReview}`);
    if (counts.initialAgreementRate !== undefined) {
        console.log(`Raw independent-review agreement (not chance-adjusted): ${(counts.initialAgreementRate * 100).toFixed(1)}%`);
    }
}

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(`Review resolution stopped: ${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { resolveReviewQueue };
