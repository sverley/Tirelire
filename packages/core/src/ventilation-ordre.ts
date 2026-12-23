/**
 * La ventilation d'un ordre permanent (#394, D21, D27) : sa lecture, part par part, avec ce que les
 * parts n'absorbent pas, non affecté sur le compte d'accueil ; la vérification de sa correction, et
 * ses refus. Le panneau du flux d'Opérations, l'écran Plan et l'assistant la montrent ; la ligne de
 * commande la rend (#527, point 11). L'interface n'en garde que les textes et la saisie en texte.
 *
 * Tout s'y lit en positif : le montant de l'ordre et ses parts, quel que soit le compte où l'ordre est
 * décrit. Le signe se rend à l'écriture (`signedAllocation`).
 */
import type { AllocationLine, Cents, Category, Id, PlannedFlow, Share, SubOperation, Tirelire } from './model.js';
import { resolveShares } from './suboperations.js';

/** Les noms que la ventilation montre : ceux du fichier, ou ceux d'un brouillon de l'assistant. */
export interface PartNames {
  /** Les tirelires vivantes : celles qu'une part peut nommer, et que le panneau propose. */
  tirelires: Array<Pick<Tirelire, 'id' | 'name'>>;
  categories: Array<Pick<Category, 'id' | 'name'>>;
  /**
   * Les tirelires retirées, que la part d'un ordre enregistré peut encore nommer (#407, points 5 et
   * 8) : la part se lit sous leur nom, marquée comme retirée ; le panneau ne les propose pas.
   */
  retirees?: Array<Pick<Tirelire, 'id' | 'name'>>;
}

/** La tirelire retirée que nomme une part, s'il y en a une. */
function retiredTirelire(l: { tirelireId?: Id | undefined }, names: PartNames): Pick<Tirelire, 'id' | 'name'> | undefined {
  if (!l.tirelireId || names.tirelires.some((x) => x.id === l.tirelireId)) return undefined;
  return names.retirees?.find((x) => x.id === l.tirelireId);
}

/** Ce qu'une part nomme : la tirelire, la catégorie, ou « tirelire · catégorie ». */
export function orderPartName(l: { tirelireId?: Id | undefined; categoryId?: Id | undefined }, names: PartNames): string {
  const t = l.tirelireId ? (names.tirelires.find((x) => x.id === l.tirelireId)?.name ?? retiredTirelire(l, names)?.name ?? 'tirelire retirée') : undefined;
  const c = l.categoryId ? (names.categories.find((x) => x.id === l.categoryId)?.name ?? 'catégorie retirée') : undefined;
  return [t, c].filter(Boolean).join(' · ');
}

/** Une part d'un ordre, lue : sa forme en positif, son montant pour le montant de l'ordre. */
export interface OrderAllocationLine {
  share: Share;
  amount: Cents;
  tirelireId?: Id;
  categoryId?: Id;
  /** La tirelire de la part est retirée (#407). */
  retired?: true;
}

export interface OrderAllocationReading {
  lines: OrderAllocationLine[];
  /** Le montant de l'ordre moins la somme des parts : négatif quand les parts le dépassent. */
  unallocated: Cents;
  /**
   * Sur une ventilation que le plan propose : ce que le non affecté apporte aux charges fixes du compte
   * d'accueil, à hauteur de leur part (D60, #588) ; absent quand il n'y en a pas.
   */
  forCharges?: Cents;
}

/**
 * La ventilation d'un ordre de `amount` : une ligne par part, par le calcul même de l'opération qui
 * reprend une occurrence de l'ordre (`resolveShares`, #393 point 2), et le non affecté. Les parts
 * peuvent être signées : elles se lisent en positif. `charges` est la part des charges du compte
 * d'accueil, pour une ventilation que le plan propose (#588).
 */
export function readOrderAllocation(amount: Cents, allocation: AllocationLine[] | undefined, names: PartNames, charges: Cents = 0): OrderAllocationReading {
  const parts = signedAllocation(allocation ?? [], 1).map((l, i) => ({ ...l, id: `p${i}`, operationId: 'ordre' }) as SubOperation);
  const resolved = resolveShares(Math.abs(amount), parts);
  const lines = parts.map((p) => ({
    share: p.share,
    amount: resolved.get(p.id) ?? 0,
    ...(p.tirelireId ? { tirelireId: p.tirelireId } : {}),
    ...(p.categoryId ? { categoryId: p.categoryId } : {}),
    ...(retiredTirelire(p, names) ? { retired: true as const } : {}),
  }));
  const unallocated = Math.abs(amount) - lines.reduce((s, l) => s + l.amount, 0);
  const forCharges = Math.max(0, Math.min(unallocated, charges));
  return { lines, unallocated, ...(forCharges > 0 ? { forCharges } : {}) };
}

