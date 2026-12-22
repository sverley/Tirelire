/**
 * Le solde initial d'une tirelire, saisi par compte (D19, #483) : les lignes du formulaire de l'écran
 * Tirelires, ce qu'elles enregistrent, et le solde initial dit en euros avec le nom de chaque compte.
 *
 * Sans Svelte ni navigateur : l'écran Tirelires, les conflits de synchronisation et la différence de
 * l'assistant s'en servent.
 */
import { defaultOpeningAccount, type Id, type OpeningPart, type Tirelire } from '@tirelire/core';
import { centsToInput, inputToCents, money } from './format';

/** Une ligne du formulaire : un compte et un montant saisi. */
export interface LigneSoldeInitial {
  accountId: string;
  value: string;
}

/**
 * Les lignes du formulaire d'une tirelire : une par montant de son solde initial ; sans solde initial,
 * une ligne sur le compte par défaut (`defaultOpeningAccount`).
 */
export function lignesDuSoldeInitial(t: Pick<Tirelire, 'openingBalances' | 'placement'>, principalId: Id): LigneSoldeInitial[] {
  if (t.openingBalances.length === 0) return [{ accountId: defaultOpeningAccount(t.placement, principalId), value: centsToInput(0) }];
  return t.openingBalances.map((p) => ({ accountId: p.accountId, value: centsToInput(p.amount) }));
}

/**
 * Ce qu'enregistrent les lignes du formulaire, ou ce qui l'empêche : une ligne sans compte, deux lignes
 * sur le même compte, un montant illisible. Une ligne à 0,00 € ne s'enregistre pas.
 */
export function lireLignesDuSoldeInitial(lignes: LigneSoldeInitial[]): { ok: true; parts: OpeningPart[] } | { ok: false; erreur: string } {
  const parts: OpeningPart[] = [];
  const vus = new Set<string>();
  for (const l of lignes) {
    if (!l.accountId) return { ok: false, erreur: 'Chaque ligne du solde initial vise un compte.' };
    if (vus.has(l.accountId)) return { ok: false, erreur: 'Deux lignes du solde initial visent le même compte : une seule par compte.' };
    vus.add(l.accountId);
    const amount = inputToCents(l.value);
    if (amount === undefined) return { ok: false, erreur: `Solde initial invalide : « ${l.value} ».` };
    if (amount !== 0) parts.push({ accountId: l.accountId, amount });
  }
  return { ok: true, parts };
}

/** Le solde initial dit en euros, chaque montant avec le nom de son compte ; nul, « 0,00 € ». */
export function soldeInitialLisible(parts: OpeningPart[], nomDuCompte: (id: Id) => string | undefined): string {
  if (parts.length === 0) return money(0);
  return parts.map((p) => `${money(p.amount)} sur ${nomDuCompte(p.accountId) ?? p.accountId}`).join(', ');
}

/** Une valeur lue comme un solde initial de tirelire (une liste de montants par compte), ou `undefined`. */
export function commeSoldeInitial(v: unknown): OpeningPart[] | undefined {
  let x = v;
  if (typeof x === 'string') {
    try {
      x = JSON.parse(x);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(x)) return undefined;
  const ok = x.every((p) => typeof p === 'object' && p !== null && typeof (p as OpeningPart).accountId === 'string' && typeof (p as OpeningPart).amount === 'number');
  return ok ? (x as OpeningPart[]) : undefined;
}
