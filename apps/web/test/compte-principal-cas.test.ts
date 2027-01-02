/**
 * Harnais d'audit de #209 — « Le compte principal existe dans toute base, même vide », second
 * fichier : les niveaux 2 à 4, hors registre (D81). Le premier, `compte-principal.test.ts`, dit ce que
 * le harnais mesure et comment ; ce fichier reprend le point 6 du « Fait quand » : ce qui tenait tient.
 *
 * 6. L'exemple, chargé comme l'application le fait (`replaceWith`), donne le même plan qu'avant #209
 *    à trois dates ; un relevé inventé (D84) importé sur le compte principal, comme l'écran Import
 *    (`prepareImport`, puis la chaîne automatique), donne les mêmes opérations, rapprochements et
 *    ventilations compris. L'identifiant du compte principal peut changer avec #209 : il est
 *    remplacé par « principal » des deux côtés avant comparaison, et les identifiants des
 *    opérations importées ne sont pas comparés (ils portent le compte, D09).
 *
 * Ce que `main` donnait avant #209 est dans `compte-principal-209.avant.json`, adapté par #184 (la
 * part d'un lissage décidé, `smoothing`, et ce qu'une échéance demande, rattrapage et plancher, sans
 * rien lisser d'office ; les montants demandés, financés et virés sont ceux d'avant) : les plans au
 * 6 septembre 2026, au 20 octobre 2026 et au 10 janvier 2027, et l'import du relevé ci-dessous ;
 * adapté encore par #393 (l'ordre permanent du plan porte ses ordres, son signalement et ses parts,
 * le plan propose l'ordre et sa ventilation, le message dit « enregistré » ; le virement
 * « TIRELIRE LIVRET A » du relevé, que l'ordre de l'exemple reprend, prend ses parts, qu'il n'a pas
 * encore (#395), et reste non affecté, D21) ; adapté par #206 (le libellé du plan, `label`, devient la
 * liste `labels`, ici d'un seul libellé, le même), rien d'autre ne changeant ; adapté par #477 (point 6
 * de son « Fait quand » : la dotation ne dépend plus du solde ; le 20 octobre, Enfants et loisirs ne
 * rattrape plus ses 36 €, et l'avertissement `belowCushion` disparaît ; le 10 janvier, la taxe
 * foncière, pleine, demande encore sa croisière) ; adapté par #474 (elle ne se dit plus « en avance »), et par cela seul.
 *
 * Niveaux (D83) : 2 — un résultat faux, l'usage restant possible.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LedgerStore,
  addDays,
  bankMultiAccountProfile,
  computePlan,
  exampleLedger,
  LEDGER_KEYS,
  parseCsv,
  parseRows,
  prepareImport,
  rankBetween,
  runPipeline,
  type Ledger,
} from '@tirelire/core';
import { exempleSansReleve } from '../../../packages/core/test/exemple-sans-releve';

const SQL = await initSqlJs();
const CLES = ['accounts', 'tirelires', 'needs', 'categories', 'plannedFlows', 'operations', 'subOperations', 'shortfallAnswers', 'automations', 'importProfiles'] as const;
type Cle = (typeof CLES)[number];
type Ligne = Record<string, unknown> & { id: string };
const DATES = ['2026-09-06', '2026-10-20', '2027-01-10'];
const AVANT = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'compte-principal-209.avant.json'), 'utf8')) as {
  plans: Record<string, unknown>;
  releve: unknown;
};

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Outils
// ─────────────────────────────────────────────────────────────────────────────────────────────

function instance(): Promise<LedgerStore> {
  return LedgerStore.create({ sqlJs: SQL });
}

function lignes(store: LedgerStore, cle: Cle): Ligne[] {
  return (store.load()[cle] as unknown as Ligne[]).slice();
}

/** Le compte principal vivant d'une base : un et un seul, sinon le premier fichier l'a déjà dit. */
function principal(store: LedgerStore): Ligne {
  const p = lignes(store, 'accounts').filter((a) => a['kind'] === 'principal' && !a['deletedAt']);
  expect(p.length, 'la base n’a pas un compte principal et un seul').toBe(1);
  return p[0]!;
}

