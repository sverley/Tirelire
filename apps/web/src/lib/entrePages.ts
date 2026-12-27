/**
 * Ce que se disent les pages de ce navigateur qui tiennent le même profil (#906) : « verrouillez-vous », ou « relisez ce que
 * l'appareil garde de lui ». Rien d'autre ne passe : ni secret, ni clé, ni donnée. Une page figée le reçoit à son réveil.
 */
type Message = 'verrouiller' | 'profil';

export interface EntrePages {
  readonly profil: string;
  dire(message: Message): void;
  fermer(): void;
}

/** Sans ce moyen dans le navigateur, chaque page ne suit que ce qu'elle relit. */
export function entrePages(profil: string, recevoir: (message: Message) => void): EntrePages | undefined {
  if (typeof BroadcastChannel === 'undefined') return undefined;
  const canal = new BroadcastChannel(`tirelire/profil/${profil}`);
  canal.onmessage = (e) => recevoir(e.data as Message);
  return { profil, dire: (message) => canal.postMessage(message), fermer: () => canal.close() };
}
