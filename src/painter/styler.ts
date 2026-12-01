import * as vscode from 'vscode';
import { UniversalLoader, LanguageSchema } from '../core/loader';
import { OperationalKey } from '../core/schemaParser';
import { CodeAnalysis, Span } from '../core/codeAnalysis';
import { analyzeCode } from '../core/languageAnalysis';
import { getDepthAnalysis } from '../core/depthTracker';
import { categorySpans } from '../core/patternAnalysis';
import { preferencesFor, highlightingEnabled, categoryEnabled, categoryColor, categoryLightColor } from '../preferences';
import { defaultCategoryColor, defaultColorTheme } from '../colorThemes';

export enum ViewMode {
    Operational = 'operational',
    Interfaces = 'interfaces',
    Structural = 'structural',
    Dangerous = 'dangerous',
    Profile = 'profile'
}

interface DecorationSet {
    colors: string;
    schema: LanguageSchema;
    decorations: Map<OperationalKey, vscode.TextEditorDecorationType>;
    modelFocusDecorations: Map<OperationalKey, vscode.TextEditorDecorationType>;
}
interface CachedAnalysis {
    version: number;
    language: string;
    frameworks: boolean;
    analysis: CodeAnalysis;
}
interface SpanIndex {
    spans: Span[];
    prefixMaxEnd: number[];
}
interface PreparedSpans {
    schema: LanguageSchema;
    categories: Map<OperationalKey, SpanIndex>;
    noise: SpanIndex;
    layers?: SpanIndex[];
}

const rgbFromHex = (value: string): [number, number, number] | undefined => {
    const hex = value.slice(1);
    if (!/^(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(hex)) return undefined;
    const normalized = hex.length === 3 || hex.length === 4 ?
        [...hex.slice(0, 3)].map(part => part + part).join('') : hex.slice(0, 6);
    return [0, 2, 4].map(index => parseInt(normalized.slice(index, index + 2), 16)) as [number, number, number];
};

const recolorRgbValues = (value: string, from: [number, number, number], to: [number, number, number]): string =>
    value.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(\s*,\s*[\d.]+\s*)?\)/gi,
        (match, red: string, green: string, blue: string, alpha: string | undefined) => {
            if (Number(red) !== from[0] || Number(green) !== from[1] || Number(blue) !== from[2]) return match;
            return alpha ? `rgba(${to.join(', ')}, ${alpha.trim().replace(/^,/, '').trim()})` : `rgb(${to.join(', ')})`;
        });

