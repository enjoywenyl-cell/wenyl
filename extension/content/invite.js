// Lien d'invitation (lib/invite.js) ouvert avec l'extension installée : on file droit sur Discogs pour rejoindre.
(() => {
  const code = location.pathname.match(/^\/o\/([A-Z0-9]+)\/?$/i)?.[1]?.toUpperCase();
  const seller = new URLSearchParams(location.search).get('join');
  // Pseudo Discogs : lettres, chiffres, . _ - seulement ; sinon on reste sur la page du site.
  if (!code || !seller || !/^[\w.-]{1,64}$/.test(seller)) return;
  location.replace(`https://www.discogs.com/seller/${encodeURIComponent(seller)}/mywants?wenyl=${code}#wenyl=${code}`);
})();
