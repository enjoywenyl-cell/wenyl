(async () => {
  const load = p => import(chrome.runtime.getURL(p));
  const { isCartPath } = await load('lib/discogs-dom.js');
  const { start: sync } = await load('content/sync.js');
  sync();
  // Panneau #wenyl=<code>, sur toute page Discogs.
  (await load('content/panel.js')).start();
  // Marqueurs sur les annonces ; bandeau du haut (demandes, commandes proches sauf là où le vendeur a déjà son bandeau).
  const banner = await (await load('content/listings.js')).start().catch(() => false);
  (await load('content/nearby.js')).start({ skipNearby: !!banner }).catch(e => console.warn('[wenyl] bar', e.message));
  if (isCartPath(location.pathname)) {
    const { start: cart } = await load('content/cart.js');
    cart();
  }
})();
