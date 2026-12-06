(async () => {
  const load = p => import(chrome.runtime.getURL(p));
  const { isCartPath } = await load('lib/discogs-dom.js');
  const { start: sync } = await load('content/sync.js');
  sync();
  if (isCartPath(location.pathname)) {
    const { start: cart } = await load('content/cart.js');
    cart();
  }
})();
