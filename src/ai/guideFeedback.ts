import * as crypto from 'crypto';
import { TARGET_RANKER_FEATURE_VERSION } from './targetRanker';

export type GuideFeedbackRating = 'helpful' | 'not-helpful';

export interface GuideFeedback {
    schemaVersion: 1;
    featureVersion: number;
    id: string;
    caseId: string;
    language: string;
    rating: GuideFeedbackRating;
    groupId: string;
    recordedAt: string;
    features: Record<string, number>;
}

function isFeatureVector(value: unknown): value is Record<string, number> {
    return !!value && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length > 0 &&
        Object.entries(value).every(([key, weight]) => key.length > 0 &&
            typeof weight === 'number' && Number.isFinite(weight));
}

function validateFeedback(value: unknown, index: number): GuideFeedback {
    if (!value || typeof value !== 'object') throw new Error(`Guided-reading feedback record ${index} is invalid.`);
    const record = value as Partial<GuideFeedback>;
    if (record.schemaVersion !== 1 || record.featureVersion !== TARGET_RANKER_FEATURE_VERSION ||
        typeof record.id !== 'string' || !record.id ||
        typeof record.caseId !== 'string' || !record.caseId ||
        typeof record.language !== 'string' || !record.language ||
        (record.rating !== 'helpful' && record.rating !== 'not-helpful') ||
        typeof record.groupId !== 'string' || !/^[a-f0-9]{64}$/.test(record.groupId) ||
        typeof record.recordedAt !== 'string' || Number.isNaN(Date.parse(record.recordedAt)) ||
        !isFeatureVector(record.features)) {
        throw new Error(`Guided-reading feedback record ${index} has an unsupported or invalid format.`);
    }
    return record as GuideFeedback;
}

export function createGuideFeedback(caseId: string, language: string, rating: GuideFeedbackRating,
    documentUri: string, features: Record<string, number>, recordedAt = new Date()): GuideFeedback {
    if (!caseId || !language || !documentUri ||
        (rating !== 'helpful' && rating !== 'not-helpful') || !isFeatureVector(features)) {
        throw new Error('Guided-reading feedback requires a case, language, file identifier, and finite feature values.');
    }
    return {
        schemaVersion: 1,
        featureVersion: TARGET_RANKER_FEATURE_VERSION,
        id: crypto.randomBytes(16).toString('hex'),
        caseId,
        language,
        rating,
        groupId: crypto.createHash('sha256').update(documentUri).digest('hex'),
        recordedAt: recordedAt.toISOString(),
        features: { ...features }
    };
}

export function parseGuideFeedbackLog(contents: string): GuideFeedback[] {
    if (!contents.trim()) return [];
    return contents.trimEnd().split(/\r?\n/).map((line, index) => {
        let value: unknown;
        try {
            value = JSON.parse(line) as unknown;
        } catch (error) {
            throw new Error(`Guided-reading feedback record ${index + 1} is not valid JSON: ${String(error)}`);
        }
        return validateFeedback(value, index + 1);
    });
}

export function feedbackTrainingCorpus(feedback: readonly GuideFeedback[]) {
    return {
        schemaVersion: 1,
        entries: feedback.map(item => ({
            id: `guide-feedback-${item.id}`,
            language: item.language,
            caseId: item.caseId,
            source: {
                kind: 'user-feedback',
                consent: true,
                groupId: item.groupId
            },
            rating: item.rating,
            recordedAt: item.recordedAt,
            relevance: item.rating === 'helpful' ? 'positive' : 'negative',
            reviewStatus: 'feedback',
            split: 'train',
            featureVersion: item.featureVersion,
            features: item.features
        }))
    };
}
