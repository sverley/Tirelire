/**
 * L'appel à Enable Banking, fait par Android et non par la page (#1004) : le service refuse la requête préalable du
 * navigateur. La règle de la page (D106) ne s'y applique donc pas ; c'est ici que l'appel est borné à cette adresse, sans
 * suivre de redirection. Les cookies, communs aux appels d'Android, sont coupés dans `MainActivity.java`.
 */
import { CapacitorHttp } from '@capacitor/core';
import { BANK_SERVICE } from '@tirelire/core';
import { isNative } from './platform';

/** Le délai du cœur interrompt avant ; celui-ci ferme ce qui resterait ouvert derrière lui, en millisecondes. */
const DELAI = 150_000;

/** Les réponses qui n'ont pas de corps. */
const SANS_CORPS = [204, 205, 304];

export const appelDeLaBanque: typeof fetch = async (adresse, { method = 'GET', headers, body, signal } = {}) => {
  if (!isNative) throw new Error('Seule l’application Android lit la banque.');
  const url = new URL(String(adresse));
  if (url.origin !== BANK_SERVICE) throw new Error('Cette adresse n’est pas celle d’Enable Banking.');
  signal?.throwIfAborted();
  const reponse = CapacitorHttp.request({
    url: url.href,
    method,
    // Sans lui, Android donnerait le modèle du téléphone.
    headers: { ...Object.fromEntries(new Headers(headers)), 'user-agent': 'Tirelire' },
    ...(typeof body === 'string' ? { data: body } : {}),
    disableRedirects: true,
    responseType: 'text',
    connectTimeout: DELAI,
    readTimeout: DELAI,
  });
  // Android ne sait pas interrompre un appel parti : sa réponse, si elle vient, se perd.
  const { status, data } = await new Promise<Awaited<typeof reponse>>((rendre, rejeter) => {
    signal?.addEventListener('abort', () => rejeter(signal.reason), { once: true });
    reponse.then(rendre, rejeter);
  });
  // Android rend un corps JSON déjà lu.
  return new Response(SANS_CORPS.includes(status) ? null : typeof data === 'string' ? data : JSON.stringify(data), { status });
};
