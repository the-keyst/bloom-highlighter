import * as vscode from 'vscode';
import { UniversalLoader } from './core/loader';
import { categories as allCategories } from './core/schemaParser';
import type { OperationalKey } from './core/schemaParser';
import { highlightingEnabled, preferencesFor, categoryEnabled, categoryColor, categoryLightColor } from './preferences';
import { categoryLabels, StudyIcon, StudyProfile, StudyRecipe } from './studyProfiles';
import { builtInColorThemes, ColorPalette, SavedColorTheme, defaultCategoryColor, defaultColorTheme } from './colorThemes';

interface SidebarState {
    mode: string;
    categories: OperationalKey[];
    textGuidanceSupported?: boolean;
    activeStudyName?: string;
    activeStudy?: { kind: 'profile' | 'recipe'; id: string };
    profiles?: StudyProfile[];
    recipes?: StudyRecipe[];
    colorThemes?: SavedColorTheme[];
    modelColorFocusEnabled?: boolean;
    modelColorFocusAvailable?: boolean;
    modelColorFocusTrainingMode?: string;
    modelColorFocusActive?: boolean;
}
interface SidebarCategory {
    key: OperationalKey;
    label: string;
    examples: string;
    enabled: boolean;
    active: boolean;
    color: string;
}
interface SidebarProfile { id: string; name: string; categories: string }
interface SidebarColorTheme { id: string; name: string; colors: ColorPalette }
interface SidebarViewState {
    mode: string;
    language: string;
    languageDescription: string;
    supported: boolean;
    textGuidanceSupported: boolean;
    enabled: boolean;
    languageEnabled: boolean;
    paused: boolean;
    dimOpacity: number;
    speed: number;
    dangerousEmphasis: boolean;
    frameworks: boolean;
    categories: SidebarCategory[];
    activeStudyName?: string;
    activeStudy?: { kind: 'profile' | 'recipe'; id: string };
    activeColorThemeName?: string;
    profiles: SidebarProfile[];
    recipes: StudyRecipe[];
    colorThemes: SidebarColorTheme[];
    modelColorFocusEnabled: boolean;
    modelColorFocusAvailable: boolean;
    modelColorFocusTrainingMode?: string;
    modelColorFocusActive: boolean;
}

const viewButtons = [
    { id: 'operational', label: 'Operational', command: 'bloom.viewOperational', description: 'Decisions, flow and writes', icon: 'flow' as const },
    { id: 'interfaces', label: 'Interfaces', command: 'bloom.viewInterfaces', description: 'Calls and composition', icon: 'types' as const },
    { id: 'structural', label: 'Structural', command: 'bloom.viewStructural', description: 'Declarations and scopes', icon: 'structure' as const },
    { id: 'dangerous', label: 'Dangerous', command: 'bloom.viewDangerous', description: 'Potentially risky operations', icon: 'danger' as const }
];
const featureGroups: { id: string; label: string; description: string; categories: readonly OperationalKey[] }[] = [
    { id: 'flow', label: 'Flow and state', description: 'Decisions, lifecycle, functions and changes',
        categories: ['alert', 'logic', 'guards', 'functions', 'mutation'] },
    { id: 'apis', label: 'APIs and types', description: 'Contracts, built-ins and inheritance',
        categories: ['interface', 'native', 'prototype'] },
    { id: 'structure', label: 'Program structure', description: 'Declarations, stable values and visibility',
        categories: ['structural', 'anchor', 'internal'] },
    { id: 'review', label: 'Review risks', description: 'Potentially risky operations',
        categories: ['danger'] }
];

const sidebarCommands = new Set([
    'bloom.reloadDefinitions', 'bloom.toggle', 'bloom.toggleLanguage', 'bloom.adjustDimming',
    'bloom.toggleInstant', 'bloom.toggleDangerFocus', 'bloom.toggleFrameworks', 'bloom.createStudyProfile',
    'bloom.chooseColorTheme', 'bloom.saveColorTheme', 'bloom.guideForCase', 'bloom.guideText', 'bloom.exportGuideFeedback',
    'bloom.toggleModelColorFocus',
    ...viewButtons.map(button => button.command)
]);

const iconPaths: Record<StudyIcon | 'danger' | 'edit' | 'delete' | 'plus' | 'category', string> = {
    flow: 'M4 5h6v5H4zM14 14h6v5h-6zM10 7.5h3a2 2 0 0 1 2 2v4.5',
    types: 'M4 4h16v16H4zM8 8h8M8 12h5M8 16h8',
    effects: 'M13 2 5 13h6l-1 9 9-12h-6z',
    structure: 'M3 5h7l2 2h9v12H3zM7 11h10M7 15h7',
    profile: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
    danger: 'M12 3 2.8 20h18.4zM12 9v5M12 17h.01',
    edit: 'M4 16.5V20h3.5L19 8.5 15.5 5zM13.5 7l3.5 3.5',
    delete: 'M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5',
    plus: 'M12 4v16M4 12h16',
    category: 'M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v5H4zM14 15h6v5h-6z'
};
const svgIcon = (name: keyof typeof iconPaths): string =>
    `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${iconPaths[name]}"></path></svg>`;

