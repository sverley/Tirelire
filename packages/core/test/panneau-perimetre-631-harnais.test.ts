/**
 * Harnais d'audit de #631 (1/3) — ce que montre le panneau du périmètre, au cœur et à la ligne de commande (points 1,
 * 4, 5, 7, 12, 15), sur des données inventées (D84). L'écran : `apps/web/test/rapport-631-ecran-harnais.test.ts` ;
 * le point 16 : `apps/web/test/navigateur/rapport-631-harnais.test.ts`, à part parce qu'il lui faut un navigateur.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { createReportTemplate, editReportTemplate, findReportPattern, LEDGER_KEYS, LedgerStore, nameMatches, patternSummary, readReport, readScopePanel, type Ledger } from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { foyer, JOUR, LOYER_REVISE } from './rapport-628-foyer.js';

/** Le foyer, avec un crédit ventilé (intérêts seuls sur une catégorie), un compte clos et une catégorie de troisième niveau. */
function donnees(): Ledger {
  const l = foyer();
  l.categories.push({ id: 'interets', name: 'Intérêts', nature: 'expense' }, { id: 'etage', name: 'Étage', nature: 'expense', parentId: 'loyer' });
  l.accounts.push({ id: 'vieux', name: 'Ancien compte', kind: 'courant', activeTo: '2031-01-31' });
  l.plannedFlows.push({
    id: 'f-credit', name: 'Crédit', kind: 'fixedCharge', amount: -90000, accountId: 'acc-principal', dateWindowDays: 3, periodicity: { interval: 1, unit: 'month', anchorDate: '2031-01-08' },
    action: { allocation: [{ categoryId: 'interets', share: { kind: 'fixed', amount: -20000 } }, { share: { kind: 'variable' } }] },
  });
  return l;
}
const lire = (l: Ledger, scope = {}) => readScopePanel(l, scope, JOUR);
const choix = (l: Ledger, id: string, scope = {}) => lire(l, scope).choices.find((c) => c.id === id)!;
const propositions = (l: Ledger, scope: Record<string, string[]>) => lire(l, scope).proposals.map((p) => [p.kind, p.id, p.brings]);

describe('[niveau 2] #631 · le panneau au cœur (points 4 et 5)', () => {
  it('rien de retenu, rien de proposé ; les niveaux, les clos, un flux et ses versions sur une ligne', () => {
    const p = lire(donnees());
    expect(p.empty).toBe(false);
    expect([p.retained, p.proposals]).toEqual([[], []]);
    expect(p.choices.filter((c) => c.kind === 'categories').map((c) => [c.id, c.level])).toEqual([['interets', 0], ['maison', 0], ['loyer', 1], ['etage', 2], ['marche', 0], ['paie', 0]]);
    expect(choix(donnees(), 'vieux').closed).toBe(true);
    expect(p.choices.filter((c) => c.kind === 'flows' && c.name === 'Loyer').map((c) => [c.id, c.ids])).toEqual([['f-loyer', ['f-loyer', LOYER_REVISE]]]);
  });
  it('une catégorie retenue emporte ses sous-catégories ; une version seule désigne la ligne du flux', () => {
    const l = donnees();
    expect(choix(l, 'etage', { categories: ['maison'] }).coveredBy).toBe('Maison');
    expect(lire(l, { categories: ['maison'] }).retained).toMatchObject([{ id: 'maison', subcategories: 2 }]);
    expect(lire(l, { flows: [LOYER_REVISE] }).retained).toMatchObject([{ id: 'f-loyer', ids: ['f-loyer', LOYER_REVISE] }]);
  });
  it('un élément supprimé se montre comme tel et reste retiré seulement sur un geste', () => {
    const l = donnees();
    l.accounts.find((a) => a.id === 'vieux')!.deletedAt = '2031-05-01';
    expect(lire(l, { accounts: ['vieux', 'fantome'] }).retained).toMatchObject([{ name: 'Ancien compte', removed: true }, { name: 'fantome', removed: true }]);
  });
  it('propose la tirelire par défaut, la catégorie dont elle l’est, et le flux dont une part seulement entre', () => {
    const l = donnees();
    expect(propositions(l, { categories: ['marche'] })).toEqual([['tirelires', 'courses', []]]);
    expect(propositions(l, { tirelires: ['courses'] })).toEqual([['categories', 'marche', []]]);
    expect(propositions(l, { categories: ['interets'] })).toEqual([['flows', 'f-credit', ['une part sans catégorie']]]);
    // Le flux déjà retenu, ou le compte retenu, ne propose pas ce flux ; un virement entre comptes du projet, jamais.
    expect(propositions(l, { categories: ['interets'], flows: ['f-credit'] })).toEqual([]);
    expect(propositions(l, { categories: ['interets'], accounts: ['acc-principal'] })).toEqual([]);
    expect(propositions(l, { tirelires: ['voyage'] })).toEqual([]);
  });
  it('une partie du nom, sans casse ni accents', () => {
    expect(nameMatches('Intérêts', 'TERE')).toBe(true);
    expect(nameMatches('Intérêts', 'loyer')).toBe(false);
  });
});

