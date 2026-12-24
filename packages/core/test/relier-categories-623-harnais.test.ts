/**
 * Harnais d'audit de #623 — le cœur et la ligne de commande : pourquoi la ligne d'une tirelire ne se
 * compare pas, l'aperçu de ce que relier des catégories rattache, ce qui s'écrit. Données inventées (D84).
 * L'écran : `apps/web/test/relier-categories-623-ecran-harnais.test.ts`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  accountBalance,
  applyAutomations,
  applyPatchToLedger,
  categoriesToAttach,
  categoriesToLink,
  countedLines,
  emptyLedger,
  euros,
  exampleLedger,
  indexLedger,
  isTirelireLine,
  lastPeriods,
  linkCategories,
  liveSubOperations,
  normalizeLabel,
  readBudgetComparison,
  readToAdjust,
  reviewCategories,
  tirelireBalance,
  unallocated,
  shortfallAnswerId,
  uuidv7,
  writeEcriture,
  type CategoryLink,
  type Ledger,
  type Operation,
  type SubOperation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const JOUR = '2026-09-06';
const T = 'tir-courses';
const ALIM = 'cat-alim';

/** Une tirelire « Courses » de 600 € par mois, sans catégorie reliée ; un compte ; pas d'opération. */
function base(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte', kind: 'principal', openingBalance: euros(5000), openingDate: '2020-01-01' });
  l.tirelires.push({ id: T, name: 'Courses', placement: [], openingBalances: [], openingDate: '2020-01-01' });
  l.needs.push({ id: 'n', tirelireId: T, kind: 'recurring', amount: euros(600), periodicity: { interval: 1, unit: 'month', anchorDate: '2020-01-01' }, priority: 1 });
  l.categories.push({ id: ALIM, name: 'Alimentation', nature: 'expense' }, { id: 'cat-divers', name: 'Divers', nature: 'expense' }, { id: 'cat-salaire', name: 'Salaire', nature: 'income' });
  return l;
}
function poser(l: Ledger, id: string, date: string, amount: number, o: Partial<Operation> = {}, subs: Partial<SubOperation>[] = [{ categoryId: ALIM }]): void {
  const label = o.label ?? `CARTE ${id}`;
  l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'locked', ...o });
  for (const [i, s] of subs.entries()) l.subOperations.push({ id: `${id}-s${i}`, operationId: id, share: { kind: 'variable' }, ...s });
}
/** L'exemple du point 5 : trois périodes terminées et complètes de 650 €, verrouillées, sans tirelire. */
function pointCinq(): Ledger {
  const l = base();
  poser(l, 'debut', '2026-05-20', euros(10), {}, [{ categoryId: 'cat-salaire' }]);
  for (const m of ['06', '07', '08']) poser(l, `o${m}`, `2026-${m}-10`, -euros(650));
  return l;
}
const lier = (l: Ledger, past = true, categoryIds = [ALIM], tirelireId = T): CategoryLink => {
  const lire = (answer?: 'aussi-le-passe') => linkCategories(l, JOUR, { tirelireId, categoryIds, past, answer }, uuidv7);
  const seul = lire();
  // Un flux prévu déjà passé demande sa réponse (#684) : « Changer aussi le passé », ce que le lien écrivait.
  const r = seul.ok && seul.question ? lire('aussi-le-passe') : seul;
  if (!r.ok) throw new Error(r.message);
  return r;
};
const appliquer = (l: Ledger, r: CategoryLink): Ledger => {
  const c = new Map((r.ecriture.categories ?? []).map((x) => [x.id, x]));
  return applyPatchToLedger({ ...l, categories: l.categories.map((x) => c.get(x.id) ?? x) }, r.ecriture);
};
const ligne = (l: Ledger, horizon = 6) => readBudgetComparison(l, lastPeriods(l, JOUR, horizon), horizon, JOUR).lines.find((x) => isTirelireLine(x.review))!;
const lignesDe = (l: Ledger, id: string) => countedLines(l.operations.find((o) => o.id === id)!, liveSubOperations(l.subOperations));

