/**
 * Harnais d'audit de #530 : le Bilan par la ligne de commande — ses lectures, les séries repérées,
 * « Adopter » une suggestion et supprimer un automatisme —, sur l'exemple et sur un fichier fabriqué de
 * données inventées (D84). Chaque valeur lue vient de la fonction du cœur que l'écran appelle ; chaque
 * geste écrit, par la commande, les mêmes lignes que la fonction du cœur que l'écran appelle (principe
 * 13, D89).
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés ; hors registre (celui d'I12, points 7
 * et 8, est `couverture-i12-harnais.test.ts`). De niveau 1, comme aux harnais de #527, #544, #545 et
 * #546 (principe 13, D89, I12) : les lectures des points 1 et 2, les gestes des points 3 et 4, les
 * mêmes lignes par l'écran et par la commande (point 5), la coupure de « Adopter », celle de « Réviser »
 * (point 6). De niveau 0 : « Adopter » ne réécrit pas le besoin en place — son montant passé, perdu,
 * ne reviendrait pas après correction (D50). De niveau 2 : un nombre de périodes qui n'est pas un entier d'au moins 1
 * (#560).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  adoptSuggestion,
  automationLabel,
  automationsByRank,
  exampleLedger,
  lastPeriods,
  readBudgetAhead,
  readBudgetComparison,
  readDetectedSeries,
  readReviewAlerts,
  reviewCategories,
  reviewProvisionsAt,
  reviewReplenishments,
  reviewRowShown,
  reviseNeed,
  seriesKey,
  unclassifiedSpending,
  withIdSource,
  type Ledger,
  type Operation,
  removeAutomation,
  writeEcriture,
} from '../src/index.js';
import { executer, generateurIds } from '../bin/commandes.js';

const SQL = await initSqlJs();
const DATE = '2026-10-15';
/** La date des gestes « Adopter » : dans la période qui finit le 27/09, avant la fin du besoin d'Alimentation de l'exemple. */
const ADOPTION = '2026-09-15';

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
const enJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** Ce que le cœur rend, que la lecture contient, aux noms près qu'elle ajoute à côté des identifiants. */
const contient = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(contient) : typeof v === 'object' && v !== null ? expect.objectContaining(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, contient(x)]))) : v;

async function fichier(plus?: (store: LedgerStore) => void): Promise<Uint8Array> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  plus?.(store);
  const octets = store.export();
  store.close();
  return octets;
}
const op = (id: string, date: string, label: string, amount: number, plus: Partial<Operation> = {}): Operation => ({
  id,
  accountId: 'acc-principal',
  origin: 'imported',
  date,
  label,
  normalizedLabel: label.toUpperCase(),
  amount,
  state: 'untreated',
  ...plus,
});

const MOIS = ['2026-04-10', '2026-05-10', '2026-06-10', '2026-07-10', '2026-08-10', '2026-09-10', '2026-10-10'];
/** Des courses classées en Alimentation, chaque mois depuis avril, pour que sa suggestion diffère de sa cible ; un automatisme. */
function courses(s: LedgerStore): void {
  for (const [i, jour] of MOIS.entries()) {
    s.upsert('operations', op(`op-courses-${i}`, jour, `CARTE HYPER ${i}`, -120000 - i * 1000, { state: 'locked' }));
    s.upsert('subOperations', { id: `sub-courses-${i}`, operationId: `op-courses-${i}`, share: { kind: 'variable' }, categoryId: 'cat-alim', tirelireId: 'env-alim' });
  }
  s.upsert('automations', { id: 'auto-hyper', name: 'Hyper', selection: { labelPattern: 'CARTE HYPER' }, action: { categoryId: 'cat-alim', state: 'lock' }, rank: 'm' });
}
/**
 * Le fichier fabriqué : l'exemple, les courses ; un prélèvement d'assurance chaque mois, que le budget ne
 * porte pas et qui reste à classer, pour une série repérée — l'écran y tait donc la suggestion (#534).
 */
