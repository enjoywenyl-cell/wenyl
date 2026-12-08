// Génère les templates Supabase Auth (à coller dans Authentication → Emails → Templates)
// et un aperçu de tous les e-mails : node scripts/emails.mjs [url du site]
import { writeFileSync, mkdirSync } from 'node:fs';
import { authTemplate, notifyEmail, LANGS, layout, COPY } from '../supabase/functions/notify/email.js';

const home = process.argv[2] ?? 'https://wenyl.app';
mkdirSync('supabase/templates', { recursive: true });
for (const [kind, file] of [['welcome', 'confirm-signup'], ['magic', 'magic-link']]) {
  const t = authTemplate(kind, home);
  writeFileSync(`supabase/templates/${file}.html`, t.html);
  writeFileSync(`supabase/templates/${file}.subject.txt`, t.subject + '\n');
}

// Aperçu : chaque e-mail dans un iframe, langue choisie par ?lang=fr (défaut fr).
const demo = { seller: 'CristinaRecords', url: `${home}/o/48FAV9EA`, home, amount: '23,40 €', time: 'mar. 9, 21:00' };
const frames = {};
for (const lang of LANGS) {
  frames[lang] = ['request', 'accepted', 'closed', 'arrived', 'message'].map(k => [k, notifyEmail(k, lang, demo)]);
  for (const k of ['welcome', 'magic']) {
    const c = COPY[lang][k];
    frames[lang].push([k, { subject: c.subject.replace('{code}', '482913'), ...layout({ lang, ...c, box: { big: '482913', note: c.boxNote, mono: true }, url: home, home }) }]);
  }
}
const page = `<!doctype html><meta charset="utf-8"><title>Wenyl · e-mails</title><body style="margin:0;font:14px system-ui;background:#ddd">
<div style="padding:12px;position:sticky;top:0;background:#141414;color:#fff;z-index:1">${LANGS.map(l => `<a style="color:#fff;margin-right:12px" href="?lang=${l}">${l}</a>`).join('')}</div>
<div id="g" style="display:flex;flex-wrap:wrap;gap:16px;padding:16px"></div>
<script>const F=${JSON.stringify(frames)};const lang=new URLSearchParams(location.search).get('lang')||'fr';
for(const [k,e] of F[lang]){const d=document.createElement('div');d.innerHTML='<b>'+k+'</b> · '+e.subject.replace(/</g,'&lt;');const f=document.createElement('iframe');f.srcdoc=e.html;f.style.cssText='display:block;width:600px;height:900px;border:0;margin-top:6px';d.appendChild(f);g.appendChild(d)}</script>`;
writeFileSync('docs/emails-preview.html', page);
console.log('supabase/templates/* et docs/emails-preview.html écrits');
