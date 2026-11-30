// Usage : node scripts/switch-env.mjs test|beta  (lit .env.test ou .env.beta : SUPABASE_URL, SUPABASE_ANON_KEY, WEB_URL)
import { readFileSync, writeFileSync } from 'node:fs';

const env = process.argv[2];
if (!['test', 'beta'].includes(env)) { console.error('test|beta'); process.exit(1); }
const vars = Object.fromEntries(readFileSync(`.env.${env}`, 'utf8').split('\n').filter(Boolean).map(l => l.split('=').map(s => s.trim())));
const js = keys => keys.map(k => `export const ${k} = ${JSON.stringify(vars[k])};`).join('\n') + '\n';
writeFileSync('extension/lib/config.js', js(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'WEB_URL']));
writeFileSync('web/config.js', js(['SUPABASE_URL', 'SUPABASE_ANON_KEY']));
console.log(`config: ${env}`);