const FABRIQUE = await fichier((s) => {
  courses(s);
  for (const [i, jour] of MOIS.entries()) s.upsert('operations', op(`op-assur-${i}`, jour.slice(0, 8) + '03', 'PRLV ASSURANCE HABITATION', -3150));
});
/** Ce que l'exemple laisse à traiter, classé : tant qu'il reste une dépense à classer, l'écran ne propose aucun montant (#534). */
function toutClasser(s: LedgerStore): void {
  for (const o of exampleLedger().operations.filter((x) => x.state === 'untreated')) {
    s.upsert('operations', { ...o, state: 'locked' });
    s.upsert('subOperations', { id: `sub-${o.id}`, operationId: o.id, share: { kind: 'variable' }, categoryId: 'cat-sorties', tirelireId: 'env-divers' });
  }
}
/** Le fichier à adopter : l'exemple et les courses, sans rien à classer sur les périodes lues ; l'écran y montre la suggestion. */
const A_ADOPTER = await fichier((s) => (courses(s), toutClasser(s)));
const EXEMPLE = await fichier();
const CAS = [
  { nom: 'l’exemple', octets: EXEMPLE },
  { nom: 'un fichier fabriqué', octets: FABRIQUE },
  { nom: 'le fichier à adopter', octets: A_ADOPTER },
];

async function ledgerDe(octets: Uint8Array): Promise<Ledger> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
  const l = s.load();
  s.close();
  return l;
}
function poser(octets: Uint8Array) {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-530-'));
  writeFileSync(join(dossier, 'budget.sqlite'), octets);
  return { dossier, chemin: join(dossier, 'budget.sqlite') };
}
async function lire(octets: Uint8Array, args: string[]) {
  const { dossier } = poser(octets);
  const r = await jouer([args[0]!, 'budget.sqlite', '--date', DATE, ...args.slice(1)], dossier);
  expect(r.code, r.erreur).toBe(0);
  return r.json();
}
async function lignes(octets: Uint8Array): Promise<Map<string, Record<string, unknown>>> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
  const m = new Map(s.rowsNewerThan({}).map((r) => [`${r.t}/${r.id}`, r.v]));
  s.close();
  return m;
}

/** Point 5 : la commande validée et la fonction du cœur que l'écran appelle écrivent les mêmes lignes. */
async function memesLignes(octets: Uint8Array, args: string[], parLeCoeur: (l: Ledger, s: LedgerStore, nouvelId: () => string) => void) {
  const { dossier, chemin } = poser(octets);
  const full = [args[0]!, 'budget.sqlite', ...args.slice(1)];
  const p = await jouer(full, dossier);
  expect(p.code, p.erreur).toBe(0);
  const [at, site] = (p.json()['proposal'] as string).split('.');
  const e = await jouer([...full, '--valider', p.json()['proposal']], dossier);
  expect(e.code, e.erreur).toBe(0);
  const parCommande = await lignes(new Uint8Array(readFileSync(chemin)));
  const store = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true, instance: { siteId: site! }, now: () => Number(at) });
  const nouvelId = generateurIds(Number(at), site!);
  withIdSource(nouvelId, () => parLeCoeur(store.load(), store, nouvelId));
  const parCoeur = await lignes(store.export());
  store.close();
  expect(parCommande.size).toBe(parCoeur.size);
  for (const [k, v] of parCoeur) expect(parCommande.get(k), k).toEqual(v);
  expect(p.json()['changes'].length).toBeGreaterThan(0);
  return p.json();
}

