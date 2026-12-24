/**
 * La ventilation d'un ordre permanent (#394, D21, D27, D60, D94) : sa lecture, part par part, avec
 * ce que les parts n'absorbent pas, non affecté sur le compte d'accueil ; sa correction dans un
 * panneau, et les refus de ce panneau. Le cœur la lit et la vérifie (`ventilation-ordre.ts`, #527,
 * point 11) ; ce module n'en garde que les textes et la saisie en texte, pour `VentilationOrdre.svelte`
 * et `PanneauVentilation.svelte` — le panneau du flux, l'écran Plan et l'assistant.
 *
 * Tout s'y lit en positif : le montant de l'ordre et ses parts, quel que soit le compte où l'ordre
 * est décrit. Le signe se rend à l'écriture (`ventilationSignee`).
 */
import {
  checkOrderCorrection,
  orderPartName,
  readOrderAllocation,
  signedAllocation,
  typedOrderAllocation,
  withOrderAllocation,
  type AccountCharges,
  type AllocationLine,
  type Cents,
  type Id,
  type OrderPartInput,
  type PartNames,
  type PlannedFlow,
  type Share,
} from '@tirelire/core';
import { centsToInput, inputToCents, money } from './format';

/** Le texte qui explique la ventilation : affiché dans l'assistant, replié sur l'écran Plan (D94). */
export const EXPLICATION_VENTILATION =
  'Un ordre permanent se répartit entre vos tirelires en parts : une part fixe (un montant), une part en pourcentage du montant de l’ordre, ou la part restante, qui prend ce qui reste. Ce que les parts n’absorbent pas reste sans tirelire sur le compte qui reçoit le virement.';

export interface LigneDeVentilation {
  /** Ce que la part nomme : la tirelire, la catégorie, ou les deux. */
  nom: string;
  /** Sa forme, en mots : « part fixe », « 30 % », « le reste ». */
  forme: string;
  /** Son montant pour le montant de l'ordre, en positif. */
  montant: Cents;
  tirelireId?: Id;
  share: Share;
  /** La tirelire de la part est retirée : la part se montre sous son nom, marquée comme retirée (#407). */
  retiree?: true;
}

export interface LectureDeVentilation {
  lignes: LigneDeVentilation[];
  /** Le montant de l'ordre moins la somme des parts : négatif quand les parts le dépassent. */
  nonAffecte: Cents;
  /** Ce que le non affecté apporte aux charges fixes du compte, sur une ventilation proposée (#588) ; compris dans `nonAffecte`. */
  pourLesCharges: Cents;
}

/** Les noms que la ventilation montre (`PartNames`, au cœur). */
export type Noms = PartNames & {
  /** Aucune tirelire vivante, à l'écran Opérations : le choix d'une tirelire ne se montre pas (#39). */
  sansChoixDeTirelire?: boolean;
};

/** Ce qu'une part nomme : la tirelire, la catégorie, ou « tirelire · catégorie » (au cœur). */
export const nomDeLaPart = orderPartName;

/**
 * La ventilation d'un ordre de `montant` (positif) : une ligne par part, par le calcul même de
 * l'opération qui reprend une occurrence de l'ordre (`readOrderAllocation`, au cœur), et le non
 * affecté. Les parts peuvent être signées : elles se lisent en positif. `charges` est la part des charges
 * du compte d'accueil, sur une ventilation que le plan propose (#588).
 */
export function lireVentilation(montant: Cents, allocation: AllocationLine[] | undefined, noms: Noms, charges: Cents = 0): LectureDeVentilation {
  const lu = readOrderAllocation(montant, allocation, noms, charges);
  const lignes = lu.lines.map((p) => ({
    nom: nomDeLaPart(p, noms),
    forme: p.share.kind === 'fixed' ? 'part fixe' : p.share.kind === 'percent' ? `${String(p.share.pct).replace('.', ',')} %` : 'le reste',
    montant: p.amount,
    ...(p.tirelireId ? { tirelireId: p.tirelireId } : {}),
    share: p.share,
    ...(p.retired ? { retiree: true as const } : {}),
  }));
  return { lignes, nonAffecte: lu.unallocated, pourLesCharges: lu.forCharges ?? 0 };
}

