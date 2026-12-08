// Page wenyl.app/auth, ouverte depuis le lien de connexion de l'e-mail : passe la session à l'extension
// puis renvoie sur la page Discogs d'où la connexion a été demandée.
(() => {
  const h = new URLSearchParams(location.hash.slice(1));
  document.documentElement.dataset.wenylExt = '1'; // la page sait que l'extension est là
  if (!h.get('access_token') || !h.get('refresh_token')) return;
  history.replaceState(null, '', location.pathname); // jamais de jeton dans l'historique
  chrome.runtime.sendMessage({ type: 'session', access_token: h.get('access_token'), refresh_token: h.get('refresh_token') }, r => {
    if (r?.ok) location.replace(r.returnTo || 'https://www.discogs.com/');
    else document.documentElement.dataset.wenylExt = 'failed';
  });
})();