describe('[niveau 1] #530 · 1. Lire le Bilan', () => {
  for (const k of CAS)
    it(`${k.nom} : pour 3, 6 ou 12 périodes, avec ou sans les revenus, ce que les fonctions de l’écran rendent`, async () => {
      const l = await ledgerDe(k.octets);
      for (const horizon of [3, 6, 12])
        for (const withIncome of [false, true]) {
          const d = await lire(k.octets, ['bilan', '--periodes', String(horizon), ...(withIncome ? ['--revenus'] : [])]);
          const periods = lastPeriods(l, DATE, horizon);
          const budget = readBudgetAhead(l, DATE, horizon);
          const alertes = readReviewAlerts(l, DATE, horizon, !!budget);
          expect(d['horizon']).toBe(horizon);
          expect(d['withIncome']).toBe(withIncome);
          expect(d['periods']).toEqual(enJson(periods));
          expect(d['budget']?.periods).toEqual(budget ? contient(enJson(budget.periods)) : undefined);
          expect(d['budget']?.shortfalls).toEqual(budget ? contient(enJson(budget.shortfalls)) : undefined);
          expect(d['budget']?.uncovered.map((a: any) => a.message)).toEqual(budget ? alertes.uncovered.map((a) => a.message) : undefined);
          expect(d['budget']?.dueDateShortfalls.map((a: any) => a.dueDate)).toEqual(budget ? alertes.dueDateShortfalls.map((a) => a.dueDate) : undefined);
          const comparaison = readBudgetComparison(l, periods, horizon, DATE);
          const rows = comparaison.lines.filter((x) => reviewRowShown(x.review, withIncome));
          expect(d['rows'].map((r: any) => [r.name, r.periods, r.average, r.target ?? null, r.gap, r.verdict, r.suggestion ?? null])).toEqual(
            enJson(rows.map((x) => [x.review.name, x.review.periods, x.average, x.review.target ?? null, x.gap ?? null, x.verdict ?? null, x.suggestion ?? null])),
          );
          expect(d['toClassify']).toEqual(comparaison.toClassify ?? null);
          expect(d['replenishments']).toEqual(contient(enJson(reviewReplenishments(l, periods))));
          expect(d['provisions']).toEqual(contient(enJson(reviewProvisionsAt(l, DATE))));
          expect(d['automations'].map((a: any) => [a.automationId, a.label, a.action])).toEqual(automationsByRank(l).map((a) => [a.id, automationLabel(a), contient(a.action)]));
        }
    }, 30_000);

  it('le fichier à adopter porte une suggestion qui diffère de la cible, un écart, un automatisme, et des revenus avec --revenus seulement', async () => {
    const d = await lire(A_ADOPTER, ['bilan']);
    expect(d['toClassify']).toBeNull();
    const alim = d['rows'].find((r: any) => r.categoryId === 'cat-alim');
    expect(alim.suggestion).toBeGreaterThan(0);
    expect(alim.suggestion).not.toBe(alim.target);
    expect(alim.gap).toBe(alim.average - alim.target);
    expect(d['automations'].find((a: any) => a.automationId === 'auto-hyper')).toMatchObject({ automationId: 'auto-hyper', label: 'Hyper', action: { categoryId: 'cat-alim', categoryName: 'Alimentation' } });
    expect(d['rows'].every((r: any) => r.nature === 'expense')).toBe(true);
  });

  it('le fichier fabriqué, où des dépenses restent à classer : la lecture tait la suggestion, comme l’écran, et dit ce qui reste à classer', async () => {
    const d = await lire(FABRIQUE, ['bilan']);
    const alim = d['rows'].find((r: any) => r.categoryId === 'cat-alim');
    expect(alim.suggestion).toBeUndefined();
    expect(d['toClassify']).toMatchObject({ count: expect.any(Number), total: expect.any(Number) });
    expect(d['toClassify'].count).toBeGreaterThan(0);
  });

  it('la moyenne retenue est celle du nombre de périodes lu : sur 3, 6 ou 12, chacune la sienne', async () => {
    // Plus de douze mois de courses, de plus en plus chères : les trois moyennes diffèrent.
    const long = await fichier((s) => {
      for (let i = 0; i < 14; i++) {
        const jour = `${i < 4 ? 2025 : 2026}-${String(((8 + i) % 12) + 1).padStart(2, '0')}-10`;
        s.upsert('operations', op(`op-long-${i}`, jour, `CARTE HYPER L${i}`, -50000 - i * 10000, { state: 'locked' }));
        s.upsert('subOperations', { id: `sub-long-${i}`, operationId: `op-long-${i}`, share: { kind: 'variable' }, categoryId: 'cat-alim', tirelireId: 'env-alim' });
      }
    });
    const l = await ledgerDe(long);
    const moyennes: number[] = [];
    for (const [horizon, cle] of [[3, 'avg3'], [6, 'avg6'], [12, 'avg12']] as const) {
      const r = reviewCategories(l, lastPeriods(l, DATE, horizon), DATE).find((x) => x.categoryId === 'cat-alim')!;
      const d = await lire(long, ['bilan', '--periodes', String(horizon)]);
      const lu = d['rows'].find((x: any) => x.categoryId === 'cat-alim');
      expect(lu.average, cle).toBe(r[cle]);
      expect(lu.gap).toBe(r[cle] - r.target!);
      moyennes.push(lu.average);
    }
    expect(new Set(moyennes).size).toBe(3);
  });

  it('[niveau 2] un nombre de périodes qui n’est pas un entier d’au moins 1 : mal appelée, code 2', async () => {
    const { dossier } = poser(EXEMPLE);
    expect((await jouer(['bilan', 'budget.sqlite', '--periodes', '0'], dossier)).code).toBe(2);
  });
});

