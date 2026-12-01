const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { selectTargetRanker } = require('./select-target-ranker');

const scriptDirectory = __dirname;

function runDistillation(runScript = scriptPath => {
    const result = spawnSync(process.execPath, [scriptPath], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Heuristic distillation failed with exit code ${result.status}.`);
}) {
    runScript(path.join(scriptDirectory, 'distill-target-ranker.js'));
}

function buildTargetRanker(source = process.env.BLOOM_TARGET_RANKER ?? 'heuristic', options = {}) {
    if (source !== 'heuristic' && source !== 'supervised') {
        throw new Error(`Unknown target ranker source "${source}". Choose heuristic or supervised.`);
    }
    if (source === 'heuristic') runDistillation(options.runDistillation);
    return selectTargetRanker(source, options.modelDirectory);
}

if (require.main === module) {
    try {
        buildTargetRanker();
    } catch (error) {
        console.error(`Target ranker build stopped: ${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { buildTargetRanker };
