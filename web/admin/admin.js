// Tableau de suivi beta : réservé aux comptes de la table admins (migration 0017).
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const app = document.getElementById('app');
const say = s => { document.getElementById('msg').textContent = s; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = (c, cur) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: cur }).format(c / 100);
const day = d => new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const tile = (n, label) => `<div class="card"><b>${n ?? 0}</b><span class="muted">${label}</span></div>`;
const STATUS = { open: 'ouvertes', closed: 'clôturées', ordered: 'commandées', arrived: 'arrivées', done: 'terminées', cancelled: 'annulées' };

function signIn() {
  app.innerHTML = `<div class="card em"><input id="email" type="email" placeholder="email" autocomplete="email">
    <button id="send">Recevoir un lien</button></div>`;
  document.getElementById('send').onclick = async () => {
    const { error } = await sb.auth.signInWithOtp({ email: document.getElementById('email').value.trim(),
      options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false } });
    say(error ? 'Erreur : ' + error.message : 'Lien envoyé, ouvre-le dans ce navigateur.');
  };
}

async function render() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return signIn();
  const { data: s, error } = await sb.rpc('admin_stats');
  if (error) { say(error.message === 'not_allowed' ? 'Ce compte n’est pas admin.' : 'Erreur : ' + error.message); return; }
  const o = s.orders, m = s.members;
  const max = Math.max(1, ...s.weeks.map(w => w.orders));
  app.innerHTML = `
    <h2>Utilisateurs</h2><div class="grid">${tile(s.users.total, 'comptes')}${tile(s.users.discogs, 'avec pseudo Discogs')}
      ${tile(s.users.located, 'avec position')}${tile(s.users.new7, 'nouveaux sur 7 j')}</div>
    <h2>Commandes</h2><div class="grid">${tile(s.orders7, 'ouvertes sur 7 j')}
      ${Object.entries(STATUS).map(([k, l]) => tile(o[k], l)).join('')}${tile(s.avg_members, 'membres par commande passée')}</div>
    <h2>Participants</h2><div class="grid">${tile(m.requested, 'en attente')}${tile(m.accepted, 'acceptés')}${tile(m.paid, 'ont payé')}
      ${tile(m.handed, 'remis')}${tile(m.not_collected, 'non récupérés')}${tile((m.withdrawn ?? 0) + (m.removed ?? 0), 'retirés')}</div>
    <h2>Port économisé</h2><div class="grid">${Object.entries(s.savings).map(([cur, c]) => tile(money(c, cur), cur)).join('') || tile(0, 'pas encore')}</div>
    <h2>Commandes ouvertes par semaine</h2>
    <div class="card"><div class="wk">${s.weeks.map(w => `<i title="${w.week} · ${w.orders}" style="height:${(w.orders / max) * 100}%"></i>`).join('')}</div></div>
    <h2>Avis (${s.feedback.length})</h2>
    <div class="card"><table>${s.feedback.map(f => `<tr><td>${day(f.created_at)}</td><td>${esc(f.username ?? f.email)}</td>
      <td>${esc(f.body)}</td><td class="muted">${esc(Object.values(f.context ?? {}).filter(Boolean).join(' · '))}</td></tr>`).join('') || '<tr><td>Aucun avis</td></tr>'}</table></div>
    <h2>Dernières commandes</h2>
    <div class="card"><table>${s.recent.map(r => `<tr><td>${day(r.created_at)}</td><td><a href="/o/${esc(r.code)}">${esc(r.seller)}</a></td>
      <td>${esc(r.organiser)}</td><td>Ⓜ ${esc(r.station)}</td><td>${STATUS[r.status] ?? r.status}</td><td>${r.members} membre(s)</td></tr>`).join('')}</table></div>`;
}
render();