describe('[niveau 1] #530 · 2. Les séries repérées', () => {
  for (const k of CAS)
    it(`${k.nom} : les séries dans l’ordre du Bilan, leur identité, leur flux, leurs opérations, et la profondeur de l’historique`, async () => {
      const l = await ledgerDe(k.octets);
      const r = readDetectedSeries(l, DATE);
      const d = await lire(k.octets, ['series-reperees']);
      expect(d['series'].map((s: any) => [s.key, s.operationIds])).toEqual(r.series.map((s) => [seriesKey(s), s.operations.map((o) => o.id)]));
      expect(d['series'].map((s: any) => s.flow)).toEqual(contient(enJson(r.series.map((s) => s.flow))));
      expect(d['history']).toEqual({ first: r.first ?? null, last: r.last ?? null, tooShortFor: r.tooShortFor });
    });

  it('la garder : faire-flux sur ses opérations propose le flux que le panneau du Bilan montre pour cette série', async () => {
    const d = await lire(FABRIQUE, ['series-reperees']);
    expect(d['series'].length).toBeGreaterThan(0);
    const s = d['series'][0];
    const { dossier } = poser(FABRIQUE);
    const p = await jouer(['faire-flux', 'budget.sqlite', '--date', DATE, '--operations', s.operationIds.join(',')], dossier);
    expect(p.code, p.erreur).toBe(0);
    const { id: _a, ...propose } = p.json()['flow'];
    const { id: _b, ...montre } = s.flow;
    for (const [cle, v] of Object.entries(montre)) if (!cle.endsWith('Name')) expect(propose[cle], cle).toEqual(v);
  });
});

