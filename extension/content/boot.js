(async () => {
  const load = p => import(chrome.runtime.getURL(p));
  const { isCartPath } = await load('lib/discogs-dom.js');
  const { start: sync } = await load('content/sync.js');
  sync();
  // Panneau #wenyl=<code>, sur toute page Discogs.
  (await load('content/panel.js')).start();
  // Marqueurs sur les annonces ; la pastille seulement là où il n'y a pas de bandeau.
  const banner = await (await load('content/listings.js')).start().catch(() => false);
  if (!banner) (await load('content/nearby.js')).start().catch(() => {});
  if (isCartPath(location.pathname)) {
    const { start: cart } = await load('content/cart.js');
    cart();
  }
})();
