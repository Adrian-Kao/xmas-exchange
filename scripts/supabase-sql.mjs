import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = join(root, 'supabase', 'migrations');
const migrations = readdirSync(dir).filter(name => /^\d+_[\w-]+\.sql$/.test(name)).sort();
if (!migrations.length) throw new Error('No SQL migrations found');
const sql = migrations.map(name => '-- ' + name + '\n' + readFileSync(join(dir, name), 'utf8').trim()).join('\n\n');
mkdirSync(join(root, '.context'), { recursive: true });
writeFileSync(join(root, '.context', 'supabase-init.sql'),
  `-- Fresh Supabase project only. Review before running in SQL Editor.\nbegin;\n\n${sql}\n\nnotify pgrst, 'reload schema';\ncommit;\n`);
console.log(`Prepared .context/supabase-init.sql from ${migrations.length} migrations for a new project. No database connection was made.`);