describe('[niveau 2] #631 · enregistrer et dire (points 1, 7, 12)', () => {
  const n = () => 'neuf';
  it('un lié à un patron dédié sans élément ne s’enregistre pas ; un personnel, et un lié au général, si', () => {
    const l = donnees();
    expect(createReportTemplate(l, { follows: 'rental' }, { scope: {} }, n)).toMatchObject({ ok: false });
    expect(createReportTemplate(l, { follows: 'general' }, {}, n).ok).toBe(true);
    expect(createReportTemplate(l, { from: 'rental' }, {}, n).ok).toBe(true);
    l.reportTemplates.push({ id: 'm', name: 'M', follows: 'works', scope: { tirelires: ['voyage'] } });
    expect(editReportTemplate(l, 'm', { scope: {} })).toMatchObject({ ok: false });
    expect(editReportTemplate(l, 'm', { name: 'N' }).ok).toBe(true);
  });
  it('la liste dit le patron suivi et le début du périmètre ; un patron fourni inconnu dit qu’il n’est pas perdu', () => {
    const l = donnees();
    l.reportTemplates.push({ id: 'm', name: 'M', follows: 'works', scope: { categories: ['maison', 'marche'], tirelires: ['voyage'] } }, { id: 'x', name: 'X', follows: 'futur' });
    expect(patternSummary(l, findReportPattern(l, 'm')!)).toEqual({ followsName: 'Travaux', scopeStart: 'Maison, Marché et 1 autre', asksScope: false });
    expect(patternSummary(l, findReportPattern(l, 'works')!).asksScope).toBe(true);
    expect(readReport(l, findReportPattern(l, 'x')!, JOUR).leftAside.map((a) => a.message).join()).toContain('n’est pas perdu');
  });
});

describe('[niveau 1] I12 · #631 · perimetre-rapport (point 15)', () => {
  it('rend ce que rend le cœur, et un périmètre vide n’a pas de proposition', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'perimetre-631-'));
    const l = donnees();
    const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
    for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) store.upsert(key, row);
    const ledger = store.load();
    writeFileSync(join(dossier, 'f.sqlite'), store.export());
    store.close();
    const jouer = async (...args: string[]) => {
      let sortie = '';
      expect(await executer(['perimetre-rapport', 'f.sqlite', '--date', JOUR, ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: () => {} })).toBe(0);
      return JSON.parse(sortie) as ReturnType<typeof readScopePanel>;
    };
    expect((await jouer()).proposals).toEqual([]);
    const rendu = await jouer('--categories', 'interets');
    const coeur = readScopePanel(ledger, { categories: ['interets'] }, JOUR);
    expect(rendu.proposals.map((p) => [p.id, p.why, p.brings])).toEqual(coeur.proposals.map((p) => [p.id, p.why, p.brings]));
    expect(rendu.choices.map((c) => c.id)).toEqual(coeur.choices.map((c) => c.id));
    expect((await jouer('--recherche', 'loyer')).choices.map((c) => c.name)).toEqual(['Loyer', 'Loyer']);
  });
});