describe('[niveau 2] #623 · points 1 et 5 — la ligne dit pourquoi, puis se compare', () => {
  it('sans catégorie reliée : 1.2 ; reliée, passé compris : 650 € de moyenne, 50 € au-dessus ; sans le passé : 1.1', () => {
    const l = pointCinq();
    expect(ligne(l)).toMatchObject({ verdict: 'none-classified', attachment: { reason: 'no-category' } });
    const avec = ligne(appliquer(l, lier(l)));
    expect(avec).toMatchObject({ verdict: 'over', average: euros(650), gap: euros(50) });
    expect(avec.attachment).toBeUndefined();
    expect(ligne(appliquer(l, lier(l, false))).attachment).toEqual({ reason: 'unattached', count: 3, total: euros(1950), categories: [{ categoryId: ALIM, name: 'Alimentation', count: 3, total: euros(1950) }] });
  });

  it('1.1 se dit aussi quand d’autres dépenses sont rattachées : ni « sous le budget », ni cible ; « au-dessus » reste dit', () => {
    const cas = (montant: number) => {
      const l = pointCinq();
      l.categories[0]!.tirelireId = T;
      for (const s of l.subOperations) if (s.categoryId === ALIM) s.tirelireId = T;
      for (const o of l.operations) if (o.id !== 'debut') o.amount = -montant;
      const sans = ligne(l);
      poser(l, 'x', '2026-09-02', -euros(5));
      return { sans, avec: ligne(l) };
    };
    const bas = cas(euros(100));
    expect(bas.sans.verdict).toBe('under');
    expect(bas.sans.suggestion).toBeDefined();
    expect(bas.avec).toMatchObject({ attachment: { reason: 'unattached', count: 1 } });
    expect(bas.avec.verdict).toBeUndefined();
    expect(bas.avec.suggestion).toBeUndefined();
    expect(cas(euros(900)).avec.verdict).toBe('over');
  });

  it('1.3 : rien dépensé et rien à classer ; une dépense à classer, ou une dépense ancienne rattachée sans catégorie', () => {
    const l = pointCinq();
    l.categories[1]!.tirelireId = T;
    expect(ligne(l).attachment).toEqual({ reason: 'no-spending' });
    poser(l, 'y', '2026-07-03', -euros(5), { state: 'untreated' }, []);
    expect(ligne(l).attachment).toBeUndefined();
    const vieille = pointCinq();
    poser(vieille, 'v', '2025-01-10', -euros(5), {}, [{ tirelireId: T }]);
    expect(ligne(vieille).attachment).toEqual({ reason: 'no-spending' });
  });

  it('[niveau 1] point 8, U5 et I3 — les lignes des catégories ne portent rien, et sans tirelire aucune ligne', () => {
    const l = pointCinq();
    const r = readBudgetComparison(l, lastPeriods(l, JOUR, 6), 6, JOUR);
    expect(r.lines.filter((x) => x.attachment).every((x) => isTirelireLine(x.review))).toBe(true);
    const sans = { ...l, tirelires: [], needs: [] };
    expect(readBudgetComparison(sans, lastPeriods(sans, JOUR, 6), 6, JOUR).lines.some((x) => x.attachment || isTirelireLine(x.review))).toBe(false);
  });
});

describe('[niveau 2] #623 · point 1 — « À ajuster » et les périodes lues', () => {
  it('relier ou non ne change pas les points d’« À ajuster » ; 1.1 compte les périodes affichées, le panneau toute date', () => {
    const l = pointCinq();
    poser(l, 'vieux', '2025-01-10', -euros(7));
    const relie = appliquer(l, lier(l, false));
    expect(readToAdjust(relie, JOUR)).toEqual(readToAdjust(l, JOUR));
    expect(ligne(relie, 3).attachment).toMatchObject({ reason: 'unattached', count: 2, total: euros(1300) });
    expect(ligne(relie, 6).attachment).toMatchObject({ reason: 'unattached', count: 3, total: euros(1950) });
    expect(categoriesToAttach(relie, T)).toMatchObject([{ count: 4, total: euros(1957) }]);
  });
});

