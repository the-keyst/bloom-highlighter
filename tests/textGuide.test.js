const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { findTextTargets, supportsTextGuidance, textReadingCases } = require('../out/ai/textGuide');

const sampleRoot = path.join(__dirname, '..', 'samples', 'text-guidance');
const samples = [
    { file: 'technical-documentation.md', expected: {
        'text-overview': 'Overview', 'text-actions': 'Next steps',
        'text-decisions-risks': 'Risks', 'text-evidence': 'Requirements'
    } },
    { file: 'project-notes.md', expected: {
        'text-overview': 'Summary', 'text-actions': 'Action items',
        'text-decisions-risks': 'Decisions', 'text-evidence': 'Evidence and details'
    } },
    { file: 'customer-support-ticket.md', expected: {
        'text-overview': 'Issue summary', 'text-actions': 'Next steps',
        'text-decisions-risks': 'Risk', 'text-evidence': 'Evidence'
    } },
    { file: 'business-memo.md', expected: {
        'text-overview': 'Purpose', 'text-actions': 'Recommended actions',
        'text-decisions-risks': 'Risks and assumptions', 'text-evidence': 'Supporting details'
    } },
    { file: 'analysis-report.md', expected: {
        'text-overview': 'Executive summary', 'text-actions': 'Recommended actions',
        'text-decisions-risks': 'Limitations and risks', 'text-evidence': 'Findings'
    } }
];

test('prose guide is limited to plain text and Markdown documents', () => {
    assert.equal(supportsTextGuidance('markdown'), true);
    assert.equal(supportsTextGuidance('plaintext'), true);
    assert.equal(supportsTextGuidance('typescript'), false);
    assert.equal(supportsTextGuidance('markdown'), supportsTextGuidance('MARKDOWN'));
});

for (const sample of samples) {
    test(`prose guide finds work-specific sections in ${sample.file}`, () => {
        const text = fs.readFileSync(path.join(sampleRoot, sample.file), 'utf8');
        for (const readingCase of textReadingCases) {
            const targets = findTextTargets(text, readingCase);
            assert.ok(targets.length > 0, `No ${readingCase.id} targets`);
            assert.ok(targets[0].excerpt.includes(sample.expected[readingCase.id]),
                `${readingCase.id} did not rank its expected section first: ${targets[0].excerpt}`);
            assert.equal(text.slice(targets[0].start, targets[0].end).trim().length > 0, true);
        }
    });
}

test('unstructured lorem ipsum does not receive semantic-looking text recommendations', () => {
    const text = fs.readFileSync(path.join(sampleRoot, 'unstructured-lorem.md'), 'utf8');
    for (const readingCase of textReadingCases) {
        assert.deepEqual(findTextTargets(text, readingCase), [], readingCase.id);
    }
});

test('issue guidance ranks an explicit problem report over routine status text', () => {
    const text = [
        '# Weekly update',
        '',
        '## Routine status',
        'The release checklist is on schedule and the team finished the planned review.',
        '',
        '## Open issue',
        'The export fails after reconnecting and returns an error before writing the final record.',
        '',
        '## Next step',
        '- Reproduce the failure and record the result.'
    ].join('\n');
    const readingCase = textReadingCases.find(item => item.id === 'text-decisions-risks');
    const [target] = findTextTargets(text, readingCase);
    assert.ok(target);
    assert.match(target.excerpt, /Open issue/);
    assert.ok(target.evidence.some(item => /issue|failed|failure|error/i.test(item)));
});

test('action guidance recognizes plain-text headings and list structure', () => {
    const text = 'PROJECT NOTES\r\n\r\nNEXT STEPS:\r\n- Assign an owner\r\n- Due Friday\r\n';
    const readingCase = textReadingCases.find(item => item.id === 'text-actions');
    const [target] = findTextTargets(text, readingCase);
    assert.ok(target);
    assert.equal(target.firstLine, 2);
    assert.equal(target.lastLine, 4);
    assert.ok(target.evidence.some(item => item.startsWith('Heading:')));
    assert.ok(target.evidence.includes('2 list items'));
});
