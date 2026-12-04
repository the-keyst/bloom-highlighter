const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { installMock } = require('./vscodeMock');
const mock = installMock();
const { UniversalLoader } = require('../out/core/loader');
const schemas = require('../out/core/definitions.json');
const { registerSidebar } = require('../out/sidebar');

function section(id) {
    const provider = mock.providers.get('bloom.tree');
    const getRows = () => {
        const heading = provider.getChildren().find(row => row.id === 'bloom.highlighting');
        assert.ok(heading, 'Navigation must remain available in the Quick Navigation panel');
        assert.equal(heading.collapsibleState, mock.vscode.TreeItemCollapsibleState.Expanded);
        const flatten = element => provider.getChildren(element).flatMap(row => [row, ...flatten(row)]);
        const rows = flatten(heading);
        if (id === 'bloom.adjustments') {
            const adjustments = rows.find(row => row.id === id);
            assert.ok(adjustments, 'Adjustments must be grouped in Quick Navigation');
            return provider.getChildren(adjustments);
        }
        return rows.filter(row => id === 'bloom.colors' ? row.contextValue : id === 'bloom.legend' ? !row.command : true);
    };
    return { getChildren: getRows, onDidChangeTreeData: provider.onDidChangeTreeData };
}

test.beforeEach(() => {
    UniversalLoader.loadStatic(schemas);
    Object.assign(mock.settings, { enabled: true, speed: 300, dimOpacity: 0.65, maxFileSize: 500000 });
    mock.vscode.window.visibleTextEditors = [];
    mock.vscode.window.activeTextEditor = undefined;
    mock.vscode.workspace.workspaceFolders = [];
    mock.vscode.window.showQuickPick = async () => undefined;
    mock.vscode.window.showInputBox = async () => undefined;
    mock.vscode.window.showWarningMessage = async () => undefined;
    mock.vscode.window.showInformationMessage = async () => undefined;
    mock.vscode.window.showSaveDialog = async () => undefined;
    Object.keys(mock.overrides).forEach(key => delete mock.overrides[key]);
    mock.settingWrites.length = 0;
});

