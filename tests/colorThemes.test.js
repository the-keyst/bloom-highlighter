const test = require('node:test');
const assert = require('node:assert/strict');
const { builtInColorThemes, validateSavedColorThemes } = require('../out/colorThemes');
const { categories } = require('../out/core/schemaParser');

function luminance(hex) {
    let value = hex.slice(1);
    if (value.length === 3) value = [...value].map(channel => channel + channel).join('');
    const channels = [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16) / 255)
        .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(foreground, background) {
    const first = luminance(foreground);
    const second = luminance(background);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

test('built-in palettes cover every category with AA contrast on dark and light editor surfaces', () => {
    assert.ok(builtInColorThemes.length >= 5);
    assert.equal(new Set(builtInColorThemes.map(theme => theme.id)).size, builtInColorThemes.length);
    assert.equal(new Set(builtInColorThemes.map(theme => theme.name)).size, builtInColorThemes.length);
    for (const theme of builtInColorThemes) {
        assert.deepEqual(Object.keys(theme.colors).sort(), [...categories].sort());
        assert.deepEqual(Object.keys(theme.lightColors).sort(), [...categories].sort());
        assert.equal(new Set(Object.values(theme.colors)).size, categories.length, `${theme.name} dark colors are distinct`);
        assert.equal(new Set(Object.values(theme.lightColors)).size, categories.length, `${theme.name} light colors are distinct`);
        for (const key of categories) {
            assert.ok(contrast(theme.colors[key], '#1e1e1e') >= 4.5, `${theme.name}/${key} dark contrast`);
            assert.ok(contrast(theme.lightColors[key], '#ffffff') >= 4.5, `${theme.name}/${key} light contrast`);
        }
    }
});

test('saved themes reject incomplete or invalid palettes', () => {
    const valid = {
        id: 'custom-study',
        name: 'Study',
        colors: builtInColorThemes[0].colors,
        lightColors: builtInColorThemes[0].lightColors
    };
    assert.deepEqual(validateSavedColorThemes([valid]), [valid]);
    assert.throws(() => validateSavedColorThemes([{ ...valid, colors: { logic: '#123456' } }]), /invalid/);
    assert.throws(() => validateSavedColorThemes([{ ...valid, lightColors: { ...valid.lightColors, danger: 'red' } }]), /invalid/);
});
