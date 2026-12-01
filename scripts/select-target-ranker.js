const fs = require('node:fs');
const path = require('node:path');
const { parseTargetRankerModel } = require('../out/ai/targetRanker');

const root = path.join(__dirname, '..');
const defaultModelDirectory = path.join(root, 'out', 'ai', 'models');

function selectTargetRanker(source = process.env.BLOOM_TARGET_RANKER ?? 'heuristic',
    modelDirectory = defaultModelDirectory) {
    if (source !== 'heuristic' && source !== 'supervised') {
        throw new Error(`Unknown target ranker source "${source}". Choose heuristic or supervised.`);
    }
    const sourcePath = path.join(modelDirectory, `target-ranker.${source}.json`);
    const runtimePath = path.join(modelDirectory, 'target-ranker.json');
    if (!fs.existsSync(sourcePath)) {
        throw new Error(`Requested ${source} target ranker is missing: ${sourcePath}`);
    }
    const model = parseTargetRankerModel(JSON.parse(fs.readFileSync(sourcePath, 'utf8')));
    const validMode = source === 'supervised' ?
        model.trainingMode === 'human-supervised' || model.trainingMode === 'mixed-feedback' :
        model.trainingMode === 'heuristic-distillation';
    if (!validMode) {
        throw new Error(`Requested ${source} target ranker has training mode "${model.trainingMode}".`);
    }
    fs.copyFileSync(sourcePath, runtimePath);
    console.log(`Selected ${source} target ranker for runtime: ${runtimePath}`);
    return runtimePath;
}

if (require.main === module) {
    try {
        selectTargetRanker();
    } catch (error) {
        console.error(`Target ranker selection stopped: ${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { selectTargetRanker };
