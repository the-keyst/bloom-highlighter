const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const path = require('node:path');
const { installMock } = require('./vscodeMock');
const mock = installMock();
const { BloomPainter, ViewMode } = require('../out/painter/styler');
const { UniversalLoader } = require('../out/core/loader');
const { getDepthAnalysis } = require('../out/core/depthTracker');
const schemas = require('../out/core/definitions.json');
const { defaultColorTheme } = require('../out/colorThemes');

test.beforeEach(() => {
    UniversalLoader.loadStatic(schemas);
    Object.assign(mock.settings, { enabled: true, speed: 0, frameworks: true, dimOpacity: 0.65, maxFileSize: 500000 });
    mock.vscode.window.visibleTextEditors = [];
    mock.messages.length = 0;
});

function painted(editor, color) {
    return [...editor.decorations].filter(([type]) => !color || type.options.color === color)
        .flatMap(([, ranges]) => ranges);
}
function textRanges(editor, color) {
    return painted(editor, color).map(range => editor.document.getText().slice(
        editor.document.offsetAt(range.start), editor.document.offsetAt(range.end)));
}

async function until(condition) {
    const deadline = Date.now() + 5000;
    while (!condition() && Date.now() < deadline) await delay(20);
    assert.ok(condition(), 'Editor update did not complete');
}

test('disabled and unsupported documents receive no highlights', () => {
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('let n = 1;'));
    painter.update(editor);
    assert.ok(painted(editor).length);
    mock.settings.enabled = false;
    painter.update(editor);
    assert.equal(painted(editor).length, 0);
    mock.settings.enabled = true;
    editor.document.languageId = 'markdown';
    painter.update(editor);
    assert.equal(painted(editor).length, 0);
    painter.dispose();
});

test('changing views refreshes both visible split editors', () => {
    const painter = new BloomPainter();
    const doc = mock.document('export class A\n{\n  method() { return; }\n}');
    const first = mock.editor(doc);
    const second = mock.editor(doc);
    painter.setMode(ViewMode.Operational);
    assert.ok(textRanges(first, defaultColorTheme.colors.guards).includes('return'));
    painter.setMode(ViewMode.Structural);
    assert.deepEqual(textRanges(first, defaultColorTheme.colors.structural), textRanges(second, defaultColorTheme.colors.structural));
    assert.deepEqual(textRanges(first, defaultColorTheme.colors.structural), ['export', 'class']);
    assert.deepEqual(textRanges(first, defaultColorTheme.colors.guards), []);
    painter.dispose();
});

test('study profiles compose categories without changing the fixed view presets', () => {
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('if (ready) return;\nvalue += 1;\nclass Counter {}', 'typescript'));
    painter.setStudyProfile('Flow and writes', ['guards', 'mutation']);
    assert.equal(painter.mode, ViewMode.Profile);
    assert.equal(painter.activeStudyName, 'Flow and writes');
    assert.deepEqual(painter.categories, ['guards', 'mutation']);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.guards), ['if', 'return']);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.mutation), ['+=']);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.logic), []);

    painter.setMode(ViewMode.Structural);
    assert.equal(painter.activeStudyName, undefined);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.structural), ['class']);
    painter.dispose();
});

test('default and custom themes recolor tinted accents and retain light-theme colors', () => {
    const previousSettings = mock.settings.languageSettings;
    mock.settings.languageSettings = { dart: { colors: { logic: '#336699' }, lightColors: { logic: '#17456f' } } };
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('left == right', 'dart'));
    painter.setStudyProfile('Logic', ['logic']);
    const logic = [...editor.decorations.keys()].find(type => type.options.color === '#336699');
    assert.ok(logic);
    assert.equal(logic.options.backgroundColor, 'rgba(51, 102, 153, 0.1)');
    assert.equal(logic.options.light.color, '#17456f');
    assert.doesNotMatch(logic.options.backgroundColor, /0,\s*242,\s*255/);
    painter.dispose();
    if (previousSettings === undefined) delete mock.settings.languageSettings;
    else mock.settings.languageSettings = previousSettings;
});

