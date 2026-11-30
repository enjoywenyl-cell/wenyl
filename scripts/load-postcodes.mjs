// Usage : SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/load-postcodes.mjs data/postcodes/FR.txt ...
import { readFileSync } from 'node:fs';

const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis'); process.exit(1); }

for (const file of process.argv.slice(2)) {
  const seen = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const c = line.split('\t'); // pays, code, lieu, ..., lat (9), lng (10)
    if (c.length < 11) continue;
    const k = c[0] + '|' + c[1].replace(/\s/g, '').toUpperCase();
    if (!seen.has(k)) seen.set(k, { country: c[0], postcode: c[1].replace(/\s/g, '').toUpperCase(), lat: +c[9], lng: +c[10] });
  }
  const rows = [...seen.values()];
  for (let i = 0; i < rows.length; i += 1000) {
    const res = await fetch(`${url}/rest/v1/postcodes`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates' },
      body: JSON.stringify(rows.slice(i, i + 1000)),
    });
    if (!res.ok) { console.error(file, i, res.status, await res.text()); process.exit(1); }
  }
  console.log(`${file}: ${rows.length} codes`);
}
