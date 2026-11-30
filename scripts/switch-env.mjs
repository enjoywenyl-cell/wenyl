// Usage : node scripts/switch-env.mjs test|beta  (lit .env.test ou .env.beta : SUPABASE_URL, SUPABASE_ANON_KEY, WEB_URL)
import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv, missingEnv } from '../shared/env.js';

const env = process.argv[2];
if (!['test', 'beta'].includes(env)) { console.error('test|beta'); process.exit(1); }
const vars = parseEnv(readFileSync(`.env.${env}`, 'utf8'));
const missing = missingEnv(vars, ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'WEB_URL']);
if (missing.length) { console.error(`.env.${env}: missing ${missing.join(', ')}`); process.exit(1); }
const js = keys => keys.map(k => `export const ${k} = ${JSON.stringify(vars[k])};`).join('\n') + '\n';
writeFileSync('extension/lib/config.js', js(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'WEB_URL']));
writeFileSync('web/config.js', js(['SUPABASE_URL', 'SUPABASE_ANON_KEY']));
console.log(`config: ${env}`);