/** Registers compact Code Views and Study Views panels plus the native Quick Navigation tree. */
export function registerSidebar(getState: () => SidebarState): vscode.Disposable & { refresh(): void } {
    const currentViews = new Map<'code' | 'study', vscode.WebviewView>();
    const disposables: vscode.Disposable[] = [];
    const treeChanged = new vscode.EventEmitter<vscode.TreeItem | undefined | null | void>();

    const configuration = () => vscode.workspace.getConfiguration('bloom', vscode.window.activeTextEditor?.document.uri);
    const readState = (): SidebarViewState => {
        const editor = vscode.window.activeTextEditor;
        const document = editor?.document;
        const schema = document && UniversalLoader.getSchema(document.languageId);
        const preferences = document ? preferencesFor(document) : undefined;
        const config = configuration();
        const supported = !!schema && !!document;
        const snapshot = getState();
        const categories = supported && schema && document ? Object.entries(schema.mapping).map(([key, entry]) => ({
            key: key as OperationalKey,
            label: categoryLabels[key as OperationalKey],
            examples: entry?.examples?.slice(0, 3).join(', ') ?? 'Custom pattern',
            enabled: categoryEnabled(document, key as OperationalKey),
            active: categoryEnabled(document, key as OperationalKey) && snapshot.categories.includes(key as OperationalKey),
            color: String(categoryColor(document, key as OperationalKey) ??
                defaultCategoryColor(key as OperationalKey, entry?.style.color))
        })) : [];
        const availableThemes = [...builtInColorThemes, ...(snapshot.colorThemes ?? [])];
        const activeColorThemeName = supported && schema && document ? availableThemes.find(theme =>
            allCategories.every(key =>
                (categoryColor(document, key) ?? defaultCategoryColor(key, schema.mapping[key]?.style.color)) === theme.colors[key] &&
                (categoryLightColor(document, key) ?? defaultColorTheme.lightColors[key]) === theme.lightColors[key]
            ))?.name ?? 'Custom colors' : undefined;

        return {
            mode: snapshot.mode,
            language: document?.languageId ?? '',
            languageDescription: !document ? 'Open a code file to begin' : !schema ? 'No Bloom highlighting' :
                schema.id === 'generic' ? 'Baseline patterns' : 'Dedicated patterns',
            supported,
            textGuidanceSupported: snapshot.textGuidanceSupported === true,
            enabled: !!document && highlightingEnabled(document),
            languageEnabled: !!document && preferences?.enabled !== false,
            paused: !!document && document.getText().length > config.get('maxFileSize', 500000),
            dimOpacity: config.get('dimOpacity', 0.65),
            speed: config.get<number>('speed', 0),
            dangerousEmphasis: preferences?.dangerousEmphasis === true,
            frameworks: config.get('frameworks', true),
            categories,
            activeStudyName: snapshot.activeStudyName,
            activeStudy: snapshot.activeStudy,
            activeColorThemeName,
            profiles: (snapshot.profiles ?? []).map(profile => ({
                id: profile.id,
                name: profile.name,
                categories: profile.categories.map(key => categoryLabels[key]).join(' · ')
            })),
            recipes: snapshot.recipes ?? [],
            colorThemes: (snapshot.colorThemes ?? []).map(theme => ({
                id: theme.id,
                name: theme.name,
                colors: theme.colors
            })),
            modelColorFocusEnabled: snapshot.modelColorFocusEnabled === true,
            modelColorFocusAvailable: snapshot.modelColorFocusAvailable === true,
            modelColorFocusTrainingMode: snapshot.modelColorFocusTrainingMode,
            modelColorFocusActive: snapshot.modelColorFocusActive === true
        };
    };

    const refresh = () => {
        const state = readState();
        for (const view of currentViews.values()) void view.webview.postMessage({ type: 'state', state });
        treeChanged.fire();
    };

    const makeTreeItem = (id: string, label: string, description?: string, collapsibleState = vscode.TreeItemCollapsibleState.None,
        command?: vscode.Command, tooltip?: string, contextValue?: string): vscode.TreeItem =>
        Object.assign(new vscode.TreeItem(label, collapsibleState), { id, description, command, tooltip, contextValue,
            iconPath: contextValue ? new vscode.ThemeIcon(contextValue === 'functions' ? 'symbol-method' : 'symbol-' + contextValue) : undefined });
    const categoryExamples: Partial<Record<OperationalKey, string>> = {
        anchor: 'const, final, None', native: 'list, int, String', structural: 'class, module, mixin',
        interface: 'def, interface, protocol', functions: 'run(), render()', mutation: 'set!, +=, setf',
        guards: 'if, try, return', danger: 'eval, delete-file, system'
    };
    const categoryItem = (category: SidebarCategory) => makeTreeItem(`category.${category.key}`, category.label,
        category.active ? 'Active' : category.enabled ? 'On' : 'Off', vscode.TreeItemCollapsibleState.Collapsed,
        undefined, `${category.examples === 'Custom pattern' ? categoryExamples[category.key] ?? category.examples : category.examples} · ${category.color}`,
        category.key);
    const treeProvider: vscode.TreeDataProvider<vscode.TreeItem> = {
        onDidChangeTreeData: treeChanged.event,
        getTreeItem: item => item,
        getChildren: element => {
            const state = readState();
            if (!element) return [makeTreeItem('bloom.highlighting', 'Code Highlighting', undefined, vscode.TreeItemCollapsibleState.Expanded)];
            if (element.id === 'bloom.highlighting') return [
                makeTreeItem('bloom.views', 'Code Views', undefined, vscode.TreeItemCollapsibleState.Expanded),
                makeTreeItem('bloom.file', 'Current File', undefined, vscode.TreeItemCollapsibleState.Expanded),
                makeTreeItem('bloom.features', 'Related Features', undefined, vscode.TreeItemCollapsibleState.Collapsed),
                makeTreeItem('bloom.actions', 'Quick Actions', undefined, vscode.TreeItemCollapsibleState.Collapsed),
                makeTreeItem('bloom.adjustments', 'Adjustments', undefined, vscode.TreeItemCollapsibleState.Collapsed),
            ];
            if (element.id === 'bloom.views') return viewButtons.map(view =>
                makeTreeItem(`view.${view.id}`, view.label, view.description, vscode.TreeItemCollapsibleState.None,
                    { command: view.command, title: view.label }, undefined, 'view'));
            if (element.id === 'bloom.file') return [
                makeTreeItem('language', state.language || 'Open a code file', state.languageDescription),
                makeTreeItem('active-view', 'Active view', state.activeStudyName ? `Study: ${state.activeStudyName}` :
                    ({ operational: 'Operational', interfaces: 'Interfaces', structural: 'Structural', dangerous: 'Dangerous' } as Record<string, string>)[state.mode] ?? state.mode),
                makeTreeItem('highlighting', 'Highlighting', state.paused ? 'Paused for large file' : state.enabled ? 'On' : 'Off')
            ];
            if (element.id === 'bloom.features') return featureGroups
                .filter(group => state.categories.some(category => group.categories.includes(category.key)))
                .map(group => makeTreeItem(`feature-group.${group.id}`, group.label, group.description,
                    vscode.TreeItemCollapsibleState.Collapsed));
            if (element.id?.startsWith('feature-group.')) {
                const group = featureGroups.find(item => `feature-group.${item.id}` === element.id);
                return group ? group.categories
                    .map(key => state.categories.find(category => category.key === key))
                    .filter((category): category is SidebarCategory => category !== undefined)
                    .map(categoryItem) : [];
            }
            if (element.id === 'bloom.actions') return [
                makeTreeItem('action.bloom.toggle', 'Toggle highlighting', state.enabled ? 'On' : 'Off', vscode.TreeItemCollapsibleState.None,
                    { command: 'bloom.toggle', title: 'Toggle highlighting' }),
                makeTreeItem('action.bloom.toggleLanguage', 'This language', state.languageEnabled ? 'On' : 'Off', vscode.TreeItemCollapsibleState.None,
                    { command: 'bloom.toggleLanguage', title: 'This language' })
            ];
            if (element.id === 'bloom.adjustments') return [
                makeTreeItem('action.bloom.adjustDimming', 'Dimming', `${Math.round(state.dimOpacity * 100)}% opacity`, vscode.TreeItemCollapsibleState.None,
                    { command: 'bloom.adjustDimming', title: 'Dimming' }),
                makeTreeItem('action.bloom.toggleInstant', 'Instant switching', state.speed === 0 ? 'On' : `Off · ${state.speed} ms`, vscode.TreeItemCollapsibleState.None,
                    { command: 'bloom.toggleInstant', title: 'Instant switching' }),
                makeTreeItem('action.bloom.toggleDangerFocus', 'Strong danger focus', state.dangerousEmphasis ? 'On' : 'Off', vscode.TreeItemCollapsibleState.None,
                    { command: 'bloom.toggleDangerFocus', title: 'Strong danger focus' }),
                makeTreeItem('action.bloom.toggleFrameworks', 'Framework cues', state.frameworks ? 'On' : 'Off', vscode.TreeItemCollapsibleState.None,
                    { command: 'bloom.toggleFrameworks', title: 'Framework cues' }),
            ];
            const categoryKey = element.id?.match(/^category\.([^.]+)$/)?.[1];
            if (categoryKey) {
                const key = categoryKey;
                return [
                    makeTreeItem(`${element.id}.toggle`, `Toggle ${element.label}`, undefined, vscode.TreeItemCollapsibleState.None,
                        { command: 'bloom.toggleCategory', title: 'Toggle category', arguments: [state.language, key] }),
                    makeTreeItem(`${element.id}.color`, 'Choose color', undefined, vscode.TreeItemCollapsibleState.None,
                        { command: 'bloom.chooseColor', title: 'Choose color', arguments: [state.language, key] }),
                ];
            }
            return [];
        },
    };
    const treeRegistration = vscode.window.registerTreeDataProvider('bloom.tree', treeProvider);

    const html = (webview: vscode.Webview, panel: 'code' | 'study'): string => {
        const nonce = [...Array(32)].map(() => Math.random().toString(36).slice(2)).join('').slice(0, 32);
        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
    :root { color-scheme: light dark; }
    body { padding: 12px; color: var(--vscode-foreground); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); }
body[data-panel="code"] .study-panel, body[data-panel="study"] .code-panel { display: none; }
    h2 { margin: 0 0 10px; font-size: 1.05em; font-weight: 600; }
    p { margin: 0; }
    .description { color: var(--vscode-descriptionForeground); font-size: 0.92em; line-height: 1.4; }
.view-grid { display: grid; grid-template-columns: 1fr; gap: 3px; }
    button { color: var(--vscode-button-foreground); background: var(--vscode-button-secondaryBackground); border: 1px solid var(--vscode-panel-border, transparent); border-radius: 4px; font: inherit; cursor: pointer; }
    button:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
    button:disabled { opacity: 0.55; cursor: default; }
    .view-button { min-height: 34px; padding: 5px 8px; display: grid; grid-template-columns: 18px minmax(0, 1fr); align-items: center; gap: 7px; text-align: left; }
    .view-button[aria-pressed="true"] { color: var(--vscode-button-foreground); background: var(--vscode-button-background); border-color: var(--vscode-focusBorder); }
    .view-name { display: block; font-weight: 600; }
    .view-description { display: none; }
    .view-button[aria-pressed="true"] .view-description { color: var(--vscode-button-foreground); opacity: 0.85; }
    .icon { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: 0 0 auto; }
    .view-icon { display: grid; place-items: center; color: var(--vscode-textLink-foreground); }
    .view-button[aria-pressed="true"] .view-icon { color: var(--vscode-button-foreground); }
    .study-section { margin-top: 10px; }
    .study-section h3 { margin: 0 0 6px; font-size: 0.96em; font-weight: 600; }
    .study-subsection { margin-top: 10px; }
    .study-subsection h3 { margin: 0 0 6px; font-size: 0.96em; font-weight: 600; }
    .study-help { margin: 0 0 7px; color: var(--vscode-descriptionForeground); font-size: 0.86em; line-height: 1.35; }
    .study-list { display: grid; gap: 6px; }
    .recipe-card, .profile-card { width: 100%; padding: 5px 7px; display: flex; align-items: center; gap: 7px; text-align: left; }
    .profile-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px; }
    .profile-row .profile-card { min-width: 0; }
    .recipe-card[aria-pressed="true"], .profile-card[aria-pressed="true"] { border-color: var(--vscode-focusBorder); background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
    .study-icon { display: grid; place-items: center; color: var(--vscode-textLink-foreground); }
    .study-copy { min-width: 0; flex: 1; }
    .study-title { display: block; font-weight: 600; overflow-wrap: anywhere; }
    .study-description { display: block; margin-top: 2px; color: var(--vscode-descriptionForeground); font-size: 0.84em; line-height: 1.3; }
    .profile-actions { display: flex; flex: 0 0 auto; gap: 4px; }
    .icon-button { min-width: 30px; min-height: 30px; padding: 4px; display: grid; place-items: center; }
    .icon-button .icon { width: 16px; height: 16px; }
    .create-profile { width: 100%; min-height: 34px; margin-bottom: 6px; display: flex; align-items: center; justify-content: center; gap: 7px; }
    .study-empty { color: var(--vscode-descriptionForeground); font-size: 0.86em; }
    .optional-details { margin-top: 9px; }
    .optional-details summary { font-size: 0.9em; font-weight: 500; }
    .optional-content { display: grid; gap: 7px; margin-top: 7px; }
    hr { height: 1px; margin: 16px 0; border: 0; background: var(--vscode-panel-border, var(--vscode-widget-border)); }
    .status { margin-top: 12px; padding: 8px 10px; border-radius: 4px; background: var(--vscode-textBlockQuote-background); }
    .status strong { display: block; margin-bottom: 2px; font-size: 0.95em; }
    .status .paused { color: var(--vscode-editorWarning-foreground); }
    .setting-list { display: grid; gap: 7px; }
    .setting { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 9px; text-align: left; width: 100%; }
    .setting-copy { min-width: 0; }
    .setting-title { display: block; font-weight: 500; }
    .setting-description { display: block; margin-top: 2px; color: var(--vscode-descriptionForeground); font-size: 0.86em; overflow-wrap: anywhere; }
    .setting-state { flex: 0 0 auto; color: var(--vscode-descriptionForeground); font-size: 0.88em; }
    details { margin-top: 13px; }
    summary { cursor: pointer; user-select: none; font-weight: 600; }
    .adjustments-content { display: grid; gap: 12px; margin-top: 10px; }
    .theme-section h3 { margin: 0 0 5px; font-size: 0.96em; font-weight: 600; }
    .theme-actions { display: grid; gap: 6px; }
    .theme-list { display: grid; gap: 5px; margin-top: 7px; }
    .theme-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px; }
    .theme-card { min-width: 0; padding: 6px 8px; text-align: left; }
    .theme-card-name { display: block; overflow-wrap: anywhere; font-weight: 500; }
    .theme-swatches { display: flex; gap: 3px; margin-top: 5px; }
    .theme-swatch { width: 9px; height: 9px; border: 1px solid var(--vscode-panel-border); border-radius: 50%; }
    .category-list { display: grid; gap: 5px; margin-top: 9px; }
    .category { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 6px; }
    .category-toggle, .color-button { min-height: 30px; padding: 4px 7px; }
    .category-toggle { width: 100%; display: flex; justify-content: space-between; gap: 8px; text-align: left; }
    .category-copy { min-width: 0; display: flex; align-items: center; gap: 6px; }
    .category-name { overflow-wrap: anywhere; }
    .category-icon { display: grid; place-items: center; color: var(--vscode-textLink-foreground); }
    .category-icon .icon { width: 16px; height: 16px; }
    .category-state { color: var(--vscode-descriptionForeground); }
    .category-active .category-name { color: var(--vscode-foreground); }
    .swatch { display: inline-block; width: 10px; height: 10px; margin-right: 5px; border: 1px solid var(--vscode-panel-border); border-radius: 50%; vertical-align: -1px; }
    .empty { margin-top: 8px; color: var(--vscode-descriptionForeground); }
