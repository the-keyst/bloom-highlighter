const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { selectTargetRanker } = require('../scripts/select-target-ranker');
const { buildTargetRanker } = require('../scripts/build-target-ranker');

const model = trainingMode => ({
    schemaVersion: 1,
    featureVersion: 2,
    algorithm: 'sparse-logistic-regression',
    trainingMode,
    bias: 0,
    weights: { 'case:debug-behavior': 0.3 }
});

test('model selection copies an explicit supervised model without altering its source', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bloom-ranker-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const supervisedPath = path.join(directory, 'target-ranker.supervised.json');
    const supervised = `${JSON.stringify(model('human-supervised'), null, 2)}\n`;
    fs.writeFileSync(supervisedPath, supervised);

    const runtimePath = selectTargetRanker('supervised', directory);

    assert.equal(fs.readFileSync(runtimePath, 'utf8'), supervised);
    assert.equal(fs.readFileSync(supervisedPath, 'utf8'), supervised);
});

test('default heuristic selection leaves supervised artifacts untouched', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bloom-ranker-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const heuristicPath = path.join(directory, 'target-ranker.heuristic.json');
    const supervisedPath = path.join(directory, 'target-ranker.supervised.json');
    const heuristic = `${JSON.stringify(model('heuristic-distillation'), null, 2)}\n`;
    const supervised = `${JSON.stringify(model('mixed-feedback'), null, 2)}\n`;
    fs.writeFileSync(heuristicPath, heuristic);
    fs.writeFileSync(supervisedPath, supervised);

    const runtimePath = selectTargetRanker('heuristic', directory);

    assert.equal(fs.readFileSync(runtimePath, 'utf8'), heuristic);
    assert.equal(fs.readFileSync(supervisedPath, 'utf8'), supervised);
});

test('mixed-feedback supervised artifacts remain explicitly identifiable at runtime', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bloom-ranker-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const mixed = `${JSON.stringify(model('mixed-feedback'))}\n`;
    fs.writeFileSync(path.join(directory, 'target-ranker.supervised.json'), mixed);
    const runtimePath = selectTargetRanker('supervised', directory);
    assert.equal(JSON.parse(fs.readFileSync(runtimePath, 'utf8')).trainingMode, 'mixed-feedback');
});

test('selection fails explicitly for a missing or misclassified artifact', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bloom-ranker-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    assert.throws(() => selectTargetRanker('supervised', directory), /is missing/);
    fs.writeFileSync(path.join(directory, 'target-ranker.supervised.json'),
        JSON.stringify(model('heuristic-distillation')));
    assert.throws(() => selectTargetRanker('supervised', directory), /training mode/);
});

test('supervised packaging selects the trained artifact without running heuristic distillation', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bloom-ranker-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const supervised = `${JSON.stringify(model('human-supervised'))}\n`;
    fs.writeFileSync(path.join(directory, 'target-ranker.supervised.json'), supervised);
    const runtimePath = buildTargetRanker('supervised', {
        modelDirectory: directory,
        runDistillation: () => { throw new Error('Should not distill a supervised build.'); }
    });
    assert.equal(fs.readFileSync(runtimePath, 'utf8'), supervised);
});

test('heuristic packaging distills to its separate artifact before selection', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bloom-ranker-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    let distillationRan = false;
    const runtimePath = buildTargetRanker('heuristic', {
        modelDirectory: directory,
        runDistillation: () => {
            distillationRan = true;
            fs.writeFileSync(path.join(directory, 'target-ranker.heuristic.json'),
                `${JSON.stringify(model('heuristic-distillation'))}\n`);
        }
    });
    assert.equal(distillationRan, true);
    assert.equal(JSON.parse(fs.readFileSync(runtimePath, 'utf8')).trainingMode, 'heuristic-distillation');
});
