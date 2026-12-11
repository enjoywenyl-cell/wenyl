import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { notifyEmail } from './email.js';

const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sb = createClient(Deno.env.get('SUPABASE_URL')!, KEY);
const WEB = Deno.env.get('WEB_URL')!;
const FROM = Deno.env.get('EMAIL_FROM'); // ex. « Wenyl <orders@wenyl.app> », domaine vérifié chez Resend
const LOCALES: Record<string, string> = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };

type Order = { station?: string | null; id: string; organiser: string; seller: string; code: string; currency: string; status: string;
  closed_at: string | null; dues_at: string | null; closes_at: string | null; tz: string | null };

async function emailOf(userId: string) {
  const { data } = await sb.auth.admin.getUserById(userId);
  const { data: p } = await sb.from('profiles').select('lang').eq('id', userId).single();
  return { email: data.user?.email, lang: p?.lang ?? 'en' };
}

// Contenu toujours relu en base (order, due) ; jamais celui du webhook.
type Due = { due_cents: number | null; ship_cents: number | null; solo_ship_cents: number | null };

async function send(userId: string, kind: string, order: Order, due?: Due) {
  if (!FROM) { console.error('notify: EMAIL_FROM manquant, email non envoyé'); return; }
  const { email, lang } = await emailOf(userId);
  if (!email) return;
  const loc = LOCALES[lang] ?? LOCALES.en;
  let amount: string | undefined, time: string | undefined, solo: string | undefined, saved: string | undefined;
  const fmt = (c: number) => new Intl.NumberFormat(loc, { style: 'currency', currency: order.currency }).format(c / 100);
  if (kind === 'closed' && due?.solo_ship_cents != null && due.ship_cents != null && due.solo_ship_cents > due.ship_cents) {
    solo = fmt(due.solo_ship_cents); saved = fmt(due.solo_ship_cents - due.ship_cents);
  }
  // Heures dans le fuseau de la commande (celui de l'organisateur, donc du quartier de remise).
  const timeZone = order.tz ?? 'Europe/Paris';
  if (kind === 'closed' && due?.due_cents != null && order.dues_at) {
    amount = fmt(due.due_cents);
    time = new Date(new Date(order.dues_at).getTime() + 6 * 3600e3)
      .toLocaleString(loc, { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone });
  }
  if (['reminder', 'postponed'].includes(kind) && order.closes_at) {
    time = new Date(order.closes_at).toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short', timeZone });
  }
  // Calcul des parts : dans le panier Discogs de l'organisateur (le panneau s'y ouvre).
  const url = ['autoClosed', 'duesReminder'].includes(kind) ? `https://www.discogs.com/sell/cart/#wenyl=${order.code}`
    : kind === 'cancelled' ? WEB : `${WEB}/o/${order.code}`;
  const { subject, html, text } = notifyEmail(kind, lang, { seller: order.seller, url, home: WEB, amount, time, station: order.station, solo, saved });
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: email, subject, html, text }),
  });
  if (!res.ok) throw new Error(`resend ${res.status} ${await res.text()}`);
}

const orderById = async (id: string) =>
  (await sb.from('open_orders').select('id, organiser, seller, code, currency, status, closed_at, dues_at, closes_at, tz, station').eq('id', id).single()).data as Order | null;

async function sendAll(jobs: Promise<unknown>[]) {
  for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') console.error('notify', r.reason);
}

// Secret partagé avec les triggers (migration 0006), lu une fois par instance.
let SECRET: string | undefined;
const secret = async () => SECRET ??= (await sb.rpc('notify_secret')).data || undefined;