/** Charge l'exemple comme l'application (`replaceWith`) : toutes les tables, puis les réglages. */
/**
 * L'exemple tel que l'instantané l'a lu : avant tout relevé, son ordre daté de sa première période en cours (#898), et sans la ventilation que #395 a ajoutée à son ordre vers le
 * Livret A, ni les automatismes que #899 y a mis, que l'instantané ne connaissait pas. Ce test vérifie le stockage, non l'exemple.
 */
function exempleDeLInstantane(): Ledger {
  const l = exempleSansReleve();
  l.automations = [];
  l.plannedFlows = l.plannedFlows.map((f) => {
    if (f.id !== 'flow-vir-livret') return f;
    const { action: _ventilation, ...sans } = f;
    return { ...sans, periodicity: { ...f.periodicity, anchorDate: '2026-08-28' } };
  });
  return l;
}

function charger(store: LedgerStore, l: Ledger = exempleDeLInstantane()): void {
  for (const cle of CLES) for (const r of l[cle] as unknown as Ligne[]) store.upsert(cle, r as never);
  for (const [k, v] of Object.entries(l.settings)) if (k !== 'siteId') store.setSetting(k as never, v as never);
}

const NUM_PRINCIPAL = '00011111333';
const NUM_LIVRET = '00022222333';

/** Relevé inventé (D84), au format des exports bancaires français : le compte principal et le livret de l'exemple. */
const RELEVE = [
  'Date transaction;Date comptabilisation;Num Compte;Libellé Compte;Libellé opération;Libellé complet;Catégorie;Sous-Catégorie;Montant;Pointée;',
  '28/08/2026;28/08/2026;00011111333;Compte Courant;VIR SEPA RECU SALAIRE EMPLOYEUR;VIR SEPA RECU DE: EMPLOYEUR SA MOTIF: SALAIRE AOUT;Revenus du travail;Salaires;3400,00;Non;',
  '01/09/2026;01/09/2026;00011111333;Compte Courant;VIR TIRELIRE LIVRET A;VIR PERMANENT TIRELIRE LIVRET A;Épargne;Virement interne;-600,00;Non;',
  '01/09/2026;01/09/2026;00022222333;Livret A;VIR TIRELIRE LIVRET A;VIR PERMANENT TIRELIRE LIVRET A;Épargne;Virement interne;600,00;Non;',
  '03/09/2026;03/09/2026;00011111333;Compte Courant;CARTE X1234 02/09 SUPERMARCHE;CARTE X1234 02/09 SUPERMARCHE DU BOURG;Vie quotidienne;Alimentation;-85,40;Non;',
  '03/09/2026;03/09/2026;00011111333;Compte Courant;CARTE X1234 02/09 SUPERMARCHE;CARTE X1234 02/09 SUPERMARCHE DU BOURG;Vie quotidienne;Alimentation;-85,40;Non;',
  '04/09/2026;04/09/2026;00011111333;Compte Courant;CARTE X1234 03/09 BOULANGERIE DU COIN;CARTE X1234 03/09 BOULANGERIE DU COIN;Vie quotidienne;Alimentation;-12,30;Non;',
  '05/09/2026;05/09/2026;00011111333;Compte Courant;ECHEANCE PRET IMMO 000123;ECHEANCE PRET IMMO 000123;Logement;Crédit;-950,00;Non;',
  '05/09/2026;05/09/2026;00011111333;Compte Courant;VIR LOYER LOCATAIRE;VIR SEPA RECU DE: LOCATAIRE MOTIF: LOYER SEPTEMBRE;Revenus;Loyers;700,00;Non;',
  '05/09/2026;05/09/2026;00011111333;Compte Courant;VIR CAF ALLOCATIONS;VIR SEPA RECU DE: CAF;Revenus;Allocations;100,00;Non;',
].join('\r\n');

