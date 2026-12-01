export type TextReadingCaseId = 'text-overview' | 'text-actions' | 'text-decisions-risks' | 'text-evidence';

export interface TextReadingCase {
    id: TextReadingCaseId;
    name: string;
    description: string;
    headingTerms: readonly string[];
    contentTerms: readonly string[];
}

export interface TextTarget {
    start: number;
    end: number;
    firstLine: number;
    lastLine: number;
    excerpt: string;
    evidence: string[];
    score: number;
}

interface DocumentLine {
    text: string;
    start: number;
    end: number;
    heading?: string;
}

interface TextRegion {
    start: number;
    end: number;
    firstLine: number;
    lastLine: number;
    heading: string;
    text: string;
}

export const textReadingCases: readonly TextReadingCase[] = [
    {
        id: 'text-overview',
        name: 'Get the overview',
        description: 'Find purpose, background, and summary sections.',
        headingTerms: ['overview', 'summary', 'purpose', 'background', 'context', 'introduction', 'executive summary'],
        contentTerms: ['purpose', 'in brief', 'the goal', 'objective', 'background', 'this document']
    },
    {
        id: 'text-actions',
        name: 'Find actions and next steps',
        description: 'Find tasks, owners, follow-ups, and recommendations.',
        headingTerms: ['action items', 'actions', 'next steps', 'tasks', 'follow-up', 'owners', 'recommendations'],
        contentTerms: ['action', 'owner', 'due', 'follow up', 'must', 'should', 'assign', 'next step', 'todo']
    },
    {
        id: 'text-decisions-risks',
        name: 'Find decisions, issues, and risks',
        description: 'Find issue reports, blockers, assumptions, decisions, and risks.',
        headingTerms: ['decision', 'decisions', 'issue', 'issues', 'problem', 'problems', 'defect', 'incident',
            'risk', 'risks', 'blockers', 'assumptions', 'trade-offs', 'open questions'],
        contentTerms: ['decided', 'decision', 'issue', 'problem', 'error', 'failed', 'failure', 'defect',
            'incident', 'risk', 'blocker', 'assumption', 'trade-off', 'impact', 'concern']
    },
    {
        id: 'text-evidence',
        name: 'Find evidence and details',
        description: 'Find requirements, observations, measurements, and supporting detail.',
        headingTerms: ['evidence', 'details', 'data', 'results', 'findings', 'requirements', 'method', 'observations'],
        contentTerms: ['evidence', 'metric', 'result', 'data', 'test', 'source', 'requirement', 'measured', 'observed']
    }
];

const textLanguages = new Set(['markdown', 'plaintext']);
const codeFence = /^\s*```/;

export function supportsTextGuidance(languageId: string): boolean {
    return textLanguages.has(languageId.toLowerCase());
}

function documentLines(text: string): DocumentLine[] {
    const lines: DocumentLine[] = [];
    let start = 0;
    for (let index = 0; index <= text.length; index++) {
        if (index < text.length && text[index] !== '\n' && text[index] !== '\r') continue;
        const line = text.slice(start, index);
        const markdownHeading = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
        const plainHeading = line.match(/^\s*((?:[A-Z][A-Z0-9 &/()'-]{2,60})|(?:[A-Z][^.!?]{2,65}:))\s*$/);
        lines.push({
            text: line,
            start,
            end: index,
            heading: markdownHeading?.[1] ?? plainHeading?.[1]
        });
        if (index === text.length) break;
        if (text[index] === '\r' && text[index + 1] === '\n') index++;
        start = index + 1;
    }
    return lines;
}

function stripFencedCode(lines: readonly DocumentLine[]): string {
    let insideFence = false;
    const prose: string[] = [];
    for (const line of lines) {
        if (codeFence.test(line.text)) {
            insideFence = !insideFence;
            continue;
        }
        if (!insideFence) prose.push(line.text);
    }
    return prose.join('\n').replace(/[`*_>#]/g, ' ');
}

