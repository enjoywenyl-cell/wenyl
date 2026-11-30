import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv, missingEnv } from './env.js';

test('parseEnv', () => {
  const v = parseEnv('# commentaire\r\n\r\nSUPABASE_URL = https://x.supabase.co\r\nSUPABASE_ANON_KEY="ab=c=="\nWEB_URL=\'https://wenyl.app\'\nODD="x\n');
  assert.deepEqual(v, { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'ab=c==', WEB_URL: 'https://wenyl.app', ODD: '"x' });
});

test('missingEnv', () => {
  assert.deepEqual(missingEnv(parseEnv('SUPABASE_URL=a\nWEB_URL=\n'), ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'WEB_URL']), ['SUPABASE_ANON_KEY', 'WEB_URL']);
});