/**
 * Une part telle qu'on la corrige : sa forme, et sa valeur lue de la saisie — `amount`, en centimes,
 * pour une part fixe ; `pct` pour une part en pourcentage. Absente : la valeur manque, ou ne se lit
 * pas (un pourcentage nul ou négatif ne se lit pas).
 */
export interface OrderPartInput {
  tirelireId?: Id;
  categoryId?: Id;
  kind: Share['kind'];
  amount?: Cents;
  pct?: number;
}

/**
 * Les parts corrigées, lues telles qu'elles sont, sans rien refuser : de quoi dire chaque part pendant
 * qu'on la remplit (#408, point 2). Une part dont le montant ou le pourcentage manque vaut zéro ;
 * `checkOrderCorrection` seule décide de ce qui s'écrit.
 */
export function typedOrderAllocation(parts: OrderPartInput[]): AllocationLine[] {
  return parts.map((p) => {
    const share: Share = p.kind === 'fixed' ? { kind: 'fixed', amount: Math.max(p.amount ?? 0, 0) } : p.kind === 'percent' ? { kind: 'percent', pct: p.pct ?? 0 } : { kind: 'variable' };
    return { ...(p.tirelireId ? { tirelireId: p.tirelireId } : {}), ...(p.categoryId ? { categoryId: p.categoryId } : {}), share };
  });
}

export type OrderCorrection = { ok: true; amount: Cents; allocation: AllocationLine[] } | { ok: false; message: string };

/**
 * Ce que la correction écrit, ou le refus qui nomme ce qui ne va pas (point 4 de #394, D27, D85). Des
 * parts qui dépassent le montant ne sont pas refusées : la lecture le dit.
 */
export function checkOrderCorrection(amount: Cents | undefined, parts: OrderPartInput[], names: PartNames): OrderCorrection {
  if (amount === undefined || amount <= 0) return { ok: false, message: 'Indiquez le montant de l’ordre, en euros, plus grand que zéro.' };
  if (parts.filter((p) => p.kind === 'variable').length > 1) return { ok: false, message: 'Une seule part peut prendre le reste : choisissez une autre forme pour les autres.' };
  const allocation: AllocationLine[] = [];
  for (const [i, p] of parts.entries()) {
    const n = `La part ${i + 1}`;
    if (!p.tirelireId && !p.categoryId) return { ok: false, message: `${n} ne nomme ni tirelire ni catégorie : choisissez-en au moins une.` };
    const nom = `${n} (${orderPartName({ tirelireId: p.tirelireId || undefined, categoryId: p.categoryId || undefined }, names)})`;
    let share: Share;
    if (p.kind === 'fixed') {
      if (p.amount === undefined || p.amount <= 0) return { ok: false, message: `${nom} : indiquez son montant, en euros, plus grand que zéro.` };
      share = { kind: 'fixed', amount: p.amount };
    } else if (p.kind === 'percent') {
      if (p.pct === undefined || !(p.pct > 0)) return { ok: false, message: `${nom} : indiquez son pourcentage, plus grand que zéro.` };
      if (p.pct > 100) return { ok: false, message: `${nom} : un pourcentage ne dépasse pas 100.` };
      share = { kind: 'percent', pct: p.pct };
    } else share = { kind: 'variable' };
    allocation.push({ ...(p.tirelireId ? { tirelireId: p.tirelireId } : {}), ...(p.categoryId ? { categoryId: p.categoryId } : {}), share });
  }
  return { ok: true, amount, allocation };
}

/**
 * La seule règle du sens d'une part fixe d'un ordre permanent (D60, #724) : elle vaut son montant dans
 * le sens `sign`, quel que soit le signe écrit. `1` la lit en positif ; le signe du montant d'un ordre
 * la lit, et l'écrit, dans le sens de cet ordre.
 */
export function signedAllocation(allocation: AllocationLine[], sign: 1 | -1): AllocationLine[] {
  return allocation.map((l) => ({ ...l, share: l.share.kind === 'fixed' ? { kind: 'fixed', amount: sign * Math.abs(l.share.amount) } : l.share }));
}

/**
 * L'ordre `flow` avec exactement le montant et les parts corrigés, le reste de l'ordre gardé —
 * ancrage, nom, sélection, état (#393, point 10).
 */
export function withOrderAllocation(flow: PlannedFlow, amount: Cents, allocation: AllocationLine[]): PlannedFlow {
  const sign: 1 | -1 = flow.amount > 0 ? 1 : -1;
  const state = flow.action?.state;
  const action = { ...(allocation.length ? { allocation: signedAllocation(allocation, sign) } : {}), ...(state ? { state } : {}) };
  const next: PlannedFlow = { ...flow, amount: sign * amount };
  delete next.kept; // corriger l'ordre met fin au choix de le garder tel quel (#205, point 7)
  if (Object.keys(action).length) next.action = action;
  else delete next.action;
  return next;
}