/** L'import comme l'écran Import (`doImport`) : profil sur le compte principal, opérations retenues, puis la chaîne automatique. */
function importer(store: LedgerStore): void {
  const p = bankMultiAccountProfile('profil-209');
  p.accountMap = { [NUM_PRINCIPAL]: principal(store).id, [NUM_LIVRET]: 'acc-livret' };
  store.upsert('importProfiles', p as never);
  store.upsert('automations', { id: 'auto-supermarche-209', name: 'Supermarché', selection: { labelPattern: 'SUPERMARCHE' }, action: { categoryId: 'cat-alim' }, rank: rankBetween(undefined, undefined) } as never);
  const lu = parseRows(parseCsv(RELEVE), p);
  expect(lu.errors, 'le relevé inventé ne se lit pas').toEqual([]);
  const prep = prepareImport(store.load(), lu.rows, p);
  const ops = prep.candidates.filter((c) => (c.exact ? false : c.probable ? (c.similarity ?? 0) < 0.5 : true)).map((c) => c.operation);
  for (const o of ops) store.upsert('operations', o);
  const dates = ops.map((o) => o.date).sort();
  if (!dates.length) return;
  runPipeline(store.load(), dates[0]!, addDays(dates[dates.length - 1]!, 1), (patch) => {
    for (const o of patch.operations) store.upsert('operations', o);
    for (const a of patch.subOperations) store.upsert('subOperations', a);
    for (const id of patch.removedSubOperations ?? []) store.remove('subOperations', id);
    return store.load();
  });
}

/** Les opérations importées, sans leurs identifiants, chaque virement désignant son pendant par son rang. */
function releve(store: LedgerStore): unknown {
  const ops = lignes(store, 'operations').filter((o) => o['origin'] === 'imported' && !o['deletedAt']);
  const cle = (o: Ligne) => [o['accountId'], o['date'], o['label'], o['amount']].join('|');
  const tries = [...ops].sort((a, b) => (cle(a) < cle(b) ? -1 : cle(a) > cle(b) ? 1 : 0));
  const rang = new Map(tries.map((o, i) => [o.id, i]));
  const ventilations = lignes(store, 'subOperations').filter((a) => !a['deletedAt']);
  const ou_ = (v: unknown) => v ?? null;
  return tries.map((o) => ({
    accountId: o['accountId'],
    date: o['date'],
    label: o['label'],
    details: ou_(o['details']),
    amount: o['amount'],
    state: o['state'],
    oneOff: ou_(o['oneOff']),
    plannedFlowId: ou_(o['plannedFlowId']),
    transferAccountId: ou_(o['transferAccountId']),
    transfer: o['transferOperationId'] ? (rang.get(String(o['transferOperationId'])) ?? 'inconnue') : null,
    allocations: ventilations
      .filter((a) => a['operationId'] === o.id)
      .map((a) => ({ categoryId: ou_(a['categoryId']), tirelireId: ou_(a['tirelireId']), share: ou_(a['share']), replenishment: ou_(a['replenishment']) }))
      .map((a) => JSON.stringify(a))
      .sort(),
  }));
}

