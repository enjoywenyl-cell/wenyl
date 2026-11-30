import { readCart, parseMoney, readProfile, readMe } from '../lib/discogs-dom.js';

const results = [];
const check = (name, cond) => results.push(`${cond ? 'PASS' : 'FAIL'} ${name}`);
const load = async f => new DOMParser().parseFromString(await (await fetch(`fixtures/${f}`)).text(), 'text/html');

const cart = readCart(await load('cart.html'));
check('deux vendeurs', cart.length === 2);
check('nom du vendeur', cart[0]?.seller === 'example-seller');
check('annonces dédoublonnées', cart[0]?.records.map(r => r.listingId).join() === '1111111111,2222222222');
check('titre', cart[0]?.records[0].title === 'Artist A - Title A (12")');
check('prix en centimes', cart[0]?.records.map(r => r.priceCents).join() === '2400,2000');
check('port lu dans le menu', cart[0]?.shippingCents === 1800);
check('seuil de livraison offerte', cart[0]?.thresholdCents === 15000);
check('devise EUR', cart[0]?.currency === 'EUR');
check('vendeur US : USD, port 29 $, pas de seuil', cart[1]?.currency === 'USD' && cart[1].shippingCents === 2900 && cart[1].thresholdCents === null);

check('parseMoney €24.00 EUR', parseMoney('€24.00 EUR')?.cents === 2400 && parseMoney('€24.00 EUR').currency === 'EUR');
check('parseMoney £1,234.50', parseMoney('£1,234.50')?.cents === 123450);
check('parseMoney 24,00 €', parseMoney('24,00 €')?.cents === 2400);
check('parseMoney dernier montant', parseMoney('Standard - Normal - €18.00')?.cents === 1800);

const prof = readProfile(await load('profile.html'));
check('profil : inscription', prof.since === '2018-09-08');
check('profil : avis vendeur + acheteur', prof.ratingCount === 8836);
check('profil : pourcentage', prof.rating === 100);

check('pseudo depuis le dataLayer', readMe(await load('page-with-datalayer.html')) === 'example-user');

document.body.innerHTML = `<pre>${results.join('\n')}</pre>`;
document.title = results.some(r => r.startsWith('FAIL')) ? 'FAIL' : 'PASS';
