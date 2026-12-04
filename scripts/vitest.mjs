// Launches Vitest with a normalised working directory.
// On Windows a lower-case drive letter in the cwd (common in some terminals)
// makes Vitest load two copies of itself and every suite fails to register.
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const upperDrive = (p) => (process.platform === 'win32' && /^[a-z]:/.test(p) ? p.charAt(0).toUpperCase() + p.slice(1) : p);
const cwd = upperDrive(process.cwd());
const bin = join(cwd, 'node_modules', 'vitest', 'vitest.mjs');
const r = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(r.status ?? 1);
