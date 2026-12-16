// Page wenyl.app/auth, ouverte depuis le lien de connexion de l'e-mail.
// Nouveau lien (?th=) : rien à l'ouverture (les antivirus d'e-mail ouvrent les liens) ; si CE navigateur a demandé
// la connexion, on prend la main sur le bouton « Me connecter » et c'est le service worker qui vérifie le jeton.
// Ancien lien (#access_token=) : passe la session telle quelle.
// État pour la page : data-wenyl-ext = '1' (présente) | 'claim' (ce lien est pour moi) | 'done' | 'failed'.
(() => {
  const root = document.documentElement;
  root.dataset.wenylExt = '1';
  const done = r => {
    root.dataset.wenylExt = r?.ok ? 'done' : 'failed';
    if (r?.ok && r.returnTo) location.replace(r.returnTo);
  };

  const th = new URLSearchParams(location.search).get('th');
  if (th) {
    chrome.runtime.sendMessage({ type: 'pending' }, r => {
      if (!r?.pending) return;
      root.dataset.wenylExt = 'claim';
      // Phase de capture : passe avant le gestionnaire de la page.
      document.addEventListener('click', e => {
        if (e.target?.id !== 'go') return;
        chrome.runtime.sendMessage({ type: 'verify', token_hash: th }, done);
      }, true);
    });
    return;
  }

  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.get('access_token') || !h.get('refresh_token')) return;
  history.replaceState(null, '', location.pathname); // jamais de jeton dans l'historique
  chrome.runtime.sendMessage({ type: 'session', access_token: h.get('access_token'), refresh_token: h.get('refresh_token') }, done);
})();
