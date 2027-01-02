/** Ce que l'écran Opérations dit d'une opération, d'un classement et d'une occurrence, en mots. */
import { type AutomationAction, alive, type ClassementDOperation, type Ledger, type OfferedOccurrence, type OperationReclassee, type OperationState, type PartDeClassement, type Share } from '@tirelire/core';
import { money, shortDate } from './format';

/** D22 : l'état dit qui a le droit d'écrire, pas ce que l'opération est. */
export const stateLabel = (s: OperationState): string => ({ untreated: 'non traitée', reconciled: 'classée automatiquement', locked: 'verrouillée' })[s];

const partDite = (s: Share): string => (s.kind === 'fixed' ? money(s.amount) : s.kind === 'percent' ? `${String(s.pct).replace('.', ',')} %` : 'le reste');

/** Le classement en mots : catégorie, tirelire s'il y en a une, ce que prend chaque part quand il y en a plusieurs, l'état, et « ponctuelle ». */
export function classementDit(ledger: Ledger, c: ClassementDOperation): string {
  const nom = (lignes: Array<{ id: string; name: string; deletedAt?: string }>, id?: string) => alive(lignes).find((x) => x.id === id)?.name;
  const feuilles = (parts: PartDeClassement[], c0?: string, t0?: string): Array<{ nom: string; share: Share }> =>
    parts.flatMap((p) => {
      const categorie = p.categoryId ?? c0;
      const tirelire = p.tirelireId ?? t0;
      return p.parts ? feuilles(p.parts, categorie, tirelire) : [{ nom: [nom(ledger.categories, categorie), nom(ledger.tirelires, tirelire)].filter(Boolean).join(' / '), share: p.share }];
    });
  const lues = feuilles(c.parts);
  const dit = lues.length > 1 ? lues.map((f) => `${f.nom || 'sans catégorie'} (${partDite(f.share)})`).join(' + ') : lues[0]?.nom;
  return `${dit || 'sans catégorie'} · ${stateLabel(c.state)}${c.oneOff ? ' · ponctuelle' : ''}`;
}

/** Ce qu'un geste change d'une opération, avant et après : son classement et, s'il change, son libellé montré (#1052). */
export function changementDit(ledger: Ledger, c: OperationReclassee): string {
  const cote = (x: ClassementDOperation, libelle?: string) => `${libelle === undefined ? '' : `« ${libelle} » · `}${classementDit(ledger, x)}`;
  return `${cote(c.before, c.relabel?.before)} → ${cote(c.after, c.relabel?.after)}`;
}

/** Les opérations classées à la main d'où vient une catégorie proposée (#992). */
export const vosClassements = (n: number): string => (n === 1 ? 'une opération semblable que vous avez classée' : `${n} opérations semblables que vous avez classées`);

/** L'action d'un geste ne donne qu'un libellé (#1054, point 6) : il nomme, il ne classe pas. */
export const neFaitQueNommer = ({ categoryId, tirelireId, allocation, oneOff, userLabel }: AutomationAction): boolean =>
  userLabel !== undefined && !categoryId && !tirelireId && !allocation && oneOff === undefined;

/** Ce que le bouton d'un geste ajoute à son nom quand il enregistre l'automatisme montré (#1073, point 9). */
export const etEnregistrer = ' et enregistrer l’automatisme';

/** L'automatisme qu'un geste vient d'enregistrer, et les autres opérations qu'il a changées (#990, point 4). */
export const automatismeDit = (says: string, autres: number, nomme = false): string =>
  `Automatisme enregistré : ${says}.${autres ? ` Il a ${nomme ? 'nommé' : 'classé'} ${autres} autre${autres > 1 ? 's opérations' : ' opération'}.` : ''}`;

/** Ce qu'une opération reprendra : l'occurrence, ou la saisie qui la corrige ou la masque (D88). */
export function occurrenceText(nomDuFlux: string, occ: OfferedOccurrence): string {
  if (occ.season) return `la saison « ${nomDuFlux}, ${occ.season.label} »`;
  const prevue = `« ${nomDuFlux} » prévu le ${shortDate(occ.date)}`;
  return occ.entry ? `la saisie « ${occ.entry.label} » du ${shortDate(occ.entry.date)}, qui ${occ.entry.amount === 0 ? 'masque' : 'corrige'} ${prevue}` : prevue;
}