</style>
</head>
<body data-panel="${panel}">
    <section class="code-panel" aria-labelledby="views-heading">
        <h2 id="views-heading">Highlight view</h2>
        <div class="view-grid">
            ${viewButtons.map(button => `<button class="view-button" type="button" data-view="${button.id}" data-command="${button.command}" title="${button.description}" aria-label="${button.label}: ${button.description}" aria-pressed="false"><span class="view-icon">${svgIcon(button.icon)}</span><span><span class="view-name">${button.label}</span><span class="view-description">${button.description}</span></span></button>`).join('')}
        </div>
        <div class="status" role="status" aria-live="polite"><strong id="language"></strong><span id="language-description" class="description"></span><p id="highlight-status" class="description"></p></div>
    </section>
    <section class="study-panel" aria-labelledby="study-heading">
        <h2 id="study-heading">Study Views</h2>
        <section class="study-subsection" aria-labelledby="ai-findings-heading">
            <h3 id="ai-findings-heading">AI findings</h3>
            <p id="guide-help" class="study-help">Bloom's built-in ranking engine surfaces specific code regions and explains the strongest syntax clues. Choose a reading goal to focus findings.</p>
            <button id="guide-this-file" class="create-profile" type="button" data-command="bloom.guideForCase" disabled>${svgIcon('flow')}<span>Find useful code</span></button>
            <details class="optional-details">
                <summary>Experimental color focus</summary>
                <div class="optional-content">
                    <p id="model-focus-description" class="study-help">Temporarily brightens category colors that contributed to a recommended code region. This is a heuristic reading aid, not syntax truth or validation.</p>
                    <button id="model-color-focus" class="setting" type="button" data-command="bloom.toggleModelColorFocus" aria-pressed="false" disabled><span class="setting-copy"><span class="setting-title">Highlight contributing colors</span><span class="setting-description">Off</span></span><span id="model-color-focus-state" class="setting-state">Off</span></button>
                </div>
            </details>
            <details class="optional-details">
                <summary>Optional feedback</summary>
                <div class="optional-content">
                    <p class="study-help">After a guide, you can rate a suggestion. Ratings save derived signals locally; nothing is sent. Export them only when you choose.</p>
                    <button id="export-guide-feedback" class="create-profile" type="button" data-command="bloom.exportGuideFeedback"><span>Export saved ratings…</span></button>
                </div>
            </details>
        </section>
    </section>
    <details class="study-panel study-section" aria-labelledby="recipes-heading">
        <summary id="recipes-heading">Language recipes</summary>
        <p id="recipe-help" class="study-help">Choose a focused starting point for the current language.</p>
        <div id="recipe-list" class="study-list"></div>
    </details>
    <details class="study-panel study-section" aria-labelledby="profiles-heading">
        <summary id="profiles-heading">Study profiles</summary>
        <p class="study-help">Combine categories, then save the mix by name.</p>
        <button id="create-profile" class="create-profile" type="button" data-command="bloom.createStudyProfile" disabled>${svgIcon('plus')}<span>Create profile</span></button>
        <div id="profile-list" class="study-list"></div>
    </details>
    <hr class="code-panel">
    <details id="adjustments-details" class="code-panel">
        <summary id="adjustments-heading">Adjustments</summary>
        <div class="adjustments-content">
        <section class="theme-section" aria-labelledby="themes-heading">
            <h3 id="themes-heading">Color themes</h3>
            <p class="study-help">Choose a complete palette for this language or save its current colors globally.</p>
            <p id="active-color-theme" class="study-help"></p>
            <div class="theme-actions">
                <button id="choose-color-theme" class="setting" type="button" data-command="bloom.chooseColorTheme"><span class="setting-copy"><span class="setting-title">Choose theme</span><span class="setting-description">Apply a built-in or saved palette</span></span><span class="setting-state">Choose</span></button>
                <button id="save-color-theme" class="setting" type="button" data-command="bloom.saveColorTheme"><span class="setting-copy"><span class="setting-title">Save current colors</span><span class="setting-description">Save a named theme for other workspaces</span></span><span class="setting-state">Save</span></button>
            </div>
            <div id="color-theme-list" class="theme-list"></div>
        </section>
        <div class="setting-list">
            <button class="setting" type="button" data-command="bloom.reloadDefinitions"><span class="setting-copy"><span class="setting-title">Reload definitions</span><span class="setting-description">Apply updated language rules</span></span><span class="setting-state">Reload</span></button>
            <button id="language-toggle" class="setting" type="button" data-command="bloom.toggleLanguage"><span class="setting-copy"><span class="setting-title">This language</span><span id="language-toggle-description" class="setting-description"></span></span><span id="language-toggle-state" class="setting-state"></span></button>
            <button id="highlight-toggle" class="setting" type="button" data-command="bloom.toggle"><span class="setting-copy"><span class="setting-title">Highlighting</span><span class="setting-description">Turn Bloom on or off</span></span><span id="highlight-toggle-state" class="setting-state"></span></button>
            <button id="dimming-setting" class="setting" type="button" data-command="bloom.adjustDimming"><span class="setting-copy"><span class="setting-title">Dimming</span><span class="setting-description">Readability outside active highlights</span></span><span id="dimming-state" class="setting-state"></span></button>
            <button id="timing-setting" class="setting" type="button" data-command="bloom.toggleInstant"><span class="setting-copy"><span class="setting-title">Timing</span><span class="setting-description">Delay when switching views</span></span><span id="timing-state" class="setting-state"></span></button>
            <button id="framework-setting" class="setting" type="button" data-command="bloom.toggleFrameworks"><span class="setting-copy"><span class="setting-title">Framework cues</span><span class="setting-description">Recognize supported framework syntax</span></span><span id="framework-state" class="setting-state"></span></button>
            <button id="danger-setting" class="setting" type="button" data-command="bloom.toggleDangerFocus"><span class="setting-copy"><span class="setting-title">Strong danger focus</span><span class="setting-description">Emphasize risky-operation cues</span></span><span id="danger-state" class="setting-state"></span></button>
        </div>
        </div>
    </details>
    <hr class="code-panel">
    <section class="code-panel" aria-labelledby="categories-heading">
        <h2 id="categories-heading">Manual categories</h2>
        <p class="description">Change category switches and colors for this language.</p>
        <details id="category-details">
            <summary id="category-summary">Categories</summary>
            <div id="category-list" class="category-list"></div>
        </details>
    </section>
    <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        const byId = id => document.getElementById(id);
        const sendCommand = command => vscode.postMessage({ type: 'command', command });
        document.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button || button.disabled) return;
            if (button.dataset.recipe) {
                vscode.postMessage({ type: 'applyRecipe', id: button.dataset.recipe });
            } else if (button.dataset.applyProfile) {
                vscode.postMessage({ type: 'applyProfile', id: button.dataset.applyProfile });
            } else if (button.dataset.editProfile) {
                vscode.postMessage({ type: 'editProfile', id: button.dataset.editProfile });
            } else if (button.dataset.deleteProfile) {
                vscode.postMessage({ type: 'deleteProfile', id: button.dataset.deleteProfile });
            } else if (button.dataset.applyTheme) {
                vscode.postMessage({ type: 'applyColorTheme', id: button.dataset.applyTheme });
            } else if (button.dataset.deleteTheme) {
                vscode.postMessage({ type: 'deleteColorTheme', id: button.dataset.deleteTheme });
            } else if (button.dataset.category && button.dataset.language) {
                vscode.postMessage({ type: 'toggleCategory', language: button.dataset.language, key: button.dataset.category });
            } else if (button.dataset.color && button.dataset.language) {
                vscode.postMessage({ type: 'chooseColor', language: button.dataset.language, key: button.dataset.color });
            } else if (button.dataset.command) {
                sendCommand(button.dataset.command);
            }
        });
        const iconMarkup = {
            flow: ${JSON.stringify(svgIcon('flow'))}, types: ${JSON.stringify(svgIcon('types'))}, effects: ${JSON.stringify(svgIcon('effects'))},
            structure: ${JSON.stringify(svgIcon('structure'))}, profile: ${JSON.stringify(svgIcon('profile'))}, danger: ${JSON.stringify(svgIcon('danger'))},
            edit: ${JSON.stringify(svgIcon('edit'))}, delete: ${JSON.stringify(svgIcon('delete'))}, plus: ${JSON.stringify(svgIcon('plus'))},
            category: ${JSON.stringify(svgIcon('category'))}, alert: ${JSON.stringify(svgIcon('danger'))}, logic: ${JSON.stringify(svgIcon('flow'))},
            mutation: ${JSON.stringify(svgIcon('effects'))}, guards: ${JSON.stringify(svgIcon('flow'))}, interface: ${JSON.stringify(svgIcon('types'))},
            native: ${JSON.stringify(svgIcon('category'))}, prototype: ${JSON.stringify(svgIcon('types'))}, structural: ${JSON.stringify(svgIcon('structure'))},
            anchor: ${JSON.stringify(svgIcon('profile'))}, internal: ${JSON.stringify(svgIcon('profile'))}, functions: ${JSON.stringify(svgIcon('types'))}
        };
        const appendIcon = (parent, name) => {
            const icon = document.createElement('span');
            icon.className = 'study-icon';
            icon.innerHTML = iconMarkup[name] || iconMarkup.category;
            parent.append(icon);
        };
        function render(state) {
            document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.view === state.mode)));
            byId('language').textContent = state.language || 'Bloom';
            byId('language-description').textContent = state.languageDescription;
            const status = byId('highlight-status');
            status.textContent = !state.supported ? '' : state.paused ? 'Paused for large file' : state.enabled ? 'Highlighting on' : 'Highlighting off';
            status.className = state.paused ? 'description paused' : 'description';
            if (state.activeStudyName) {
                status.textContent += ' · Study: ' + state.activeStudyName;
            }

            byId('language-toggle-description').textContent = state.supported ? 'Enable or disable Bloom for this language' : 'Open a supported code file';
            byId('language-toggle-state').textContent = state.supported ? (state.languageEnabled ? 'On' : 'Off') : '';
            byId('highlight-toggle-state').textContent = state.supported ? (state.enabled ? 'On' : 'Off') : '';
            byId('dimming-state').textContent = Math.round(state.dimOpacity * 100) + '%';
            byId('timing-state').textContent = state.speed === 0 ? 'Instant' : state.speed + ' ms';
            byId('framework-state').textContent = state.frameworks ? 'On' : 'Off';
            byId('danger-state').textContent = state.dangerousEmphasis ? 'On' : 'Off';
            const modelFocus = byId('model-color-focus');
            modelFocus.disabled = !state.supported || !state.modelColorFocusAvailable;
            modelFocus.setAttribute('aria-pressed', String(state.modelColorFocusEnabled));
            modelFocus.title = !state.modelColorFocusAvailable ? 'No target-ranking model is loaded' :
                state.supported ? 'Toggle experimental focus after choosing a guided-reading code region' :
                    'Open a supported code file to use experimental color focus';
            const modelFocusState = byId('model-color-focus-state');
            modelFocusState.textContent = !state.modelColorFocusEnabled ? 'Off' :
                state.modelColorFocusActive ? 'On · applied' : 'On · next guide';
            modelFocus.querySelector('.setting-description').textContent = modelFocusState.textContent;
            byId('model-focus-description').textContent = state.modelColorFocusAvailable ?
                'Temporarily brightens category colors that contributed to a recommended code region. This is a heuristic reading aid, not syntax truth or validation.' :
                'Unavailable because no target-ranking model is loaded.';
            byId('active-color-theme').textContent = state.supported ? 'Current: ' + state.activeColorThemeName : 'Open a supported code file to choose a theme.';
            ['language-toggle', 'highlight-toggle', 'danger-setting'].forEach(id => { byId(id).disabled = !state.supported; });
            ['choose-color-theme', 'save-color-theme'].forEach(id => { byId(id).disabled = !state.supported; });
            byId('guide-this-file').disabled = !state.supported && !state.textGuidanceSupported;
            byId('guide-help').textContent = state.supported ?
                'Bloom\\'s built-in ranking engine surfaces specific code regions and explains the strongest syntax clues. Choose a reading goal to focus findings.' :
                state.textGuidanceSupported ? 'Choose a goal to find useful passages in this text.' :
                    'Open a supported code, Markdown, or plain-text file to get started.';
            byId('guide-this-file').querySelector('span').textContent = state.supported ? 'Find useful code' :
                state.textGuidanceSupported ? 'Find useful passages' : 'Find useful code';
            byId('create-profile').disabled = !state.supported;
            byId('create-profile').title = state.supported ? 'Create a reusable combination of highlight categories' :
                'Open a supported code file to create a study profile';
            byId('recipe-help').textContent = state.supported ?
                'Starting points using ' + state.language + ' rules. Save a recipe as a profile to customize its categories.' :
                'Open a supported code file to see its language recipes.';
            const recipeList = byId('recipe-list');
            recipeList.replaceChildren();
            if (!state.recipes.length) {
                const empty = document.createElement('span');
                empty.className = 'study-empty';
                empty.textContent = state.supported ? 'No recipes for this language.' :
                    state.textGuidanceSupported ? 'Recipes are available for code files.' :
                        'Open a supported code file to browse recipes.';
                recipeList.append(empty);
            }
            for (const recipe of state.recipes) {
                const button = document.createElement('button');
                button.className = 'recipe-card';
                button.type = 'button';
                button.dataset.recipe = recipe.id;
                button.disabled = !state.supported;
                button.title = recipe.description + ' · ' + recipe.categories.join(', ');
                button.setAttribute('aria-pressed', String(state.activeStudy?.kind === 'recipe' && state.activeStudy.id === recipe.id));
                appendIcon(button, recipe.icon);
                const copy = document.createElement('span');
                copy.className = 'study-copy';
                const title = document.createElement('span');
                title.className = 'study-title';
                title.textContent = recipe.name;
                const description = document.createElement('span');
                description.className = 'study-description';
                description.textContent = recipe.description;
                copy.append(title, description);
                button.append(copy);
                recipeList.append(button);
            }

            const profileList = byId('profile-list');
            profileList.replaceChildren();
            if (!state.profiles.length) {
                const empty = document.createElement('span');
                empty.className = 'study-empty';
                empty.textContent = 'Save a category combination to reuse it.';
                profileList.append(empty);
            }
            for (const profile of state.profiles) {
                const row = document.createElement('div');
                row.className = 'profile-row';
                const button = document.createElement('button');
                button.className = 'profile-card';
                button.type = 'button';
                button.dataset.applyProfile = profile.id;
                button.disabled = !state.supported;
                button.title = profile.categories;
                button.setAttribute('aria-pressed', String(state.activeStudy?.kind === 'profile' && state.activeStudy.id === profile.id));
                appendIcon(button, 'profile');
                const copy = document.createElement('span');
                copy.className = 'study-copy';
                const title = document.createElement('span');
                title.className = 'study-title';
                title.textContent = profile.name;
                const description = document.createElement('span');
                description.className = 'study-description';
                description.textContent = profile.categories;
                copy.append(title, description);
                button.append(copy);
                const actions = document.createElement('span');
                actions.className = 'profile-actions';
                for (const [action, iconName, label] of [
                    ['editProfile', 'edit', 'Edit profile'], ['deleteProfile', 'delete', 'Delete profile']
                ]) {
                    const actionButton = document.createElement('button');
                    actionButton.className = 'icon-button';
                    actionButton.type = 'button';
                    actionButton.dataset[action] = profile.id;
                    actionButton.title = label;
                    actionButton.setAttribute('aria-label', label + ' ' + profile.name);
                    actionButton.innerHTML = iconMarkup[iconName];
                    actions.append(actionButton);
                }
                row.append(button, actions);
                profileList.append(row);
            }

            const themeList = byId('color-theme-list');
            themeList.replaceChildren();
            if (!state.colorThemes.length) {
                const empty = document.createElement('span');
                empty.className = 'study-empty';
                empty.textContent = 'No saved color themes yet.';
                themeList.append(empty);
            }
            for (const theme of state.colorThemes) {
                const row = document.createElement('div');
                row.className = 'theme-row';
                const button = document.createElement('button');
                button.className = 'theme-card';
                button.type = 'button';
                button.dataset.applyTheme = theme.id;
                button.disabled = !state.supported;
                button.title = 'Apply this complete palette to ' + state.language;
                const name = document.createElement('span');
                name.className = 'theme-card-name';
                name.textContent = theme.name;
                const swatches = document.createElement('span');
                swatches.className = 'theme-swatches';
                for (const color of Object.values(theme.colors)) {
                    const swatch = document.createElement('span');
                    swatch.className = 'theme-swatch';
                    swatch.style.backgroundColor = color;
                    swatches.append(swatch);
                }
                button.append(name, swatches);
                const remove = document.createElement('button');
                remove.className = 'icon-button';
                remove.type = 'button';
                remove.dataset.deleteTheme = theme.id;
                remove.title = 'Delete saved theme';
                remove.setAttribute('aria-label', 'Delete color theme ' + theme.name);
                remove.innerHTML = iconMarkup.delete;
                row.append(button, remove);
                themeList.append(row);
            }

            const summary = byId('category-summary');
            summary.textContent = state.supported ? 'Categories and colors' : 'Categories unavailable';
            const list = byId('category-list');
            list.replaceChildren();
            if (!state.supported || !state.categories.length) {
                const empty = document.createElement('p');
                empty.className = 'empty';
                empty.textContent = 'Open a supported code file to adjust categories.';
                list.append(empty);
                return;
            }
            for (const category of state.categories) {
                const row = document.createElement('div');
                row.className = 'category' + (category.active ? ' category-active' : '');
                const toggle = document.createElement('button');
                toggle.className = 'category-toggle';
                toggle.type = 'button';
                toggle.dataset.category = category.key;
                toggle.dataset.language = state.language;
                toggle.title = category.examples;
                toggle.setAttribute('aria-pressed', String(category.enabled));
                const label = document.createElement('span');
                label.className = 'category-name';
                label.textContent = category.label;
                const icon = document.createElement('span');
                icon.className = 'category-icon';
                icon.innerHTML = iconMarkup[category.key] || iconMarkup.category;
                const copy = document.createElement('span');
                copy.className = 'category-copy';
                copy.append(icon, label);
                const value = document.createElement('span');
                value.className = 'category-state';
                value.textContent = category.enabled ? (category.active ? 'Active' : 'On') : 'Off';
                toggle.append(copy, value);
                const color = document.createElement('button');
                color.className = 'color-button';
                color.type = 'button';
                color.dataset.color = category.key;
                color.dataset.language = state.language;
                color.title = 'Choose color for ' + category.label;
                const swatch = document.createElement('span');
                swatch.className = 'swatch';
                if (/^#[0-9a-f]{3,8}$/i.test(category.color)) swatch.style.backgroundColor = category.color;
                color.append(swatch, document.createTextNode('Color'));
                row.append(toggle, color);
                list.append(row);
            }
        }
        window.addEventListener('message', event => {
            if (event.data?.type === 'state') render(event.data.state);
        });
        vscode.postMessage({ type: 'ready' });
    </script>
