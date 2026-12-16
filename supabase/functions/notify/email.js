// E-mails Wenyl : un seul gabarit (papier, encre, rouge, bleu, angles droits) pour la fonction notify
// et pour les templates Supabase (bienvenue, connexion), générés par scripts/emails.mjs.
// JS sans dépendance : importé par Deno (notify) et par Node (tests, génération).

const C = { paper: '#F1ECE2', surface: '#FFFDF8', ink: '#141414', hot: '#E8452C', blue: '#1660D8', blueSoft: '#E9EFFB', grey: '#5E5A52', rule: '#C9C1B2' };
const SANS = "'Helvetica Neue',Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,'SF Mono',Menlo,Consolas,monospace";

// {seller}, {amount}… remplacés ; **x** passe en gras (après échappement).
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
const rich = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const plain = s => s.replace(/\*\*(.+?)\*\*/g, '$1');

export const COPY = {
  fr: {
    tagline: 'Partage le port Discogs avec des collectionneurs près de chez toi.',
    notAffiliated: 'Wenyl n’est pas affilié à Discogs. « Discogs » est une marque de Zink Media, LLC.',
    why: 'Tu reçois cet e-mail parce que tu participes à une commande sur Wenyl.',
    request: { subject: 'Nouvelle demande pour ta commande chez {seller}', kicker: 'Nouvelle demande', title: 'Ton colis attire du monde',
      paras: ['Un collectionneur près de chez toi veut ajouter ses disques à ta commande chez **{seller}**.', 'Chaque participant de plus fait baisser le port pour tout le monde. Jette un œil à sa demande et accepte-la en un clic.'], cta: 'Voir la demande' },
    accepted: { subject: 'C’est validé : tu fais partie de la commande chez {seller}', kicker: 'Demande acceptée', title: 'Bienvenue à bord',
      paras: ['L’organisateur t’a accepté dans la commande chez **{seller}**. Tes disques rejoignent le colis, et tu ne paies rien pour l’instant.'],
      stepsTitle: 'La suite', steps: [['Clôture', 'Quand l’organisateur clôture, tu reçois le montant exact : tes disques et ta part du port.'], ['Paiement', 'Tu règles l’organisateur directement, dans les 6 heures.'], ['Remise', 'Tu récupères tes disques en main propre, contre ton code de remise.']], cta: 'Voir ma commande' },
    closed: { saved: 'Seul, le port t’aurait coûté environ {solo} : tu économises **{saved}**.', subject: 'Commande chez {seller} clôturée : à toi de payer', kicker: 'Commande clôturée', title: 'C’est l’heure de payer', boxNote: 'à régler avant {time}',
      paras: ['La commande chez **{seller}** est bouclée. Ta part couvre tes disques et ta part exacte du port, rien de plus.', 'Les moyens de paiement de l’organisateur sont sur la page de la commande. Dès qu’il a tout reçu, il passe la commande sur Discogs.'], cta: 'Voir comment payer' },
    arrived: { subject: 'Le colis de {seller} est arrivé', kicker: 'Colis arrivé', title: 'Tes disques sont là',
      paras: ['Le colis de **{seller}** est chez l’organisateur. Il ne reste plus qu’à les récupérer.', 'Cale un moment avec l’organisateur sur le fil de la commande. Ton code de remise est sur la page : ne le donne qu’une fois tes disques en main.'], cta: 'Organiser la remise' },
    nearby: { subject: 'Commande groupée près de chez toi · {seller}', kicker: 'Près de chez toi', title: 'Un colis part de ton quartier',
      paras: ['Un collectionneur de ton coin commande chez **{seller}**{station}.', 'Ajoute tes disques à son colis et partage le port : tu ne paies rien avant la clôture.'], cta: 'Voir la commande' },
    message: { subject: 'Nouveau message · commande chez {seller}', kicker: 'Nouveau message', title: 'On t’a écrit',
      paras: ['Tu as un nouveau message à propos de la commande chez **{seller}**.', 'Réponds directement depuis la page de la commande : c’est là que se cale la remise.'], cta: 'Répondre' },
    reminder: { subject: 'Ta commande chez {seller} se clôture demain', kicker: 'Clôture demain', title: 'Dernière ligne droite',
      paras: ['Ta commande chez **{seller}** se clôture automatiquement {time}.', 'Besoin de quelques jours de plus pour réunir du monde ? Tu peux reporter la clôture une fois, de 7 jours au plus, depuis ton panier Discogs.'], cta: 'Voir la commande' },
    autoClosed: { subject: 'Commande chez {seller} clôturée : calcule les parts', kicker: 'Commande clôturée', title: 'À toi de jouer',
      paras: ['La commande chez **{seller}** est arrivée à échéance : plus personne ne peut la rejoindre.', 'Ouvre ton panier Discogs : l’extension lit le port réel et envoie à chacun le montant exact. Le délai de paiement de 6 heures démarre à ce moment-là.'], cta: 'Ouvrir mon panier Discogs' },
    duesReminder: { subject: 'Tes participants attendent leur montant · {seller}', kicker: 'Rappel', title: 'Les parts ne sont pas encore calculées',
      paras: ['Ta commande chez **{seller}** est clôturée depuis deux jours, mais personne ne connaît encore son montant.', 'Ouvre ton panier Discogs pour calculer les parts. Sans ça, la commande sera annulée dans deux jours.'], cta: 'Ouvrir mon panier Discogs' },
    postponed: { subject: 'Commande chez {seller} : clôture reportée', kicker: 'Clôture reportée', title: 'Un peu plus de temps',
      paras: ['L’organisateur de la commande chez **{seller}** a reporté la clôture au **{time}**.', 'Rien ne change pour toi : tu peux encore ajouter ou retirer des disques jusque-là.'], cta: 'Voir la commande' },
    cancelled: { subject: 'Commande chez {seller} annulée', kicker: 'Commande annulée', title: 'Cette commande n’aura pas lieu',
      paras: ['La commande chez **{seller}** a été annulée. Tu n’avais rien payé : il n’y a rien à faire de ton côté.', 'D’autres commandes passent peut-être près de chez toi : l’extension te prévient dès qu’une s’ouvre.'], cta: 'Voir les commandes' },
    welcome: { short: 'Bienvenue sur Wenyl ! Ton code', subject: 'Bienvenue chez Wenyl · ton code {code}', kicker: 'Bienvenue', title: 'Le port Discogs, à plusieurs',
      paras: ['Content de te compter parmi nous. Un clic et tu es connecté : tu reprends là où tu en étais.'], boxNote: 'Sur un autre appareil ? Saisis ce code dans l’extension.',
      stepsTitle: 'Comment ça marche', steps: [['Repère', 'Sur Discogs, l’extension te montre les commandes ouvertes près de chez toi, chez le vendeur où tu achètes.'], ['Rejoins ou lance', 'Ajoute tes disques au colis d’un voisin, ou ouvre ta propre commande et invite d’autres collectionneurs.'], ['Partage', 'Chacun paie ses disques et sa part exacte du port, puis récupère son colis en main propre.']],
      outro: 'Plus on est nombreux, moins chacun paie. Bon digging !', ctaFirst: true, cta: 'Me connecter', why: 'Quelqu’un s’est inscrit sur Wenyl avec cette adresse. Si ce n’est pas toi, ignore cet e-mail.' },
    magic: { short: 'Ton code Wenyl :', subject: 'Ton code Wenyl : {code}', kicker: 'Connexion', title: 'Te revoilà',
      paras: ['Un clic et tu es connecté : tu reprends là où tu en étais.'], boxNote: 'Sur un autre appareil ? Saisis ce code dans l’extension.', ctaFirst: true, cta: 'Me connecter', why: 'Si tu n’as pas demandé ce code, ignore cet e-mail.' },
  },
  en: {
    tagline: 'Split Discogs shipping with collectors near you.',
    notAffiliated: 'Wenyl is not affiliated with Discogs. “Discogs” is a trademark of Zink Media, LLC.',
    why: 'You’re receiving this email because you’re part of an order on Wenyl.',
    request: { subject: 'New request for your order from {seller}', kicker: 'New request', title: 'Your parcel is filling up',
      paras: ['A collector near you wants to add their records to your order from **{seller}**.', 'Every extra member cuts shipping for everyone. Take a look at the request and accept it in one click.'], cta: 'See the request' },
    accepted: { subject: 'You’re in: order from {seller}', kicker: 'Request accepted', title: 'Welcome aboard',
      paras: ['The organiser accepted you into the order from **{seller}**. Your records are joining the parcel, and you pay nothing for now.'],
      stepsTitle: 'What happens next', steps: [['Close', 'When the organiser closes the order, you get the exact amount: your records plus your share of shipping.'], ['Pay', 'You pay the organiser directly, within 6 hours.'], ['Collect', 'You pick up your records in person, in exchange for your handover code.']], cta: 'See my order' },
    closed: { saved: 'Alone, shipping would have cost you about {solo}: you save **{saved}**.', subject: 'Order from {seller} closed: time to pay', kicker: 'Order closed', title: 'Time to pay', boxNote: 'to pay before {time}',
      paras: ['The order from **{seller}** is wrapped up. Your share covers your records and your exact share of shipping, nothing more.', 'The organiser’s payment methods are on the order page. Once everyone has paid, they place the order on Discogs.'], cta: 'See how to pay' },
    arrived: { subject: 'The parcel from {seller} has arrived', kicker: 'Parcel arrived', title: 'Your records are here',
      paras: ['The parcel from **{seller}** is with the organiser. All that’s left is to pick them up.', 'Agree on a time in the order thread. Your handover code is on the page: only give it once your records are in your hands.'], cta: 'Arrange pickup' },
    nearby: { subject: 'Group order near you · {seller}', kicker: 'Near you', title: 'A parcel is leaving your area',
      paras: ['A collector nearby is ordering from **{seller}**{station}.', 'Add your records to the parcel and split the shipping: you pay nothing until it closes.'], cta: 'See the order' },
    message: { subject: 'New message · order from {seller}', kicker: 'New message', title: 'You’ve got a message',
      paras: ['You have a new message about the order from **{seller}**.', 'Reply straight from the order page: that’s where pickup gets sorted.'], cta: 'Reply' },
    reminder: { subject: 'Your order from {seller} closes tomorrow', kicker: 'Closing tomorrow', title: 'Final stretch',
      paras: ['Your order from **{seller}** closes automatically on {time}.', 'Need a few more days to bring people in? You can push the closing date back once, by up to 7 days, from your Discogs cart.'], cta: 'View the order' },
    autoClosed: { subject: 'Order from {seller} closed: work out the shares', kicker: 'Order closed', title: 'Your move',
      paras: ['Your order from **{seller}** has reached its closing date: nobody else can join.', 'Open your Discogs cart: the extension reads the real shipping cost and sends everyone their exact amount. The 6-hour payment window starts then.'], cta: 'Open my Discogs cart' },
    duesReminder: { subject: 'Your participants are waiting for their amount · {seller}', kicker: 'Reminder', title: 'The shares haven’t been worked out yet',
      paras: ['Your order from **{seller}** closed two days ago, but nobody knows their amount yet.', 'Open your Discogs cart to work out the shares. Otherwise the order will be cancelled in two days.'], cta: 'Open my Discogs cart' },
    postponed: { subject: 'Order from {seller}: closing date pushed back', kicker: 'Closing pushed back', title: 'A little more time',
      paras: ['The organiser of the order from **{seller}** has moved the closing date to **{time}**.', 'Nothing changes for you: you can still add or remove records until then.'], cta: 'View the order' },
    cancelled: { subject: 'Order from {seller} cancelled', kicker: 'Order cancelled', title: 'This order won’t go ahead',
      paras: ['The order from **{seller}** has been cancelled. You hadn’t paid anything, so there’s nothing for you to do.', 'Other orders may be leaving near you: the extension lets you know as soon as one opens.'], cta: 'See orders' },
    welcome: { short: 'Welcome to Wenyl! Your code', subject: 'Welcome to Wenyl · your code {code}', kicker: 'Welcome', title: 'Discogs shipping, shared',
      paras: ['Glad to have you. One click and you’re in, right where you left off.'], boxNote: 'On another device? Type this code into the extension.',
      stepsTitle: 'How it works', steps: [['Spot', 'On Discogs, the extension shows open orders near you from the seller you’re buying from.'], ['Join or start', 'Add your records to a neighbour’s parcel, or open your own order and invite other collectors.'], ['Share', 'Everyone pays for their records and their exact share of shipping, then collects in person.']],
      outro: 'The more of you, the less each pays. Happy digging!', ctaFirst: true, cta: 'Sign me in', why: 'Someone signed up to Wenyl with this address. If it wasn’t you, ignore this email.' },
    magic: { short: 'Your Wenyl code:', subject: 'Your Wenyl code: {code}', kicker: 'Sign in', title: 'Welcome back',
      paras: ['One click and you’re in, right where you left off.'], boxNote: 'On another device? Type this code into the extension.', ctaFirst: true, cta: 'Sign me in', why: 'If you didn’t ask for this code, ignore this email.' },
  },
  de: {
    tagline: 'Teile Discogs-Versandkosten mit Sammlern in deiner Nähe.',
    notAffiliated: 'Wenyl ist nicht mit Discogs verbunden. „Discogs“ ist eine Marke von Zink Media, LLC.',
    why: 'Du erhältst diese E-Mail, weil du an einer Bestellung auf Wenyl teilnimmst.',
    request: { subject: 'Neue Anfrage für deine Bestellung bei {seller}', kicker: 'Neue Anfrage', title: 'Dein Paket füllt sich',
      paras: ['Ein Sammler in deiner Nähe möchte seine Platten zu deiner Bestellung bei **{seller}** hinzufügen.', 'Jeder weitere Teilnehmer senkt die Versandkosten für alle. Sieh dir die Anfrage an und nimm sie mit einem Klick an.'], cta: 'Anfrage ansehen' },
    accepted: { subject: 'Du bist dabei: Bestellung bei {seller}', kicker: 'Anfrage angenommen', title: 'Willkommen an Bord',
      paras: ['Der Organisator hat dich in die Bestellung bei **{seller}** aufgenommen. Deine Platten kommen ins Paket, und du zahlst vorerst nichts.'],
      stepsTitle: 'So geht’s weiter', steps: [['Abschluss', 'Wenn der Organisator abschließt, bekommst du den genauen Betrag: deine Platten plus dein Versandanteil.'], ['Zahlung', 'Du zahlst direkt an den Organisator, innerhalb von 6 Stunden.'], ['Übergabe', 'Du holst deine Platten persönlich ab, gegen deinen Übergabecode.']], cta: 'Meine Bestellung' },
    closed: { saved: 'Allein hätte dich der Versand etwa {solo} gekostet: du sparst **{saved}**.', subject: 'Bestellung bei {seller} abgeschlossen: jetzt bezahlen', kicker: 'Bestellung abgeschlossen', title: 'Zeit zu zahlen', boxNote: 'zu zahlen bis {time}',
      paras: ['Die Bestellung bei **{seller}** steht. Dein Anteil deckt deine Platten und deinen genauen Versandanteil, nicht mehr.', 'Die Zahlungsmethoden des Organisators findest du auf der Bestellseite. Sobald alle bezahlt haben, bestellt er bei Discogs.'], cta: 'So bezahlst du' },
    arrived: { subject: 'Das Paket von {seller} ist da', kicker: 'Paket da', title: 'Deine Platten sind da',
      paras: ['Das Paket von **{seller}** ist beim Organisator. Jetzt musst du sie nur noch abholen.', 'Verabredet euch im Bestell-Chat. Dein Übergabecode steht auf der Seite: gib ihn erst raus, wenn du deine Platten in der Hand hast.'], cta: 'Abholung planen' },
    nearby: { subject: 'Sammelbestellung in deiner Nähe · {seller}', kicker: 'In deiner Nähe', title: 'Ein Paket aus deiner Gegend',
      paras: ['Ein Sammler in deiner Nähe bestellt bei **{seller}**{station}.', 'Leg deine Platten dazu und teil dir das Porto: Du zahlst nichts vor dem Abschluss.'], cta: 'Bestellung ansehen' },
    message: { subject: 'Neue Nachricht · Bestellung bei {seller}', kicker: 'Neue Nachricht', title: 'Du hast Post',
      paras: ['Du hast eine neue Nachricht zur Bestellung bei **{seller}**.', 'Antworte direkt auf der Bestellseite: dort wird die Übergabe geplant.'], cta: 'Antworten' },
    reminder: { subject: 'Deine Bestellung bei {seller} schließt morgen', kicker: 'Schluss morgen', title: 'Endspurt',
      paras: ['Deine Bestellung bei **{seller}** schließt automatisch am {time}.', 'Brauchst du ein paar Tage mehr, um Leute zu finden? Du kannst den Schluss einmal um bis zu 7 Tage verschieben, direkt in deinem Discogs-Warenkorb.'], cta: 'Bestellung ansehen' },
    autoClosed: { subject: 'Bestellung bei {seller} geschlossen: Anteile berechnen', kicker: 'Bestellung geschlossen', title: 'Du bist dran',
      paras: ['Deine Bestellung bei **{seller}** hat ihr Enddatum erreicht: Niemand kann mehr beitreten.', 'Öffne deinen Discogs-Warenkorb: Die Erweiterung liest die echten Versandkosten und schickt allen ihren genauen Betrag. Ab dann laufen die 6 Stunden zum Bezahlen.'], cta: 'Discogs-Warenkorb öffnen' },
    duesReminder: { subject: 'Deine Teilnehmer warten auf ihren Betrag · {seller}', kicker: 'Erinnerung', title: 'Die Anteile sind noch nicht berechnet',
      paras: ['Deine Bestellung bei **{seller}** ist seit zwei Tagen geschlossen, aber noch niemand kennt seinen Betrag.', 'Öffne deinen Discogs-Warenkorb, um die Anteile zu berechnen. Sonst wird die Bestellung in zwei Tagen storniert.'], cta: 'Discogs-Warenkorb öffnen' },
    postponed: { subject: 'Bestellung bei {seller}: Schluss verschoben', kicker: 'Schluss verschoben', title: 'Etwas mehr Zeit',
      paras: ['Der Organisator der Bestellung bei **{seller}** hat den Schluss auf **{time}** verschoben.', 'Für dich ändert sich nichts: Bis dahin kannst du noch Platten hinzufügen oder entfernen.'], cta: 'Bestellung ansehen' },
    cancelled: { subject: 'Bestellung bei {seller} storniert', kicker: 'Bestellung storniert', title: 'Diese Bestellung findet nicht statt',
      paras: ['Die Bestellung bei **{seller}** wurde storniert. Du hattest nichts bezahlt, es gibt also nichts zu tun.', 'Vielleicht gehen andere Bestellungen in deiner Nähe raus: Die Erweiterung sagt dir Bescheid, sobald eine öffnet.'], cta: 'Bestellungen ansehen' },
    welcome: { short: 'Willkommen bei Wenyl! Dein Code', subject: 'Willkommen bei Wenyl · dein Code {code}', kicker: 'Willkommen', title: 'Discogs-Versand, geteilt',
      paras: ['Schön, dass du dabei bist. Ein Klick und du bist angemeldet, genau dort, wo du aufgehört hast.'], boxNote: 'Auf einem anderen Gerät? Gib diesen Code in der Erweiterung ein.',
      stepsTitle: 'So funktioniert’s', steps: [['Entdecken', 'Auf Discogs zeigt dir die Erweiterung offene Bestellungen in deiner Nähe beim Verkäufer, bei dem du kaufst.'], ['Mitmachen oder starten', 'Leg deine Platten ins Paket eines Nachbarn oder eröffne deine eigene Bestellung und lade andere Sammler ein.'], ['Teilen', 'Jeder zahlt seine Platten und seinen genauen Versandanteil und holt sie persönlich ab.']],
      outro: 'Je mehr mitmachen, desto weniger zahlt jeder. Viel Spaß beim Diggen!', ctaFirst: true, cta: 'Jetzt anmelden', why: 'Jemand hat sich mit dieser Adresse bei Wenyl angemeldet. Warst du es nicht, ignoriere diese E-Mail.' },
    magic: { short: 'Dein Wenyl-Code:', subject: 'Dein Wenyl-Code: {code}', kicker: 'Anmeldung', title: 'Willkommen zurück',
      paras: ['Ein Klick und du bist angemeldet, genau dort, wo du aufgehört hast.'], boxNote: 'Auf einem anderen Gerät? Gib diesen Code in der Erweiterung ein.', ctaFirst: true, cta: 'Jetzt anmelden', why: 'Wenn du diesen Code nicht angefordert hast, ignoriere diese E-Mail.' },
  },
  es: {
    tagline: 'Comparte el envío de Discogs con coleccionistas cerca de ti.',
    notAffiliated: 'Wenyl no está afiliado a Discogs. «Discogs» es una marca de Zink Media, LLC.',
    why: 'Recibes este correo porque participas en un pedido en Wenyl.',
    request: { subject: 'Nueva solicitud para tu pedido a {seller}', kicker: 'Nueva solicitud', title: 'Tu paquete se llena',
      paras: ['Un coleccionista cerca de ti quiere añadir sus discos a tu pedido a **{seller}**.', 'Cada participante más abarata el envío para todos. Echa un vistazo a la solicitud y acéptala con un clic.'], cta: 'Ver la solicitud' },
    accepted: { subject: 'Estás dentro: pedido a {seller}', kicker: 'Solicitud aceptada', title: 'Bienvenido a bordo',
      paras: ['El organizador te ha aceptado en el pedido a **{seller}**. Tus discos se suman al paquete y no pagas nada por ahora.'],
      stepsTitle: 'Lo que viene', steps: [['Cierre', 'Cuando el organizador cierra, recibes el importe exacto: tus discos más tu parte del envío.'], ['Pago', 'Pagas directamente al organizador, en un plazo de 6 horas.'], ['Entrega', 'Recoges tus discos en mano, a cambio de tu código de entrega.']], cta: 'Ver mi pedido' },
    closed: { saved: 'Solo, el envío te habría costado unos {solo}: ahorras **{saved}**.', subject: 'Pedido a {seller} cerrado: te toca pagar', kicker: 'Pedido cerrado', title: 'Hora de pagar', boxNote: 'a pagar antes de {time}',
      paras: ['El pedido a **{seller}** está cerrado. Tu parte cubre tus discos y tu parte exacta del envío, nada más.', 'Los métodos de pago del organizador están en la página del pedido. Cuando todos hayan pagado, hará el pedido en Discogs.'], cta: 'Ver cómo pagar' },
    arrived: { subject: 'Ha llegado el paquete de {seller}', kicker: 'Paquete llegado', title: 'Tus discos ya están aquí',
      paras: ['El paquete de **{seller}** está con el organizador. Solo falta recogerlos.', 'Quedad en el hilo del pedido. Tu código de entrega está en la página: dalo solo cuando tengas tus discos en la mano.'], cta: 'Organizar la entrega' },
    nearby: { subject: 'Pedido en grupo cerca de ti · {seller}', kicker: 'Cerca de ti', title: 'Sale un paquete desde tu zona',
      paras: ['Un coleccionista cerca de ti pide a **{seller}**{station}.', 'Añade tus discos al paquete y compartid el envío: no pagas nada hasta el cierre.'], cta: 'Ver el pedido' },
    message: { subject: 'Nuevo mensaje · pedido a {seller}', kicker: 'Nuevo mensaje', title: 'Te han escrito',
      paras: ['Tienes un nuevo mensaje sobre el pedido a **{seller}**.', 'Responde desde la página del pedido: ahí se organiza la entrega.'], cta: 'Responder' },
    reminder: { subject: 'Tu pedido a {seller} se cierra mañana', kicker: 'Cierre mañana', title: 'Recta final',
      paras: ['Tu pedido a **{seller}** se cierra automáticamente el {time}.', '¿Necesitas unos días más para sumar gente? Puedes aplazar el cierre una vez, hasta 7 días, desde tu carrito de Discogs.'], cta: 'Ver el pedido' },
    autoClosed: { subject: 'Pedido a {seller} cerrado: calcula las partes', kicker: 'Pedido cerrado', title: 'Te toca',
      paras: ['Tu pedido a **{seller}** ha llegado a su fecha de cierre: ya nadie puede unirse.', 'Abre tu carrito de Discogs: la extensión lee el envío real y envía a cada uno su importe exacto. Las 6 horas para pagar empiezan entonces.'], cta: 'Abrir mi carrito de Discogs' },
    duesReminder: { subject: 'Tus participantes esperan su importe · {seller}', kicker: 'Recordatorio', title: 'Las partes aún no están calculadas',
      paras: ['Tu pedido a **{seller}** se cerró hace dos días, pero nadie conoce aún su importe.', 'Abre tu carrito de Discogs para calcular las partes. Si no, el pedido se cancelará en dos días.'], cta: 'Abrir mi carrito de Discogs' },
    postponed: { subject: 'Pedido a {seller}: cierre aplazado', kicker: 'Cierre aplazado', title: 'Un poco más de tiempo',
      paras: ['El organizador del pedido a **{seller}** ha aplazado el cierre al **{time}**.', 'Para ti no cambia nada: hasta entonces puedes añadir o quitar discos.'], cta: 'Ver el pedido' },
    cancelled: { subject: 'Pedido a {seller} cancelado', kicker: 'Pedido cancelado', title: 'Este pedido no se hará',
      paras: ['El pedido a **{seller}** se ha cancelado. No habías pagado nada, así que no tienes que hacer nada.', 'Puede que salgan otros pedidos cerca de ti: la extensión te avisa en cuanto se abra uno.'], cta: 'Ver pedidos' },
    welcome: { short: '¡Bienvenido a Wenyl! Tu código', subject: 'Bienvenido a Wenyl · tu código {code}', kicker: 'Bienvenida', title: 'El envío de Discogs, compartido',
      paras: ['Nos alegra tenerte aquí. Un clic y estás dentro, justo donde lo dejaste.'], boxNote: '¿En otro dispositivo? Escribe este código en la extensión.',
      stepsTitle: 'Cómo funciona', steps: [['Descubre', 'En Discogs, la extensión te muestra los pedidos abiertos cerca de ti con el vendedor al que compras.'], ['Únete o lanza', 'Añade tus discos al paquete de un vecino, o abre tu propio pedido e invita a otros coleccionistas.'], ['Comparte', 'Cada uno paga sus discos y su parte exacta del envío, y recoge en mano.']],
      outro: 'Cuantos más seamos, menos paga cada uno. ¡Feliz digging!', ctaFirst: true, cta: 'Entrar', why: 'Alguien se ha registrado en Wenyl con esta dirección. Si no fuiste tú, ignora este correo.' },
    magic: { short: 'Tu código Wenyl:', subject: 'Tu código Wenyl: {code}', kicker: 'Inicio de sesión', title: 'Hola de nuevo',
      paras: ['Un clic y estás dentro, justo donde lo dejaste.'], boxNote: '¿En otro dispositivo? Escribe este código en la extensión.', ctaFirst: true, cta: 'Entrar', why: 'Si no pediste este código, ignora este correo.' },
  },
};
export const LANGS = Object.keys(COPY);