const recolorStyle = (style: vscode.DecorationRenderOptions, fromColor: string | undefined, color: string):
    vscode.DecorationRenderOptions => {
    const from = fromColor && rgbFromHex(fromColor);
    const to = rgbFromHex(color);
    if (!from || !to) return { ...style, color };
    const result = { ...style, color };
    for (const property of ['backgroundColor', 'textDecoration', 'outline', 'outlineColor'] as const) {
        const value = result[property];
        if (typeof value !== 'string') continue;
        const fromHex = new RegExp(fromColor!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        result[property] = recolorRgbValues(value.replace(fromHex, color), from, to);
    }
    return result;
};

const focusColor = (value: string, strength: number, lightSurface: boolean): string => {
    const rgb = rgbFromHex(value);
    if (!rgb || strength <= 0) return value;
    const target = lightSurface ? 0 : 255;
    const amount = Math.min(1, strength) * 0.4;
    const channels = rgb.map(channel => Math.round(channel + (target - channel) * amount));
    const alpha = value.length === 9 ? value.slice(7, 9) : '';
    return `#${channels.map(channel => channel.toString(16).padStart(2, '0')).join('')}${alpha}`;
};

export class BloomPainter {
    private languageDecorations = new Map<string, DecorationSet>();
    private blockDecorations: vscode.TextEditorDecorationType[] = [];
    private blockSets = new Map<ViewMode, vscode.TextEditorDecorationType[]>();
    private applied = new WeakMap<vscode.TextEditor, { document: vscode.TextDocument; version: number; ranges: Map<vscode.TextEditorDecorationType, vscode.Range[]> }>();
    private spans = new WeakMap<CodeAnalysis, PreparedSpans>();
    private dimmers = new Map<number, vscode.TextEditorDecorationType>();
    private cache = new WeakMap<vscode.TextDocument, CachedAnalysis>();
    private pending = new Map<vscode.TextEditor, ReturnType<typeof setTimeout>>();
    private allCategoryDecorations = new Set<vscode.TextEditorDecorationType>();
    private disposed = false;
    private currentMode = ViewMode.Operational;
    private profileName?: string;
    private profileCategories: OperationalKey[] = [];
    private modelFocus?: {
        document: vscode.TextDocument;
        version: number;
        start: number;
        end: number;
        scores: Partial<Record<OperationalKey, number>>;
    };

    constructor() { this.updateBlockDecorations(); }

    public get mode(): ViewMode { return this.currentMode; }
    public get categories(): OperationalKey[] { return this.visibleKeys(); }
    public get activeStudyName(): string | undefined { return this.profileName; }

    private decorationsFor(schema: LanguageSchema, document: vscode.TextDocument): DecorationSet {
        const strongDanger = this.currentMode === ViewMode.Dangerous ||
            (this.currentMode === ViewMode.Profile && this.profileCategories.includes('danger'));
        const strong = strongDanger && preferencesFor(document).dangerousEmphasis === true;
        if (this.modelFocus?.document === document && this.modelFocus.version !== document.version) {
            this.modelFocus = undefined;
        }
        const focusScores = this.modelFocus?.document === document ? this.modelFocus.scores : undefined;
        const colors = JSON.stringify({
            colors: preferencesFor(document).colors ?? {},
            lightColors: preferencesFor(document).lightColors ?? {},
            strong,
            focusScores
        });
        const styleKey = `${document.languageId}:${colors}`;
        const existing = this.languageDecorations.get(styleKey);
        if (existing?.schema === schema && existing.colors === colors) return existing;

        const decorations = new Map<OperationalKey, vscode.TextEditorDecorationType>();
        const modelFocusDecorations = new Map<OperationalKey, vscode.TextEditorDecorationType>();
        for (const [category, mapping] of Object.entries(schema.mapping)) {
            const key = category as OperationalKey;
            const color = categoryColor(document, key) ?? defaultCategoryColor(key, mapping.style.color);
            const lightColor = categoryLightColor(document, key) ?? defaultColorTheme.lightColors[key];
            const style = {
                ...recolorStyle(mapping.style, typeof mapping.style.color === 'string' ? mapping.style.color : undefined, color),
                ...(key === 'danger' && strong ? { fontWeight: '900', textDecoration: 'underline' } : {}),
                border: undefined,
                borderRadius: undefined,
                light: { color: lightColor, backgroundColor: 'transparent' },
                rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed
            };
            decorations.set(key, vscode.window.createTextEditorDecorationType(style));
            const score = focusScores?.[key];
            if (score !== undefined && score > 0) {
                const focusedColor = focusColor(color, score, false);
                const focusedLightColor = focusColor(lightColor, score, true);
                modelFocusDecorations.set(key, vscode.window.createTextEditorDecorationType({
                    ...recolorStyle(mapping.style, typeof mapping.style.color === 'string' ? mapping.style.color : undefined,
                        focusedColor),
                    fontWeight: '700',
                    border: undefined,
                    borderRadius: undefined,
                    light: { color: focusedLightColor, backgroundColor: 'transparent' },
                    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed
                }));
            }
        }
        decorations.forEach(type => this.allCategoryDecorations.add(type));
        modelFocusDecorations.forEach(type => this.allCategoryDecorations.add(type));
        const set = { schema, decorations, modelFocusDecorations, colors };
        this.languageDecorations.set(styleKey, set);
        return set;
    }

    public setModelFocus(document: vscode.TextDocument, start: number, end: number,
        scores: Partial<Record<OperationalKey, number>>): void {
        const boundedScores: Partial<Record<OperationalKey, number>> = {};
        for (const key of Object.keys(scores) as OperationalKey[]) {
            const score = scores[key];
            if (score !== undefined && Number.isFinite(score) && score > 0) {
                boundedScores[key] = Math.min(1, score);
            }
        }
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start ||
            end > document.getText().length || !Object.keys(boundedScores).length) {
            this.clearModelFocus();
            return;
        }
        this.modelFocus = { document, version: document.version, start, end, scores: boundedScores };
        for (const editor of vscode.window.visibleTextEditors) {
            if (editor.document === document) this.update(editor);
        }
    }

    public clearModelFocus(): void {
        if (!this.modelFocus) return;
        const document = this.modelFocus.document;
        this.modelFocus = undefined;
        for (const editor of vscode.window.visibleTextEditors) {
            if (editor.document === document) this.update(editor);
        }
    }

    public hasModelFocus(document: vscode.TextDocument): boolean {
        return this.modelFocus?.document === document && this.modelFocus.version === document.version;
    }

    private updateBlockDecorations(): void {
        const existing = this.blockSets.get(this.currentMode);
        if (existing) { this.blockDecorations = existing; return; }
        const hue = this.currentMode === ViewMode.Operational ? 180 :
            this.currentMode === ViewMode.Interfaces ? 45 : this.currentMode === ViewMode.Profile ? 210 : 320;
        this.blockDecorations = [0, 20, 40, 60].map(shift => vscode.window.createTextEditorDecorationType({
            backgroundColor: `hsla(${(hue + shift) % 360}, 60%, 50%, 0.05)`,
            isWholeLine: false,
            rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed
        }));
        this.blockSets.set(this.currentMode, this.blockDecorations);
    }

    public setMode(mode: ViewMode, refresh = true): void {
        if (this.disposed) return;
        this.currentMode = mode;
        this.profileName = undefined;
        this.profileCategories = [];
        this.updateBlockDecorations();
        if (refresh) vscode.window.visibleTextEditors.forEach(editor => this.update(editor, true));
    }

    public setStudyProfile(name: string, categories: readonly OperationalKey[], refresh = true): void {
        if (this.disposed) return;
        this.currentMode = ViewMode.Profile;
        this.profileName = name;
        this.profileCategories = [...new Set(categories)];
        this.updateBlockDecorations();
        if (refresh) vscode.window.visibleTextEditors.forEach(editor => this.update(editor, true));
    }

    private visibleKeys(): OperationalKey[] {
        if (this.currentMode === ViewMode.Profile) return this.profileCategories;
        if (this.currentMode === ViewMode.Dangerous) return ['danger'];
        if (this.currentMode === ViewMode.Interfaces) return ['alert', 'interface', 'native', 'prototype', 'functions'];
        if (this.currentMode === ViewMode.Structural) return ['alert', 'structural', 'anchor', 'internal'];
        return ['alert', 'logic', 'guards', 'mutation'];
    }

    public cancel(editor: vscode.TextEditor): void {
        const timer = this.pending.get(editor);
        if (timer !== undefined) clearTimeout(timer);
        this.pending.delete(editor);
    }

    public clear(editor: vscode.TextEditor): void {
        this.cancel(editor);
        if (this.disposed) return;
        this.applied.get(editor)?.ranges.forEach((_, type) => editor.setDecorations(type, []));
        this.applied.delete(editor);
    }

    public status(editor: vscode.TextEditor | undefined): string | undefined {
        if (!editor || !UniversalLoader.getSchema(editor.document.languageId)) return undefined;
        const config = vscode.workspace.getConfiguration('bloom', editor.document.uri);
        if (!highlightingEnabled(editor.document)) return 'Bloom: Off';
        if (editor.document.getText().length > config.get('maxFileSize', 500000)) return 'Bloom: Large file';
        const analysis = this.cache.get(editor.document)?.analysis;
        const mode = this.currentMode === ViewMode.Profile ? `Profile · ${this.profileName}` :
            this.currentMode.charAt(0).toUpperCase() + this.currentMode.slice(1);
        return `Bloom: ${mode}${analysis?.frameworks.length ? ' ? ' + analysis.frameworks.join(', ') : ''}`;
    }

    public update(editor: vscode.TextEditor, animate = false, prepared?: CodeAnalysis): void {
        if (this.disposed) return;
        this.cancel(editor);
        const document = editor.document;
        const config = vscode.workspace.getConfiguration('bloom', document.uri);
        const schema = UniversalLoader.getSchema(document.languageId);
        if (!schema || !highlightingEnabled(document)) { this.clear(editor); return; }
        const text = document.getText();
        if (text.length > config.get('maxFileSize', 500000)) { this.clear(editor); return; }
        const frameworks = config.get('frameworks', true);
        let cached = this.cache.get(document);
        if (!cached || cached.version !== document.version || cached.language !== document.languageId || cached.frameworks !== frameworks) {
            cached = { version: document.version, language: document.languageId, frameworks,
                analysis: prepared ?? analyzeCode(text, document.languageId, frameworks, document.fileName) };
            this.cache.set(document, cached);
        }
        const analysis = cached.analysis;
        const set = this.decorationsFor(schema, document);
        const next = new Map<vscode.TextEditorDecorationType, vscode.Range[]>();
        let indexed = this.spans.get(analysis);
        if (!indexed || indexed.schema !== schema) {
            indexed = { schema, categories: new Map(), noise: makeSpanIndex(Array.from(analysis.code.matchAll(/\S+/g),
                match => ({ start: match.index!, end: match.index! + match[0].length }))) };
            this.spans.set(analysis, indexed);
        }
        const viewport: Span[] = editor.visibleRanges.length ? editor.visibleRanges.map(range => ({
            start: document.offsetAt(document.lineAt(Math.max(0, range.start.line - 20)).range.start),
            end: document.offsetAt(document.lineAt(Math.min(document.lineCount - 1, range.end.line + 20)).range.end)
        })) : [{ start: 0, end: text.length }];
        const rangeOf = (span: Span) => new vscode.Range(document.positionAt(span.start), document.positionAt(span.end));
        const clippedRanges = (index: SpanIndex, bounds?: Span) => {
            const clipped = new Map<string, Span>();
            for (const window of viewport) {
                let low = 0;
                let high = index.prefixMaxEnd.length;
                while (low < high) {
                    const mid = (low + high) >>> 1;
                    if (index.prefixMaxEnd[mid] <= window.start) low = mid + 1;
                    else high = mid;
                }
                for (let i = low; i < index.spans.length && index.spans[i].start < window.end; i++) {
                    const span = index.spans[i];
                    const start = Math.max(span.start, window.start, bounds?.start ?? 0);
                    const end = Math.min(span.end, window.end, bounds?.end ?? text.length);
                    if (start < end) clipped.set(`${start}:${end}`, { start, end });
                }
            }
            return [...clipped.values()].map(rangeOf);
        };
        const dangerousFocus = this.currentMode === ViewMode.Dangerous ||
            (this.currentMode === ViewMode.Profile && this.profileCategories.includes('danger'));
        const chosenOpacity = dangerousFocus && preferencesFor(document).dangerousEmphasis === true ?
            Math.min(0.4, config.get('dimOpacity', 0.65)) : config.get('dimOpacity', 0.65);
        const opacity = Math.round(Math.min(1, Math.max(0.2, chosenOpacity)) * 100) / 100;
        if (opacity < 1) {
            let dimmer = this.dimmers.get(opacity);
            if (!dimmer) {
                dimmer = vscode.window.createTextEditorDecorationType({ opacity: String(opacity),
                    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed });
                this.dimmers.set(opacity, dimmer);
            }
            next.set(dimmer, clippedRanges(indexed.noise));
        }
        // Structural emphasis belongs to declarations, not a wash over every scope body.
        const structuralFocus = this.currentMode === ViewMode.Structural ||
            (this.currentMode === ViewMode.Profile && this.profileCategories.includes('structural'));
        const dangerousOnly = this.currentMode === ViewMode.Dangerous ||
            (this.currentMode === ViewMode.Profile && this.profileCategories.length > 0 &&
                this.profileCategories.every(category => category === 'danger'));
        if (!structuralFocus && !dangerousOnly) {
            indexed.layers ??= getDepthAnalysis(document, analysis).layers.map(ranges => makeSpanIndex(
                ranges.map(range => ({ start: document.offsetAt(range.start), end: document.offsetAt(range.end) }))));
            indexed.layers.forEach((spans, index) => next.set(this.blockDecorations[index], clippedRanges(spans)));
        }
        const paint = () => {
            this.pending.delete(editor);
            if (this.disposed || document.isClosed || editor.document !== document || document.version !== cached!.version) return;
            const visible = new Set(this.visibleKeys());
            const focus = this.modelFocus?.document === document && this.modelFocus.version === document.version ?
                this.modelFocus : undefined;
            const keys = new Set([...visible, ...(focus ? Object.keys(focus.scores) as OperationalKey[] : [])]);
            for (const key of keys) {
                if (!categoryEnabled(document, key)) continue;
                const type = set.decorations.get(key);
                const mapping = schema.mapping[key];
                if (!mapping) continue;
                let spans = indexed!.categories.get(key);
                if (!spans) {
                    spans = makeSpanIndex(categorySpans(analysis, schema, key));
                    indexed!.categories.set(key, spans);
                }
                if (visible.has(key) && type) next.set(type, clippedRanges(spans));
                const modelFocusType = set.modelFocusDecorations.get(key);
                if (focus && modelFocusType) {
                    next.set(modelFocusType, clippedRanges(spans, { start: focus.start, end: focus.end }));
                }
            }
            const previous = this.applied.get(editor);
            const sameVersion = previous?.document === document && previous.version === document.version;
            // Replace populated layers first; clear only styles absent from the new frame.
            const replacements = [...next].sort((left, right) => Number(!left[1].length) - Number(!right[1].length));
            replacements.forEach(([type, ranges]) => {
                const old = sameVersion ? previous?.ranges.get(type) : undefined;
                if (old && old.length === ranges.length && old.every((range, index) => {
                    const other = ranges[index];
                    return range.start.line === other.start.line && range.start.character === other.start.character &&
                        range.end.line === other.end.line && range.end.character === other.end.character;
                })) return;
                if (ranges.length || previous?.ranges.has(type)) editor.setDecorations(type, ranges);
            });
            previous?.ranges.forEach((_, type) => { if (!next.has(type)) editor.setDecorations(type, []); });
            this.applied.set(editor, { document, version: document.version, ranges: next });
        };
        const speed = Math.min(2000, Math.max(0, config.get('speed', 0)));
        if (animate && speed > 0) this.pending.set(editor, setTimeout(paint, speed));
        else paint();
    }

    public dispose(): void {
        this.pending.forEach(timer => clearTimeout(timer));
        this.pending.clear();
        this.disposed = true;
        this.allCategoryDecorations.forEach(decoration => decoration.dispose());
        this.allCategoryDecorations.clear();
        this.blockSets.forEach(types => types.forEach(decoration => decoration.dispose()));
        this.blockSets.clear();
        this.dimmers.forEach(decoration => decoration.dispose());
        this.languageDecorations.clear();
        this.dimmers.clear();
    }
}

function makeSpanIndex(input: Span[]): SpanIndex {
    const spans = input.slice().sort((left, right) => left.start - right.start || left.end - right.end);
    const prefixMaxEnd = new Array<number>(spans.length);
    let maxEnd = -1;
    for (let i = 0; i < spans.length; i++) {
        maxEnd = Math.max(maxEnd, spans[i].end);
        prefixMaxEnd[i] = maxEnd;
    }
    return { spans, prefixMaxEnd };
}
