const REVIEW_LABELS = new Set(['positive', 'negative', 'uncertain']);
const FINAL_LABELS = new Set(['positive', 'negative']);
const MINIMUM_REVIEWERS = 2;

function isValidTimestamp(value) {
    return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function validateReview(review, description, allowedLabels = REVIEW_LABELS) {
    if (!review || typeof review !== 'object' ||
        typeof review.reviewer !== 'string' || !review.reviewer.trim() ||
        !allowedLabels.has(review.relevance) ||
        typeof review.rationale !== 'string' || !review.rationale.trim() ||
        !isValidTimestamp(review.reviewedAt)) {
        throw new Error(`${description} requires a reviewer, supported label, rationale and valid reviewedAt.`);
    }
}

function resolveReviewEntry(entry) {
    if (!Array.isArray(entry.reviews)) throw new Error(`Example ${entry.id} must contain a reviews array.`);
    const reviewers = new Set();
    for (const [index, review] of entry.reviews.entries()) {
        validateReview(review, `Review ${index + 1} on ${entry.id}`);
        const reviewer = review.reviewer.trim();
        if (reviewers.has(reviewer)) throw new Error(`Reviewer ${reviewer} has duplicate reviews on ${entry.id}.`);
        reviewers.add(reviewer);
    }
    if (entry.reviews.length < MINIMUM_REVIEWERS) {
        return { status: 'needs-review', relevance: undefined, reviewers: [...reviewers] };
    }

    if (entry.adjudication !== undefined && entry.adjudication !== null) {
        validateReview(entry.adjudication, `Adjudication on ${entry.id}`, FINAL_LABELS);
        const adjudicator = entry.adjudication.reviewer.trim();
        if (reviewers.has(adjudicator)) {
            throw new Error(`Adjudicator ${adjudicator} must be independent of the reviewers on ${entry.id}.`);
        }
        return {
            status: 'adjudicated',
            relevance: entry.adjudication.relevance,
            reviewers: [...reviewers],
            reviewedBy: adjudicator,
            reviewedAt: entry.adjudication.reviewedAt,
            rationale: entry.adjudication.rationale
        };
    }

    const labels = new Set(entry.reviews.map(review => review.relevance));
    if (labels.size === 1 && !labels.has('uncertain')) {
        const latestReview = [...entry.reviews].sort((left, right) =>
            Date.parse(right.reviewedAt) - Date.parse(left.reviewedAt))[0];
        return {
            status: 'agreement',
            relevance: latestReview.relevance,
            reviewers: [...reviewers],
            reviewedBy: [...reviewers].join(', '),
            reviewedAt: latestReview.reviewedAt,
            rationale: `Independent reviewers agreed: ${latestReview.rationale}`
        };
    }
    return { status: 'disputed', relevance: undefined, reviewers: [...reviewers] };
}

function finalizeReview(entry) {
    const resolution = resolveReviewEntry(entry);
    if (resolution.status === 'agreement' || resolution.status === 'adjudicated') {
        entry.reviewStatus = 'approved';
        entry.relevance = resolution.relevance;
        entry.reviewedBy = resolution.reviewedBy;
        entry.reviewedAt = resolution.reviewedAt;
        entry.rationale = resolution.rationale;
    } else {
        entry.reviewStatus = resolution.status;
        entry.relevance = null;
        delete entry.reviewedBy;
        delete entry.reviewedAt;
        if (resolution.status === 'disputed') entry.rationale = 'Disagreement or uncertainty requires independent adjudication.';
    }
    return resolution;
}

function validateApprovedReview(entry) {
    const resolution = resolveReviewEntry(entry);
    if ((resolution.status !== 'agreement' && resolution.status !== 'adjudicated') ||
        entry.relevance !== resolution.relevance) {
        throw new Error(`Approved example ${entry.id} lacks reviewer agreement or independent adjudication.`);
    }
    return resolution;
}

module.exports = { finalizeReview, resolveReviewEntry, validateApprovedReview };
