import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { BloomPainter, ViewMode } from './painter/styler';
import { UniversalLoader } from './core/loader';
import { AnalysisService } from './core/analysisService';
import { registerSidebar } from './sidebar';
import { categories, OperationalKey } from './core/schemaParser';
import { highlightingEnabled, categoryEnabled, categoryColor, categoryLightColor, updateLanguagePreferences } from './preferences';
import { builtInColorThemes, ColorPalette, COLOR_THEME_STATE_KEY, createColorThemeId,
    defaultCategoryColor, defaultColorTheme, SavedColorTheme, validateSavedColorThemes } from './colorThemes';
import { ActiveStudy, categoryLabels, createStudyProfileId, recipeById, recipesForLanguage, StudyProfile,
    validateStudyProfiles } from './studyProfiles';
import { ReadingCase, findTargets, readingCasesForSchema, targetConstructLabels } from './ai/targetEngine';
import { loadTargetRankerModel, rerankTargets, targetCategoryContributions, targetFeatures } from './ai/targetRanker';
import type { TargetRankerModel } from './ai/targetRanker';
import { createGuideFeedback, feedbackTrainingCorpus, parseGuideFeedbackLog } from './ai/guideFeedback';
import { findTextTargets, supportsTextGuidance, textReadingCases } from './ai/textGuide';

