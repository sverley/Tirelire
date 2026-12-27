/*
 * Le service worker de l'APK (#896), servi sous le nom de celui du site, `sw.js` : il ne sert rien, il
 * retire celui d'un APK d'avant et ce qu'il gardait, puis montre l'interface de l'APK installé.
 *
 * Aucune page de l'APK ne l'inscrit. C'est l'ancienne interface, que l'ancien service worker sert encore
 * au premier lancement après une mise à jour, qui fait chercher `sw.js` par le navigateur et trouve
 * celui-ci. Il reste dans les versions suivantes : on peut venir de n'importe quelle version d'avant.
 *
 * Il ne touche pas aux données : elles sont dans la base locale, pas dans ces caches. La page rechargée se
 * ferme comme à tout rechargement, en mettant à l'abri ce qui n'était pas encore enregistré (#675).
 */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => e.waitUntil(retirer()));

async function retirer() {
  const pages = await self.clients.matchAll({ type: 'window' });
  // Avant de recharger : la page rechargée ne trouve plus ni cache, ni service worker, et lit l'APK.
  for (const nom of await caches.keys()) await caches.delete(nom);
  await self.registration.unregister();
  await Promise.allSettled(pages.map((page) => page.navigate(page.url)));
}