test('guide follows language, view, unsupported files, disable, size limits and refresh events', t => {
    let state = { mode: 'structural', categories: ['alert', 'structural', 'anchor', 'internal'] };
    const sidebar = registerSidebar(() => state);
    t.after(() => sidebar.dispose());
    const guide = section('bloom.legend');
    let updates = 0;
    guide.onDidChangeTreeData(() => updates++);
    assert.match(guide.getChildren().find(row => row.id === 'language').label, /Open a code file/);
    const editor = mock.editor(mock.document('class Counter {}', 'dart'));
    let rows = guide.getChildren();
    assert.equal(rows.find(row => row.id === 'language').label, 'dart');
    assert.equal(rows.find(row => row.label === 'Active view').description, 'Structural');
    assert.match(rows.find(row => row.label === 'Stable values').tooltip, /final/);
    assert.match(rows.find(row => row.label === 'Declarations and modules').tooltip, /mixin/);
    assert.equal(rows.find(row => row.label === 'Declarations and modules').description.startsWith('Active'), true);
    assert.equal(rows.find(row => row.label === 'Writes and state changes').description.startsWith('On'), true);
    const categories = section('bloom.colors').getChildren();
    assert.equal(categories.find(row => row.contextValue === 'functions').iconPath.id, 'symbol-method');
    assert.ok(categories.every(row => row.iconPath?.id));
    state = { mode: 'interfaces', categories: ['alert', 'interface', 'native', 'prototype'] };
    editor.document.languageId = 'python';
    sidebar.refresh();
    rows = guide.getChildren();
    assert.equal(updates, 1);
    assert.match(rows.find(row => row.label === 'Contracts and functions').tooltip, /def/);
    assert.match(rows.find(row => row.label === 'Built-in types and APIs').tooltip, /list/);
    editor.document.languageId = 'rust';
    assert.equal(guide.getChildren().find(row => row.id === 'language').description, 'Dedicated patterns');
    mock.settings.enabled = false;
    assert.equal(guide.getChildren().find(row => row.label === 'Highlighting').description, 'Off');
    mock.settings.enabled = true;
    mock.settings.maxFileSize = 1;
    assert.equal(guide.getChildren().find(row => row.label === 'Highlighting').description, 'Paused for large file');
    editor.document.languageId = 'markdown';
    assert.equal(guide.getChildren().find(row => row.id === 'language').description, 'No Bloom highlighting');
    editor.document.languageId = 'python';
    UniversalLoader.loadStatic({ python: { interface: { regex: 'def', style: { color: '#123456' } } } });
    rows = guide.getChildren();
    const custom = rows.find(row => row.label === 'Contracts and functions');
    assert.equal(custom.iconPath.id, 'symbol-interface');
    assert.match(custom.tooltip, /#123456/);
    assert.equal(rows.some(row => row.label === 'Built-in types and APIs'), false);
    sidebar.dispose();
    assert.equal(mock.providers.has('bloom.controls'), false);
    assert.equal(mock.providers.has('bloom.study'), false);
});

test('adjustments change real settings, restore delay, respect folder scope and handle cancellation', async t => {
    const { activate } = require('../out/extension');
    const state = new Map();
    const context = { extensionPath: path.resolve(__dirname, '..'), extensionMode: 1, subscriptions: [],
        workspaceState: { get: (name, fallback) => state.get(name) ?? fallback, update: async (name, value) => state.set(name, value) },
        globalState: { get: (name, fallback) => state.get(name) ?? fallback, update: async (name, value) => state.set(name, value) } };
    mock.editor(mock.document('class Counter {}', 'dart'));
    activate(context);
    t.after(() => context.subscriptions.forEach(item => item.dispose()));
    const adjustments = section('bloom.adjustments');
    assert.equal(adjustments.getChildren().find(row => row.label === 'Dimming').description, '65% opacity');
    mock.vscode.window.showQuickPick = async items => items.find(item => item.value === 0.8);
    mock.vscode.workspace.workspaceFolders = [{}];
    mock.overrides.dimOpacity = { workspaceFolderValue: 0.65 };
    await mock.commands.get('bloom.adjustDimming')();
    assert.equal(mock.settings.dimOpacity, 0.8);
    assert.equal(adjustments.getChildren().find(row => row.label === 'Dimming').description, '80% opacity');
    assert.equal(mock.settingWrites.at(-1).target, mock.vscode.ConfigurationTarget.WorkspaceFolder);
    mock.vscode.window.showQuickPick = async () => undefined;
    const writes = mock.settingWrites.length;
    await mock.commands.get('bloom.adjustDimming')();
    assert.equal(mock.settingWrites.length, writes);
    mock.settings.speed = 450;
    await mock.commands.get('bloom.toggleInstant')();
    assert.equal(mock.settings.speed, 0);
    assert.equal(adjustments.getChildren().find(row => row.label === 'Instant switching').description, 'On');
    await mock.commands.get('bloom.toggleInstant')();
    assert.equal(mock.settings.speed, 450);
    assert.match(adjustments.getChildren().find(row => row.label === 'Instant switching').description, /^Off .*450 ms$/);
    assert.equal(mock.settingWrites.at(-1).target, mock.vscode.ConfigurationTarget.Workspace);
    mock.vscode.workspace.workspaceFolders = [];
    await mock.commands.get('bloom.toggleInstant')();
    assert.equal(mock.settingWrites.at(-1).target, mock.vscode.ConfigurationTarget.Global);
    await mock.commands.get('bloom.viewOperational')();
    assert.equal(section('bloom.legend').getChildren().find(row => row.label === 'Active view').description, 'Operational');
    assert.deepEqual(require('../package.json').contributes.views.bloom.map(view => [view.id, view.name]), [
        ['bloom.controls', 'Code Views'], ['bloom.study', 'Study Views'], ['bloom.tree', 'Quick Navigation']
    ]);
    assert.ok(mock.commands.has('bloom.showSidebar'));
});

test('color themes replace the full language palette and save named themes globally', async t => {
    const { activate } = require('../out/extension');
    const userValues = new Map();
    const previousSettings = mock.settings.languageSettings;
    const context = { extensionPath: path.resolve(__dirname, '..'), extensionMode: 1, subscriptions: [],
        workspaceState: { get: (_name, fallback) => fallback, update: async () => {} },
        globalState: { get: (name, fallback) => userValues.get(name) ?? fallback, update: async (name, value) => userValues.set(name, value) } };
    mock.settings.languageSettings = {
        dart: { enabled: false, colors: { logic: '#123456', danger: '#654321' }, lightColors: { logic: '#abcdef' } },
        python: { colors: { logic: '#fedcba' } }
    };
    mock.editor(mock.document('if (ready) return;', 'dart'));
    activate(context);
    t.after(() => {
        context.subscriptions.forEach(item => item.dispose());
        if (previousSettings === undefined) delete mock.settings.languageSettings;
        else mock.settings.languageSettings = previousSettings;
    });

    const { builtInColorThemes } = require('../out/colorThemes');
    mock.vscode.window.showQuickPick = async items => items.find(item => item.id === builtInColorThemes[1].id);
    await mock.commands.get('bloom.chooseColorTheme')();
    const applied = mock.settings.languageSettings.dart;
    assert.deepEqual(Object.keys(applied.colors).sort(), Object.keys(builtInColorThemes[1].colors).sort());
    assert.deepEqual(applied.colors, builtInColorThemes[1].colors);
    assert.deepEqual(applied.lightColors, builtInColorThemes[1].lightColors);
    assert.equal(applied.enabled, false);
    assert.deepEqual(mock.settings.languageSettings.python.colors, { logic: '#fedcba' });

    mock.vscode.window.showInputBox = async () => 'Ocean copy';
    await mock.commands.get('bloom.saveColorTheme')();
    const saved = userValues.get('bloom.colorThemes');
    assert.equal(saved[0].name, 'Ocean copy');
    assert.deepEqual(saved[0].colors, builtInColorThemes[1].colors);
    assert.deepEqual(saved[0].lightColors, builtInColorThemes[1].lightColors);

    mock.settings.languageSettings.dart.colors = { logic: '#010203' };
    mock.vscode.window.showQuickPick = async items => items.find(item => item.id === saved[0].id);
    await mock.commands.get('bloom.chooseColorTheme')();
    assert.deepEqual(mock.settings.languageSettings.dart.colors, saved[0].colors);
    assert.deepEqual(mock.settings.languageSettings.dart.lightColors, saved[0].lightColors);

    mock.vscode.window.showWarningMessage = async () => 'Delete';
    await mock.commands.get('bloom.deleteColorTheme')(saved[0].id);
    assert.deepEqual(userValues.get('bloom.colorThemes'), []);

    mock.vscode.window.showQuickPick = async items => items.find(item => item.id === 'language-defaults');
    await mock.commands.get('bloom.chooseColorTheme')();
    assert.equal('colors' in mock.settings.languageSettings.dart, false);
    assert.equal('lightColors' in mock.settings.languageSettings.dart, false);
});

test('guided reading ranks case-relevant portions and navigates to the selected lines', async t => {
    const { activate } = require('../out/extension');
    const context = { extensionPath: path.resolve(__dirname, '..'), extensionMode: 1, subscriptions: [],
        workspaceState: { get: (_name, fallback) => fallback, update: async () => {} },
        globalState: { get: (_name, fallback) => fallback, update: async () => {} } };
    const editor = mock.editor(mock.document('if (failed == true) throw Exception();\ncount += 1;', 'dart'));
    activate(context);
    t.after(() => context.subscriptions.forEach(item => item.dispose()));

    let quickPickCount = 0;
    let caseChoices;
    let regionChoices;
    mock.vscode.window.showQuickPick = async items => {
        quickPickCount++;
        if (quickPickCount === 1) {
            caseChoices = items;
            return items.find(item => item.id === 'debug-behavior');
        }
        regionChoices = items;
        return items[0];
    };
    await mock.commands.get('bloom.guideForCase')();
    assert.ok(caseChoices.some(item => item.label === 'Debug surprising behavior'));
    assert.ok(regionChoices.length > 0);
    assert.match(regionChoices[0].label, /Best match/);
    assert.match(regionChoices[0].description, /Strongest clues/);
    assert.match(regionChoices[0].description, /Errors and warnings|Conditions and derived values/);
    assert.ok(editor.selection);
    const selected = editor.document.getText().slice(
        editor.document.offsetAt(editor.selection.start), editor.document.offsetAt(editor.selection.end));
    assert.match(selected, /if \(failed == true\)/);
    assert.match(selected, /count \+= 1/);
    assert.equal(editor.revealType, mock.vscode.TextEditorRevealType.InCenter);
    assert.ok(require('../package.json').contributes.commands.some(command => command.command === 'bloom.guideForCase'));
});


test('quick navigation groups highlighting controls and related categories', t => {
    mock.editor(mock.document('return;', 'dart'));
    const sidebar = registerSidebar(() => ({ mode: 'operational', categories: ['alert', 'logic', 'guards', 'mutation'] }));
    t.after(() => sidebar.dispose());
    const provider = mock.providers.get('bloom.tree');
    const root = provider.getChildren();
    assert.deepEqual(root.map(row => row.label), ['Code Highlighting']);
    const rows = provider.getChildren(root[0]);
    assert.deepEqual(rows.map(row => row.id), ['bloom.views', 'bloom.file', 'bloom.features', 'bloom.actions', 'bloom.adjustments']);
    const views = provider.getChildren(rows.find(row => row.id === 'bloom.views'));
    assert.deepEqual(views.map(row => row.label), ['Operational', 'Interfaces', 'Structural', 'Dangerous']);
    const file = provider.getChildren(rows.find(row => row.id === 'bloom.file'));
    assert.deepEqual(file.map(row => row.id), ['language', 'active-view', 'highlighting']);
    const features = provider.getChildren(rows.find(row => row.id === 'bloom.features'));
    const flow = features.find(row => row.id === 'feature-group.flow');
    assert.ok(flow, 'Related feature groups should include flow and state');
    assert.deepEqual(provider.getChildren(flow).map(row => row.id),
        ['category.alert', 'category.logic', 'category.guards', 'category.functions', 'category.mutation']);
    const allRows = (() => {
        const flatten = element => provider.getChildren(element).flatMap(row => [row, ...flatten(row)]);
        return flatten(root[0]);
    })();
    for (const label of ['Operational', 'Interfaces', 'Structural', 'Dangerous', 'Toggle highlighting',
        'This language', 'Adjustments', 'Active view']) {
        assert.ok(allRows.some(row => row.label === label), label);
    }
    const adjustments = allRows.find(row => row.id === 'bloom.adjustments');
    assert.equal(adjustments.collapsibleState, mock.vscode.TreeItemCollapsibleState.Collapsed);
    const adjustmentRows = provider.getChildren(adjustments);
    for (const label of ['Dimming', 'Instant switching', 'Strong danger focus', 'Framework cues']) {
        assert.ok(adjustmentRows.some(row => row.label === label), label);
    }
    const category = allRows.find(row => row.contextValue === 'guards');
    assert.deepEqual(provider.getChildren(category).filter(row => row.command).map(row => row.command.command),
        ['bloom.toggleCategory', 'bloom.chooseColor']);
});

test('separate code and study views keep recipes, profiles and guided reading in the study panel', async t => {
    const { activate } = require('../out/extension');
    const workspaceValues = new Map();
    const userValues = new Map();
    const memento = values => ({
        get: (name, fallback) => values.get(name) ?? fallback,
        update: async (name, value) => values.set(name, value)
    });
    const context = {
        extensionPath: path.resolve(__dirname, '..'),
        extensionMode: 1,
        subscriptions: [],
        workspaceState: memento(workspaceValues),
        globalState: memento(userValues)
    };
    mock.editor(mock.document('if (ready) return;\nvalue += 1;', 'dart'));
    activate(context);
    t.after(() => context.subscriptions.forEach(item => item.dispose()));

    const resolveView = viewId => {
        let receiveMessage;
        const messages = [];
        const webview = {
            options: {},
            html: '',
            cspSource: 'vscode-webview:',
            onDidReceiveMessage: listener => { receiveMessage = listener; return { dispose() {} }; },
            postMessage: async message => { messages.push(message); mock.messages.push(message); }
        };
        mock.providers.get(viewId).resolveWebviewView({ webview, onDidDispose: () => ({ dispose() {} }) });
        return { webview, messages, receiveMessage };
    };
    const code = resolveView('bloom.controls');
    const study = resolveView('bloom.study');
    assert.match(code.webview.html, /<body data-panel="code">/);
    assert.match(code.webview.html, /body\[data-panel="code"\] \.study-panel, body\[data-panel="study"\] \.code-panel \{ display: none; \}/);
    assert.match(code.webview.html, /class="view-button"/);
    assert.match(code.webview.html, /<details id="adjustments-details" class="code-panel">/);
    assert.match(code.webview.html, /data-command="bloom\.chooseColorTheme"/);
    assert.match(code.webview.html, /data-command="bloom\.saveColorTheme"/);
    assert.match(study.webview.html, /<body data-panel="study">/);
    assert.match(study.webview.html, /<h2 id="study-heading">Study Views<\/h2>/);
    assert.match(study.webview.html, /<h3 id="ai-findings-heading">AI findings<\/h3>/);
    assert.match(study.webview.html, /<details class="study-panel study-section" aria-labelledby="recipes-heading">/);
    assert.match(study.webview.html, /<details class="study-panel study-section" aria-labelledby="profiles-heading">/);
    assert.match(study.webview.html, /Find useful code/);
    assert.match(study.webview.html, /built-in ranking engine surfaces specific code regions/);
    assert.match(study.webview.html, /Experimental color focus/);
    assert.match(study.webview.html, /Optional feedback/);
    assert.match(study.webview.html, /Recipes are available for code files/);
    assert.match(study.webview.html, /data-command="bloom\.guideForCase"/);
    assert.match(study.webview.html, /data-command="bloom\.toggleModelColorFocus"/);
    assert.match(study.webview.html, /heuristic reading aid, not syntax truth or validation/);
    assert.doesNotMatch(study.webview.html, /Ranker mode:/);
    assert.match(study.webview.html, /data-command="bloom\.exportGuideFeedback"/);
    assert.match(study.webview.html, /Export saved ratings/);
    assert.match(study.webview.html, /data-command="bloom\.createStudyProfile"/);
    assert.match(mock.messages.at(-1).state.recipes.map(recipe => recipe.name).join(' '), /Control flow/);

    mock.vscode.window.showInputBox = async () => 'Async flow';
    mock.vscode.window.showQuickPick = async (items, options) => options.canPickMany ?
        items.filter(item => ['guards', 'mutation'].includes(item.key)) : undefined;
    await study.receiveMessage({ type: 'command', command: 'bloom.createStudyProfile' });

    const [profile] = userValues.get('bloom.studyProfiles');
    assert.equal(profile.name, 'Async flow');
    assert.deepEqual(profile.categories, ['mutation', 'guards']);
    assert.deepEqual(workspaceValues.get('bloom.activeStudy'), { kind: 'profile', id: profile.id });

    mock.vscode.window.showQuickPick = async (items, options) => options.canPickMany ?
        items.filter(item => ['logic', 'guards'].includes(item.key)) : undefined;
    await study.receiveMessage({ type: 'editProfile', id: profile.id });
    assert.deepEqual(userValues.get('bloom.studyProfiles')[0].categories, ['logic', 'guards']);

    await study.receiveMessage({ type: 'applyRecipe', id: 'types' });
    assert.deepEqual(workspaceValues.get('bloom.activeStudy'), { kind: 'recipe', id: 'types' });
    assert.equal(code.messages.at(-1).state.activeStudyName, 'Types and contracts');
    assert.equal(study.messages.at(-1).state.activeStudyName, 'Types and contracts');
    const navigation = mock.providers.get('bloom.tree');
    const flatten = element => navigation.getChildren(element).flatMap(item => [item, ...flatten(item)]);
    assert.equal(flatten(navigation.getChildren()[0]).find(item => item.label === 'Active view').description, 'Study: Types and contracts');

    mock.vscode.window.showWarningMessage = async () => 'Delete';
    await study.receiveMessage({ type: 'deleteProfile', id: profile.id });
    assert.deepEqual(userValues.get('bloom.studyProfiles'), []);
});

test('guided-reading feedback is opt-in, local, and exports trainer-compatible features', async t => {
    const { activate } = require('../out/extension');
    const storageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bloom-feedback-'));
    const storagePath = path.join(storageRoot, 'extension-data');
    const exportPath = path.join(storageRoot, 'feedback.json');
    const context = {
        extensionPath: path.resolve(__dirname, '..'),
        extensionMode: 1,
        subscriptions: [],
        globalStorageUri: { fsPath: storagePath },
        workspaceState: { get: (_name, fallback) => fallback, update: async () => {} },
        globalState: { get: (_name, fallback) => fallback, update: async () => {} }
    };
    const editor = mock.editor(mock.document('if (failed == true) throw Exception();\ncount += 1;', 'dart'));
    activate(context);
    t.after(() => {
        context.subscriptions.forEach(item => item.dispose());
        fs.rmSync(storageRoot, { recursive: true, force: true });
    });

    let quickPickCount = 0;
    mock.vscode.window.showQuickPick = async items => {
        quickPickCount++;
        if (quickPickCount % 2 === 1) return items.find(item => item.id === 'debug-behavior');
        return items[0];
    };
    mock.vscode.window.showInformationMessage = async (_message, ...options) => options.includes('Skip') ? 'Skip' : undefined;
    await mock.commands.get('bloom.guideForCase')();
    assert.equal(fs.existsSync(storagePath), false, 'Skip must not create local feedback storage');

    mock.vscode.window.showInformationMessage = async (message, ...options) =>
        message.startsWith('Was this recommendation useful?') ? 'Not helpful' :
            options.includes('Skip') ? 'Skip' : undefined;
    await mock.commands.get('bloom.guideForCase')();
    const logPath = path.join(storagePath, 'guided-reading-feedback.ndjson');
    const [record] = fs.readFileSync(logPath, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.equal(record.rating, 'not-helpful');
    assert.equal(record.caseId, 'debug-behavior');
    assert.equal(record.language, 'dart');
    assert.ok(record.groupId);
    assert.ok(Object.keys(record.features).length > 0);
    assert.equal(JSON.stringify(record).includes(editor.document.fileName), false);
    assert.equal('source' in record, false);

    mock.vscode.window.showSaveDialog = async () => mock.vscode.Uri.file(exportPath);
    await mock.commands.get('bloom.exportGuideFeedback')();
    const exported = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
    assert.equal(exported.entries.length, 1);
    assert.equal(exported.entries[0].source.kind, 'user-feedback');
    const [row] = require('../scripts/train-target-ranker').loadApprovedRows(exported);
    assert.equal(row.label, 0);
    assert.deepEqual(row.features, record.features);
});

test('guided reading navigates Markdown by structure and declines unstructured filler', async t => {
    const { activate } = require('../out/extension');
    const context = {
        extensionPath: path.resolve(__dirname, '..'),
        extensionMode: 1,
        subscriptions: [],
        workspaceState: { get: (_name, fallback) => fallback, update: async () => {} },
        globalState: { get: (_name, fallback) => fallback, update: async () => {} }
    };
    const samplePath = path.join(__dirname, '..', 'samples', 'text-guidance', 'project-notes.md');
    const editor = mock.editor(mock.document(fs.readFileSync(samplePath, 'utf8'), 'markdown'));
    activate(context);
    t.after(() => context.subscriptions.forEach(item => item.dispose()));

    const webview = {
        options: {},
        html: '',
        cspSource: 'vscode-webview:',
        onDidReceiveMessage: () => ({ dispose() {} }),
        postMessage: async message => mock.messages.push(message)
    };
    mock.providers.get('bloom.study').resolveWebviewView({
        webview,
        onDidDispose: () => ({ dispose() {} })
    });
    assert.match(webview.html, /<body data-panel="study">/);
    assert.match(webview.html, /Choose a reading goal/);
    assert.equal(mock.messages.at(-1).state.supported, false);
    assert.equal(mock.messages.at(-1).state.textGuidanceSupported, true);

    let quickPickCount = 0;
    mock.vscode.window.showQuickPick = async items => {
        quickPickCount++;
        if (quickPickCount === 1) return items.find(item => item.id === 'text-actions');
        return items[0];
    };
    await mock.commands.get('bloom.guideText')();
    const selected = editor.document.getText().slice(
        editor.document.offsetAt(editor.selection.start), editor.document.offsetAt(editor.selection.end));
    assert.match(selected, /Action items/);
    assert.match(selected, /Owner: Mina/);

    const warnings = [];
    editor.document.edit(fs.readFileSync(path.join(__dirname, '..', 'samples', 'text-guidance', 'unstructured-lorem.md'), 'utf8'));
    mock.vscode.window.showWarningMessage = async message => warnings.push(message);
    quickPickCount = 0;
    await mock.commands.get('bloom.guideForCase')();
    assert.match(warnings.at(-1), /cannot infer meaning from unstructured filler text/);
    assert.ok(require('../package.json').contributes.commands.some(command => command.command === 'bloom.guideText'));
});

test('main highlighting toggle updates the effective folder override', async t => {
    const { activate } = require('../out/extension');
    const context = { extensionPath: path.resolve(__dirname, '..'), extensionMode: 1, subscriptions: [],
        workspaceState: { get: (_name, fallback) => fallback, update: async () => {} },
        globalState: { get: (_name, fallback) => fallback, update: async () => {} } };
    mock.editor(mock.document('return;', 'dart'));
    mock.vscode.workspace.workspaceFolders = [{}];
    mock.overrides.enabled = { workspaceFolderValue: true };
    activate(context);
    t.after(() => context.subscriptions.forEach(item => item.dispose()));
    await mock.commands.get('bloom.toggle')();
    assert.equal(mock.settingWrites.at(-1).target, mock.vscode.ConfigurationTarget.WorkspaceFolder);
    assert.equal(mock.settingWrites.at(-1).value, false);
    delete mock.overrides.enabled;
    await mock.commands.get('bloom.toggle')();
    assert.equal(mock.settingWrites.at(-1).target, mock.vscode.ConfigurationTarget.Workspace);
    mock.vscode.workspace.workspaceFolders = [];
    await mock.commands.get('bloom.toggle')();
    assert.equal(mock.settingWrites.at(-1).target, mock.vscode.ConfigurationTarget.Global);
});