test('model color focus overlays only contributing categories inside the selected code region', () => {
    const painter = new BloomPainter();
    const text = 'if (ready) return;\nif (done) return;';
    const editor = mock.editor(mock.document(text, 'typescript'));
    const firstLineEnd = text.indexOf('\n');
    painter.setModelFocus(editor.document, 0, firstLineEnd, { guards: 1 });

    const focusTypes = [...editor.decorations.keys()].filter(type => type.options.fontWeight === '700');
    const focusedRanges = focusTypes.flatMap(type => editor.decorations.get(type));
    assert.ok(focusedRanges.length > 0);
    assert.ok(focusedRanges.every(range => editor.document.offsetAt(range.end) <= firstLineEnd));
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.guards), ['if', 'return', 'if', 'return']);
    assert.equal(painter.hasModelFocus(editor.document), true);

    painter.clearModelFocus();
    assert.equal(painter.hasModelFocus(editor.document), false);
    assert.ok(focusTypes.every(type => editor.decorations.get(type).length === 0));
    painter.setModelFocus(editor.document, 0, firstLineEnd, { guards: 1 });
    editor.document.edit('if (ready) return;');
    painter.update(editor);
    assert.equal(painter.hasModelFocus(editor.document), false);
    assert.ok([...editor.decorations].filter(([type]) => type.options.fontWeight === '700')
        .every(([, ranges]) => ranges.length === 0));
    painter.dispose();
});

test('schema reload recreates styles and removes categories without stale decorations', () => {
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('return;'));
    painter.update(editor);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.guards), ['return']);
    UniversalLoader.loadStatic({ typescript: { logic: { regex: 'return', style: { color: '#123456' } } } });
    painter.update(editor);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.guards), []);
    assert.deepEqual(textRanges(editor, '#123456'), ['return']);
    painter.dispose();
});

test('a zero-length lookahead cannot hang the renderer', () => {
    UniversalLoader.loadStatic({ typescript: { logic: { regex: '(?=x)', style: { color: '#123456' } } } });
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('xxx'));
    painter.update(editor);
    assert.deepEqual(textRanges(editor, '#123456'), []);
    painter.dispose();
});

test('delayed bloom is cancelled by disable and disposal', async () => {
    mock.settings.speed = 25;
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('return;'));
    painter.update(editor, true);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.guards), []);
    mock.settings.enabled = false;
    painter.update(editor);
    await delay(45);
    assert.equal(painted(editor).length, 0);
    mock.settings.enabled = true;
    painter.update(editor, true);
    painter.dispose();
    const writes = editor.writes;
    await delay(45);
    assert.equal(editor.writes, writes);
});

test('speed controls view bloom and edited versions cannot receive stale ranges', async () => {
    mock.settings.speed = 20;
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('return;'));
    painter.update(editor, true);
    await delay(35);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.guards), ['return']);
    painter.update(editor, true);
    const writes = editor.writes;
    editor.document.edit('const a = 1;');
    await delay(35);
    assert.equal(editor.writes, writes, 'An obsolete delayed frame must never write after an edit');
    painter.update(editor);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.guards), []);
    painter.dispose();
});

test('large files skip rendering and normal files can recover', () => {
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('let a = 1;'.repeat(100)));
    mock.settings.maxFileSize = 100;
    painter.update(editor);
    assert.equal(painted(editor).length, 0);
    assert.equal(painter.status(editor), 'Bloom: Large file');
    editor.document.edit('let a = 1;');
    painter.update(editor);
    assert.ok(painted(editor).length);
    painter.dispose();
});

