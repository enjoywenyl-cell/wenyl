// Lien d'invitation : page de la commande sur le site, avec le vendeur en paramètre.
// Avec l'extension (content/invite.js), il ouvre directement la liste d'envies chez ce vendeur, panneau ouvert sur
// « Choisir mes disques » ; sans l'extension, la page du site explique la commande et comment l'installer.
import { WEB_URL } from './config.js';

export const inviteUrl = v => `${WEB_URL}/o/${v.code}?join=${encodeURIComponent(v.seller)}`;