describe('[niveau 2] #623 · points 2 à 4 — les catégories offertes, l’aperçu, ce qui s’écrit', () => {
  it('offre les catégories de dépense sans tirelire vivante, par nom, avec leurs dépenses sans tirelire à toute date', () => {
    const l = pointCinq();
    poser(l, 'vieux', '2021-02-03', -euros(7));
    l.categories.push({ id: 'cat-abri', name: 'Abri', nature: 'expense', tirelireId: 'tir-morte' });
    expect(categoriesToLink(l)).toEqual([
      { categoryId: 'cat-abri', name: 'Abri', count: 0, total: 0 },
      { categoryId: ALIM, name: 'Alimentation', count: 4, total: euros(1957) },
      { categoryId: 'cat-divers', name: 'Divers', count: 0, total: 0 },
    ]);
    expect(categoriesToAttach(l, T)).toEqual([]);
    const relie = appliquer(l, lier(l, false));
    expect(categoriesToAttach(relie, T).map((c) => c.count)).toEqual([4]);
    expect(categoriesToLink(relie).map((c) => c.categoryId)).toEqual(['cat-abri', 'cat-divers']);
  });

  it('[niveau 0] points 3, 4 et 5, I2 — les automatismes : rattachées dans tous les cas, sans se verrouiller, et leur passage ne change plus rien', () => {
    const l = pointCinq();
    l.automations.push({ id: 'a', name: 'Marché', selection: { labelPattern: 'MARCHE' }, action: { categoryId: ALIM }, rank: 'm' });
    poser(l, 'auto', '2026-08-20', -euros(30), { state: 'untreated', label: 'MARCHE' });
    // Classée par un flux : non verrouillée, qu'aucun passage ne reprendra.
    l.plannedFlows.push({ id: 'f', name: 'Panier', kind: 'fixedCharge', amount: -euros(40), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-15' }, dateWindowDays: 5, action: { categoryId: ALIM } });
    poser(l, 'flux', '2026-08-15', -euros(40), { state: 'reconciled', plannedFlowId: 'f', plannedDate: '2026-08-15', oneOff: true });
    // Sa marque vient d'une règle : sans quoi un passage la lui retirerait (#793).
    l.automations.push({ id: 'p', name: 'Ponctuel', selection: { labelPattern: 'CARTE flux' }, action: { oneOff: true }, rank: 'n' });

    const sans = lier(l, false);
    expect(sans).toMatchObject({ concerned: 5, count: 1, byAutomations: 1, left: 4, total: euros(30), first: '2026-08-20', last: '2026-08-20' });
    expect(sans.balanceAfter - sans.balanceBefore).toBe(-euros(30));
    expect(sans.ecriture.operations).toEqual([]);
    const apresSans = appliquer(l, sans);
    expect(applyAutomations(apresSans).operations).toEqual([]);
    expect(lignesDe(apresSans, 'flux')[0]!.tirelireId).toBeUndefined();

    const avec = lier(l);
    expect(avec).toMatchObject({ count: 5, byAutomations: 1, left: 0, total: euros(2020), first: '2026-06-10', last: '2026-08-20' });
    expect(avec.balanceAfter - avec.balanceBefore).toBe(-euros(2020));
    expect(avec.parts.map((p) => p.operationId)).toEqual(['auto', 'flux', 'o08', 'o07', 'o06']);
    const apres = appliquer(l, avec);
    expect(applyAutomations(apres).operations).toEqual([]);
    expect(apres.operations.find((o) => o.id === 'auto')).toEqual(l.operations.find((o) => o.id === 'auto'));
    expect(apres.operations.find((o) => o.id === 'flux')).toEqual({ ...l.operations.find((o) => o.id === 'flux'), state: 'locked' });
    // I2 : le compte ne bouge pas, et solde = tirelires + non affecté avant comme après.
    const compte = l.accounts[0]!;
    for (const x of [l, apres]) {
      const idx = indexLedger(x);
      expect(accountBalance(compte, x, JOUR)).toBe(accountBalance(compte, l, JOUR));
      expect(tirelireBalance(x.tirelires[0]!, idx, JOUR) + unallocated(compte, x, idx, JOUR)).toBe(accountBalance(compte, x, JOUR));
    }
  });

  it('[niveau 0] point 4, hypothèse 1 — une opération que le passage changerait encore autrement se verrouille telle qu’elle est, ou reste', () => {
    const l = base();
    l.automations.push({ id: 'a', name: 'Marché', selection: { labelPattern: 'MARCHE' }, action: { categoryId: ALIM, oneOff: true }, rank: 'm' });
    poser(l, 'x', '2026-08-20', -euros(30), { state: 'untreated', label: 'MARCHE' });
    expect(lier(l, false)).toMatchObject({ count: 0, left: 1 });
    const op = appliquer(l, lier(l)).operations.find((o) => o.id === 'x')!;
    expect(op.state).toBe('locked');
    expect(op.oneOff).toBeUndefined();
  });

  it('[niveau 0] point 4 — n’écrit que les parts sans tirelire de ces catégories, à tous les niveaux et le reste d’une division compris', () => {
    const l = base();
    poser(l, 'parts', '2026-08-01', -euros(100), {}, [
      { categoryId: ALIM, share: { kind: 'fixed', amount: -euros(60) } },
      { parentId: 'parts-s0', tirelireId: 'autre', share: { kind: 'fixed', amount: -euros(20) } },
      { parentId: 'parts-s0', share: { kind: 'fixed', amount: -euros(15) } },
      { categoryId: 'cat-divers', share: { kind: 'variable' } },
    ]);
    poser(l, 'remb', '2026-08-03', euros(12));
    poser(l, 'renfl', '2026-08-04', euros(9), {}, [{ categoryId: ALIM, replenishment: 'external' }]);
    poser(l, 'virement', '2026-08-05', -euros(50), { transferAccountId: 'acc-principal' });
    const r = lier(l);
    expect(r).toMatchObject({ count: 2, total: euros(28) });
    const apres = appliquer(l, r);
    const reduites = (x: Ledger) => lignesDe(x, 'parts').map((p) => [p.amount, p.date, p.categoryId]).sort();
    expect(reduites(apres)).toEqual(reduites(l));
    expect(lignesDe(apres, 'parts').map((p) => [p.amount, p.tirelireId]).sort()).toEqual([[-euros(20), 'autre'], [-euros(15), T], [-euros(25), T], [-euros(40), undefined]].sort());
    for (const id of ['renfl', 'virement']) {
      expect(apres.operations.find((o) => o.id === id)).toEqual(l.operations.find((o) => o.id === id));
      expect(lignesDe(apres, id)).toEqual(lignesDe(l, id));
    }
    expect(lignesDe(apres, 'remb')[0]!.tirelireId).toBe(T);
  });

  it('[niveau 0] point 4 — écrit et relu, le reste du projet est identique : lissage, saisie reprise, flux, besoin, automatisme, autres catégories, supprimées', async () => {
    const l = pointCinq();
    l.categories[0]!.parentId = 'cat-divers';
    l.automations.push({ id: 'a', name: 'Marché', selection: { labelPattern: 'MARCHE' }, action: { categoryId: ALIM }, rank: 'm' });
    l.plannedFlows.push({ id: 'f', name: 'Panier', kind: 'fixedCharge', amount: -euros(40), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-15' }, dateWindowDays: 5, action: { categoryId: ALIM } });
    poser(l, 'auto', '2026-08-20', -euros(30), { state: 'untreated', label: 'MARCHE' });
    poser(l, 'flux', '2026-08-15', -euros(40), { state: 'reconciled', plannedFlowId: 'f', plannedDate: '2026-08-15', oneOff: true });
    poser(l, 'ailleurs', '2026-08-02', -euros(20), {}, [{ categoryId: ALIM, tirelireId: 'autre' }]);
    l.tirelires.push({ id: 'autre', name: 'Autre', placement: [], openingBalances: [], openingDate: '2020-01-01' });
    poser(l, 'divers', '2026-08-02', -euros(21), {}, [{ categoryId: 'cat-divers' }]);
    poser(l, 'lissage', '2026-08-02', -euros(22), { origin: 'manual' });
    l.shortfallAnswers.push({ id: shortfallAnswerId('n', '2026-08-31'), needId: 'n', dueDate: '2026-08-31', operationId: 'lissage' });
    poser(l, 'saisie', '2026-08-02', -euros(23), { origin: 'manual' });
    poser(l, 'banque', '2026-08-03', -euros(23), { resumedOperationId: 'saisie' }, [{ categoryId: 'cat-divers' }]);
    poser(l, 'morte', '2026-08-03', -euros(24), { deletedAt: '2026-08-04T10:00:00.000Z' });

    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) for (const row of l[k]) store.upsert(k, row as never);
    store.setSetting('periodStartDay', 1);
    const avant = store.load();
    writeEcriture(store, lier(avant).ecriture);
    const apres = store.load();
    store.close();

    const parts = ['auto-s0', 'flux-s0', 'o06-s0', 'o07-s0', 'o08-s0'];
    const attendu: Ledger = {
      ...avant,
      categories: avant.categories.map((c) => (c.id === ALIM ? { ...c, tirelireId: T } : c)),
      operations: avant.operations.map((o) => (o.id === 'flux' ? { ...o, state: 'locked' } : o)),
      subOperations: avant.subOperations.map((s) => (parts.includes(s.id) ? { ...s, tirelireId: T } : s)),
    };
    const trie = (x: Ledger) => LEDGER_KEYS.map((k) => [k, [...(x[k] as Array<{ id: string }>)].sort((p, q) => p.id.localeCompare(q.id))]);
    expect(trie(apres)).toEqual(trie(attendu));
    expect(applyAutomations(apres).operations).toEqual([]);
  });

  it('refuse, en le disant, une tirelire ou une catégorie inconnue ou supprimée, un revenu, une catégorie reliée ailleurs', () => {
    const l = base();
    l.tirelires.push({ ...l.tirelires[0]!, id: 'tir-b', name: 'B' }, { ...l.tirelires[0]!, id: 'tir-x', name: 'X', deletedAt: JOUR });
    l.categories.push({ id: 'cat-b', name: 'Reliée', nature: 'expense', tirelireId: 'tir-b' }, { id: 'cat-x', name: 'Morte', nature: 'expense', deletedAt: JOUR });
    const refus = (tirelireId: string, ...categoryIds: string[]) => linkCategories(l, JOUR, { tirelireId, categoryIds, past: true }, uuidv7);
    for (const r of [refus('rien', ALIM), refus('tir-x', ALIM), refus(T, 'rien'), refus(T, 'cat-x'), refus(T, 'cat-salaire'), refus(T, ALIM, 'cat-b'), refus(T)]) {
      expect(r.ok).toBe(false);
      expect((r as { message: string }).message).not.toBe('');
    }
  });

  it('sur l’exemple, aucune conclusion ni aucun montant ne change', () => {
    const l = exampleLedger();
    for (const horizon of [3, 6, 12]) {
      const periods = lastPeriods(l, JOUR, horizon);
      const c = readBudgetComparison(l, periods, horizon, JOUR);
      expect(c.lines.map((x) => x.review)).toEqual(reviewCategories(l, periods, JOUR));
      expect(c.lines.filter((x) => x.attachment?.reason === 'unattached')).toEqual([]);
    }
  });
});

async function jouer(args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd: tmpdir(), sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, erreur, json: code === 0 ? JSON.parse(sortie) : undefined };
}

describe('[niveau 1] #623 · point 7, I10 et I12 — la ligne de commande', () => {
  it('la lecture du Bilan rend la raison ; le geste propose sans écrire, écrit sur validation, et refuse', async () => {
    const l = pointCinq();
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) for (const row of l[k]) store.upsert(k, row as never);
    store.setSetting('periodStartDay', 1);
    const fichier = join(mkdtempSync(join(tmpdir(), 'relier-623-')), 'f.sqlite');
    writeFileSync(fichier, store.export());
    store.close();
    const avant = readFileSync(fichier);

    const bilan = async () => (await jouer(['bilan', fichier, '--date', JOUR])).json;
    const b = await bilan();
    const rangee = (x: { rows: Array<{ categoryId?: string; tirelireId?: string; attachment?: unknown }> }) => x.rows.find((r) => !r.categoryId && r.tirelireId === T)!;
    expect(rangee(b).attachment).toEqual({ reason: 'no-category' });
    expect(b.categoriesToLink.map((c: { categoryId: string }) => c.categoryId)).toEqual([ALIM, 'cat-divers']);

    const demande = ['relier-categories', fichier, '--date', JOUR, '--tirelire', 'Courses', '--categories', 'Alimentation'];
    expect((await jouer(demande)).code).toBe(2);
    const p = await jouer([...demande, '--passe', 'non']);
    expect(p.json).toMatchObject({ count: 0, left: 3, written: false });
    expect(readFileSync(fichier).equals(avant)).toBe(true);
    expect((await jouer([...demande, '--passe', 'non', '--valider', p.json.proposal])).code).toBe(0);
    expect(rangee(await bilan()).attachment).toMatchObject({ reason: 'unattached', count: 3, total: euros(1950), toAttach: [{ categoryId: ALIM, count: 3 }] });

    const q = await jouer([...demande, '--passe', 'oui']);
    expect(q.json).toMatchObject({ count: 3, total: euros(1950), byAutomations: 0, first: '2026-06-10', last: '2026-08-10' });
    expect(q.json.balanceAfter - q.json.balanceBefore).toBe(-euros(1950));
    expect((await jouer([...demande, '--passe', 'oui', '--valider', q.json.proposal])).code).toBe(0);
    expect(rangee(await bilan())).toMatchObject({ attachment: null, verdict: 'over', gap: euros(50) });

    const refus = await jouer([...demande.slice(0, -1), 'Salaire', '--passe', 'oui']);
    expect(refus.code).toBe(1);
    expect(refus.erreur).toContain('revenu');
  });
});
