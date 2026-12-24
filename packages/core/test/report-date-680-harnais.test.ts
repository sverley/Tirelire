/**
 * Harnais d'audit de #680, composé parmi les tests du codeur et complété : le report d'une tirelire se date. Le calcul,
 * le geste, ce qui se lit, la ligne de commande et le format. L'écran et l'assistant :
 * `apps/web/test/report-date-680-ecran-harnais.test.ts`. Données inventées (D84) : l'exemple de l'issue.
 *
 * Niveaux (D83) : 1 pour le passé que rien ne refait sans réponse (principe 4, I10), l'échange entre instances (I8, C8)
 * et la ligne de commande (I12) ; 2 pour les règles des points 1, 7 et 9.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  BUDGET_JSON_FORMAT,
  BUDGET_JSON_VERSION,
  LEDGER_KEYS,
  LedgerStore,
  TABLES,
  TirelireSection,
  budgetPeriodContaining,
  dateProposals,
  emptyLedger,
  euros,
  exportBundle,
  importBundle,
  indexLedger,
  lireBudgetJson,
  pendingRolloverText,
  problemeDeForme,
  rowProblem,
  saveTirelirePanel,
  tirelireBalance,
  tirelirePanelFields,
  tirelireQuestionText,
  verifierFichier,
  REPORT,
  type DatedRollover,
  type Ledger,
  type PastAnswer,
  type TirelirePanel,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_10 = '2026-06-10';
const P = 'acc-principal';
const GARDER: DatedRollover = { mode: 'unlimited' };
const LIBERER: DatedRollover = { mode: 'none' };
const JUILLET = { from: '2026-07-01' };
const simple = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

function banc(rollover: DatedRollover[] | undefined, asOf = LE_10) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: P, name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.tirelires.push({ id: 't', name: 'Sorties', placement: [], openingBalances: [], openingDate: '2026-01-01', ...(rollover ? { rollover } : {}) });
  l.needs.push({ id: 'n', tirelireId: 't', kind: 'recurring', amount: euros(100), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
  let ecrits = 0;
  const lignes = (key: string) => (l as unknown as Record<string, Array<{ id: string }>>)[key]!;
  const cible = {
    ledger: l,
    asOf,
    newId: () => 'neuf',
    periodStart: () => budgetPeriodContaining(asOf, 1).start,
    mainAccountId: () => P,
    upsert(key: string, row: { id: string }) {
      ecrits++;
      const t = lignes(key);
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove(key: string, id: string) {
      (l as unknown as Record<string, unknown>)[key] = lignes(key).filter((x) => x.id !== id);
    },
  };
  const s = new TirelireSection(cible as never);
  const t = () => l.tirelires[0]!;
  const panneau = (v: Partial<TirelirePanel>, r?: PastAnswer) => {
    const ligne = saveTirelirePanel(l, asOf, t(), { ...tirelirePanelFields(t(), P), ...v });
    if (!ligne.ok) throw new Error(ligne.message);
    return s.saveTirelireRow(t(), ligne.row, r);
  };
  return { l, s, t, panneau, ecrits: () => ecrits, reports: () => t().rollover };
}
const soldes = (l: Ledger) => ['2026-03-31', '2026-06-10', '2026-07-10', '2026-08-10'].map((d) => tirelireBalance(l.tirelires[0]!, indexLedger(l), d) / 100);

describe('[niveau 1] #680 — le calcul (points 1 à 4, 14)', () => {
  it.each<[string, DatedRollover[] | undefined, number[]]>([
    ['illimité', [GARDER], [300, 600, 700, 800]],
    ['sans report déclaré', undefined, [300, 600, 700, 800]],
    ['ne plus garder au 1er juillet', [GARDER, { ...JUILLET, mode: 'none' }], [300, 600, 700, 100]],
    ['plafonner au 1er juillet', [GARDER, { ...JUILLET, mode: 'capped', months: 3 }], [300, 600, 700, 400]],
    ['garder au 1er juillet', [LIBERER, { ...JUILLET, mode: 'unlimited' }], [100, 100, 100, 200]],
    ['une date en milieu de période vaut à la suivante', [GARDER, { from: '2026-06-15', mode: 'none' }], [300, 600, 700, 100]],
  ])('%s', (_nom, reports, attendus) => expect(soldes(banc(reports).l)).toEqual(attendus));

  it('[niveau 2] point 1 : un déficit ne se rattrape pas dans une période qui le remet à zéro, et se rattrape dans une période qui le garde', () => {
    const enDeficit = (reports: DatedRollover[], asOf: string) => {
      const { l } = banc(reports, asOf);
      l.operations.push({ id: 'o', accountId: P, date: '2026-05-05', plannedDate: '2026-05-05', amount: -euros(900), label: 'Sorties', source: 'manual' } as never);
      l.subOperations.push({ id: 'so', operationId: 'o', share: { kind: 'variable' }, tirelireId: 't' } as never);
      return dateProposals(l, asOf).deficitCatchUp.length;
    };
    const puisZero: DatedRollover[] = [GARDER, { ...JUILLET, mode: 'none' }];
    expect([enDeficit([GARDER], LE_10), enDeficit(puisZero, LE_10)]).toEqual([1, 1]);
    expect([enDeficit([GARDER], '2026-07-10'), enDeficit(puisZero, '2026-07-10')]).toEqual([1, 0]);
  });
});

describe('[niveau 1] #680 — le geste (points 5 à 9)', () => {
  it('point 5 : la question offre le 1er juillet, donne les deux soldes, et dit ce qui se libérera', () => {
    const a = banc([GARDER]);
    const r = a.s.editRollover(a.t(), false);
    expect(r).toMatchObject({ ok: false, question: { from: '2026-07-01', before: euros(600), after: euros(100), releases: true } });
    expect(simple(r.ok ? '' : r.message)).toMatch(/À partir du 1er juillet 2026, il les garde, et ce qui est déjà de côté.*sera libéré.*10 juin 2026 de 600,00.* à 100,00/);
    expect(a.ecrits()).toBe(0);
    const b = banc([LIBERER]);
    const q = b.s.editRollover(b.t(), true);
    expect(q).toMatchObject({ ok: false, question: { from: '2026-07-01', releases: false } });
    expect(q.ok ? '' : q.message).not.toContain('libéré');
    const c = banc([GARDER]);
    expect(c.panneau({ rollover: 'capped', rolloverMonths: 3 })).toMatchObject({ ok: false, question: { from: '2026-07-01', after: euros(400), releases: true } });
  });

  it('point 6 : « à partir de » garde ce qui précède, remplace ce qui suit, et n’ajoute pas deux fois le même', () => {
    const a = banc([GARDER]);
    expect(a.s.editRollover(a.t(), false, 'suivante').ok).toBe(true);
    expect(a.reports()).toEqual([GARDER, { ...JUILLET, mode: 'none' }]);
    expect(soldes(a.l)).toEqual([300, 600, 700, 100]);
    expect(a.panneau({ rollover: 'capped', rolloverMonths: 3 }, 'suivante').ok).toBe(true);
    expect(a.reports()).toEqual([GARDER, { ...JUILLET, mode: 'capped', months: 3 }]);
    const b = banc([GARDER, { from: '2026-03-01', mode: 'none' }, { ...JUILLET, mode: 'unlimited' }, { from: '2026-09-01', mode: 'capped', months: 2 }]);
    expect(b.panneau({ rollover: 'none' }, 'suivante').ok).toBe(true);
    expect(b.reports()).toEqual([GARDER, { from: '2026-03-01', mode: 'none' }]);
  });

  it('point 6 : « aussi le passé » et le geste sans question ne laissent que le report demandé, sans date', () => {
    const a = banc([GARDER, { from: '2026-03-01', mode: 'capped', months: 2 }]);
    expect(a.s.editRollover(a.t(), false, 'aussi-le-passe').ok).toBe(true);
    expect(a.reports()).toEqual([LIBERER]);
    const b = banc([GARDER], '2026-01-10');
    expect(b.s.editRollover(b.t(), false, 'suivante').ok).toBe(false);
    expect(b.s.editRollover(b.t(), false).ok).toBe(true);
    expect(b.reports()).toEqual([LIBERER]);
  });

  it('[niveau 2] point 7 : recocher « garder » avant la date ne demande rien et rend la tirelire telle qu’elle était, plafond compris', () => {
    for (const avant of [GARDER, { mode: 'capped', months: 12 } as DatedRollover]) {
      const a = banc([avant]);
      a.s.editRollover(a.t(), false, 'suivante');
      expect(a.reports()).toHaveLength(2);
      expect(a.s.editRollover(a.t(), true)).toEqual({ ok: true });
      expect(a.reports()).toEqual([avant]);
    }
  });

  it('point 8 : avec la date du solde initial qui change un flux passé, « à partir de » ne s’offre pas', () => {
    const a = banc([GARDER]);
    a.l.plannedFlows.push({ id: 'f', name: 'Place', kind: 'fixedCharge', amount: -euros(10), accountId: P, action: { tirelireId: 't' }, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, dateWindowDays: 3 });
    const v = { rollover: 'none', openingDate: '2026-03-01' } as const;
    const r = a.panneau(v);
    expect(r).toMatchObject({ ok: false, question: { asOf: LE_10, flows: [{ flowId: 'f' }] } });
    if (r.ok) return;
    expect(r.question!.from).toBeUndefined();
    expect(tirelireQuestionText(r.question!)).toContain('peut se dater en l’enregistrant seul');
    expect(a.panneau(v, 'suivante').ok).toBe(false);
    expect(a.ecrits()).toBe(0);
    expect(a.panneau(v, 'aussi-le-passe').ok).toBe(true);
    expect(a.reports()).toEqual([LIBERER]);
  });

  it('[niveau 2] point 9 : redemander le dernier report déclaré n’écrit rien, et le panneau garde la liste', () => {
    const liste: DatedRollover[] = [GARDER, { ...JUILLET, mode: 'none' }];
    const a = banc(liste);
    expect(tirelirePanelFields(a.t(), P).rollover).toBe('none');
    expect(a.s.editRollover(a.t(), false)).toEqual({ ok: true });
    expect(a.ecrits()).toBe(0);
    expect(a.panneau({ placement: [{ accountId: P, share: { kind: 'variable' } }] }).ok).toBe(true);
    expect(a.reports()).toEqual(liste);
  });

  it('[niveau 2] point 9 : ce que dit la carte tant que le report n’a pas commencé', () => {
    const { t } = banc([GARDER, { ...JUILLET, mode: 'none' }]);
    expect(pendingRolloverText(t(), LE_10, 1)).toBe('Jusqu’au 30 juin 2026, ce qui n’a pas été dépensé est gardé ; à partir du 1er juillet 2026, libéré en fin de période.');
    expect(pendingRolloverText(t(), '2026-07-01', 1)).toBe('');
  });
});

describe('[niveau 1] #680 — la ligne de commande (point 11)', () => {
  const jouer = async (chemin: string, date: string, ...args: string[]) => {
    let [sortie, erreur] = ['', ''];
    const code = await executer([args[0]!, chemin, '--date', date, ...args.slice(1)], { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    return { code, erreur, sortie };
  };
  const valider = async (chemin: string, ...args: string[]) => {
    const essai = await jouer(chemin, LE_10, ...args);
    return essai.code === 0 ? jouer(chemin, LE_10, ...args, '--valider', JSON.parse(essai.sortie).proposal) : essai;
  };
  const carte = async (chemin: string, date: string) => {
    const { shelves } = JSON.parse((await jouer(chemin, date, 'tirelires')).sortie);
    return shelves.flatMap((x: { tirelires: unknown[] }) => x.tirelires)[0];
  };

  /** L'exemple de l'issue, dans un fichier ; `plus` y ajoute ce que le test demande. */
  const fichier = async (plus: (l: Ledger) => void = () => {}) => {
    const store = await LedgerStore.create({ sqlJs: SQL });
    const { l } = banc([GARDER]);
    plus(l);
    for (const k of LEDGER_KEYS) for (const r of l[k] as Array<{ id: string }>) store.upsert(k, r as never);
    store.setSetting('periodStartDay', 1);
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-680-')), 'f.sqlite');
    writeFileSync(f, store.export());
    store.close();
    return f;
  };

  it('« --vaut suivante » date le report ; la lecture rend celui de la période lue, et la liste', async () => {
    const f = await fichier();
    expect((await carte(f, LE_10)).rollovers).toBeUndefined();
    const refus = await jouer(f, LE_10, 'corriger-tirelire', '--tirelire', 'Sorties', '--garder', 'non');
    expect(refus.code).not.toBe(0);
    expect(refus.erreur).toMatch(/--vaut suivante \(à partir du 1er juillet 2026\) ou --vaut aussi-le-passe/);
    expect((await valider(f, 'corriger-tirelire', '--tirelire', 'Sorties', '--garder', 'non', '--vaut', 'suivante')).code).toBe(0);
    const liste = [GARDER, { ...JUILLET, mode: 'none' }];
    expect(await carte(f, LE_10)).toMatchObject({ rollover: GARDER, rollovers: liste, rolloverNotice: expect.stringContaining('Jusqu’au 30 juin 2026') });
    expect(await carte(f, '2026-07-10')).toMatchObject({ rollover: LIBERER, rollovers: liste, balance: euros(700) });
    expect((await valider(f, 'panneau-tirelire', '--tirelire', 'Sorties', '--report', 'capped', '--report-mois', '3', '--vaut', 'suivante')).code).toBe(0);
    expect(await carte(f, '2026-08-10')).toMatchObject({ rollover: { mode: 'capped', months: 3 }, balance: euros(400) });
  });

  it('point 8 : avec la date du solde initial, « --vaut suivante » se refuse, et le refus ne nomme que « aussi-le-passe »', async () => {
    const f = await fichier((l) =>
      l.plannedFlows.push({ id: 'f', name: 'Place', kind: 'fixedCharge', amount: -euros(10), accountId: P, action: { tirelireId: 't' }, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, dateWindowDays: 3 }),
    );
    const args = ['panneau-tirelire', '--tirelire', 'Sorties', '--report', 'none', '--solde-le', '2026-03-01'];
    for (const vaut of [[], ['--vaut', 'suivante']]) {
      const refus = await jouer(f, LE_10, ...args, ...vaut);
      expect(refus.code).not.toBe(0);
      expect(refus.erreur).toContain('Seule réponse : --vaut aussi-le-passe');
      expect(refus.erreur).not.toContain('--vaut suivante');
    }
    expect((await valider(f, ...args, '--vaut', 'aussi-le-passe')).code).toBe(0);
    expect(await carte(f, LE_10)).toMatchObject({ rollover: LIBERER, openingDate: '2026-03-01' });
  });
});