/** La ligne de ce que les parts n'absorbent pas, « Sans tirelire » à l'écran (#474), ou rien quand c'est nul (point 1 de #394). */
export function ligneNonAffecte(nonAffecte: Cents, compte: string): { libelle: string; detail?: string } | undefined {
  if (nonAffecte === 0) return undefined;
  const libelle = `Sans tirelire sur « ${compte} »`;
  return nonAffecte < 0 ? { libelle, detail: `les parts dépassent le montant de ${money(-nonAffecte)}` } : { libelle };
}

/** Ce que la part des charges d'un compte compte, en mots : « Loyer 900,00 €, Aide −300,00 € » (#588). */
export function chargesEnMots(charges: AccountCharges): string {
  return charges.lines.map((l) => `${l.name} ${money(l.amount)}`).join(', ');
}

// ---------------------------------------------------------------------------
// Le panneau de correction
// ---------------------------------------------------------------------------

export type FormeDeLaPart = Share['kind'];

/** Une part telle que le panneau la montre : ses champs en texte. */
export interface PartEnSaisie {
  tirelireId: Id | '';
  categoryId: Id | '';
  forme: FormeDeLaPart;
  /** Un montant en euros pour une part fixe, un pourcentage pour une part en pourcentage. */
  valeur: string;
}

/** Les parts d'une ventilation, en saisie. */
export function enSaisie(allocation: AllocationLine[] | undefined): PartEnSaisie[] {
  return signedAllocation(allocation ?? [], 1).map((l) => ({
    tirelireId: l.tirelireId ?? '',
    categoryId: l.categoryId ?? '',
    forme: l.share.kind,
    valeur: l.share.kind === 'fixed' ? centsToInput(l.share.amount) : l.share.kind === 'percent' ? String(l.share.pct).replace('.', ',') : '',
  }));
}

/** Un pourcentage absent, nul ou négatif se lit `undefined`. */
function pourcentage(s: string): number | undefined {
  const t = s.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
  const n = Number(t);
  return n > 0 ? n : undefined;
}

/** Les parts en saisie, leurs valeurs lues du texte, pour le cœur. */
export function lirePartsSaisies(parts: PartEnSaisie[]): OrderPartInput[] {
  return parts.map((p) => {
    const amount = p.forme === 'fixed' ? inputToCents(p.valeur) : undefined;
    const pct = p.forme === 'percent' ? pourcentage(p.valeur) : undefined;
    return {
      ...(p.tirelireId ? { tirelireId: p.tirelireId } : {}),
      ...(p.categoryId ? { categoryId: p.categoryId } : {}),
      kind: p.forme,
      ...(amount !== undefined ? { amount } : {}),
      ...(pct !== undefined ? { pct } : {}),
    };
  });
}

/**
 * Les parts en saisie, lues telles qu'elles sont, sans rien refuser (#408, point 2) : le cœur les lit
 * (`typedOrderAllocation`) ; `validerCorrection` seule décide de ce qui s'écrit.
 */
export function allocationDeSaisie(parts: PartEnSaisie[]): AllocationLine[] {
  return typedOrderAllocation(lirePartsSaisies(parts));
}

export type Correction = { ok: true; montant: Cents; allocation: AllocationLine[] } | { ok: false; message: string };

/** Ce que le panneau écrit, ou le refus qui nomme ce qui ne va pas : le cœur le vérifie (`checkOrderCorrection`, #394, D27, D85). */
export function validerCorrection(montantTexte: string, parts: PartEnSaisie[], noms: Noms): Correction {
  const v = checkOrderCorrection(inputToCents(montantTexte), lirePartsSaisies(parts), noms);
  return v.ok ? { ok: true, montant: v.amount, allocation: v.allocation } : v;
}

/** Les parts lues en positif, dans le signe de l'ordre (au cœur). */
export const ventilationSignee: (allocation: AllocationLine[], sign: 1 | -1) => AllocationLine[] = signedAllocation;

/** L'ordre avec exactement le montant et les parts que montre le panneau, le reste gardé (au cœur, #393 point 10). */
export const avecVentilation: (flow: PlannedFlow, montant: Cents, allocation: AllocationLine[]) => PlannedFlow = withOrderAllocation;
