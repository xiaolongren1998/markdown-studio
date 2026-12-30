import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');
const resultsDir = path.join(repoRoot, 'benchmarks', 'results');
const vitestBin = path.join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs');

const args = process.argv.slice(2);
const enforce = args.includes('--enforce') || process.env.PERF_ENFORCE === '1';

const benchmarkFiles = [
  { input: 'benchmarks/editor-pipeline.bench.ts', output: 'editor-pipeline.json' },
  { input: 'benchmarks/search.bench.ts', output: 'search.json' },
  { input: 'benchmarks/features.bench.ts', output: 'features.json' },
];

fs.rmSync(resultsDir, { recursive: true, force: true });
fs.mkdirSync(resultsDir, { recursive: true });

for (const benchmark of benchmarkFiles) {
  const outputPath = path.join(resultsDir, benchmark.output);
  console.log(`\n=== Running ${benchmark.input} ===`);
  const result = spawnSync(
    process.execPath,
    [
      vitestBin,
      'bench',
      benchmark.input,
      '--reporter=json',
      `--outputFile=${outputPath}`,
    ],
    {
      cwd: repoRoot,
      stdio: 'inherit',
    },
  );
  if (result.error) {
    console.error(`Failed to run ${benchmark.input}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`${benchmark.input} exited with code ${result.status ?? 'unknown'}`);
    process.exit(result.status ?? 1);
  }
  if (!fs.existsSync(outputPath)) {
    console.error(`Missing benchmark report: ${outputPath}`);
    process.exit(1);
  }
}

const check = spawnSync(
  process.execPath,
  [
    path.join(scriptDir, 'check-benchmarks.mjs'),
    '--results',
    resultsDir,
    ...(enforce ? ['--enforce'] : []),
  ],
  {
    cwd: repoRoot,
    stdio: 'inherit',
  },
);
process.exit(check.status ?? 1);