// Logo : disque noir, étiquette rouge, mot WENYL — sans image (bloquées par défaut chez beaucoup de clients).
const logo = home => `<a href="${esc(home)}" style="text-decoration:none;color:${C.ink}"><span style="display:inline-block;width:22px;height:22px;line-height:22px;border-radius:50%;background:${C.ink};text-align:center;vertical-align:middle"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${C.hot};vertical-align:middle"></span></span>&nbsp;<span style="font:900 22px/1 ${SANS};letter-spacing:-1px;text-transform:uppercase;vertical-align:middle">Wenyl</span></a>`;

const p = (s, extra = '') => `<p style="margin:0 0 14px;font:16px/1.5 ${SANS};color:${C.ink}${extra}">${rich(s)}</p>`;

// box : { big, note, mono } — montant à payer ou code de connexion.
const boxHtml = b => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 18px;background:${C.blueSoft};border:2px solid ${C.blue}"><tr><td style="padding:18px 20px">
<div style="font:900 ${b.mono ? `32px/1.1 ${MONO};letter-spacing:8px` : `40px/1 ${SANS};letter-spacing:-1px`};color:${b.mono ? C.blue : C.ink}">${esc(b.big)}</div>
${b.note ? `<div style="margin-top:8px;font:700 11px/1.4 ${MONO};letter-spacing:1px;text-transform:uppercase;color:${C.grey}">${esc(b.note)}</div>` : ''}</td></tr></table>`;

// Étapes numérotées A1, A2, A3 : comme une face de vinyle (même code que l'accueil du site).
const stepsHtml = (title, steps) => `<div style="margin:22px 0 6px;font:700 11px/1 ${MONO};letter-spacing:2px;text-transform:uppercase;color:${C.ink}">${esc(title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid ${C.ink};margin-bottom:18px">${steps.map(([t, d], i) => `<tr>
<td valign="top" style="width:38px;padding:12px 0;border-bottom:1px solid ${C.rule};font:700 13px/1.4 ${MONO};color:${C.hot}">A${i + 1}</td>
<td valign="top" style="padding:12px 0;border-bottom:1px solid ${C.rule};font:15px/1.45 ${SANS};color:${C.ink}"><b style="text-transform:uppercase;letter-spacing:.5px">${esc(t)}</b><br><span style="color:${C.grey}">${esc(d)}</span></td></tr>`).join('')}</table>`;

const button = (label, url) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 4px"><tr><td style="background:${C.ink};border:2px solid ${C.ink}">
<a href="${esc(url)}" style="display:inline-block;padding:15px 26px;font:800 13px/1 ${SANS};letter-spacing:1.5px;text-transform:uppercase;color:${C.paper};text-decoration:none">${esc(label)} &rarr;</a></td></tr></table>`;

// m : { lang, kicker, title, paras, box?, stepsTitle?, steps?, outro?, cta, url, why, home }
export function layout(m) {
  const L = COPY[m.lang] ?? COPY.en;
  const preheader = plain(m.paras[0]);
  const html = `<!doctype html><html lang="${m.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(m.title)}</title></head>
<body style="margin:0;padding:0;background:${C.paper}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper}"><tr><td align="center" style="padding:32px 14px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 0 18px;border-bottom:2px solid ${C.ink}">${logo(m.home)}</td></tr>
<tr><td style="padding:22px 0 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.surface};border-style:solid;border-color:${C.ink};border-width:2px 6px 6px 2px"><tr><td style="padding:28px 26px 26px">
<div style="font:700 11px/1 ${MONO};letter-spacing:2.5px;text-transform:uppercase;color:${C.hot};margin:0 0 12px">${esc(m.kicker)}</div>
<h1 style="margin:0 0 18px;font:900 30px/1.02 ${SANS};letter-spacing:-1px;text-transform:uppercase;color:${C.ink}">${esc(m.title)}</h1>
${p(m.paras[0])}${m.ctaFirst ? button(m.cta, m.url) + '<div style="height:18px"></div>' : ''}${m.box ? boxHtml(m.box) : ''}${m.paras.slice(1).map(s => p(s)).join('')}
${m.steps ? stepsHtml(m.stepsTitle, m.steps) : ''}${m.outro ? p(m.outro, ';font-weight:700') : ''}
${m.ctaFirst ? '' : button(m.cta, m.url)}
</td></tr></table></td></tr>
<tr><td style="padding:22px 4px 0;font:11px/1.6 ${MONO};color:${C.grey}">
<b style="color:${C.ink}">WENYL</b> · ${esc(L.tagline)}<br>${esc(m.why)}<br><span style="opacity:.7">${esc(L.notAffiliated)}</span></td></tr>
</table></td></tr></table></body></html>`;
  const text = [m.kicker.toUpperCase(), m.title, '', plain(m.paras[0]),
    ...(m.box ? [`  ${m.box.big}${m.box.note ? `  (${m.box.note})` : ''}`] : []),
    ...m.paras.slice(1).map(plain),
    ...(m.steps ? ['', m.stepsTitle.toUpperCase(), ...m.steps.map(([t, d], i) => `A${i + 1} ${t} : ${d}`)] : []),
    ...(m.outro ? ['', m.outro] : []), '', `${m.cta} : ${m.url}`, '', '—', `Wenyl · ${L.tagline}`, m.why].join('\n');
  return { html, text };
}

// Notifications de commande. v : { seller, url, home, amount?, time?, station?, solo?, saved? }
export function notifyEmail(kind, lang, v) {
  const L = COPY[lang] ? lang : 'en';
  const c = COPY[L][kind];
  const vars = { seller: v.seller, time: v.time ?? '', code: '', solo: v.solo ?? '', saved: v.saved ?? '', station: v.station ? ` (Ⓜ ${v.station})` : '' };
  const box = kind === 'closed' && v.amount ? { big: v.amount, note: v.time ? fill(c.boxNote, vars) : '' } : null;
  const { html, text } = layout({ lang: L, kicker: c.kicker, title: c.title, paras: [c.paras[0], ...(c.saved && v.saved ? [c.saved] : []), ...c.paras.slice(1)].map(s => fill(s, vars)), box,
    stepsTitle: c.stepsTitle, steps: c.steps, cta: c.cta, url: v.url, why: COPY[L].why, home: v.home });
  return { subject: fill(c.subject, vars), html, text };
}

// Templates Supabase Auth (Go templates) : une branche par langue,
// Lien = page wenyl.app/auth avec un bouton (TokenHash) : les antivirus d'e-mail (Outlook, MSN) qui ouvrent les liens
// ne consomment plus le jeton, donc ni le lien ni le code.
// choisie par user_metadata.lang
// (passé à signInWithOtp). printf évite l'erreur de eq sur une clé absente → anglais.
export function authTemplate(kind, home) {
  const one = lang => {
    const c = COPY[lang][kind];
    return {
      subject: fill(c.subject, { code: '{{ .Token }}' }),
      html: layout({ lang, kicker: c.kicker, title: c.title, paras: c.paras, box: { big: '{{ .Token }}', note: c.boxNote, mono: true },
        stepsTitle: c.stepsTitle, steps: c.steps, outro: c.outro, ctaFirst: c.ctaFirst, cta: c.cta, url: `${home}/auth?th={{ .TokenHash }}&r={{ .RedirectTo }}`, why: c.why, home }).html,
    };
  };
  const pick = f => ['fr', 'de', 'es'].map((l, i) => `{{ ${i ? 'else if' : 'if'} eq (printf "%v" .Data.lang) "${l}" }}${one(l)[f]}`).join('') + `{{ else }}${one('en')[f]}{{ end }}`;
  // Sujet compact (variable $l, sans espaces) : le champ sujet de Supabase refuse au-delà de ~300 caractères.
  const subj = COPY.en[kind].short;
  const subject = '{{$l:=printf "%v" .Data.lang}}' + ['fr', 'de', 'es'].map((l, i) => `{{${i ? 'else if' : 'if'} eq $l "${l}"}}${COPY[l][kind].short}`).join('') + `{{else}}${subj}{{end}} {{ .Token }}`;
  return { subject, html: pick('html') };
}
