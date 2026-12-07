import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sb = createClient(Deno.env.get('SUPABASE_URL')!, KEY);
const WEB = Deno.env.get('WEB_URL')!;
const FROM = Deno.env.get('EMAIL_FROM'); // ex. « Wenyl <orders@wenyl.app> », domaine vérifié chez Resend
const LOCALES: Record<string, string> = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR' };

// Libellés courts, une ligne par événement et par langue.
const TXT: Record<string, Record<string, string>> = {
  en: { message: 'New message · {seller}', request: 'New request · {seller}', accepted: 'Accepted · {seller}', closed: 'To pay · {seller}', arrived: 'Parcel arrived · {seller}', due: '{amount} to pay before {time}' },
  de: { message: 'Neue Nachricht · {seller}', request: 'Neue Anfrage · {seller}', accepted: 'Angenommen · {seller}', closed: 'Zu zahlen · {seller}', arrived: 'Paket da · {seller}', due: '{amount} zahlen bis {time}' },
  es: { message: 'Nuevo mensaje · {seller}', request: 'Nueva solicitud · {seller}', accepted: 'Aceptado · {seller}', closed: 'A pagar · {seller}', arrived: 'Paquete llegado · {seller}', due: '{amount} a pagar antes de {time}' },
  fr: { message: 'Nouveau message · {seller}', request: 'Nouvelle demande · {seller}', accepted: 'Accepté · {seller}', closed: 'À payer · {seller}', arrived: 'Colis arrivé · {seller}', due: '{amount} à payer avant {time}' },
};

type Order = { id: string; organiser: string; seller: string; code: string; currency: string; status: string; closed_at: string | null };

async function emailOf(userId: string) {
  const { data } = await sb.auth.admin.getUserById(userId);
  const { data: p } = await sb.from('profiles').select('lang').eq('id', userId).single();
  return { email: data.user?.email, lang: p?.lang ?? 'en' };
}

// Contenu toujours relu en base (order, due) ; jamais celui du webhook.
async function send(userId: string, kind: string, order: Order, dueCents?: number | null) {
  if (!FROM) { console.error('notify: EMAIL_FROM manquant, email non envoyé'); return; }
  const { email, lang } = await emailOf(userId);
  if (!email) return;
  const txt = TXT[lang] ?? TXT.en;
  const subject = txt[kind].replace('{seller}', order.seller);
  const lines = [subject];
  if (kind === 'closed' && dueCents != null && order.closed_at) {
    const loc = LOCALES[lang] ?? LOCALES.en;
    const amount = new Intl.NumberFormat(loc, { style: 'currency', currency: order.currency }).format(dueCents / 100);
    // ponytail: heure de Paris pour tous ; prendre le fuseau du profil si des testeurs hors CET arrivent.
    const time = new Date(new Date(order.closed_at).getTime() + 6 * 3600e3)
      .toLocaleString(loc, { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
    lines.push(txt.due.replace('{amount}', amount).replace('{time}', time));
  }
  lines.push(`${WEB}/o/${order.code}`);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: email, subject, text: lines.join('\n') }),
  });
  if (!res.ok) throw new Error(`resend ${res.status} ${await res.text()}`);
}

const orderById = async (id: string) =>
  (await sb.from('open_orders').select('id, organiser, seller, code, currency, status, closed_at').eq('id', id).single()).data as Order | null;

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
    if (table === 'open_orders' && type === 'UPDATE' && old_record?.status !== record.status && ['closed', 'arrived'].includes(record.status)) {
      const o = await orderById(record.id);
      if (o && o.status === record.status) {
        const want = o.status === 'closed' ? 'accepted' : 'paid';
        const { data: ms } = await sb.from('participations').select('member, due_cents')
          .eq('order_id', o.id).eq('status', want).eq('is_organiser', false);
        await sendAll((ms ?? []).map(m => send(m.member, o.status, o, m.due_cents)));
      }
    }
  } catch (e) {
    console.error('notify', e);
  }
  return new Response('ok');
});
