import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function assertTestCliWorkspace(workdir: string) {
  const config = JSON.parse(readFileSync(join(workdir, 'supabase', 'config.jsonc'), 'utf8'));
  if (config.project_id !== 'xmas-codex-tests' || config.api?.port !== 56321 || config.db?.port !== 56322) {
    throw new Error('Unexpected Supabase test project or ports');
  }
  // The traditional CLI backend uses project_id, not the experimental --stack flag.
  // Refuse local dotenv/config overrides rather than allowing a hidden target change.
  for (const directory of [workdir, join(workdir, 'supabase')]) {
    for (const name of readdirSync(directory)) {
      if (/^\.env($|\.)/.test(name) || /^config\.(toml|json)$/.test(name)) {
        throw new Error('Unexpected environment/config override in Supabase test workspace');
      }
    }
  }
}