export function activate(context: vscode.ExtensionContext): void {
    const output = vscode.window.createOutputChannel('Bloom');
    let studyProfiles: StudyProfile[] = [];
    let savedColorThemes: SavedColorTheme[] = [];
    try {
        studyProfiles = validateStudyProfiles(context.globalState.get<unknown>('bloom.studyProfiles', []));
    } catch (error) {
        output.appendLine(String(error));
        void vscode.window.showErrorMessage('Bloom could not load saved study profiles. See the Bloom output channel.');
    }
    try {
        savedColorThemes = validateSavedColorThemes(context.globalState.get<unknown>(COLOR_THEME_STATE_KEY, []));
    } catch (error) {
        output.appendLine(String(error));
        void vscode.window.showErrorMessage('Bloom could not load saved color themes. See the Bloom output channel.');
    }
    const definitions = path.join(context.extensionPath, 'out', 'core', 'definitions.json');
    const sourceDefinitions = path.join(context.extensionPath, 'src', 'core', 'definitions');
    let targetRanker: TargetRankerModel | undefined;
    try {
        targetRanker = loadTargetRankerModel(path.join(context.extensionPath, 'out', 'ai', 'models', 'target-ranker.json'));
    } catch (error) {
        output.appendLine(String(error));
        void vscode.window.showErrorMessage('Bloom could not load its optional local target-ranking model. See the Bloom output channel.');
    }
    const painter = new BloomPainter();
    let modelColorFocusEnabled = false;
    // Register the view before loading definitions so the sidebar remains available
    // even if a packaged language rule is malformed or missing.
    const sidebar = registerSidebar(() => {
        const document = vscode.window.activeTextEditor?.document;
        const schema = document && UniversalLoader.getSchema(document.languageId);
        return {
            mode: painter.mode,
            categories: painter.categories,
            textGuidanceSupported: !!document && supportsTextGuidance(document.languageId),
            activeStudyName: painter.activeStudyName,
            activeStudy: context.workspaceState.get<ActiveStudy | undefined>('bloom.activeStudy'),
            profiles: studyProfiles,
            recipes: schema ? recipesForLanguage(Object.keys(schema.mapping) as OperationalKey[]) : [],
            colorThemes: savedColorThemes,
            modelColorFocusEnabled,
            modelColorFocusAvailable: !!targetRanker,
            modelColorFocusTrainingMode: targetRanker?.trainingMode,
            modelColorFocusActive: !!document && painter.hasModelFocus(document)
        };
    });
    try {
        UniversalLoader.loadStatic(JSON.parse(fs.readFileSync(definitions, 'utf8')));
        if (context.extensionMode === vscode.ExtensionMode.Development && fs.existsSync(sourceDefinitions)) {
            UniversalLoader.loadFromDirectory(sourceDefinitions);
        }
    } catch (error) {
        output.appendLine(String(error));
        void vscode.window.showErrorMessage('Bloom could not load its language definitions. See the Bloom output channel.');
    }
    const analyzer = new AnalysisService();
    const generations = new WeakMap<vscode.TextEditor, number>();
    const pending = new Map<vscode.TextEditor, ReturnType<typeof setTimeout>>();
    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    status.command = 'bloom.selectView';
    status.tooltip = 'Choose a Bloom view or turn highlighting on/off';
    let disposed = false;
    let sidebarSignature = '';
    let sidebarEditor: vscode.TextEditor | undefined;
    let sidebarSchema: ReturnType<typeof UniversalLoader.getSchema> | undefined;
    const refreshStatus = () => {
        const editor = vscode.window.activeTextEditor;
        const label = painter.status(editor);
        const config = vscode.workspace.getConfiguration('bloom', editor?.document.uri);
        const schema = editor && UniversalLoader.getSchema(editor.document.languageId);
        const signature = JSON.stringify([label, editor?.document.languageId, painter.mode, painter.categories,
            config.get('speed', 0), config.get('dimOpacity', 0.65), config.get('languageSettings', {})]);
        if (signature !== sidebarSignature || editor !== sidebarEditor || schema !== sidebarSchema) {
            sidebarSignature = signature;
            sidebarEditor = editor;
            sidebarSchema = schema;
            sidebar.refresh();
        }
        const enabled = !!editor && !!UniversalLoader.getSchema(editor.document.languageId) &&
            highlightingEnabled(editor.document);
        void vscode.commands.executeCommand('setContext', 'bloom.supported', enabled);
        if (label) { status.text = label; status.show(); }
        else status.hide();
    };
    const update = async (editor: vscode.TextEditor, animate = false) => {
        if (disposed) return;
        const generation = (generations.get(editor) ?? 0) + 1;
        generations.set(editor, generation);
        const document = editor.document;
        const version = document.version;
        const config = vscode.workspace.getConfiguration('bloom', document.uri);
        try {
            if (!UniversalLoader.getSchema(document.languageId) || !highlightingEnabled(document) ||
                document.getText().length > config.get('maxFileSize', 500000)) {
                analyzer.cancel(document);
                painter.update(editor);
            } else {
                const analysis = await analyzer.analyze(document, config.get('frameworks', true));
                if (disposed || generations.get(editor) !== generation || document.version !== version ||
                    document !== editor.document || !vscode.window.visibleTextEditors.includes(editor)) return;
                if (analysis) painter.update(editor, animate, analysis);
                else painter.clear(editor);
            }
        } catch (error) {
            if (!disposed && generations.get(editor) === generation) {
                painter.clear(editor);
                output.appendLine(String(error));
            }
        }
        if (editor === vscode.window.activeTextEditor) refreshStatus();
    };
    const cancel = (editor: vscode.TextEditor) => {
        generations.set(editor, (generations.get(editor) ?? 0) + 1);
        const timer = pending.get(editor);
        if (timer !== undefined) clearTimeout(timer);
        pending.delete(editor);
        painter.cancel(editor);
    };
    const refresh = () => {
        for (const editor of vscode.window.visibleTextEditors) { cancel(editor); update(editor); }
        refreshStatus();
    };
    const setMode = (mode: ViewMode) => {
        for (const editor of vscode.window.visibleTextEditors) cancel(editor);
        painter.setMode(mode, false);
        for (const editor of vscode.window.visibleTextEditors) void update(editor, true);
        void context.workspaceState.update('bloom.activeStudy', undefined);
        void context.workspaceState.update('bloom.view', mode);
        refreshStatus();
    };
    const applyStudy = async (name: string, keys: readonly OperationalKey[], active: ActiveStudy) => {
        await context.workspaceState.update('bloom.activeStudy', active);
        for (const editor of vscode.window.visibleTextEditors) cancel(editor);
        painter.setStudyProfile(name, keys, false);
        for (const editor of vscode.window.visibleTextEditors) void update(editor, true);
        refreshStatus();
    };
    const saveProfiles = async (profiles: StudyProfile[]) => {
        const valid = validateStudyProfiles(profiles);
        await context.globalState.update('bloom.studyProfiles', valid);
        studyProfiles = valid;
        sidebar.refresh();
    };
    const saveColorThemes = async (themes: SavedColorTheme[]) => {
        const valid = validateSavedColorThemes(themes);
        await context.globalState.update(COLOR_THEME_STATE_KEY, valid);
        savedColorThemes = valid;
        sidebar.refresh();
    };
    const activeLanguageSchema = () => {
        const document = vscode.window.activeTextEditor?.document;
        const schema = document && UniversalLoader.getSchema(document.languageId);
        if (!document || !schema) {
            void vscode.window.showErrorMessage('Open a supported code file to manage its color theme.');
            return undefined;
        }
        return { document, schema };
    };
    const applyColorTheme = async (id: string, targetDocument?: vscode.TextDocument) => {
        const document = targetDocument ?? activeLanguageSchema()?.document;
        if (!document || !UniversalLoader.getSchema(document.languageId)) {
            void vscode.window.showErrorMessage('Open a supported code file to apply its color theme.');
            return;
        }
        if (id === 'language-defaults') {
            await updateLanguagePreferences(document, current => {
                const next = { ...current };
                delete next.colors;
                delete next.lightColors;
                return next;
            });
            return;
        }
        const theme = [...builtInColorThemes, ...savedColorThemes].find(candidate => candidate.id === id);
        if (!theme) {
            void vscode.window.showErrorMessage(`The ${id} color theme is not available.`);
            return;
        }
        await updateLanguagePreferences(document, current => ({
            ...current,
            colors: { ...theme.colors },
            lightColors: { ...theme.lightColors }
        }));
    };
    const chooseColorTheme = async () => {
        const active = activeLanguageSchema();
        if (!active) return;
        const choices = [
            ...builtInColorThemes.map(theme => ({ label: theme.name, description: theme.description, id: theme.id })),
            { label: 'Bloom palette defaults', description: 'Restore the refined built-in palette for this language.', id: 'language-defaults' },
            ...savedColorThemes.map(theme => ({
                label: theme.name,
                description: 'Saved color theme',
                id: theme.id
            }))
        ];
        const picked = await vscode.window.showQuickPick(choices, { placeHolder: 'Choose a color theme for this language' });
        if (picked) await applyColorTheme(picked.id, active.document);
    };
    const saveColorTheme = async () => {
        const active = activeLanguageSchema();
        if (!active) return;
        const name = await vscode.window.showInputBox({
            prompt: 'Name this color theme',
            placeHolder: 'e.g. Warm focus',
            validateInput: value => {
                const normalized = value.trim().toLocaleLowerCase();
                if (!normalized) return 'Enter a theme name.';
                if ([...builtInColorThemes, ...savedColorThemes].some(theme => theme.name.toLocaleLowerCase() === normalized)) {
                    return 'A color theme with this name already exists.';
                }
                return undefined;
            }
        });
        if (name === undefined) return;
        const trimmedName = name.trim();
        if (!trimmedName) {
            void vscode.window.showErrorMessage('Enter a name for the color theme.');
            return;
        }
        if ([...builtInColorThemes, ...savedColorThemes].some(theme =>
            theme.name.toLocaleLowerCase() === trimmedName.toLocaleLowerCase())) {
            void vscode.window.showErrorMessage('A color theme with this name already exists.');
            return;
        }
        const colors = {} as ColorPalette;
        const lightColors = {} as ColorPalette;
        for (const key of categories) {
            colors[key] = categoryColor(active.document, key) ??
                defaultCategoryColor(key, active.schema.mapping[key]?.style.color);
            lightColors[key] = categoryLightColor(active.document, key) ?? defaultColorTheme.lightColors[key];
        }
        const theme: SavedColorTheme = {
            id: createColorThemeId(trimmedName, savedColorThemes),
            name: trimmedName,
            colors,
            lightColors
        };
        await saveColorThemes([...savedColorThemes, theme]);
    };
    const deleteColorTheme = async (id: string) => {
        const theme = savedColorThemes.find(candidate => candidate.id === id);
        if (!theme) return;
        const confirmation = await vscode.window.showWarningMessage(
            `Delete the saved color theme "${theme.name}"?`, { modal: true }, 'Delete');
        if (confirmation === 'Delete') await saveColorThemes(savedColorThemes.filter(candidate => candidate.id !== id));
    };
    const guideTextDocument = async (editor: vscode.TextEditor, document: vscode.TextDocument) => {
        const text = document.getText();
        const config = vscode.workspace.getConfiguration('bloom', document.uri);
        if (text.length > config.get('maxFileSize', 500000)) {
            void vscode.window.showWarningMessage('Bloom skipped text guidance because this file exceeds the configured size limit.');
            return;
        }
        const version = document.version;
        const selectedCase = await vscode.window.showQuickPick(textReadingCases.map(readingCase => ({
            label: readingCase.name, description: readingCase.description, id: readingCase.id
        })), { placeHolder: 'Choose a text-reading goal; suggestions use headings, lists, and matching terms.' });
        if (!selectedCase) return;
        const readingCase = textReadingCases.find(candidate => candidate.id === selectedCase.id);
        if (!readingCase) {
            void vscode.window.showErrorMessage('Bloom could not load that text-reading goal.');
            return;
        }
        const targets = findTextTargets(text, readingCase);
        if (document.version !== version || editor.document !== document || vscode.window.activeTextEditor !== editor) {
            void vscode.window.showWarningMessage('The text changed while Bloom prepared the guide. Run text guidance again.');
            return;
        }
        if (!targets.length) {
            void vscode.window.showWarningMessage(
                'Bloom found no matching headings, lists, or text cues. It cannot infer meaning from unstructured filler text.');
            return;
        }
        const choices = targets.map((target, index) => ({
            label: `${index === 0 ? 'Best match' : 'Related area'} · Lines ${target.firstLine + 1}-${target.lastLine + 1}`,
            description: target.evidence.join(' · '),
            detail: target.excerpt,
            target
        }));
        const selectedRegion = await vscode.window.showQuickPick(choices, {
            placeHolder: `Text suggestions for ${readingCase.name.toLocaleLowerCase()}`
        });
        if (!selectedRegion || vscode.window.activeTextEditor !== editor || editor.document !== document) return;
        if (document.version !== version) {
            void vscode.window.showWarningMessage('The text changed while Bloom prepared the guide. Run text guidance again.');
            return;
        }
        const range = new vscode.Range(document.positionAt(selectedRegion.target.start),
            document.positionAt(selectedRegion.target.end));
        editor.selection = new vscode.Selection(range.start, range.end);
        editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
    };
    const guideForCase = async () => {
        const editor = vscode.window.activeTextEditor;
        const document = editor?.document;
        if (!editor || !document) {
            void vscode.window.showErrorMessage('Open a code or prose document to use guided reading.');
            return;
        }
        if (supportsTextGuidance(document.languageId)) {
            await guideTextDocument(editor, document);
            return;
        }
        const schema = document && UniversalLoader.getSchema(document.languageId);
        if (!schema) {
            void vscode.window.showErrorMessage('Open a supported code file to use guided reading.');
            return;
        }
        const config = vscode.workspace.getConfiguration('bloom', document.uri);
        const text = document.getText();
        if (text.length > config.get('maxFileSize', 500000)) {
            void vscode.window.showWarningMessage('Bloom skipped guided reading because this file exceeds the configured size limit.');
            return;
        }
        const version = document.version;
        const cases = readingCasesForSchema(schema);
        const selectedCase = await vscode.window.showQuickPick(cases.map(readingCase => ({
            label: readingCase.name, description: readingCase.description, id: readingCase.id
        })), { placeHolder: 'What are you trying to understand in this file?' });
        if (!selectedCase) return;
        const readingCase: ReadingCase | undefined = cases.find(candidate => candidate.id === selectedCase.id);
        if (!readingCase) {
            void vscode.window.showErrorMessage('Bloom could not load that reading case.');
            return;
        }
        const analysis = await analyzer.analyze(document, config.get('frameworks', true));
        if (document.version !== version || editor.document !== document || vscode.window.activeTextEditor !== editor) {
            void vscode.window.showWarningMessage('The file changed while Bloom prepared the guide. Run guided reading again.');
            return;
        }
        if (!analysis) {
            void vscode.window.showErrorMessage('Bloom could not analyze this file for guided reading.');
            return;
        }
        const candidates = findTargets(text, analysis, schema, readingCase);
        if (!candidates.length) {
            void vscode.window.showWarningMessage('Bloom found no matching code targets for this case in the current file.');
            return;
        }
        const targets = targetRanker ?
            rerankTargets(candidates, readingCase.id, document.languageId, targetRanker) : candidates;
        const choices = targets.map((target, index) => {
            const evidence = target.evidence.map(signal => {
                const label = signal.source === 'construct' ?
                    targetConstructLabels[signal.key] ?? signal.key : categoryLabels[signal.key];
                return `${label} (${signal.count})`;
            });
            return {
                label: `${index === 0 ? 'Best match' : 'Related area'} · Lines ${target.firstLine + 1}-${target.lastLine + 1}`,
                description: `Strongest clues: ${evidence.join(' · ')}`,
                detail: target.excerpt,
                target
            };
        });
        const selectedRegion = await vscode.window.showQuickPick(choices, {
            placeHolder: `Recommended portions for ${readingCase.name.toLocaleLowerCase()}`
        });
        if (!selectedRegion || vscode.window.activeTextEditor !== editor || editor.document !== document) return;
        if (document.version !== version) {
            void vscode.window.showWarningMessage('The file changed while Bloom prepared the guide. Run guided reading again.');
            return;
        }
        const range = new vscode.Range(document.positionAt(selectedRegion.target.start),
            document.positionAt(selectedRegion.target.end));
        editor.selection = new vscode.Selection(range.start, range.end);
        editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
        if (modelColorFocusEnabled && targetRanker) {
            const contributions = targetCategoryContributions(selectedRegion.target, readingCase.id,
                document.languageId, targetRanker);
            const maximum = Math.max(0, ...Object.values(contributions));
            const scores = {} as Partial<Record<OperationalKey, number>>;
            if (maximum > 0) {
                for (const key of categories) {
                    const contribution = contributions[key] ?? 0;
                    if (contribution > 0) scores[key] = contribution / maximum;
                }
                painter.setModelFocus(document, selectedRegion.target.start, selectedRegion.target.end, scores);
            } else {
                painter.clearModelFocus();
            }
            sidebar.refresh();
        }
        const rating = await vscode.window.showInformationMessage(
            'Was this recommendation useful? A rating saves only language, case, derived features and a one-way file hash locally—not source text or file paths.',
            'Helpful', 'Not helpful', 'Skip');
        if (rating === 'Helpful' || rating === 'Not helpful') {
            try {
                const feedback = createGuideFeedback(readingCase.id, document.languageId,
                    rating === 'Helpful' ? 'helpful' : 'not-helpful', document.uri.toString(),
                    targetFeatures(selectedRegion.target, readingCase.id, document.languageId));
                const feedbackPath = path.join(context.globalStorageUri.fsPath, 'guided-reading-feedback.ndjson');
                await fs.promises.mkdir(path.dirname(feedbackPath), { recursive: true });
                await fs.promises.appendFile(feedbackPath, `${JSON.stringify(feedback)}\n`, 'utf8');
                void vscode.window.showInformationMessage(
                    'Feedback saved locally. Export it from the Guided reading section when you want to train.');
            } catch (error) {
                output.appendLine(String(error));
                void vscode.window.showErrorMessage('Bloom could not save guided-reading feedback. See the Bloom output channel.');
            }
        }
    };
    const exportGuideFeedback = async () => {
        try {
            const feedbackPath = path.join(context.globalStorageUri.fsPath, 'guided-reading-feedback.ndjson');
            if (!fs.existsSync(feedbackPath)) {
                void vscode.window.showInformationMessage('Bloom has no saved guided-reading feedback to export.');
                return;
            }
            const feedback = parseGuideFeedbackLog(fs.readFileSync(feedbackPath, 'utf8'));
            if (!feedback.length) {
                void vscode.window.showInformationMessage('Bloom has no saved guided-reading feedback to export.');
                return;
            }
            const destination = await vscode.window.showSaveDialog({
                defaultUri: vscode.Uri.file(path.join(context.globalStorageUri.fsPath, 'guided-reading-training.json')),
                filters: { JSON: ['json'] },
                saveLabel: 'Export feedback'
            });
            if (!destination) return;
            await fs.promises.writeFile(destination.fsPath,
                `${JSON.stringify(feedbackTrainingCorpus(feedback), null, 2)}\n`, 'utf8');
            void vscode.window.showInformationMessage(`Exported ${feedback.length} guided-reading ratings.`);
        } catch (error) {
            output.appendLine(String(error));
            void vscode.window.showErrorMessage('Bloom could not export guided-reading feedback. See the Bloom output channel.');
        }
    };
    const categoryChoices = (selected: readonly OperationalKey[], language: string) => categories.map(key => {
        const schema = UniversalLoader.getSchema(language);
        const examples = schema?.mapping[key]?.examples?.slice(0, 3).join(', ');
        return {
            label: categoryLabels[key],
            description: examples || (schema?.mapping[key] ? 'Language category' : 'Not defined for this language'),
            picked: selected.includes(key),
            key
        };
    });
    const selectCategories = async (selected: readonly OperationalKey[], language: string): Promise<OperationalKey[] | undefined> => {
        const picked = await vscode.window.showQuickPick(categoryChoices(selected, language), {
            canPickMany: true,
            placeHolder: 'Choose the categories to combine in this study profile'
        });
        return picked?.map(item => item.key);
    };
    const createStudyProfile = async () => {
        const document = vscode.window.activeTextEditor?.document;
        if (!document || !UniversalLoader.getSchema(document.languageId)) {
            void vscode.window.showErrorMessage('Open a supported code file before creating a study profile.');
            return;
        }
        const name = await vscode.window.showInputBox({
            prompt: 'Name this study profile',
            placeHolder: 'e.g. Async control flow',
            validateInput: value => {
                const normalized = value.trim().toLocaleLowerCase();
                if (!normalized) return 'Enter a profile name.';
                if (studyProfiles.some(profile => profile.name.toLocaleLowerCase() === normalized)) {
                    return 'A profile with this name already exists.';
                }
                return undefined;
            }
        });
        if (name === undefined) return;
        const selected = await selectCategories(painter.categories, document.languageId);
        if (!selected) return;
        if (!selected.length) {
            void vscode.window.showErrorMessage('Choose at least one category for the profile.');
            return;
        }
        const profile: StudyProfile = {
            id: createStudyProfileId(name, studyProfiles),
            name: name.trim(),
            categories: selected
        };
        await saveProfiles([...studyProfiles, profile]);
        await applyStudy(profile.name, profile.categories, { kind: 'profile', id: profile.id });
    };
    const editStudyProfile = async (id: string) => {
        const profile = studyProfiles.find(candidate => candidate.id === id);
        if (!profile) return;
        const language = vscode.window.activeTextEditor?.document.languageId ?? '';
        const selected = await selectCategories(profile.categories, language);
        if (!selected) return;
        if (!selected.length) {
            void vscode.window.showErrorMessage('Choose at least one category for the profile.');
            return;
        }
        const updated = { ...profile, categories: selected };
        await saveProfiles(studyProfiles.map(candidate => candidate.id === id ? updated : candidate));
        const active = context.workspaceState.get<ActiveStudy | undefined>('bloom.activeStudy');
        if (active?.kind === 'profile' && active.id === id) {
            await applyStudy(updated.name, updated.categories, active);
        }
    };
    const deleteStudyProfile = async (id: string) => {
        const profile = studyProfiles.find(candidate => candidate.id === id);
        if (!profile) return;
        const confirmed = await vscode.window.showWarningMessage(`Delete study profile "${profile.name}"?`,
            { modal: true }, 'Delete');
        if (confirmed !== 'Delete') return;
        await saveProfiles(studyProfiles.filter(candidate => candidate.id !== id));
        const active = context.workspaceState.get<ActiveStudy | undefined>('bloom.activeStudy');
        if (active?.kind === 'profile' && active.id === id) setMode(ViewMode.Operational);
    };
    const applyStudyProfile = async (id: string) => {
        const profile = studyProfiles.find(candidate => candidate.id === id);
        if (profile) await applyStudy(profile.name, profile.categories, { kind: 'profile', id });
    };
    const applyStudyRecipe = async (id: string) => {
        const document = vscode.window.activeTextEditor?.document;
        const schema = document && UniversalLoader.getSchema(document.languageId);
        if (!schema) {
            void vscode.window.showErrorMessage('Open a supported code file to use its language recipes.');
            return;
        }
        const recipe = recipesForLanguage(Object.keys(schema.mapping) as OperationalKey[]).find(candidate => candidate.id === id);
        if (!recipe) {
            void vscode.window.showErrorMessage(`The ${id} recipe is not available for ${schema.id}.`);
            return;
        }
        await applyStudy(recipe.name, recipe.categories, { kind: 'recipe', id });
    };
    const toggle = async () => {
        const editor = vscode.window.activeTextEditor;
        const config = vscode.workspace.getConfiguration('bloom', editor?.document.uri);
        const target = config.inspect('enabled')?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.WorkspaceFolder :
            vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await config.update('enabled', !config.get('enabled', true), target);
    };
    const updateSetting = async (name: string, value: number | boolean) => {
        const resource = vscode.window.activeTextEditor?.document.uri;
        const config = vscode.workspace.getConfiguration('bloom', resource);
        const folderOverride = config.inspect(name)?.workspaceFolderValue !== undefined;
        const target = folderOverride ? vscode.ConfigurationTarget.WorkspaceFolder :
            vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        try {
            await config.update(name, value, target);
        } catch (error) {
            output.appendLine(String(error));
            const choice = await vscode.window.showErrorMessage(
                'Bloom could not save this setting. Reload this window to register the installed Bloom settings, then try again.', 'Reload Window');
            if (choice === 'Reload Window') await vscode.commands.executeCommand('workbench.action.reloadWindow');
        }
    };
    const toggleModelColorFocus = () => {
        if (!targetRanker) {
            void vscode.window.showErrorMessage(
                'Bloom has no target-ranking model loaded. Build or select a model before enabling model color focus.');
            return;
        }
        modelColorFocusEnabled = !modelColorFocusEnabled;
        if (!modelColorFocusEnabled) {
            painter.clearModelFocus();
        }
        sidebar.refresh();
        refreshStatus();
        if (modelColorFocusEnabled) {
            void vscode.window.showInformationMessage(
                `Experimental model color focus is on (${targetRanker.trainingMode}). Run guided reading and select a code region to apply it there.`);
        } else {
            void vscode.window.showInformationMessage('Experimental model color focus is off.');
        }
    };
    context.subscriptions.push(output, status, sidebar,
        vscode.commands.registerCommand('bloom.createStudyProfile', createStudyProfile),
        vscode.commands.registerCommand('bloom.applyStudyProfile', applyStudyProfile),
        vscode.commands.registerCommand('bloom.editStudyProfile', editStudyProfile),
        vscode.commands.registerCommand('bloom.deleteStudyProfile', deleteStudyProfile),
        vscode.commands.registerCommand('bloom.applyStudyRecipe', applyStudyRecipe),
        vscode.commands.registerCommand('bloom.applyColorTheme', applyColorTheme),
        vscode.commands.registerCommand('bloom.chooseColorTheme', chooseColorTheme),
        vscode.commands.registerCommand('bloom.saveColorTheme', saveColorTheme),
        vscode.commands.registerCommand('bloom.deleteColorTheme', deleteColorTheme),
        vscode.commands.registerCommand('bloom.guideForCase', guideForCase),
        vscode.commands.registerCommand('bloom.guideText', guideForCase),
        vscode.commands.registerCommand('bloom.toggleModelColorFocus', toggleModelColorFocus),
        vscode.commands.registerCommand('bloom.exportGuideFeedback', exportGuideFeedback),
        vscode.commands.registerCommand('bloom.toggleDangerous', () => setMode(painter.mode === ViewMode.Dangerous ? ViewMode.Operational : ViewMode.Dangerous)),
        vscode.commands.registerCommand('bloom.toggleDangerFocus', async () => {
            const document = vscode.window.activeTextEditor?.document;
            if (!document || !UniversalLoader.getSchema(document.languageId)) return;
            await updateLanguagePreferences(document, current => ({ ...current, dangerousEmphasis: current.dangerousEmphasis !== true }));
        }),
        vscode.commands.registerCommand('bloom.toggleCategory', async (language: string, key: OperationalKey) => {
            const document = vscode.window.activeTextEditor?.document;
            if (!document || document.languageId !== language || !categories.includes(key)) return;
            await updateLanguagePreferences(document, current => ({ ...current,
                categories: { ...current.categories, [key]: !categoryEnabled(document, key) } }));
        }),
        vscode.commands.registerCommand('bloom.toggleLanguage', async () => {
            const document = vscode.window.activeTextEditor?.document;
            if (!document || !UniversalLoader.getSchema(document.languageId)) return;
            await updateLanguagePreferences(document, current => ({ ...current, enabled: current.enabled === false }));
        }),
        vscode.commands.registerCommand('bloom.chooseColor', async (language: string, key: OperationalKey) => {
            const document = vscode.window.activeTextEditor?.document;
            if (!document || document.languageId !== language || !categories.includes(key)) return;
            const picked = await vscode.window.showQuickPick([
                { label: 'Theme default', value: undefined },
                { label: 'Custom hex color', value: 'custom' }
            ], { placeHolder: `Color for ${key} in all ${language} files` });
            if (!picked) return;
            let color = picked.value;
            if (color === 'custom') {
                color = await vscode.window.showInputBox({ prompt: 'Hex color (#RGB, #RRGGBB or #RRGGBBAA)',
                    validateInput: value => /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(value) ? undefined : 'Enter a valid hex color.' });
                if (!color) return;
            }
            await updateLanguagePreferences(document, current => {
                const colors = { ...current.colors };
                const lightColors = { ...current.lightColors };
                if (color) {
                    colors[key] = color;
                    lightColors[key] = color;
                } else {
                    delete colors[key];
                    delete lightColors[key];
                }
                return { ...current, colors, lightColors };
            });
        }),
        vscode.commands.registerCommand('bloom.showSidebar', async () => {
            await vscode.commands.executeCommand('workbench.view.extension.bloom');
            await vscode.commands.executeCommand('bloom.controls.focus');
        }),
        vscode.commands.registerCommand('bloom.adjustDimming', async () => {
            const picked = await vscode.window.showQuickPick([
                { label: 'No dimming', description: '100% opacity', value: 1 },
                { label: 'Gentle', description: '80% opacity', value: 0.8 },
                { label: 'Balanced', description: '65% opacity · default', value: 0.65 },
                { label: 'Strong', description: '40% opacity', value: 0.4 }
            ], { placeHolder: 'Readability of code outside active highlights' });
            if (picked) await updateSetting('dimOpacity', picked.value);
        }),
        vscode.commands.registerCommand('bloom.toggleInstant', async () => {
            const speed = vscode.workspace.getConfiguration('bloom', vscode.window.activeTextEditor?.document.uri).get<number>('speed', 0);
            const saved = context.workspaceState.get<number>('bloom.previousSpeed', 300);
            if (speed > 0) await context.workspaceState.update('bloom.previousSpeed', speed);
            await updateSetting('speed', speed === 0 ? saved > 0 ? saved : 300 : 0);
        }),
        vscode.commands.registerCommand('bloom.toggleFrameworks', async () => {
            const enabled = vscode.workspace.getConfiguration('bloom', vscode.window.activeTextEditor?.document.uri).get('frameworks', true);
            await updateSetting('frameworks', !enabled);
        }),
        vscode.commands.registerCommand('bloom.viewOperational', () => setMode(ViewMode.Operational)),
        vscode.commands.registerCommand('bloom.viewInterfaces', () => setMode(ViewMode.Interfaces)),
        vscode.commands.registerCommand('bloom.viewStructural', () => setMode(ViewMode.Structural)),
        vscode.commands.registerCommand('bloom.viewDangerous', () => setMode(ViewMode.Dangerous)),
        vscode.commands.registerCommand('bloom.toggle', toggle),
        vscode.commands.registerCommand('bloom.selectView', async () => {
            const picked = await vscode.window.showQuickPick([
                { label: 'Operational', description: 'Flow, state changes and lifecycle', mode: ViewMode.Operational },
                { label: 'Interfaces', description: 'Contracts, components and framework APIs', mode: ViewMode.Interfaces },
                { label: 'Structural', description: 'Modules, scopes and internal identifiers', mode: ViewMode.Structural },
                { label: 'Dangerous', description: 'Potentially risky operations to review', mode: ViewMode.Dangerous },
                { label: 'Toggle highlighting', description: 'Enable or disable Bloom', mode: undefined }
            ], { placeHolder: 'Bloom view' });
            if (picked?.mode) setMode(picked.mode);
            else if (picked) await toggle();
        }),
        vscode.commands.registerCommand('bloom.reloadDefinitions', () => {
            try {
                if (fs.existsSync(sourceDefinitions)) UniversalLoader.loadFromDirectory(sourceDefinitions);
                else UniversalLoader.loadStatic(JSON.parse(fs.readFileSync(definitions, 'utf8')));
                refresh();
            } catch (error) {
                output.appendLine(String(error));
                void vscode.window.showErrorMessage('Bloom definitions were not reloaded. See the Bloom output channel.');
            }
        }),
        vscode.window.onDidChangeActiveTextEditor(() => refreshStatus()),
        vscode.window.onDidChangeVisibleTextEditors(editors => {
            for (const editor of pending.keys()) if (!editors.includes(editor)) cancel(editor);
            refresh();
        }),
        vscode.window.onDidChangeTextEditorVisibleRanges(event => update(event.textEditor)),
        vscode.workspace.onDidChangeTextDocument(event => {
            for (const editor of vscode.window.visibleTextEditors) {
                if (editor.document !== event.document) continue;
                cancel(editor);
                pending.set(editor, setTimeout(() => { pending.delete(editor); update(editor); }, 50));
            }
        }),
        vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('bloom')) refresh(); }),
        { dispose: () => {
            disposed = true;
            pending.forEach(timer => clearTimeout(timer));
            pending.clear();
            analyzer.dispose();
            painter.dispose();
            void vscode.commands.executeCommand('setContext', 'bloom.supported', false);
        } }
    );
    const activeStudy = context.workspaceState.get<unknown>('bloom.activeStudy');
    let restoredStudy = false;
    if (activeStudy && typeof activeStudy === 'object' && !Array.isArray(activeStudy) &&
        typeof (activeStudy as ActiveStudy).id === 'string') {
        const savedStudy = activeStudy as ActiveStudy;
        if (savedStudy.kind === 'profile') {
            const profile = studyProfiles.find(candidate => candidate.id === savedStudy.id);
            if (profile) {
                painter.setStudyProfile(profile.name, profile.categories, false);
                restoredStudy = true;
            } else output.appendLine(`Saved active study profile "${savedStudy.id}" was not found.`);
        } else if (savedStudy.kind === 'recipe') {
            const recipe = recipeById(savedStudy.id);
            if (recipe) {
                painter.setStudyProfile(recipe.name, recipe.categories, false);
                restoredStudy = true;
            } else output.appendLine(`Saved active study recipe "${savedStudy.id}" was not found.`);
        } else output.appendLine('Saved active study selection has an unknown type.');
    } else if (activeStudy !== undefined) output.appendLine('Saved active study selection is invalid.');
    if (!restoredStudy) {
        const saved = context.workspaceState.get<ViewMode>('bloom.view', ViewMode.Operational);
        const modes = [ViewMode.Operational, ViewMode.Interfaces, ViewMode.Structural, ViewMode.Dangerous];
        painter.setMode(modes.includes(saved) ? saved : ViewMode.Operational, false);
    }
    for (const editor of vscode.window.visibleTextEditors) void update(editor, true);
    refreshStatus();
}

export function deactivate(): void { /* Context subscriptions own all resources. */ }
