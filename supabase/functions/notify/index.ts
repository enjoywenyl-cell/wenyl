import { createClient } from 'jsr:@supabase/supabase-js@2.45.4';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const WEB = Deno.env.get('WEB_URL')!;

// Libellés courts, une ligne par événement et par langue.
const TXT: Record<string, Record<string, string>> = {
  en: { request: 'New request · {seller}', accepted: 'Accepted · {seller}', closed: 'To pay · {seller}', arrived: 'Parcel arrived · {seller}' },
  de: { request: 'Neue Anfrage · {seller}', accepted: 'Angenommen · {seller}', closed: 'Zu zahlen · {seller}', arrived: 'Paket da · {seller}' },
  es: { request: 'Nueva solicitud · {seller}', accepted: 'Aceptado · {seller}', closed: 'A pagar · {seller}', arrived: 'Paquete llegado · {seller}' },
  fr: { request: 'Nouvelle demande · {seller}', accepted: 'Accepté · {seller}', closed: 'À payer · {seller}', arrived: 'Colis arrivé · {seller}' },
};

async function emailOf(userId: string) {
  const { data } = await sb.auth.admin.getUserById(userId);
  const { data: p } = await sb.from('profiles').select('lang').eq('id', userId).single();
  return { email: data.user?.email, lang: p?.lang ?? 'en' };
}

async function send(userId: string, kind: string, order: { seller: string; code: string }) {
  const { email, lang } = await emailOf(userId);
  if (!email) return;
  const subject = (TXT[lang] ?? TXT.en)[kind].replace('{seller}', order.seller);
  const link = `${WEB}/o/${order.code}`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Wenyl <orders@wenyl.app>', to: email, subject, text: `${subject}\n${link}` }),
  });
  if (!res.ok) console.error('resend', res.status, await res.text());
}

// Appelée par les webhooks de base (table, type, record, old_record).
Deno.serve(async req => {
  const { table, type, record, old_record } = await req.json();
  if (table === 'participations') {
    const { data: o } = await sb.from('open_orders').select('organiser, seller, code').eq('id', record.order_id).single();
    if (type === 'INSERT' && !record.is_organiser) await send(o!.organiser, 'request', o!);
    if (type === 'UPDATE' && old_record.status === 'requested' && record.status === 'accepted') await send(record.member, 'accepted', o!);
  }
  if (table === 'open_orders' && type === 'UPDATE' && old_record.status !== record.status && ['closed', 'arrived'].includes(record.status)) {
    const want = record.status === 'closed' ? 'accepted' : 'paid';
    const { data: ms } = await sb.from('participations').select('member').eq('order_id', record.id).eq('status', want).eq('is_organiser', false);
    for (const m of ms ?? []) await send(m.member, record.status, record);
  }
  return new Response('ok');
});
