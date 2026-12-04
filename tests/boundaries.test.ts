import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const SIM = join(__dirname, '..', 'src', 'sim');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
}

const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

describe('simulation import boundary', () => {
  const files = walk(SIM);

  it('finds the sim sources', () => {
    expect(files.length).toBeGreaterThan(2);
  });

  it('imports nothing from render/, ui/, game/ or React', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(IMPORT_RE)) {
        const spec = m[1] ?? m[2] ?? '';
        if (/(^|\/)(render|ui|game)(\/|$)/.test(spec) || /^react(-dom)?(\/|$)/.test(spec)) {
          offenders.push(`${relative(SIM, file)} → ${spec}`);
        }
        if (!spec.startsWith('.')) offenders.push(`${relative(SIM, file)} → external '${spec}'`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('uses no wall clock, global randomness or DOM', () => {
    const offenders: string[] = [];
    const banned = [/\bMath\.random\b/, /\bDate\.now\b/, /\bnew Date\b/, /\bwindow\./, /\bdocument\./, /\bperformance\./];
    for (const file of files) {
      const src = readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const re of banned) if (re.test(src)) offenders.push(`${relative(SIM, file)}: ${re}`);
    }
    expect(offenders).toEqual([]);
  });

  it('the ESLint rule rejects a sim file that imports the renderer', async () => {
    const eslint = new ESLint({ cwd: join(__dirname, '..') });
    const [result] = await eslint.lintText("import { Camera } from '../render/camera';\nexport const c = Camera;\n", {
      filePath: join(SIM, '__probe.ts'),
    });
    const ids = (result?.messages ?? []).map((m) => m.ruleId);
    expect(ids).toContain('no-restricted-imports');
  });

  it('the ESLint rule rejects Math.random in the sim', async () => {
    const eslint = new ESLint({ cwd: join(__dirname, '..') });
    const [result] = await eslint.lintText('export const r = Math.random();\n', { filePath: join(SIM, '__probe.ts') });
    const ids = (result?.messages ?? []).map((m) => m.ruleId);
    expect(ids).toContain('no-restricted-properties');
  });
});