// Appelée par les webhooks de base (table, type, record, old_record), avec le secret notify_secret.
Deno.serve(async req => {
  const s = await secret();
  if (!s || req.headers.get('Authorization') !== `Bearer ${s}`) return new Response('unauthorized', { status: 401 });
  try {
    const { table, type, record, old_record } = await req.json();
    if (table === 'participations') {
      const { data: pa } = await sb.from('participations').select('member, order_id, status, is_organiser').eq('id', record.id).single();
      const o = pa && await orderById(pa.order_id);
      if (pa && o && !pa.is_organiser) {
        const requested = pa.status === 'requested' && record.status === 'requested'
          && (type === 'INSERT' || (type === 'UPDATE' && old_record?.status !== 'requested'));
        const accepted = type === 'UPDATE' && old_record?.status === 'requested' && record.status === 'accepted' && pa.status === 'accepted';
        if (requested) await sendAll([send(o.organiser, 'request', o)]);
        // Ajout de disque demandé après acceptation : au plus un e-mail par 15 min et par participant.
        const waiting = (r: any) => (r?.records ?? []).filter((x: any) => x.pending).length;
        if (type === 'UPDATE' && pa.status === 'accepted' && waiting(record) > waiting(old_record)) {
          const { data: marked } = await sb.from('participations').update({ add_mailed_at: new Date().toISOString() })
            .eq('id', record.id).or(`add_mailed_at.is.null,add_mailed_at.lt.${new Date(Date.now() - 15 * 60e3).toISOString()}`).select('id');
          if (marked?.length) await sendAll([send(o.organiser, 'request', o)]);
        }
        if (accepted) await sendAll([send(pa.member, 'accepted', o)]);
      }
    }
    // Nouveau message : à l'autre partie du fil, au plus un e-mail par 15 min et par fil (pas pendant une conversation).
    if (table === 'messages' && type === 'INSERT') {
      const { data: pa } = await sb.from('participations').select('member, order_id').eq('id', record.participation_id).single();
      const o = pa && await orderById(pa.order_id);
      const { count } = await sb.from('messages').select('id', { count: 'exact', head: true })
        .eq('participation_id', record.participation_id).lt('id', record.id)
        .gt('created_at', new Date(new Date(record.created_at).getTime() - 15 * 60e3).toISOString());
      if (pa && o && !count) await sendAll([send(record.author === o.organiser ? pa.member : o.organiser, 'message', o)]);
    }
    // Nouvelle commande : aux utilisateurs dans le rayon, au plus un e-mail par jour (nearby_recipients marque l'envoi).
    if (table === 'open_orders' && type === 'INSERT') {
      const o = await orderById(record.id);
      const { data: ids } = await sb.rpc('nearby_recipients', { p_order: record.id });
      if (o) await sendAll(((ids ?? []) as string[]).map(id => send(id, 'nearby', o)));
    }
    if (table === 'open_orders' && type === 'UPDATE') {
      const o = await orderById(record.id);
      if (o) {
        const became = (k: string) => !old_record?.[k] && record[k];
        const members = async (statuses: string[]) => ((await sb.from('participations').select('member, due_cents, ship_cents, solo_ship_cents')
          .eq('order_id', o.id).in('status', statuses).eq('is_organiser', false)).data ?? []);
        if (became('reminded_at')) await sendAll([send(o.organiser, 'reminder', o)]);
        if (became('dues_reminded_at')) await sendAll([send(o.organiser, 'duesReminder', o)]);
        // Clôture automatique : l'organisateur doit calculer les parts (les participants l'apprendront avec leur montant).
        if (old_record?.status === 'open' && record.status === 'closed' && !record.dues_at) await sendAll([send(o.organiser, 'autoClosed', o)]);
        // Montants connus (clôture à la main ou après la clôture automatique) : « à toi de payer ».
        if (became('dues_at')) await sendAll((await members(['accepted'])).map(m => send(m.member, 'closed', o, m)));
        if (!old_record?.postponed && record.postponed) await sendAll((await members(['requested', 'accepted'])).map(m => send(m.member, 'postponed', o)));
        if (old_record?.status !== 'cancelled' && record.status === 'cancelled') await sendAll((await members(['requested', 'accepted'])).map(m => send(m.member, 'cancelled', o)));
        if (old_record?.status !== 'arrived' && record.status === 'arrived') await sendAll((await members(['paid'])).map(m => send(m.member, 'arrived', o, m)));
      }
    }
  } catch (e) {
    console.error('notify', e);
  }
  return new Response('ok');
});
