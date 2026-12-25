/**
 * Repo hygiene guard (PRODUCTION.md Phase 0 / R14).
 *
 * Fails if emitted `.js` files appear beside TypeScript sources under
 * backend/src, backend/test, or backend/drizzle.config.js. A stale .js can
 * shadow its .ts at resolution time, so production could silently run old code.
 *
 * Run: bun run verify:hygiene
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');
const roots = ['backend/src', 'backend/test'];
const extraForbidden = ['backend/drizzle.config.js'];
const hits: string[] = [];

function walk(dir: string) {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (name === 'node_modules' || name === 'dist') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name.endsWith('.js')) hits.push(relative(root, full));
  }
}

for (const r of roots) walk(join(root, r));
for (const f of extraForbidden) {
  try {
    statSync(join(root, f));
    hits.push(f);
  } catch {
    /* expected: absent */
  }
}

if (hits.length > 0) {
  console.error('✗ emitted JS beside TS sources (delete them; tsc is noEmit):');
  for (const h of hits) console.error(`  - ${h}`);
  process.exit(1);
}
console.log('✓ no emitted JS beside TS sources');
