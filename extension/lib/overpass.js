// Lignes autour d'une station, lues une fois à l'ouverture (spec 2026-12-11 §4). Overpass public : souvent saturé,
// d'où deux serveurs et 8 s chacun ; en cas d'échec, la commande s'ouvre avec le nom seul.
// ponytail: serveurs publics sans garantie ; héberger un Overpass ou passer par un service payant si le volume grandit.
import { pickLines } from '../shared/lines.js';

const SERVERS = ['https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter'];
const query = (lat, lng) => `[out:json][timeout:15];
(node(around:150,${lat},${lng})[public_transport~"stop_position|platform"];way(around:150,${lat},${lng})[public_transport=platform];)->.s;
(rel(bn.s)[type=route][route~"^(subway|light_rail|tram|monorail|train)$"];rel(bw.s)[type=route][route~"^(subway|light_rail|tram|monorail|train)$"];);
out tags;`;

export async function fetchLines(lat, lng) {
  for (const url of SERVERS) {
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query(lat, lng) }), signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      return pickLines((await res.json()).elements);
    } catch (e) { console.warn('[wenyl] overpass', url, e.message); }
  }
  return [];
}