describe('[niveau 1] #680 — le format (point 12)', () => {
  const REFUS: Array<[string, unknown, RegExp]> = [
    ['une liste vide', [], /rollover est vide/],
    ['l’ancienne forme, un objet', { mode: 'unlimited' }, /rollover.*n’est pas une liste/],
    ['une date sur le premier', [{ ...JUILLET, mode: 'none' }], /rollover\[0\]\.from/],
    ['une date absente plus loin', [GARDER, LIBERER], /rollover\[1\]\.from est absent/],
    ['deux fois la même date', [GARDER, { ...JUILLET, mode: 'none' }, { ...JUILLET, mode: 'unlimited' }], /rollover\[2\]\.from.*strictement croissant/],
    ['une date qui décroît', [GARDER, { ...JUILLET, mode: 'none' }, { from: '2026-06-01', mode: 'unlimited' }], /rollover\[2\]\.from.*strictement croissant/],
    ['une date nulle', [GARDER, { from: null, mode: 'none' }], /rollover\[1\]\.from/],
    ['une date qui n’existe pas', [GARDER, { from: '2026-02-30', mode: 'none' }], /rollover\[1\]\.from/],
  ];
  const bonne: DatedRollover[] = [GARDER, { ...JUILLET, mode: 'capped', months: 3 }, { from: '2026-09-01', mode: 'none' }];
  const ligne = (rollover: unknown) => ({ id: 't', name: 'Sorties', placement: [], opening_balances: [], opening_date: '2026-01-01', rollover });

  it.each(REFUS)('%s se refuse, à la colonne, à l’écriture, à la réception, à l’ouverture et au budget JSON', async (_nom, valeur, attendu) => {
    expect(problemeDeForme('tirelires.rollover', valeur, REPORT)).toMatch(attendu);
    const store = await LedgerStore.create({ sqlJs: SQL });
    expect(() => store.upsert('tirelires', { ...banc(undefined).t(), rollover: valeur } as never)).toThrow(/tirelires\.rollover/);
    store.upsert('tirelires', { ...banc(undefined).t(), rollover: [GARDER] });
    const db = new SQL.Database(store.export());
    db.run('UPDATE tirelires SET rollover = ?', [JSON.stringify(valeur)]);
    const verdict = await verifierFichier(db.export(), { sqlJs: SQL });
    expect(JSON.stringify(verdict)).toContain('tirelires.rollover');
    // La réception : le paquet d'une autre instance, dont la colonne a cette valeur.
    const paquet = exportBundle(store);
    const recue = paquet.rows.find((r) => r.t === 'tirelires')!;
    recue.v = { ...recue.v, rollover: JSON.stringify(valeur) };
    const autre = await LedgerStore.create({ sqlJs: SQL });
    expect(() => importBundle(autre, paquet)).toThrow(/tirelires\.rollover/);
    expect(autre.load().tirelires).toEqual([]);
    const lu = lireBudgetJson({ format: BUDGET_JSON_FORMAT, version: BUDGET_JSON_VERSION, tirelires: [ligne(valeur)] });
    expect(lu.ok ? '' : lu.message).toMatch(attendu);
  });

  it('une liste datée s’écrit, se rouvre et se lit au budget JSON ; la version d’avant se refuse', async () => {
    expect(rowProblem(TABLES.tirelires!, 't', { ...ligne(null), placement: '[]', opening_balances: '[]', rollover: JSON.stringify(bonne) })).toBeUndefined();
    const store = await LedgerStore.create({ sqlJs: SQL });
    store.upsert('tirelires', { ...banc(undefined).t(), rollover: bonne });
    const rouvert = await LedgerStore.create({ sqlJs: SQL, bytes: store.export() });
    expect(rouvert.load().tirelires[0]!.rollover).toEqual(bonne);
    expect(lireBudgetJson({ format: BUDGET_JSON_FORMAT, version: BUDGET_JSON_VERSION, tirelires: [ligne(bonne)] }).ok).toBe(true);
    expect(lireBudgetJson({ format: BUDGET_JSON_FORMAT, version: BUDGET_JSON_VERSION - 1, tirelires: [ligne(bonne)] }).ok).toBe(false);
  });

  it('deux instances qui datent chacune le report de la même tirelire convergent, et le conflit se montre (I8, D58)', async () => {
    const a = await LedgerStore.create({ sqlJs: SQL, siteId: 'A' });
    a.upsert('tirelires', { ...banc(undefined).t(), rollover: [GARDER] });
    const b = await LedgerStore.create({ sqlJs: SQL, siteId: 'B' });
    importBundle(b, exportBundle(a));
    const reports = (x: LedgerStore) => x.load().tirelires[0]!.rollover;
    a.upsert('tirelires', { ...a.load().tirelires[0]!, rollover: [GARDER, { ...JUILLET, mode: 'none' }] });
    const deB: DatedRollover[] = [GARDER, { ...JUILLET, mode: 'capped', months: 3 }];
    b.upsert('tirelires', { ...b.load().tirelires[0]!, rollover: deB });
    const [versA, versB] = [exportBundle(b), exportBundle(a)];
    const conflits = [...importBundle(a, versA).conflicts, ...importBundle(b, versB).conflicts];
    expect(conflits.length).toBeGreaterThan(0);
    expect(reports(a)).toEqual(reports(b));
    expect([deB, [GARDER, { ...JUILLET, mode: 'none' }]]).toContainEqual(reports(a));
  });
});
