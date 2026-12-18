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

// Barres par jour + courbe du cumul (échelle de droite). rows = [{ d, n }], base = total avant la période.
function chart(rows, base, label) {
  const W = 900, H = 260, L = 34, R = 44, T = 12, B = 26, w = W - L - R, h = H - T - B;
  let cum = base;
  const pts = rows.map(r => (cum += r.n));
  const maxBar = Math.max(1, ...rows.map(r => r.n)), maxCum = Math.max(1, ...pts);
  const bw = w / rows.length, x = i => L + i * bw;
  const bars = rows.map((r, i) => r.n ? `<rect x="${x(i) + 1}" y="${T + h - (r.n / maxBar) * h}" width="${Math.max(1, bw - 2)}" height="${(r.n / maxBar) * h}" fill="#E8452C"><title>${r.d} · ${r.n}</title></rect>` : '').join('');
  const line = pts.map((v, i) => `${(x(i) + bw / 2).toFixed(1)},${(T + h - (v / maxCum) * h).toFixed(1)}`).join(' ');
  const ticks = rows.map((r, i) => i % Math.ceil(rows.length / 8) === 0
    ? `<text x="${x(i)}" y="${H - 8}">${new Date(r.d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</text>` : '').join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
    <line x1="${L}" x2="${W - R}" y1="${T + h}" y2="${T + h}" stroke="#141414"/>
    <text x="0" y="${T + 10}">${maxBar}</text><text x="${W - R + 6}" y="${T + 10}">${maxCum}</text><text x="${W - R + 6}" y="${T + h}">0</text>
    ${bars}<polyline points="${line}" fill="none" stroke="#1660D8" stroke-width="2.5"/>${ticks}</svg>
    <div class="legend"><span><i style="background:#E8452C"></i>par jour (échelle de gauche)</span><span><i style="background:#1660D8"></i>cumul (échelle de droite)</span></div>`;
}

let range = 30, places = null;
// Carte OpenStreetMap : un cercle par code postal (inscrits) et par station (commandes), rayon selon le nombre.
async function drawMap(p) {
  const L = await import('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet-src.esm.js');
  const map = L.map('map');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
  const pts = [];
  const dot = (x, color, label) => {
    if (x.lat == null) return;
    pts.push([x.lat, x.lng]);
    L.circleMarker([x.lat, x.lng], { radius: 5 + Math.sqrt(x.n) * 4, color, fillColor: color, fillOpacity: .45, weight: 2 }).bindTooltip(label).addTo(map);
  };
  p.users.forEach(u => dot(u, '#E8452C', `${u.postcode ?? '?'} · ${u.n} inscrit(s)`));
  p.orders.forEach(o => dot(o, '#1660D8', `Ⓜ ${o.place} · ${o.n} commande(s), ${o.active} en cours`));
  pts.length ? map.fitBounds(pts, { padding: [30, 30], maxZoom: 13 }) : map.setView([48.8566, 2.3522], 11);
}
async function render() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return signIn();
  const { data: s, error } = await sb.rpc('admin_stats');
  if (error) { say(error.message === 'not_allowed' ? 'Ce compte n’est pas admin.' : 'Erreur : ' + error.message); return; }
  if (!s.days) { say('Applique la migration 0018 pour les graphes.'); }
  places ??= (await sb.rpc('admin_places')).data;
  const o = s.orders, m = s.members;
  const days = (s.days ?? []).slice(-range);
  const skipped = (s.days ?? []).slice(0, -range);
  const signBase = (s.users_before ?? 0) + skipped.reduce((a, r) => a + r.signups, 0);
  // Paiements avant la période : total moins ceux des 90 j, puis moins ceux écartés par le filtre.
  const pay90 = (s.days ?? []).reduce((a, r) => a + r.payments, 0);
  const payBase = (s.payments?.count ?? 0) - pay90 + skipped.reduce((a, r) => a + r.payments, 0);
  const sum = k => days.reduce((a, r) => a + r[k], 0);
  const amounts = Object.entries(s.payments?.amounts ?? {});
  // Entonnoir anonyme de l'extension (migration 0021) : où décrochent les installations.
  const f = (await sb.rpc('admin_funnel', { p_days: range })).data ?? {};
  const STEPS = [['install', 'installations'], ['popup', 'popup ouverte'], ['email', 'e-mail saisi'], ['verified', 'code validé'], ['profile', 'profil rempli']];
  const funnel = STEPS.map(([k, label], i) => tile(f[k] ?? 0, `${label}${i && f[STEPS[i - 1][0]] ? ` · ${Math.round(100 * (f[k] ?? 0) / f[STEPS[i - 1][0]])} %` : ''}`)).join('');
  app.innerHTML = `
    <div class="tabs7">${[7, 30, 90].map(n => `<button data-range="${n}" aria-pressed="${n === range}">${n} j</button>`).join('')}</div>
    <h2>Entonnoir de l’extension (${range} j)</h2><div class="grid">${funnel}</div>
    <h2>Chiffres clés</h2><div class="grid">${tile(s.users.total, 'comptes')}${tile(sum('signups'), `inscrits sur ${range} j`)}
      ${tile(s.payments?.count, 'paiements de parts')}${tile(sum('payments'), `paiements sur ${range} j`)}
      ${amounts.map(([cur, c]) => tile(money(c, cur), `payé entre membres (${cur})`)).join('') || tile(money(0, 'EUR'), 'payé entre membres')}
      ${tile(money(0, 'EUR'), 'CA Wenyl (beta gratuite)')}
      ${Object.entries(s.savings).map(([cur, c]) => tile(money(c, cur), `port économisé (${cur})`)).join('')}</div>
    <div class="two">
      <div><h2>Nouveaux inscrits</h2><div class="card">${chart(days.map(r => ({ d: r.d, n: r.signups })), signBase, 'Nouveaux inscrits par jour')}</div></div>
      <div><h2>Paiements de parts</h2><div class="card">${chart(days.map(r => ({ d: r.d, n: r.payments })), payBase, 'Paiements par jour')}</div></div>
    </div>
    <h2>Localisations</h2>
    ${places ? `<div class="two"><div class="card" style="padding:0"><div id="map"></div>
      <div class="legend" style="padding:8px"><span><i style="background:#E8452C"></i>inscrits (par code postal)</span><span><i style="background:#1660D8"></i>commandes (par station)</span></div></div>
      <div class="card"><table><tr><th>Code postal</th><th>Inscrits</th></tr>${places.users.slice(0, 15).map(u => `<tr><td>${esc(u.country)} ${esc(u.postcode ?? '?')}</td><td>${u.n}</td></tr>`).join('')}</table>
      <table><tr><th>Station</th><th>Commandes</th><th>En cours</th></tr>${places.orders.slice(0, 15).map(o => `<tr><td>${esc(o.place)}</td><td>${o.n}</td><td>${o.active}</td></tr>`).join('')}</table></div></div>`
      : '<div class="card"><span class="muted">Applique la migration 0019 pour la carte.</span></div>'}
    <h2>Utilisateurs</h2><div class="grid">${tile(s.users.discogs, 'avec pseudo Discogs')}${tile(s.users.located, 'avec position')}${tile(s.users.new7, 'nouveaux sur 7 j')}</div>
    <h2>Commandes</h2><div class="grid">${tile(s.orders7, 'ouvertes sur 7 j')}
      ${Object.entries(STATUS).map(([k, l]) => tile(o[k], l)).join('')}${tile(s.avg_members, 'membres par commande passée')}</div>
    <h2>Participants</h2><div class="grid">${tile(m.requested, 'en attente')}${tile(m.accepted, 'acceptés')}${tile(m.paid, 'ont payé')}
      ${tile(m.handed, 'remis')}${tile(m.not_collected, 'non récupérés')}${tile((m.withdrawn ?? 0) + (m.removed ?? 0), 'retirés')}</div>
    <div class="two">
      <div><h2>Avis (${s.feedback.length})</h2>
      <div class="card"><table>${s.feedback.map(f => `<tr><td>${day(f.created_at)}</td><td>${esc(f.username ?? f.email)}</td>
        <td>${esc(f.body)}</td><td class="muted">${esc(Object.values(f.context ?? {}).filter(Boolean).join(' · '))}</td></tr>`).join('') || '<tr><td>Aucun avis</td></tr>'}</table></div></div>
      <div><h2>Dernières commandes</h2>
      <div class="card"><table>${s.recent.map(r => `<tr><td>${day(r.created_at)}</td><td><a href="/o/${esc(r.code)}">${esc(r.seller)}</a></td>
        <td>${esc(r.organiser)}</td><td>Ⓜ ${esc(r.station)}</td><td>${STATUS[r.status] ?? r.status}</td><td>${r.members} membre(s)</td></tr>`).join('')}</table></div></div>
    </div>`;
  if (places) drawMap(places);
  app.querySelectorAll('[data-range]').forEach(b => { b.onclick = () => { range = +b.dataset.range; render(); }; });
}
render();
