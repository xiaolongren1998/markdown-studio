import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..', '..');

const args = process.argv.slice(2);
let resultsDir = path.join(repoRoot, 'benchmarks', 'results');
let baselinePath = path.join(repoRoot, 'benchmarks', 'baselines.json');
let enforce = false;

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--results') {
    resultsDir = path.resolve(args[index + 1] ?? resultsDir);
    index += 1;
  } else if (arg === '--baseline') {
    baselinePath = path.resolve(args[index + 1] ?? baselinePath);
    index += 1;
  } else if (arg === '--enforce') {
    enforce = true;
  } else if (arg === '--help' || arg === '-h') {
    console.log(
      'Usage: node scripts/perf/check-benchmarks.mjs [--results <dir>] [--baseline <file>] [--enforce]',
    );
    process.exit(0);
  }
}

const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
const baselineBenchmarks = baseline.benchmarks ?? {};

if (!fs.existsSync(resultsDir)) {
  console.error(`Benchmark results directory not found: ${resultsDir}`);
  process.exit(1);
}

const reportFiles = fs
  .readdirSync(resultsDir)
  .filter((file) => file.endsWith('.json') && file !== 'summary.json')
  .sort();

if (reportFiles.length === 0) {
  console.error(`No benchmark JSON reports found in ${resultsDir}`);
  process.exit(1);
}

const measured = new Map();
let failedReports = 0;

for (const file of reportFiles) {
  const reportPath = path.join(resultsDir, file);
  let report;
  try {
    report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  } catch (error) {
    console.error(`Failed to parse ${file}: ${error.message}`);
    failedReports += 1;
    continue;
  }
  if (report.success === false || (report.numFailedTests ?? 0) > 0) {
    failedReports += 1;
    console.error(`::error title=Benchmark run failed::${file} reported failing tests`);
  }
  for (const testResult of report.testResults ?? []) {
    for (const assertion of testResult.assertionResults ?? []) {
      for (const benchmark of assertion.benchmarks ?? []) {
        for (const task of benchmark.tasks ?? []) {
          const latency = task.latency ?? {};
          measured.set(task.name, {
            name: task.name,
            report: file,
            p50Ms: Number(latency.p50 ?? latency.mean ?? 0),
            meanMs: Number(latency.mean ?? 0),
            p99Ms: Number(latency.p99 ?? 0),
            rme: Number(latency.rme ?? 0),
          });
        }
      }
    }
  }
}

const rows = [];
const violations = [];
const warnings = [];
const measuredNames = new Set(measured.keys());

for (const [name, config] of Object.entries(baselineBenchmarks)) {
  const sample = measured.get(name);
  if (!sample) {
    violations.push(`missing result for "${name}"`);
    continue;
  }
  measuredNames.delete(name);
  const budgetMs = Number(config.budgetMs);
  const referenceP50Ms = Number(config.referenceP50Ms);
  const overBudget = Number.isFinite(budgetMs) && sample.p50Ms > budgetMs;
  const ratio =
    Number.isFinite(referenceP50Ms) && referenceP50Ms > 0
      ? sample.p50Ms / referenceP50Ms
      : null;
  rows.push({
    ...sample,
    budgetMs,
    referenceP50Ms,
    ratio,
    status: overBudget ? 'over-budget' : 'ok',
  });
  if (overBudget) {
    const message = `${name}: p50 ${sample.p50Ms.toFixed(3)}ms exceeds budget ${budgetMs}ms (reference ${referenceP50Ms}ms, ${ratio?.toFixed(2) ?? 'n/a'}x)`;
    violations.push(message);
  }
}

for (const name of measuredNames) {
  const sample = measured.get(name);
  warnings.push(`unbaselined benchmark result "${name}" (add it to ${path.basename(baselinePath)})`);
  rows.push({
    ...sample,
    budgetMs: null,
    referenceP50Ms: null,
    ratio: null,
    status: 'unbaselined',
  });
}

const statusLabel = (status) => {
  if (status === 'ok') return 'OK';
  if (status === 'over-budget') return 'OVER BUDGET';
  return 'UNBASELINED';
};

const formatMs = (value) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? '-'
    : value.toFixed(3);

const markdown = [
  '# Performance benchmark report',
  '',
  `- Baseline: \`${path.relative(repoRoot, baselinePath).replaceAll('\\', '/')}\``,
  `- Captured at: ${baseline.capturedAt ?? 'unknown'}`,
  `- Reports: ${reportFiles.map((file) => `\`${file}\``).join(', ')}`,
  `- Mode: ${enforce ? 'enforce' : 'warn-only'}`,
  '',
  '| Benchmark | p50 (ms) | mean (ms) | p99 (ms) | Reference p50 | Budget | Ratio | Status |',
  '|---|---:|---:|---:|---:|---:|---:|---|',
  ...rows.map(
    (row) =>
      `| ${row.name.replaceAll('|', '\\|')} | ${formatMs(row.p50Ms)} | ${formatMs(row.meanMs)} | ${formatMs(row.p99Ms)} | ${formatMs(row.referenceP50Ms)} | ${formatMs(row.budgetMs)} | ${row.ratio === null ? '-' : `${row.ratio.toFixed(2)}x`} | ${statusLabel(row.status)} |`,
  ),
  '',
].join('\n');

fs.mkdirSync(resultsDir, { recursive: true });
fs.writeFileSync(path.join(resultsDir, 'summary.md'), markdown, 'utf8');
fs.writeFileSync(
  path.join(resultsDir, 'summary.json'),
  JSON.stringify(
    {
      enforce,
      baseline: path.relative(repoRoot, baselinePath).replaceAll('\\', '/'),
      capturedAt: baseline.capturedAt ?? null,
      reports: reportFiles,
      failedReports,
      violations,
      warnings,
      rows,
    },
    null,
    2,
  ),
  'utf8',
);

if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`, 'utf8');
}

console.log(markdown);

for (const message of warnings) {
  console.warn(`::warning title=Performance benchmark::${message}`);
}
for (const message of violations) {
  console.warn(`::warning title=Performance budget::${message}`);
}

if (failedReports > 0) {
  console.error(`Benchmark reports failed: ${failedReports}`);
  process.exit(1);
}
if (violations.length > 0) {
  console.warn(`Performance budget warnings: ${violations.length}`);
  if (enforce) {
    console.error('Performance budget enforcement failed.');
    process.exit(1);
  }
}
console.log(`Performance check complete: ${rows.length} benchmarks, ${violations.length} warning(s).`);
