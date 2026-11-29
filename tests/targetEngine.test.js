const test = require('node:test');
const assert = require('node:assert/strict');
const fixtures = require('./fixtures/target-engine-cases.json');
const { UniversalLoader } = require('../out/core/loader');
const schemas = require('../out/core/definitions.json');
const { analyzeCode } = require('../out/core/languageAnalysis');
const { LanguageId } = require('../out/core/languageIds');
const { readingCases, findTargets, readingCasesForSchema } = require('../out/ai/targetEngine');

UniversalLoader.loadStatic(schemas);

test('local targets favor case-specific evidence over a larger unrelated cue count', () => {
    const text = [
        'if (failed) throw error;',
        'return fallback;',
        '',
        '',
        '',
        '',
        '',
        '',
        'count++;',
        'count++;',
        'count++;',
        'count++;'
    ].join('\n');
    const schema = {
        mapping: {
            alert: { regex: /\bthrow\b/g },
            logic: { regex: /\bif\b/g },
            guards: { regex: /\breturn\b/g },
            mutation: { regex: /count\+\+/g }
        }
    };
    const analysis = { code: text, tokens: [], constructs: [], scopes: [], frameworks: [], complete: true };
    const readingCase = readingCases.find(candidate => candidate.id === 'debug-behavior');

    const regions = findTargets(text, analysis, schema, readingCase);

    assert.equal(regions[0].firstLine, 0);
    assert.equal(regions[0].categoryCounts.alert, 1);
    assert.equal(regions[0].categoryCounts.guards, 1);
    assert.equal(regions[1].categoryCounts.mutation, 4);
});

test('local targets use language constructs to rank entry points ahead of frequent generic calls', () => {
    const text = [
        "router.get('/users', handler);",
        '',
        '',
        '',
        '',
        '',
        'fetchData();',
        'fetchData();',
        'fetchData();',
        'fetchData();'
    ].join('\n');
    const routeStart = text.indexOf('get');
    const callStarts = [...text.matchAll(/fetchData/g)].map(match => match.index);
    const schema = {
        mapping: {
            interface: { regex: /\bget\b/g },
            functions: { regex: /\bfetchData\b/g }
        }
    };
    const analysis = {
        code: text,
        tokens: [],
        constructs: [
            { kind: 'route', start: routeStart, end: routeStart + 3, origin: 'framework' },
            ...callStarts.map(start => ({ kind: 'call', start, end: start + 9, origin: 'generic' }))
        ],
        scopes: [],
        frameworks: [],
        complete: true
    };
    const readingCase = readingCases.find(candidate => candidate.id === 'trace-request');

    const targets = findTargets(text, analysis, schema, readingCase);

    assert.equal(targets[0].constructCounts.route, 1);
    assert.equal(targets[0].evidence[0].key, 'route');
    assert.equal(targets[1].constructCounts.call, 4);
});

for (const fixture of fixtures) {
    test(`${fixture.language}: saved ${fixture.caseId} target is recognized`, () => {
        const schema = UniversalLoader.getSchema(fixture.language);
        const readingCase = readingCases.find(candidate => candidate.id === fixture.caseId);
        assert.ok(schema, `Missing schema for ${fixture.language}`);
        assert.ok(readingCase, `Missing reading case ${fixture.caseId}`);

        const analysis = analyzeCode(fixture.source, fixture.language, true, fixture.fileName ?? '');
        const expected = fixture.expectedPortion.replace(/\s+/g, ' ').trim();
        const target = findTargets(fixture.source, analysis, schema, readingCase)
            .find(candidate => candidate.excerpt.includes(expected));

        assert.ok(target, `Target did not include saved portion: ${fixture.expectedPortion}`);
        const counts = fixture.expectedSignal.source === 'construct' ? target.constructCounts : target.categoryCounts;
        assert.ok(counts[fixture.expectedSignal.key] > 0,
            `Target omitted expected evidence ${fixture.expectedSignal.source}:${fixture.expectedSignal.key}`);
    });
}

test('saved corpus covers every supported language and guide case exactly once', () => {
    const expected = [...new Set(Object.values(LanguageId))].flatMap(language => {
        const schema = UniversalLoader.getSchema(language);
        return schema ? readingCasesForSchema(schema).map(readingCase => `${language}:${readingCase.id}`) : [];
    }).sort();
    const actual = fixtures.map(fixture => `${fixture.language}:${fixture.caseId}`).sort();

    assert.equal(new Set(actual).size, actual.length, 'Corpus contains duplicate language/case fixtures');
    assert.deepEqual(actual, expected);
});

test('local targets ignore matching words inside comments and string literals', () => {
    const samples = [
        ['typescript', 'const note = "if (!ready) throw new Error()"; // return fallback'],
        ['python', '# if not ready: raise Error\nprint("return fallback")']
    ];
    const readingCase = readingCases.find(candidate => candidate.id === 'debug-behavior');

    for (const [language, source] of samples) {
        const schema = UniversalLoader.getSchema(language);
        const analysis = analyzeCode(source, language);
        assert.deepEqual(findTargets(source, analysis, schema, readingCase), [], language);
    }
});