</body>
</html>`;
    };

    const registerPanel = (viewId: string, panel: 'code' | 'study') =>
        vscode.window.registerWebviewViewProvider(viewId, {
        resolveWebviewView(view) {
            currentViews.set(panel, view);
            view.webview.options = { enableScripts: true };
            view.webview.html = html(view.webview, panel);
            const listener = view.webview.onDidReceiveMessage(async (message: {
                type?: string; command?: string; language?: string; key?: OperationalKey; id?: string
            }) => {
                if (message.type === 'ready') { refresh(); return; }
                if (message.type === 'command' && message.command && sidebarCommands.has(message.command)) {
                    await vscode.commands.executeCommand(message.command);
                } else if (message.type === 'applyRecipe' && message.id) {
                    await vscode.commands.executeCommand('bloom.applyStudyRecipe', message.id);
                } else if (message.type === 'applyProfile' && message.id) {
                    await vscode.commands.executeCommand('bloom.applyStudyProfile', message.id);
                } else if (message.type === 'editProfile' && message.id) {
                    await vscode.commands.executeCommand('bloom.editStudyProfile', message.id);
                } else if (message.type === 'deleteProfile' && message.id) {
                    await vscode.commands.executeCommand('bloom.deleteStudyProfile', message.id);
                } else if (message.type === 'applyColorTheme' && message.id) {
                    await vscode.commands.executeCommand('bloom.applyColorTheme', message.id);
                } else if (message.type === 'deleteColorTheme' && message.id) {
                    await vscode.commands.executeCommand('bloom.deleteColorTheme', message.id);
                } else if ((message.type === 'toggleCategory' || message.type === 'chooseColor') &&
                    message.language === vscode.window.activeTextEditor?.document.languageId && message.key) {
                    const command = message.type === 'toggleCategory' ? 'bloom.toggleCategory' : 'bloom.chooseColor';
                    await vscode.commands.executeCommand(command, message.language, message.key);
                }
            });
            const disposeListener = view.onDidDispose(() => {
                listener.dispose();
                disposeListener.dispose();
                if (currentViews.get(panel) === view) currentViews.delete(panel);
            });
            disposables.push(listener, disposeListener);
            refresh();
        }
    }, { webviewOptions: { retainContextWhenHidden: true } });
    const registrations = [
        registerPanel('bloom.controls', 'code'),
        registerPanel('bloom.study', 'study')
    ];

    return {
        refresh,
        dispose: () => {
            currentViews.clear();
            for (const registration of registrations) registration.dispose();
            treeRegistration.dispose();
            treeChanged.dispose();
            for (const disposable of disposables.splice(0)) disposable.dispose();
        }
    };
}
