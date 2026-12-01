import * as fs from 'fs';
import type { CodeTarget } from './targetEngine';
import { categories, OperationalKey } from '../core/schemaParser';

export const TARGET_RANKER_SCHEMA_VERSION = 1;
export const TARGET_RANKER_FEATURE_VERSION = 2;

const nativeLanguages = new Set([
    'asm', 'c', 'cpp', 'csharp', 'objective-c', 'objective-cpp', 'pascal', 'rust', 'zig'
]);
const dynamicLanguages = new Set([
    'astro', 'javascript', 'javascriptreact', 'perl', 'python', 'ruby', 'svelte', 'typescript', 'typescriptreact', 'vue'
]);

export type TargetLanguageFamily = 'native' | 'dynamic' | 'other';

export function targetLanguageFamily(language: string): TargetLanguageFamily {
    const normalizedLanguage = language.toLowerCase();
    return nativeLanguages.has(normalizedLanguage) ? 'native' :
        dynamicLanguages.has(normalizedLanguage) ? 'dynamic' : 'other';
}

export interface TargetRankerModel {
    schemaVersion: number;
    featureVersion: number;
    algorithm: 'sparse-logistic-regression';
    trainingMode: 'human-supervised' | 'mixed-feedback' | 'heuristic-distillation';
    bias: number;
    weights: Record<string, number>;
}

export function targetFeatures(target: CodeTarget, caseId: string, language: string): Record<string, number> {
    const normalizedLanguage = language.toLowerCase();
    const family = targetLanguageFamily(normalizedLanguage);
    const features: Record<string, number> = { [`case:${caseId}`]: 1 };
    const lineCount = target.lastLine - target.firstLine + 1;
    const lineBucket = lineCount <= 1 ? '1' : lineCount <= 3 ? '2-3' : '4+';
    const cueBucket = target.cueCount <= 1 ? '1' : target.cueCount <= 3 ? '2-3' : '4+';
    features[`lines:${lineBucket}`] = 1;
    features[`cues:${cueBucket}`] = 1;

    for (const [key, count] of Object.entries(target.categoryCounts)) {
        if (count) features[`category:${key}`] = Math.min(count, 3) / 3;
    }
    for (const [key, count] of Object.entries(target.constructCounts)) {
        if (count) features[`construct:${key}`] = Math.min(count, 3) / 3;
    }
    for (const evidence of target.evidence) {
        features[`priority:${evidence.source}:${evidence.key}`] = evidence.priority / 5;
    }
    const candidateFeatures = Object.entries(features).filter(([key]) => key !== `case:${caseId}`);
    for (const [key, value] of candidateFeatures) {
        features[`case:${caseId}:${key}`] = value;
        features[`family:${family}:${key}`] = value;
        features[`case-family:${caseId}:${family}:${key}`] = value;
        features[`language:${normalizedLanguage}:${key}`] = value;
    }
    return features;
}

export function scoreTarget(target: CodeTarget, caseId: string, language: string, model: TargetRankerModel): number {
    const features = targetFeatures(target, caseId, language);
    return Object.entries(features).reduce((score, [key, value]) =>
        score + value * (model.weights[key] ?? 0), model.bias);
}

export function targetCategoryContributions(target: CodeTarget, caseId: string, language: string,
    model: TargetRankerModel): Partial<Record<OperationalKey, number>> {
    const contributions: Partial<Record<OperationalKey, number>> = {};
    for (const [feature, value] of Object.entries(targetFeatures(target, caseId, language))) {
        const category = categories.find(key => feature === `category:${key}` || feature.endsWith(`:category:${key}`));
        if (!category) continue;
        contributions[category] = (contributions[category] ?? 0) + value * (model.weights[feature] ?? 0);
    }
    return contributions;
}

export function rerankTargets(targets: readonly CodeTarget[], caseId: string, language: string,
    model: TargetRankerModel): CodeTarget[] {
    return targets.map((target, index) => ({ target, index, score: scoreTarget(target, caseId, language, model) }))
        .sort((left, right) => right.score - left.score || left.index - right.index)
        .map(item => item.target);
}

export function parseTargetRankerModel(value: unknown): TargetRankerModel {
    if (!value || typeof value !== 'object') throw new Error('Target ranker model must be an object.');
    const model = value as Partial<TargetRankerModel>;
    if (model.schemaVersion !== TARGET_RANKER_SCHEMA_VERSION ||
        model.featureVersion !== TARGET_RANKER_FEATURE_VERSION ||
        model.algorithm !== 'sparse-logistic-regression' ||
        (model.trainingMode !== 'human-supervised' && model.trainingMode !== 'mixed-feedback' &&
            model.trainingMode !== 'heuristic-distillation') ||
        typeof model.bias !== 'number' || !Number.isFinite(model.bias) ||
        !model.weights || typeof model.weights !== 'object' || Array.isArray(model.weights)) {
        throw new Error('Target ranker model has an unsupported or invalid format.');
    }
    for (const [key, weight] of Object.entries(model.weights)) {
        if (typeof weight !== 'number' || !Number.isFinite(weight)) {
            throw new Error(`Target ranker model has an invalid weight: ${key}`);
        }
    }
    return model as TargetRankerModel;
}

export function loadTargetRankerModel(modelPath: string): TargetRankerModel | undefined {
    if (!fs.existsSync(modelPath)) return undefined;
    return parseTargetRankerModel(JSON.parse(fs.readFileSync(modelPath, 'utf8')) as unknown);
}