test('component decoration ranges do not reach same-line CSS or template prose', () => {
    for (const language of ['vue', 'svelte']) {
        const text = '<script>let n = 1;</script><style>.if { color: red }</style><p>throw</p>';
        const painter = new BloomPainter();
        const editor = mock.editor(mock.document(text, language));
        painter.update(editor);
        for (const range of painted(editor)) {
            const source = text.slice(editor.document.offsetAt(range.start), editor.document.offsetAt(range.end));
            assert.equal(source.includes('color'), false);
            assert.equal(source.includes('throw'), false);
        }
        painter.dispose();
    }
});

test('Structural does not highlight a class body when its declaration is outside the viewport', () => {
    const text = 'class A {\n' + '    field = 1;\n'.repeat(200) + '}';
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document(text));
    editor.visibleRanges = [new mock.vscode.Range(new mock.vscode.Position(80, 0), new mock.vscode.Position(90, 0))];
    painter.setMode(ViewMode.Structural);
    const ranges = painted(editor, defaultColorTheme.colors.structural);
    assert.deepEqual(ranges, []);
    const dimmed = [...editor.decorations].filter(([type]) => type.options.opacity === '0.65').flatMap(([, spans]) => spans);
    assert.ok(dimmed.length);
    assert.ok(dimmed.every(range => range.start.line >= 60 && range.end.line <= 110));
    painter.dispose();
});

test('Structural and Interfaces highlight tokens without expanding into Dart, Python or TS bodies', () => {
    for (const [language, text, structural, interfaces] of [
        ['dart', 'class Counter {\n  final int value = 1;\n  void run() { return; }\n}', ['class'], ['run']],
        ['python', 'class Counter:\n    def run(self):\n        return 1', ['class'], ['def', 'run']],
        ['typescript', 'class Counter {\n  run() { return; }\n}\ninterface Contract {\n  value: number;\n}', ['class'], ['interface', 'run']]
    ]) {
        const painter = new BloomPainter();
        const editor = mock.editor(mock.document(text, language));
        painter.setMode(ViewMode.Structural);
        assert.deepEqual(textRanges(editor, defaultColorTheme.colors.structural), structural, language);
        const washes = [...editor.decorations].filter(([type]) => type.options.backgroundColor?.startsWith('hsla('));
        assert.ok(washes.every(([, ranges]) => ranges.length === 0), language);
        painter.setMode(ViewMode.Interfaces);
        const interfaceTokens = [
            ...textRanges(editor, defaultColorTheme.colors.interface),
            ...textRanges(editor, defaultColorTheme.colors.functions)
        ].sort();
        assert.deepEqual(interfaceTokens, [...interfaces].sort(), language);
        painter.dispose();
    }
});

test('scope layers recognize Python nesting and ignore literal/comment braces', () => {
    const python = mock.document('def f():\n    if True:\n        return 1\nother = 2', 'python');
    const layers = getDepthAnalysis(python).layers;
    assert.ok(layers[2].some(range => range.start.line === 2));
    assert.ok(layers[0].some(range => range.start.line === 3));
    const js = mock.document('const s = "{";\n// }\nlet n = 1;');
    assert.equal(getDepthAnalysis(js).layers[1].length, 0);
});