/** Une valeur, l'identifiant du compte principal remplacé par « principal », pour comparer par-delà #209. */
function sansIdentite(v: unknown, id: string): unknown {
  return JSON.parse(JSON.stringify(v).split(JSON.stringify(id).slice(1, -1)).join('principal'));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Assertions, partagées avec les témoins rouges
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** Ce qui reste à virer vers la « Carte enfants », aucun virement fait après septembre, que le Plan dit depuis #701 : en octobre la dotation, en janvier ce qui s'est accumulé. */
const A_VIRER_ENFANTS: Record<string, number> = { '2026-10-20': 20000, '2027-01-10': 93500 };

/** Le plan sans ce virement et son écart, une fois leur montant constaté. */
function sansDotationTiers(date: string, plan: unknown): unknown {
  const attendu = A_VIRER_ENFANTS[date];
  if (attendu === undefined) return plan;
  const p = plan as { transfers: Array<{ accountId: string; net: number }>; gaps: Array<{ toAccountId: string; amount: number }> };
  expect(p.transfers.find((x) => x.accountId === 'acc-enfants')?.net, 'à virer vers « Carte enfants »').toBe(attendu);
  expect(p.gaps.filter((g) => g.toAccountId === 'acc-enfants').map((g) => g.amount)).toEqual([attendu]);
  return { ...p, transfers: p.transfers.filter((x) => x.accountId !== 'acc-enfants'), gaps: p.gaps.filter((g) => g.toAccountId !== 'acc-enfants') };
}

/** Le plan sans le virement vers la « Carte enfants », que le Plan montre depuis #588 (point 9) quand rien n'y reste à virer. */
function sansDemandeSatisfaite(plan: unknown): unknown {
  const p = plan as { transfers?: Array<{ accountId: string; net: number; orders: unknown[]; bankOrder?: unknown }> };
  return { ...p, transfers: p.transfers?.filter((x) => x.accountId !== 'acc-enfants' || x.net !== 0 || x.orders.length > 0 || x.bankOrder) };
}

/**
 * Le grand livre sans le prélèvement de la taxe foncière, le 20 octobre, une fois constaté ce qu'il change depuis
 * #590 : 900,00 à ramener du livret, avant le 15 octobre. Le reste du plan est celui d'avant.
 */
function sansRetour(date: string, relu: ReturnType<LedgerStore['load']>): ReturnType<LedgerStore['load']> {
  // Les plans gardés listent les lignes dans l'ordre de l'exemple, celui du fichier d'alors ; les montants n'en dépendent pas (#879).
  const lu = { ...relu };
  for (const cle of LEDGER_KEYS) {
    const rang = new Map(exampleLedger()[cle].map((x, i) => [x.id, i]));
    (lu[cle] as Array<{ id: string }>) = [...relu[cle]].sort((a, b) => (rang.get(a.id) ?? -1) - (rang.get(b.id) ?? -1));
  }
  // Le matelas ajouté à l'exemple par #757 (D98) n'était pas dans ces plans : sans lui, tout le reste en est inchangé.
  const l = { ...lu, needs: lu.needs.filter((n) => n.kind !== 'buffer') };
  if (date !== '2026-10-20') return l;
  expect(computePlan(l, date).gaps.filter((g) => g.tirelireId === 'env-tf')).toMatchObject([{ fromAccountId: 'acc-livret', amount: 90000, before: '2026-10-15', late: true }]);
  return { ...l, plannedFlows: l.plannedFlows.filter((f) => f.id !== 'flow-tf') };
}

/** Les avertissements du plan ont changé de mots, et rien d'autre (#1077) : le plan gardé les dit comme aujourd'hui. */
function auxMotsDeLEcran(plan: unknown): unknown {
  return JSON.parse(
    JSON.stringify(plan)
      .replaceAll('toutes les dotations ;', 'toutes les mises de côté ;')
      .replaceAll('La marge est sous la marge minimum que vous avez fixée.', 'Le reste disponible est sous le minimum à garder que vous avez fixé.')
      .replaceAll('Les dotations dépassent ce que le compte principal contient : le non affecté est négatif.', 'Les mises de côté dépassent ce que le compte principal contient : ce qui reste hors tirelires est négatif.'),
  );
}

function verifierMemePlan(plans: Record<string, unknown>): void {
  for (const [date, attendu] of Object.entries(AVANT.plans)) expect(sansDotationTiers(date, sansDemandeSatisfaite(plans[date])), `le plan du ${date} n’est plus celui d’avant #209`).toEqual(auxMotsDeLEcran(attendu));
}

function verifierMemeReleve(vu: unknown): void {
  expect(vu, 'l’import du relevé ne donne plus les mêmes opérations qu’avant #209').toEqual(AVANT.releve);
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// 6. Ce qui tenait tient encore
// ─────────────────────────────────────────────────────────────────────────────────────────────

describe('#209 · 6. ce qui tenait tient encore', () => {
  it('l’exemple se charge et donne le même plan qu’avant, à trois dates [niveau 2]', async () => {
    const s = await instance();
    charger(s);
    const id = principal(s).id;
    verifierMemePlan(Object.fromEntries(DATES.map((d) => [d, sansIdentite(computePlan(sansRetour(d, s.load()), d), id)])));
  });

  it('un relevé importé sur le compte principal donne les mêmes opérations, classements compris [niveau 2]', async () => {
    const s = await instance();
    charger(s);
    importer(s);
    verifierMemeReleve(sansIdentite(releve(s), principal(s).id));
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Témoins rouges : les mêmes assertions, sur une version volontairement cassée du besoin
// ─────────────────────────────────────────────────────────────────────────────────────────────

it.fails('témoin rouge · un plan qui n’est plus celui d’avant [niveau 2]', () => {
  verifierMemePlan(Object.fromEntries(DATES.map((d) => [d, { totals: {} }])));
});

it.fails('témoin rouge · un import qui perd une opération [niveau 2]', () => {
  verifierMemeReleve((AVANT.releve as unknown[]).slice(1));
});