function lineRegions(lines: readonly DocumentLine[]): TextRegion[] {
    const headings = lines.map((line, index) => line.heading ? index : -1).filter(index => index >= 0);
    const regions: TextRegion[] = [];
    if (headings.length) {
        const starts = [...(headings[0] > 0 && lines.slice(0, headings[0]).some(line => line.text.trim()) ? [0] : []), ...headings];
        starts.forEach((firstLine, index) => {
            const lastLine = (starts[index + 1] ?? lines.length) - 1;
            const contentLines = lines.slice(firstLine, lastLine + 1);
            const heading = lines[firstLine].heading ?? '';
            const body = stripFencedCode(heading ? contentLines.slice(1) : contentLines);
            const firstContentLine = contentLines.findIndex(line => line.text.trim() && !codeFence.test(line.text));
            let lastContentLine = -1;
            contentLines.forEach((line, index) => {
                if (line.text.trim() && !codeFence.test(line.text)) lastContentLine = index;
            });
            if (firstContentLine < 0 || lastContentLine <= firstContentLine) return;
            const start = lines[firstLine + firstContentLine].start;
            const end = lines[firstLine + lastContentLine].end;
            if (body.trim()) regions.push({
                start,
                end,
                firstLine: firstLine + firstContentLine,
                lastLine: firstLine + lastContentLine,
                heading,
                text: body
            });
        });
        return regions;
    }

    let firstLine = -1;
    const flush = (lastLine: number) => {
        if (firstLine < 0) return;
        const contentLines = lines.slice(firstLine, lastLine + 1);
        const body = stripFencedCode(contentLines);
        if (body.trim()) regions.push({
            start: contentLines[0].start,
            end: contentLines[contentLines.length - 1].end,
            firstLine,
            lastLine,
            heading: '',
            text: body
        });
        firstLine = -1;
    };
    lines.forEach((line, index) => {
        if (!line.text.trim()) {
            flush(index - 1);
        } else if (firstLine < 0) firstLine = index;
    });
    flush(lines.length - 1);
    return regions;
}

function occurrences(text: string, phrase: string): number {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return [...text.matchAll(new RegExp(`\\b${escaped}\\b`, 'gi'))].length;
}

export function findTextTargets(text: string, readingCase: TextReadingCase, limit = 5): TextTarget[] {
    if (!text.trim() || limit <= 0) return [];
    const lines = documentLines(text);
    const regions = lineRegions(lines);
    const ranked = regions.map(region => {
        const headingMatches = readingCase.headingTerms.filter(term => occurrences(region.heading, term) > 0);
        const contentMatches = readingCase.contentTerms.filter(term => occurrences(region.text, term) > 0);
        const listCount = region.text.split('\n').filter(line => /^\s*(?:[-*+]|\d+[.)])\s+/.test(line)).length;
        const score = headingMatches.length * 5 + contentMatches.length * 2 +
            (readingCase.id === 'text-actions' ? Math.min(listCount, 3) : 0);
        if (score <= 0) return undefined;
        const evidence = [
            ...headingMatches.map(term => `Heading: ${term}`),
            ...contentMatches.map(term => `Text cue: ${term}`),
            ...(readingCase.id === 'text-actions' && listCount ? [`${listCount} list item${listCount === 1 ? '' : 's'}`] : [])
        ];
        const excerpt = text.slice(region.start, region.end).replace(/\s+/g, ' ').trim();
        return {
            start: region.start,
            end: region.end,
            firstLine: region.firstLine,
            lastLine: region.lastLine,
            excerpt: excerpt.length > 200 ? `${excerpt.slice(0, 197)}...` : excerpt,
            evidence,
            score
        };
    }).filter((target): target is TextTarget => !!target);

    return ranked.sort((left, right) => right.score - left.score || left.firstLine - right.firstLine)
        .slice(0, limit);
}