test('extension activates Dart, repaints both editors, reacts to settings and disposes pending updates', async t => {
    const { activate } = require('../out/extension');
    const doc = mock.document('return;', 'dart');
    const first = mock.editor(doc);
    const second = mock.editor(doc);
    const context = { extensionPath: path.resolve(__dirname, '..'), extensionMode: 1, subscriptions: [],
        workspaceState: { get: (name, fallback) => fallback, update: async () => {} },
        globalState: { get: (_name, fallback) => fallback, update: async () => {} } };
    t.after(() => context.subscriptions.forEach(subscription => subscription.dispose()));
    activate(context);
    const provider = mock.providers.get('bloom.tree');
    const root = provider.getChildren()[0];
    const viewGroup = provider.getChildren(root).find(item => item.id === 'bloom.views');
    const controls = provider.getChildren(viewGroup);
    assert.deepEqual(controls.slice(0, 3).map(item => item.command.command),
        ['bloom.viewOperational', 'bloom.viewInterfaces', 'bloom.viewStructural']);
    const flatten = element => provider.getChildren(element).flatMap(item => [item, ...flatten(item)]);
    assert.ok(flatten(root).filter(item => item.command).every(item => mock.commands.has(item.command.command)));
    await until(() => textRanges(first, defaultColorTheme.colors.guards).includes('return'));
    assert.deepEqual(textRanges(first, defaultColorTheme.colors.guards), ['return']);
    doc.edit('throw new Error();');
    mock.events.change({ document: doc });
    await until(() => textRanges(first, defaultColorTheme.colors.alert).includes('throw') &&
        textRanges(second, defaultColorTheme.colors.alert).includes('throw'));
    assert.deepEqual(textRanges(first, defaultColorTheme.colors.alert), ['throw', 'Error']);
    assert.deepEqual(textRanges(second, defaultColorTheme.colors.alert), ['throw', 'Error']);
    mock.settings.enabled = false;
    mock.events.config({ affectsConfiguration: () => true });
    assert.equal(painted(first).length, 0);
    assert.equal(painted(second).length, 0);
    mock.settings.enabled = true;
    mock.events.change({ document: doc });
    context.subscriptions.forEach(subscription => subscription.dispose());
    assert.equal(mock.providers.has('bloom.controls'), false);
    assert.equal(mock.providers.has('bloom.study'), false);
    const writes = first.writes + second.writes;
    await delay(75);
    assert.equal(first.writes + second.writes, writes);
    assert.deepEqual(mock.messages, []);
});


test('unchanged viewport repaints do not clear highlights or write duplicate decorations', () => {
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('if (ready) { return; }'));
    painter.update(editor);
    const writes = editor.writes;
    const types = mock.types.length;
    painter.update(editor);
    assert.equal(editor.writes, writes);
    assert.equal(mock.types.length, types);
    assert.ok(textRanges(editor, defaultColorTheme.colors.guards).includes('return'));
    painter.dispose();
});

test('delayed view replacement retains the previous frame and clears obsolete categories only at commit', async () => {
    mock.settings.speed = 25;
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('class A { run() { return; } }'));
    painter.update(editor);
    painter.setMode(ViewMode.Structural, false);
    const retained = textRanges(editor, defaultColorTheme.colors.guards);
    painter.update(editor, true);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.guards), retained);
    assert.ok(retained.includes('return'));
    await delay(45);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.guards), []);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.structural), ['class']);
    painter.dispose();
});

test('scope styles are reused on repeated view switches', () => {
    const painter = new BloomPainter();
    mock.editor(mock.document('class A { run() { return; } }'));
    painter.setMode(ViewMode.Structural);
    painter.setMode(ViewMode.Operational);
    const count = mock.types.length;
    painter.setMode(ViewMode.Structural);
    painter.setMode(ViewMode.Operational);
    assert.equal(mock.types.length, count);
    painter.dispose();
});


test('changing dimming replaces the old layer and disabling a category removes its highlights', () => {
    const painter = new BloomPainter();
    const editor = mock.editor(mock.document('return;'));
    painter.update(editor);
    mock.settings.dimOpacity = 0.8;
    mock.settings.languageSettings = { typescript: { categories: { guards: false } } };
    painter.update(editor);
    assert.deepEqual(textRanges(editor, defaultColorTheme.colors.guards), []);
    const opacityRanges = opacity => [...editor.decorations].filter(([type]) => type.options.opacity === opacity)
        .flatMap(([, ranges]) => ranges);
    assert.deepEqual(opacityRanges('0.65'), []);
    assert.ok(opacityRanges('0.8').length);
    delete mock.settings.languageSettings;
    painter.dispose();
});
