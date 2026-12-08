(async () => {
  const load = p => import(chrome.runtime.getURL(p));
  const { isCartPath } = await load('lib/discogs-dom.js');
  const { start: sync } = await load('content/sync.js');
  sync();
  (await load('content/nearby.js')).start().catch(() => {});
  if (isCartPath(location.pathname)) {
    const { start: cart } = await load('content/cart.js');
    cart();
  }
})();