describe('[niveau 1] #530 · 3, 5 et 6. « Adopter » une suggestion', () => {
  /** La ligne d'Alimentation que l'écran montre à la date d'adoption, sur 6 périodes : celle de la comparaison au budget (#534). */
  const ligneAlim = (l: Ledger) => {
    const x = readBudgetComparison(l, lastPeriods(l, ADOPTION, 6), 6, ADOPTION).lines.find((y) => y.review.categoryId === 'cat-alim')!;
    if (x.suggestion === undefined) throw new Error('L’écran ne montre pas de suggestion pour Alimentation.');
    return x.review;
  };

  it('clôt le besoin récurrent qui pèse le plus à la fin de la période courante et en ouvre un pareil à la suivante, au montant de l’écran : les mêmes lignes que adoptSuggestion', async () => {
    const l = await ledgerDe(A_ADOPTER);
    const row = ligneAlim(l);
    const attendu = adoptSuggestion(l, row, ADOPTION, 'x');
    if (!attendu.ok) throw new Error(attendu.message);
    const p = await memesLignes(A_ADOPTER, ['adopter-suggestion', '--date', ADOPTION, '--categorie', 'Alimentation'], (ledger, store, nouvelId) => {
      const r = ligneAlim(ledger);
      const a = adoptSuggestion(ledger, r, ADOPTION);
      if (!a.ok) throw new Error(a.message);
      store.upsert('needs', a.closed);
      store.upsert('needs', a.opened);
    });
    expect(p).toMatchObject({ needId: attendu.need.id, amount: attendu.amount, interval: attendu.interval, effectiveFrom: attendu.effectiveFrom, suggestion: row.suggestion, target: row.target });
    expect(p['effectiveFrom']).toBe('2026-09-28');
    expect(p['changes'].find((c: any) => c.id === attendu.need.id).columns).toEqual([expect.objectContaining({ column: 'active_to', after: '2026-09-27' })]);
    // Point 6 : la coupure est celle de « Réviser » (écran Tirelires), au montant près.
    const revise = reviseNeed(l, attendu.need, ADOPTION, 'x');
    expect(attendu.closed).toEqual(revise.closed);
    expect(attendu.opened).toEqual({ ...revise.opened, amount: attendu.amount });
  });

  it('[niveau 0] le besoin révisé n’est pas réécrit en place : validé, il garde son montant et ses dates, seule sa fin vient à la période courante (D50)', async () => {
    const l = await ledgerDe(A_ADOPTER);
    const row = ligneAlim(l);
    const attendu = adoptSuggestion(l, row, ADOPTION, 'x');
    if (!attendu.ok) throw new Error(attendu.message);
    expect(attendu.amount).not.toBe(attendu.need.amount);
    const { dossier, chemin } = poser(A_ADOPTER);
    const args = ['adopter-suggestion', 'budget.sqlite', '--date', ADOPTION, '--categorie', 'cat-alim'];
    const p = await jouer(args, dossier);
    expect((await jouer([...args, '--valider', p.json()['proposal']], dossier)).code).toBe(0);
    const apres = await ledgerDe(new Uint8Array(readFileSync(chemin)));
    const ancien = apres.needs.find((n) => n.id === attendu.need.id)!;
    expect(ancien).toEqual({ ...attendu.need, activeTo: '2026-09-27' });
    const ouvert = apres.needs.find((n) => n.id === p.json()['openedNeedId'])!;
    expect(ouvert).toMatchObject({ amount: attendu.amount, activeFrom: '2026-09-28' });
    expect(apres.needs.filter((n) => n.tirelireId === attendu.need.tirelireId && n.id !== ancien.id && n.id !== ouvert.id)).toEqual(
      l.needs.filter((n) => n.tirelireId === attendu.need.tirelireId && n.id !== ancien.id),
    );
  });

  it('par la ligne « Budget » d’une tirelire, et pour 3 ou 12 périodes', async () => {
    const { dossier } = poser(A_ADOPTER);
    for (const n of ['3', '12']) expect((await jouer(['adopter-suggestion', 'budget.sqlite', '--date', ADOPTION, '--tirelire', 'env-alim', '--periodes', n], dossier)).code).toBe(0);
  });

  it('une ligne sans suggestion, sans tirelire, ou sans besoin récurrent en vigueur : refusée en le disant, code 1, rien n’est écrit', async () => {
    const sansBesoin = await fichier((s) => {
      toutClasser(s);
      const ex = exampleLedger();
      for (const [i, jour] of ['2026-06-10', '2026-07-10', '2026-08-10', '2026-09-10'].entries()) {
        s.upsert('operations', op(`op-c-${i}`, jour, `CARTE HYPER ${i}`, -120000, { state: 'locked' }));
        s.upsert('subOperations', { id: `sub-c-${i}`, operationId: `op-c-${i}`, share: { kind: 'variable' }, categoryId: 'cat-alim', tirelireId: 'env-alim' });
      }
      // Le besoin d'Alimentation n'est plus en vigueur à la date de lecture.
      for (const n of ex.needs.filter((x) => x.tirelireId === 'env-alim')) s.upsert('needs', { ...n, activeTo: '2026-10-01' });
    });
    for (const [octets, args, motif] of [
      [EXEMPLE, ['--date', DATE, '--categorie', 'cat-alim'], new RegExp(`il reste ${exampleLedger().operations.filter((o) => o.state === 'untreated' && o.amount < 0).length} dépenses à classer`)],
      // Une seule période close : trop peu pour suggérer.
      [A_ADOPTER, ['--date', '2026-03-15', '--categorie', 'cat-alim'], /pas de montant par période suggéré/],
      [A_ADOPTER, ['--date', ADOPTION, '--categorie', 'Logement'], /aucune tirelire|ne montre pas/],
      [sansBesoin, ['--date', DATE, '--categorie', 'cat-alim'], /aucun budget par période en vigueur/],
    ] as const) {
      const { dossier, chemin } = poser(octets);
      const avant = readFileSync(chemin);
      const r = await jouer(['adopter-suggestion', 'budget.sqlite', ...args], dossier);
      expect(r.code, r.sortie).toBe(1);
      expect(r.erreur).toMatch(motif);
      expect(r.erreur).toContain('Rien n’a été écrit.');
      expect(readFileSync(chemin).equals(avant)).toBe(true);
    }
  });

  it('la même ligne, une dépense laissée à classer sur les périodes lues : l’écran tait la suggestion, la commande refuse en disant ce qui reste à classer, code 1, rien n’est écrit', async () => {
    const octets = await fichier((s) => {
      courses(s);
      s.upsert('operations', op('op-a-classer', '2026-08-20', 'PRLV INCONNU', -4500));
    });
    const l = await ledgerDe(octets);
    const periods = lastPeriods(l, ADOPTION, 6);
    const x = readBudgetComparison(l, periods, 6, ADOPTION).lines.find((y) => y.review.categoryId === 'cat-alim')!;
    expect(x.review.suggestion).toBeDefined();
    expect(x.suggestion).toBeUndefined();
    expect(unclassifiedSpending(l, periods, ADOPTION)).toEqual({ count: 1, total: 4500 });
    const { dossier, chemin } = poser(octets);
    const avant = readFileSync(chemin);
    const r = await jouer(['adopter-suggestion', 'budget.sqlite', '--date', ADOPTION, '--categorie', 'cat-alim'], dossier);
    expect(r.code, r.sortie).toBe(1);
    expect(r.erreur).toMatch(/reste 1 dépense à classer/);
    expect(r.erreur).toContain('45,00');
    expect(r.erreur).toContain('Rien n’a été écrit.');
    expect(readFileSync(chemin).equals(avant)).toBe(true);
  });
});

describe('[niveau 1] #530 · 4 et 5. Supprimer un automatisme', () => {
  it('retire l’automatisme comme le « × » du Bilan, avec son nom et ce qu’il pose : les mêmes lignes que le magasin, que l’écran appelle', async () => {
    const p = await memesLignes(FABRIQUE, ['supprimer-automatisme', '--automatisme', 'auto-hyper'], (l, store) => {
      const r = removeAutomation(l, 'auto-hyper');
      if (r.ok) writeEcriture(store, r.ecriture);
    });
    expect(p['automation']).toMatchObject({ automationId: 'auto-hyper', label: 'Hyper', action: { categoryId: 'cat-alim', categoryName: 'Alimentation', state: 'lock' } });
  });

  it('un automatisme inconnu : refusé en le disant, code 1', async () => {
    const { dossier } = poser(FABRIQUE);
    const r = await jouer(['supprimer-automatisme', 'budget.sqlite', '--automatisme', 'n-existe-pas'], dossier);
    expect(r.code).toBe(1);
    expect(r.erreur).toContain('Aucun automatisme n’a l’identifiant « n-existe-pas ».');
  });
});
