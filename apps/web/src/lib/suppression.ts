/**
 * Supprimer des opérations, depuis quelque écran que ce soit (Opérations, Saisie, « Retirer la
 * correction » du Plan).
 *
 * Une saisie qu'une opération reprend ne se supprime pas tant que la reprise tient (#306, point 9) :
 * l'application le dit, et propose de défaire d'abord la reprise. La reprise défaite, la saisie se
 * supprime, et l'occurrence qu'elle corrigeait ou masquait compte de nouveau. Il en va de même d'une
 * opération importée qu'une autre source reprend, sauf entre deux copies qui restent (#577) : rien ne s'y défait.
 */
import { removalBlockers, removalScope, removeOperations, shownLabel } from '@tirelire/core';
import { app } from './state.svelte';
import { shortDate } from './format';

/** La question quand plusieurs opérations se suppriment ensemble et que `retenues` rapprochements sont à défaire d'abord (#1024). */
const texteDePlusieurs = (n: number, retenues: number, qui: string): string =>
  `Supprimer les ${n} opérations ?\n\nCertaines sont rapprochées de ${qui}, qui ${retenues > 1 ? 'comptent' : 'compte'} à leur place : elles ne se suppriment pas tant que le rapprochement tient.\n\nDéfaire d’abord ${retenues > 1 ? 'ces rapprochements' : 'ce rapprochement'}, puis supprimer les ${n} opérations ?`;

/**
 * Supprime ces opérations et leurs sous-opérations, comme le cœur le compose (`removeOperations`,
 * #527) : la reprise qui retient une saisie défaite d'abord, l'autre côté d'une paire libéré — sauf celui d'une
 * saisie qui corrige un virement prévu, supprimé avec elle, ce que la question dit (#549, point 8). `question`,
 * si elle est donnée, se pose avant ; une reprise qui tient pose la sienne à la place. Rend `true` si la
 * suppression a eu lieu. `ensemble` : l'utilisateur a demandé la suppression de plusieurs opérations, et la question de la
 * reprise dit leur nombre (#1024) ; sans lui, elle parle de la seule saisie, fût-elle à deux côtés.
 */
export function supprimerOperations(demandees: string[], question?: string, ensemble = false): boolean {
  const ids = removalScope(app.ledger, demandees);
  const autres = app.ledger.operations.filter((o) => ids.includes(o.id) && !demandees.includes(o.id));
  const comptes = autres.map((o) => `« ${app.ledger.accounts.find((a) => a.id === o.accountId)?.name ?? '?'} »`).join(', ');
  const aussi = autres.length ? `\n\nCette saisie corrige un virement prévu : son autre côté, sur ${comptes}, sera supprimé avec elle.` : '';
  const reprises = removalBlockers(app.ledger, ids);
  if (reprises.length) {
    const qui = reprises.map((o) => `« ${shownLabel(o)} » du ${shortDate(o.date)}`).join(', ');
    const importee = reprises.every((r) => app.ledger.operations.find((o) => o.id === r.resumedOperationId)?.origin === 'imported');
    const quoi = importee ? 'opération importée' : 'saisie';
    const n = demandees.length;
    const texte = ensemble ? texteDePlusieurs(n, reprises.length, qui) + aussi : `Cette ${quoi} est rapprochée de ${qui}, qui compte à sa place : elle ne se supprime pas tant que le rapprochement tient.\n\nDéfaire d’abord le rapprochement, puis supprimer ${importee ? 'l’' : 'la '}${quoi} ?${aussi}`;
    if (!confirm(texte)) return false;
  } else if (question && !confirm(question + aussi)) return false;
  const { ecriture } = removeOperations(app.ledger, ids, true);
  return !ecriture || app.applyEcriture(ecriture);
}
