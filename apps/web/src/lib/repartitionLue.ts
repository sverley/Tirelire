/**
 * Ce que l'écran Opérations dit d'une répartition proposée (#817, #823), sur la ligne de l'opération, dans son
 * détail et dans la validation d'ensemble. Tout vient de la proposition du cœur : rien ne se calcule ici (D89).
 */
import type { TransferSplit } from '@tirelire/core';
import { money, shortDate } from './format';

/** Ce que les tirelires ne donnent pas d'un retour : ce qui était non affecté sur le compte, et ce qu'elles ne tiennent pas. `sansPart` : ce qui reste sans part, corrigé ou non. */
export function texteDuSansPart(x: TransferSplit, sansPart: number): string {
  if (!x.takenBack || sansPart !== x.unallocated) return '';
  const { fromUnallocated, uncovered } = x.takenBack;
  const dits = [fromUnallocated > 0 ? `${money(fromUnallocated)} de l’argent hors tirelires de ce compte` : '', uncovered > 0 ? `${money(uncovered)} que ses tirelires ne peuvent pas donner` : ''].filter(Boolean);
  return dits.length ? `, dont ${dits.join(' et ')}` : '';
}

/** Ce que la ligne dit d'une répartition : les parts, le non affecté, et les occurrences que sa validation touche. */
export function texteRepartition(x: TransferSplit): string {
  // Sur un compte au solde inconnu, rien ne dit que le surplus est une avance (#817, point 15).
  const surplus = x.unknownBalanceNote ? 'en plus' : 'd’avance';
  const parts = x.parts
    .filter((p) => p.amount > 0)
    .map((p) => `${p.tirelireName} ${money(p.amount)}${x.takenBack ? ((p.toReturn ?? 0) > 0 ? `, ${money(p.toReturn ?? 0)} à ramener` : '') : p.advance === p.amount ? ` ${surplus}` : p.advance > 0 ? `, dont ${money(p.advance)} ${surplus}` : ''}`);
  if (x.unallocated > 0) parts.push(x.takenBack ? `sans part ${money(x.unallocated)}${texteDuSansPart(x, x.unallocated)}` : `hors tirelires ${money(x.unallocated)}${x.forCharges === x.unallocated ? ' pour les charges de ce compte' : ''}`);
  const manques = x.parts.filter((p) => p.missing > 0).map((p) => `il manque encore ${x.unknownBalanceNote ? 'au moins ' : ''}${money(p.missing)} à ${p.tirelireName}`);
  return [parts.join(', '), ...manques, ...occurrencesDites(x, false), x.oneOff ? 'opération ponctuelle' : '', x.beyondReturnNote ?? '', x.unknownBalanceNote ?? ''].filter(Boolean).join(' · ');
}

/** L'occurrence que l'opération reprend, et celles qui « n'auront pas lieu » ; `deja` : celle qu'elle reprend déjà aussi. */
export function occurrencesDites(x: TransferSplit, deja: boolean): string[] {
  return x.occurrences
    .filter((o) => deja || !o.already)
    .map((o) => (o.gesture === 'resumed' ? `${o.already ? 'déjà rapprochée' : 'rapprochée'} de « ${o.flowName} » prévu le ${shortDate(o.date)}` : `« ${o.flowName} » du ${shortDate(o.date)} n’aura pas lieu`));
}

/** Les lignes d'une répartition dans la validation d'ensemble (#823, point 2) : tout ce que valider écrira. */
export function lignesRepartition(x: TransferSplit): string[] {
  const parts = x.parts.map((p) => `${p.tirelireName} ${money(p.amount)}${x.takenBack && (p.toReturn ?? 0) > 0 ? ` (${money(p.toReturn ?? 0)} à ramener)` : ''}`).join(', ');
  const reste = x.takenBack ? `Sans part : ${money(x.unallocated)}${texteDuSansPart(x, x.unallocated)}` : `Hors tirelires : ${money(x.unallocated)}${x.forCharges > 0 ? `, dont ${money(x.forCharges)} pour les charges de ce compte` : ''}`;
  const occurrences = occurrencesDites(x, true).join(' · ');
  return [parts, reste, occurrences && occurrences[0]!.toUpperCase() + occurrences.slice(1), x.oneOff ? 'Sera marquée « ponctuelle »' : '', x.beyondReturnNote ?? '', x.unknownBalanceNote ?? ''].filter(Boolean);
}
