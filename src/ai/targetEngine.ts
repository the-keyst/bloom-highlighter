import type { LanguageSchema } from '../core/loader';
import type { CodeAnalysis, Span } from '../core/codeAnalysis';
import type { ConstructKind } from '../core/constructs';
import { categorySpans } from '../core/patternAnalysis';
import type { OperationalKey } from '../core/schemaParser';
import type { ReadingCase } from './models/readingCases';

export { readingCases, readingCasesForSchema, targetConstructLabels } from './models/readingCases';
export type { ReadingCase } from './models/readingCases';

export interface CodeTarget {
    start: number;
    end: number;
    firstLine: number;
    lastLine: number;
    cueCount: number;
    categoryCounts: Partial<Record<OperationalKey, number>>;
    constructCounts: Partial<Record<ConstructKind, number>>;
    evidence: TargetEvidence[];
    excerpt: string;
}

export type TargetEvidence =
    | { source: 'construct'; key: ConstructKind; count: number; priority: number }
    | { source: 'category'; key: OperationalKey; count: number; priority: number };

interface ReadingCue extends Span {
    firstLine: number;
    lastLine: number;
    categories: Set<OperationalKey>;
    constructs: Set<ConstructKind>;
}

export function findTargets(text: string, analysis: CodeAnalysis, schema: LanguageSchema,
    readingCase: ReadingCase, limit = 5): CodeTarget[] {
    const lineStarts = [0];
    for (let index = 0; index < text.length; index++) if (text[index] === '\n') lineStarts.push(index + 1);
    const lineAt = (offset: number): number => {
        let low = 0;
        let high = lineStarts.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (lineStarts[middle] <= offset) low = middle + 1;
            else high = middle;
        }
        return Math.max(0, low - 1);
    };
    const cueBySpan = new Map<string, ReadingCue>();
    for (const key of readingCase.categories) {
        for (const span of categorySpans(analysis, schema, key)) {
            if (span.start < 0 || span.end > text.length || span.end <= span.start) continue;
            const id = `${span.start}:${span.end}`;
            const existing = cueBySpan.get(id);
            if (existing) existing.categories.add(key);
            else cueBySpan.set(id, {
                ...span,
                firstLine: lineAt(span.start),
                lastLine: lineAt(Math.max(span.start, span.end - 1)),
                categories: new Set([key]),
                constructs: new Set()
            });
        }
    }
    for (const construct of analysis.constructs) {
        if (readingCase.constructPriorities[construct.kind] === undefined ||
            construct.start < 0 || construct.start >= text.length) continue;
        const start = construct.start;
        const end = start + 1;
        const id = `${start}:${end}`;
        const existing = cueBySpan.get(id);
        if (existing) existing.constructs.add(construct.kind);
        else cueBySpan.set(id, {
            start,
            end,
            firstLine: lineAt(start),
            lastLine: lineAt(start),
            categories: new Set(),
            constructs: new Set([construct.kind])
        });
    }

    const cues = [...cueBySpan.values()].sort((left, right) => left.start - right.start || left.end - right.end);
    const groups: ReadingCue[][] = [];
    for (const cue of cues) {
        const group = groups[groups.length - 1];
        const groupLastLine = group?.[group.length - 1].lastLine ?? -1;
        const groupFirstLine = group?.[0].firstLine ?? -1;
        if (!group || cue.firstLine - groupLastLine > 4 || cue.lastLine - groupFirstLine > 12) groups.push([cue]);
        else group.push(cue);
    }

    const ranked = groups.map(group => {
        const firstLine = group[0].firstLine;
        const lastLine = group[group.length - 1].lastLine;
        const categoryCounts: Partial<Record<OperationalKey, number>> = {};
        const constructCounts: Partial<Record<ConstructKind, number>> = {};
        for (const cue of group) for (const key of cue.categories) categoryCounts[key] = (categoryCounts[key] ?? 0) + 1;
        for (const cue of group) for (const kind of cue.constructs) constructCounts[kind] = (constructCounts[kind] ?? 0) + 1;
        const start = lineStarts[firstLine];
        const end = lastLine + 1 < lineStarts.length ? lineStarts[lastLine + 1] - 1 : text.length;
        const excerpt = text.slice(start, end).replace(/\s+/g, ' ').trim();
        const preview = excerpt.length > 180 ? `${excerpt.slice(0, 177)}...` : excerpt;
        const weightedCategories = (Object.keys(categoryCounts) as OperationalKey[]).reduce((total, key) =>
            total + (readingCase.priorities[key] ?? 1) * Math.min(categoryCounts[key] ?? 0, 2), 0);
        const weightedConstructs = (Object.keys(constructCounts) as ConstructKind[]).reduce((total, kind) =>
            total + (readingCase.constructPriorities[kind] ?? 1) * Math.min(constructCounts[kind] ?? 0, 2), 0);
        const evidence: TargetEvidence[] = [
            ...(Object.keys(constructCounts) as ConstructKind[]).map(kind => ({
                source: 'construct' as const,
                key: kind,
                count: constructCounts[kind] ?? 0,
                priority: readingCase.constructPriorities[kind] ?? 1
            })),
            ...(Object.keys(categoryCounts) as OperationalKey[]).map(key => ({
                source: 'category' as const,
                key,
                count: categoryCounts[key] ?? 0,
                priority: readingCase.priorities[key] ?? 1
            }))
        ].sort((left, right) => right.priority - left.priority ||
            Number(right.source === 'construct') - Number(left.source === 'construct') || right.count - left.count)
            .slice(0, 3);
        const signalCount = Object.keys(constructCounts).length + Object.keys(categoryCounts).length;
        const score = (weightedConstructs * 1.5 + weightedCategories) / Math.sqrt(lastLine - firstLine + 1) +
            signalCount * 0.75;
        return {
            region: { start, end, firstLine, lastLine, cueCount: group.length, categoryCounts, constructCounts, evidence, excerpt: preview },
            score
        };
    });

    return ranked.sort((left, right) => right.score - left.score ||
        right.region.cueCount - left.region.cueCount ||
        left.region.start - right.region.start)
        .slice(0, Math.max(0, limit))
        .map(item => item.region);
}
