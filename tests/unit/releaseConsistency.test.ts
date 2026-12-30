import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/configs/appInfo';

const ROOT = resolve(__dirname, '../..');

function readJson(relativePath: string): { version?: string } {
  return JSON.parse(readFileSync(resolve(ROOT, relativePath), 'utf8')) as { version?: string };
}

describe('release version consistency', () => {
  it('keeps package.json, Cargo.toml, tauri.conf.json and APP_VERSION aligned', () => {
    const packageVersion = readJson('package.json').version;
    const tauriVersion = readJson('src-tauri/tauri.conf.json').version;
    const cargoSource = readFileSync(resolve(ROOT, 'src-tauri/Cargo.toml'), 'utf8');
    const cargoVersion = /^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m.exec(cargoSource)?.[1];

    expect(packageVersion).toBeTruthy();
    expect(tauriVersion).toBe(packageVersion);
    expect(cargoVersion).toBe(packageVersion);
    expect(APP_VERSION).toBe(packageVersion);
  });

  it('uses APP_VERSION instead of hardcoded versions in about dialogs', () => {
    const sources = [
      readFileSync(resolve(ROOT, 'src/components/dialogs/ShortcutsDialog.tsx'), 'utf8'),
      readFileSync(resolve(ROOT, 'src/components/dialogs/SettingsDialog.tsx'), 'utf8'),
    ];

    for (const source of sources) {
      expect(source).toContain('APP_VERSION');
      expect(source).not.toMatch(/v0\.1\.\d/);
    }
  });
});
