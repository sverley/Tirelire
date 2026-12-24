/**
 * Harnais d'audit de #591, composé parmi les tests du codeur : corriger un besoin qui a un passé, au cœur et par
 * la ligne de commande. L'écran et l'assistant : `apps/web/test/corriger-besoin-591-ecran-harnais.test.ts`.
 * Données inventées (D84) : l'exemple de référence de l'issue.
 *
 * Niveaux (D83) : 1 pour la question qui précède toute écriture (principe 4, I10) et la ligne de commande (I12) ;
 * 2 pour les règles des points 4 à 6.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  adoptSuggestion,
  budgetPeriodContaining,
  emptyLedger,
  euros,
  indexLedger,
  isOnce,
  needPanelFields,
  onceReadingOf,
  onceValidity,
  readOnce,
  revisable,
  reviseNeed,
  saveNeedPanel,
  tirelireBalance,
  type CategoryReview,
  type Need,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_10 = '2026-06-10';

function banc(besoin: Partial<Need> = {}, asOf = LE_10) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.tirelires.push({ id: 't', name: 'Sorties', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' }] });
  l.needs.push({ id: 'n', tirelireId: 't', kind: 'recurring', amount: euros(100), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20, ...besoin });
  let k = 0;
  const cible = {
    ledger: l,
    asOf,
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(asOf, 1).start,
    mainAccountId: () => 'c',
    upsert(key: (typeof LEDGER_KEYS)[number], row: { id: string }) {
      const t = l[key] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove() {},
  };
  const s = new TirelireSection(cible as never);
  const n = () => l.needs.find((x) => x.id === 'n')!;
  const solde = (d: string) => tirelireBalance(l.tirelires[0]!, indexLedger(l), d);
  return { l, s, n, solde };
}

describe('#591 · la question et ses réponses', () => {
  it('[niveau 1] points 1 à 3 — sans réponse rien ne s’écrit ; « à partir de » garde le passé ; « passé » le corrige', () => {
    const a = banc();
    expect(a.s.editNeedAmount(a.n(), euros(150))).toContain('à partir du 1er juillet 2026');
    expect(a.l.needs).toHaveLength(1);
    expect(a.n().amount).toBe(euros(100));
    expect(a.s.editNeedAmount(a.n(), euros(150), 'suivante')).toBe('');
    expect([a.solde('2026-03-31'), a.solde(LE_10), a.solde('2026-07-10')]).toEqual([euros(300), euros(600), euros(750)]);
    expect(a.l.needs).toMatchObject([{ id: 'n', amount: euros(100), activeTo: '2026-06-30' }, { amount: euros(150), activeFrom: '2026-07-01' }]);
    const b = banc();
    expect(b.s.editNeedAmount(b.n(), euros(150), 'aussi-le-passe')).toBe('');
    expect([b.solde('2026-03-31'), b.solde(LE_10)]).toEqual([euros(450), euros(900)]);
  });

  it('[niveau 1] point 1 — chaque champ qui change ce qui a été doté demande d’abord, et n’écrit rien', () => {
    const lignes: Array<[Partial<Need>, Parameters<TirelireSection['correctNeed']>[1]]> = [
      [{}, { amount: euros(150) }],
      [{ kind: 'goal', monthlyAmount: euros(50), amount: euros(900) }, { amount: euros(80) }],
      [{ kind: 'goal', monthlyAmount: euros(50), amount: euros(900) }, { target: euros(500) }],
      [{ kind: 'dueDate', periodicity: { interval: 1, unit: 'year', anchorDate: '2026-09-30' } }, { dueDate: '2026-10-31' }],
    ];
    for (const [besoin, change] of lignes) {
      const b = banc(besoin);
      const avant = structuredClone(b.l.needs);
      expect(b.s.correctNeed(b.n(), change)).toMatchObject({ ok: false, question: { from: '2026-07-01' } });
      expect(b.l.needs).toEqual(avant);
    }
    const b = banc({ kind: 'dueDate', periodicity: { interval: 1, unit: 'year', anchorDate: '2026-09-30' } });
    const fiche = needPanelFields(b.n(), LE_10);
    const avant = structuredClone(b.l.needs);
    // Le total de l'année, le rythme, la date et le genre, par le panneau.
    for (const x of [{ amountBy: 'year' as const, annualTotal: euros(240) }, { interval: 6 }, { anchorDate: '2026-10-31' }, { kind: 'recurring' as const }]) {
      const r = saveNeedPanel(b.n(), { ...fiche, ...x });
      if (!r.ok) throw new Error(r.message);
      expect(b.s.saveNeedRow(b.n(), r.row), JSON.stringify(x)).toMatchObject({ ok: false, question: { from: '2026-07-01' } });
      expect(b.l.needs).toEqual(avant);
    }
  });

  it('[niveau 2] point 5 — le nom et la priorité s’écrivent aussitôt, depuis le panneau', () => {
    const b = banc();
    const r = saveNeedPanel(b.n(), { ...needPanelFields(b.n(), LE_10), name: 'Loisirs', priority: 1 });
    if (!r.ok) throw new Error(r.message);
    expect(b.s.saveNeedRow(b.n(), r.row)).toEqual({ ok: true });
    expect(b.l.needs).toMatchObject([{ id: 'n', name: 'Loisirs', priority: 1 }]);
  });

  it('[niveau 2] points 4 et 5 — pas de question sans passé, ni pour le nom, la priorité ou les seules dates de validité ; la suite n’est pas à un besoin qui finit', () => {
    for (const besoin of [{ activeFrom: '2026-06-01' }, { activeFrom: '2026-07-01' }]) {
      const b = banc(besoin);
      expect(b.s.needQuestionFor(b.n(), { amount: euros(150) })).toBeUndefined();
    }
    expect(banc({ amount: 0 }).s.needQuestionFor(banc({ amount: 0 }).n(), { amount: euros(100) })).toEqual({ from: '2026-07-01' });
    const fini = banc({ activeTo: '2026-06-30' });
    expect(fini.s.needQuestionFor(fini.n(), { amount: euros(150) })).toEqual({ stops: '2026-06-30' });
    expect(fini.s.editNeedAmount(fini.n(), euros(150), 'suivante')).not.toBe('');
    const annuel = banc({ kind: 'dueDate', periodicity: { interval: 1, unit: 'year', anchorDate: '2026-09-30' } });
    const fiche = needPanelFields(annuel.n(), LE_10);
    for (const x of [{}, { name: 'x', priority: 1 }, { activeTo: '2026-12-31' }]) {
      const r = saveNeedPanel(annuel.n(), { ...fiche, ...x });
      expect(r.ok && annuel.s.panelQuestionFor(annuel.n(), r.row)).toBeUndefined();
    }
  });

  it('[niveau 2] point 2 — le panneau : la nouvelle version porte toute la saisie, et commence plus tard si la saisie le dit', () => {
    const b = banc();
    const r = saveNeedPanel(b.n(), { ...needPanelFields(b.n(), LE_10), amount: euros(150), activeFrom: '2026-09-01', name: 'Loisirs' });
    if (!r.ok) throw new Error(r.message);
    expect(b.s.panelQuestionFor(b.n(), r.row)).toEqual({ from: '2026-09-01' });
    expect(b.s.saveNeedRow(b.n(), r.row, 'suivante').ok).toBe(true);
    expect(b.l.needs).toMatchObject([{ activeTo: '2026-08-31' }, { activeFrom: '2026-09-01', name: 'Loisirs', amount: euros(150) }]);
  });
});

describe('[niveau 2] #591 · une nouvelle version ne casse rien (point 6)', () => {
  it('garde la fin de validité, et ne se révise pas deux fois', () => {
    const b = banc({ activeTo: '2026-12-31' });
    const { closed, opened } = reviseNeed(b.l, b.n(), LE_10, 'm');
    expect(opened.activeTo).toBe('2026-12-31');
    expect(revisable(closed, LE_10, b.l)).toBe(false);
    b.l.needs.splice(0, 1, closed, opened);
    const ligne = { tirelireId: 't', name: 'Sorties', suggestion: euros(120), target: euros(100) } as unknown as CategoryReview;
    expect(adoptSuggestion(b.l, ligne, LE_10, 'o')).toMatchObject({ ok: false, message: expect.stringContaining('version qui suit') });
  });

  it('la version close à la date de son échéance ne se lit pas « une seule fois »', () => {
    const b = banc({ kind: 'dueDate', amount: euros(600), periodicity: { interval: 6, unit: 'month', anchorDate: '2026-06-30' } });
    expect(b.s.editNeedAmount(b.n(), euros(900), 'suivante')).toBe('');
    expect(isOnce(b.n())).toBe(false);
    expect(onceReadingOf(b.n())).toBeUndefined();
  });

  it('la version close se lit de même quand sa suite est retirée, même si elle valait depuis plus d’un cycle ; ses soldes ne changent pas', () => {
    for (const interval of [3, 6]) {
      const b = banc({ kind: 'dueDate', amount: 10001, periodicity: { interval, unit: 'month', anchorDate: '2026-06-30' } });
      const soldes = () => ['2026-03-31', '2026-05-31', '2026-06-30'].map(b.solde);
      const avant = soldes();
      expect(b.s.editNeedAmount(b.n(), euros(900), 'suivante')).toBe('');
      expect(soldes()).toEqual(avant);
      b.l.needs.splice(1);
      expect(isOnce(b.n()), `tous les ${interval} mois`).toBe(false);
      expect(soldes()).toEqual(avant);
    }
  });

  it('point 7 — une dépense unique le reste, et se corrige sans question, quand un besoin voisin s’ouvre le lendemain de sa date', () => {
    const b = banc();
    b.l.needs.push({ id: 'u', tirelireId: 't', kind: 'dueDate', amount: euros(600), periodicity: { interval: 3, unit: 'month', anchorDate: '2026-06-30' }, priority: 10, activeFrom: '2026-04-01', activeTo: '2026-06-30' });
    expect(b.s.editNeedAmount(b.n(), euros(150), 'suivante')).toBe('');
    const u = () => b.l.needs.find((x) => x.id === 'u')!;
    expect(isOnce(u())).toBe(true);
    expect(b.s.correctNeed(u(), { amount: euros(900) })).toEqual({ ok: true });
    expect(onceReadingOf(u())).toEqual({ periods: 3, perPeriod: euros(300) });
  });

  it('point 7 — périodes au 30 : une dépense au 28 mars, déclarée dans la période ouverte le 28 février, est unique', () => {
    const r = readOnce(emptyLedger({ periodStartDay: 30 }), '2026-03-10', euros(90), '2026-03-28');
    if (!r.ok) throw new Error(r.message);
    expect(r.reading).toMatchObject({ from: '2026-02-28', periods: 1 });
    expect(isOnce({ kind: 'dueDate', tirelireId: 't', ...onceValidity(r.reading, '2026-03-28') })).toBe(true);
  });
});

describe('[niveau 1] #591 · la ligne de commande (point 9)', () => {
  async function fichier() {
    const { l } = banc();
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) if (k !== 'accounts') for (const r of l[k] as Array<{ id: string }>) store.upsert(k, r as never);
    store.setSetting('periodStartDay', 1);
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-591-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    return f;
  }
  const jouer = async (...a: string[]): Promise<{ code: number; erreur: string; json: () => any }> => {
    if (a.at(-1) === '--valider') return ((p) => (p.code === 0 ? jouer(...a, p.json().proposal) : p))(await jouer(...a.slice(0, -1)));
    let sortie = '';
    let erreur = '';
    const code = await executer(a, { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    return { code, erreur, json: () => JSON.parse(sortie) };
  };

  it('refuse sans réponse en nommant les réponses, puis ouvre la suite', async () => {
    for (const commande of ['corriger-besoin', 'panneau-besoin']) {
      const f = await fichier();
      const base = [commande, f, '--date', LE_10, '--besoin', 'n', '--montant', '15000'];
      const sans = await jouer(...base);
      expect(sans.code).not.toBe(0);
      expect(sans.erreur).toMatch(/--vaut suivante.*1er juillet 2026.*--vaut aussi-le-passe/);
      const r = await jouer(...base, '--vaut', 'suivante', '--valider');
      expect(r.erreur).toBe('');
      const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) });
      expect(s.load().needs.find((n) => n.id === r.json().openedNeedId)).toMatchObject({ amount: euros(150), activeFrom: '2026-07-01' });
      s.close();
    }
  });

  it('« à partir de » se refuse où l’écran ne l’offre pas ; « aussi le passé » corrige en place ; reviser-besoin ne révise pas deux fois', async () => {
    const f = await fichier();
    const sansQuestion = await jouer('panneau-besoin', f, '--date', LE_10, '--besoin', 'n', '--priorite', '1', '--vaut', 'suivante');
    expect(sansQuestion.code).not.toBe(0);
    const passe = await jouer('corriger-besoin', f, '--date', LE_10, '--besoin', 'n', '--montant', '15000', '--vaut', 'aussi-le-passe', '--valider');
    expect(passe.erreur).toBe('');
    const revise = await jouer('reviser-besoin', f, '--date', LE_10, '--besoin', 'n', '--valider');
    expect(revise.erreur).toBe('');
    const encore = await jouer('reviser-besoin', f, '--date', LE_10, '--besoin', 'n', '--montant', '12000');
    expect(encore.code).not.toBe(0);
    expect(encore.erreur).toContain('version qui suit');
    const clos = await jouer('corriger-besoin', f, '--date', LE_10, '--besoin', 'n', '--montant', '12000', '--vaut', 'suivante');
    expect(clos.code).not.toBe(0);
    expect(clos.erreur).toContain('Seule réponse');
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) });
    expect(s.load().needs.map((n) => [n.amount, n.activeFrom, n.activeTo])).toEqual(expect.arrayContaining([[euros(150), undefined, '2026-06-30'], [euros(150), '2026-07-01', undefined]]));
    expect(s.load().needs).toHaveLength(2);
    s.close();
  });
});
