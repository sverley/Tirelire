/**
 * Lire le paquet d'une référence (#821). Celui d'avant le groupe, en `v: 1`, ne se reçoit plus comme un paquet (#942) : son contenu est celui que
 * portent les dépôts d'un ancien salon, et se lit par la voie que prend la mise à jour. Celui d'un groupe s'adresse à un lecteur inventé (D84).
 */
import { openFormerDeposits } from '../../src/avant-groupe.js';
import { checkDeposit } from '../../src/depots.js';
import { openFormer, openSigned } from '../../src/enveloppe.js';
import { enterGroup, instanceIdentity, receiveBundleFile, type LedgerStore, type MemberList } from '../../src/index.js';

/** Le secret de l'instance qui lit, inventé : le paquet d'un groupe le compte parmi ses membres. */
export const LECTEUR = 'bGVjdGV1ci1pbnZlbnRlLWZvcm1hdHMtcHVibGllcy0';

/** Celui à qui s'adresse le paquet d'un groupe : une instance de ce jeu, sous cette clé, avec l'identité du lecteur. */
export function lecteur(vierge: LedgerStore, dataset: string, cle: string): LedgerStore {
  vierge.joinDataset(dataset, cle);
  vierge.setLocal('identity_secret', LECTEUR);
  return vierge;
}

/** Reçoit ce paquet dans une instance vierge ; lève comme le fait le cœur quand il ne se lit pas. */
export async function recevoirLePaquet(vierge: LedgerStore, dataset: string, cle: string, texte: string): Promise<void> {
  const enveloppe = JSON.parse(texte) as { v: number };
  lecteur(vierge, dataset, cle);
  if (enveloppe.v !== 1) {
    const { message } = await openSigned(cle, enveloppe);
    const { appareils } = JSON.parse(message) as { appareils: MemberList };
    if (!appareils.members.some((m) => m.id === instanceIdentity(vierge).id)) throw new Error('Le paquet ne compte pas le lecteur parmi les membres.');
    enterGroup(vierge, appareils);
    await receiveBundleFile(vierge, texte);
    return;
  }
  checkDeposit(vierge, await openFormer(cle, enveloppe));
  const { applied, skipped } = (await openFormerDeposits(vierge, [{ id: 1, envelope: enveloppe }]))({ room: 'https://relais.exemple.invalid/r/essai', latest: 1, generation: 'essai' });
  if (!applied || skipped) throw new Error('Le paquet n’a rien apporté.');
}
