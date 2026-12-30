#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

function printHelp() {
  console.log(`用法: node scripts/release/generate-checksums.mjs [--out <文件>] <文件或目录...>

为发布产物生成 SHA-256 校验和清单（每行格式: <sha256>  <文件名>）。
目录参数只收集该目录顶层的 .exe / .msi 文件。

选项:
  --out, --output <文件>  校验和输出路径，默认 SHA256SUMS.txt
  -h, --help              显示帮助`);
}

function parseArgs(argv) {
  let out = 'SHA256SUMS.txt';
  const inputs = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    }
    if (arg === '--out' || arg === '--output') {
      const value = argv[index + 1];
      if (!value) {
        throw new Error(`${arg} 缺少输出路径`);
      }
      out = value;
      index += 1;
      continue;
    }
    inputs.push(arg);
  }
  if (inputs.length === 0) {
    throw new Error('至少提供一个文件或目录参数（--help 查看用法）');
  }
  return { out, inputs };
}

async function collectFiles(inputPath) {
  const absolute = resolve(inputPath);
  const stats = await stat(absolute);
  if (stats.isFile()) {
    return [absolute];
  }
  if (!stats.isDirectory()) {
    throw new Error(`不是文件或目录: ${inputPath}`);
  }
  const entries = await readdir(absolute, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (/\.(exe|msi)$/i.test(entry.name)) {
      files.push(join(absolute, entry.name));
    }
  }
  if (files.length === 0) {
    throw new Error(`目录中没有 .exe / .msi 产物: ${inputPath}`);
  }
  return files;
}

function sha256File(filePath) {
  return new Promise((resolveHash, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolveHash(hash.digest('hex')));
  });
}

async function main() {
  const { out, inputs } = parseArgs(process.argv.slice(2));
  const files = [];
  for (const input of inputs) {
    files.push(...(await collectFiles(input)));
  }
  const seen = new Set();
  for (const file of files) {
    const name = basename(file);
    if (seen.has(name)) {
      throw new Error(`存在重名产物，无法生成无歧义校验和: ${name}`);
    }
    seen.add(name);
  }
  files.sort((left, right) => basename(left).localeCompare(basename(right), 'en'));

  const lines = [];
  for (const file of files) {
    const digest = await sha256File(file);
    lines.push(`${digest}  ${basename(file)}`);
  }
  const outPath = resolve(out);
  await writeFile(outPath, `${lines.join('\n')}\n`, 'utf8');
  console.log(`已写入 ${outPath}`);
  for (const line of lines) {
    console.log(line);
  }
}

main().catch((error) => {
  console.error(`生成校验和失败: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
