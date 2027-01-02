/** Harnais d'audit de #1075 — points 1 à 3, 5 à 9 et 12 : la recherche floue sur le libellé, au cœur et par la ligne de commande. Sur l'exemple (D108) ; les libellés limites sont inventés. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  alive, automationFromSearch, automationLabel, automationProposals, editAutomation, exampleLedger, fuzzyPattern, JOUR_DE_L_EXEMPLE, LEDGER_KEYS, LedgerStore, listedOperations, normalizeLabel, readGatheringAutomation,
  readLabelSearch, readSimilarGroups, searchSelection, selectionEnClair, selects, withUserLabel, WORDLESS_TEXT, type AutomationSelection, type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const op = (label: string, details?: string): Operation => ({ id: label, accountId: 'cc', origin: 'imported', date: '2026-03-12', label, normalizedLabel: normalizeLabel(label), ...(details ? { details } : {}), amount: -1000, state: 'untreated' });
const retient = (texte: string | string[], label: string, details?: string) => selects(searchSelection({ labelPattern: texte }), op(label, details));
const exemple = () => exampleLedger();

describe('[niveau 2] #1075 · la recherche floue', () => {
  it.each([
    ['pharmacie carte', 'CARTE PHARMACIE', true],
    ['épicerie', 'CARTE EPICERIE DU QUARTIER', true],
    ['épicerie martin', 'CARTE EPICERIE SARL MARTIN', true],
    ['e.leclerc', 'CB E LECLERC', true],
    ['marche', 'SUPERMARCHE', true],
    ['super u', 'CARTE 12/03/26 SUPER U LYON', true],
    ['super u', 'CARTE SUPERETTE LUNE', false],
    ['garage dupuis', 'GARAGE DUPOND', false],
    // Un mot que le libellé normalisé retire, avec un accent qu'il est seul à ôter.
    ['cafe 12', 'Café du port 12/03/26', true],
    // Une lettre accentuée hors de la liste ne compte pas non plus.
    ['škoda', 'GARAGE SKODA', true],
    // Une lettre accentuée ne finit pas un mot.
    ['ation a', 'Création Léa', false],
    ['bar * (.)', 'LE BARATIN', true],
    ['.*', 'LE BARATIN', false],
  ])('1. « %s » sur « %s » : %s', (texte, label, attendu) => expect(retient(texte, label)).toBe(attendu));

  it('1. le libellé complet se lit de même, tous les mots dans un même texte ; le libellé de l’utilisateur ne se lit pas', () => {
    expect(retient('martin epicerie', 'CARTE X1234', 'EPICERIE SARL MARTIN')).toBe(true);
    expect(retient('épicerie', 'CARTE X1234', 'Épicerie Martin')).toBe(true);
    expect(retient('carte martin', 'CARTE X1234', 'EPICERIE SARL MARTIN')).toBe(false);
    expect(selects(searchSelection({ labelPattern: 'vacances' }), withUserLabel(op('CARTE X'), 'Vacances'))).toBe(false);
  });

  it('2. un texte sans lettre ni chiffre ne retient rien et ne s’enregistre pas ; un champ vide n’est pas un critère', () => {
    const l = exemple();
    const rien = searchSelection({ labelPattern: '***' });
    expect(l.operations.some((o) => selects(rien, o))).toBe(false);
    for (const textes of ['***', ['pharmacie', ' ? ']]) expect(automationFromSearch(l, searchSelection({ labelPattern: textes }), { state: 'lock' })).toEqual({ ok: false, message: WORDLESS_TEXT });
    const a = l.automations[0]!;
    expect(editAutomation(l, { automationId: a.id, selection: rien, action: a.action, name: '' })).toEqual({ ok: false, message: WORDLESS_TEXT });
    expect(searchSelection({ labelPattern: ['', '  '] })).toEqual({});
  });

  it('[niveau 1] I10 · 3, 12. le texte se retrouve ; une expression que le cœur n’a pas écrite se lit exacte, telle quelle', () => {
    for (const [tapes, relus] of [
      [['Épicerie  martin'], ['Épicerie martin']],
      [['e.leclerc', '', 'super u'], ['e leclerc', 'super u']],
      [['cœur 75'], ['cœur 75']],
      [['ab'], ['ab']],
    ] as const) {
      const pattern = fuzzyPattern(tapes)!;
      expect(readLabelSearch(pattern)).toEqual({ texts: relus, exact: false });
      expect(fuzzyPattern(relus)).toBe(pattern);
    }
    const flou = fuzzyPattern(['CARTE PHARMACIE'])!;
    for (const exacte of ['CARTE PHARMACIE', 'A|B', '^(?=.*A)', '^(?:', '^(?=', `${flou}|X`, flou.replace('[Aà', '[aà').replace('äáãå', 'ä'), flou.slice(1), '('])
      expect(readLabelSearch(exacte)).toEqual({ texts: [exacte], exact: true });
    for (const a of exemple().automations) expect(readLabelSearch(a.selection.labelPattern)).toEqual({ texts: [a.selection.labelPattern], exact: true });
    expect(readLabelSearch(undefined)).toEqual({ texts: [], exact: false });
    // Rouvert puis enregistré tel quel, un automatisme d'avant garde son expression.
    for (const { selection } of exemple().automations) {
      const { texts, exact } = readLabelSearch(selection.labelPattern);
      expect(searchSelection({ ...selection, labelPattern: texts, regex: exact })).toEqual(selection);
    }
  });

  it('[niveau 1] I10 · 3. la forme enregistrée ne change pas : changée, les automatismes flous déjà enregistrés se liraient comme des expressions', () => {
    const debut = '(?:[\\s\\S]*[^0-9a-zß-öø-ÿœ\\u0300-\\u036f])?';
    const forme = `^(?:(?=[\\s\\S]*[éeèêë]t[éeèêë])(?=${debut}[uùûüú])|(?=[\\s\\S]*[Cç]B1))`;
    expect(fuzzyPattern(['été u', 'CB1'])).toBe(forme);
    expect(readLabelSearch(forme)).toEqual({ texts: ['été u', 'CB1'], exact: false });
  });

  it('5. plusieurs textes : ce que l’un d’eux retient', () => {
    const l = exemple();
    const ids = (texte: string | string[]) => listedOperations(l, { filter: 'all', selection: searchSelection({ labelPattern: texte }), today: JOUR_DE_L_EXEMPLE }).map((o) => o.id);
    const [un, autre] = [ids('pharmacie'), ids('épicerie')];
    expect(un.length * autre.length).toBeGreaterThan(0);
    expect(new Set(ids(['pharmacie', '', 'épicerie']))).toEqual(new Set([...un, ...autre]));
  });

  it('6. ce que l’application propose est flou, retient ce qui le fonde, et se dit en mots', () => {
    const l = exemple();
    const flou = (s: AutomationSelection) => expect(readLabelSearch(s.labelPattern).exact).toBe(false);
    const groupes = readSimilarGroups(l).flatMap((g) => ('automation' in g && g.automation ? [g.automation] : []));
    expect(groupes.length).toBeGreaterThan(0);
    for (const g of groupes) {
      flou(g.selection);
      expect(g.says).toMatch(/^Le libellé contient « [A-Z0-9 ]+ »/);
    }
    const choisies = ['CARTE PHARMACIE', 'CARTE RESTAURANT EN FAMILLE'].map((x) => l.operations.find((o) => o.label === x && o.state === 'untreated')!);
    const r = readGatheringAutomation(l, choisies.map((o) => o.id));
    if (!r.ok || !r.automation) throw new Error('aucun automatisme');
    expect(readLabelSearch(r.automation.selection.labelPattern)).toEqual({ texts: ['CARTE PHARMACIE', 'CARTE RESTAURANT EN FAMILLE'], exact: false });
    for (const o of choisies) expect(selects(r.automation.selection, o)).toBe(true);
    // Trois classements de la même façon (#537).
    const trois = alive(l.operations).filter((o) => o.label.startsWith('CARTE PHARMACIE')).slice(0, 3);
    const ids = new Set(trois.map((o) => o.id));
    const classees = {
      ...l,
      automations: [],
      operations: l.operations.map((o) => (ids.has(o.id) ? { ...o, label: 'CARTE PHARMACIE', normalizedLabel: 'CARTE PHARMACIE', state: 'locked' as const } : o)),
      subOperations: [...l.subOperations.filter((s) => !ids.has(s.operationId)), ...trois.map((o) => ({ id: `p-${o.id}`, operationId: o.id, categoryId: l.categories[0]!.id, share: { kind: 'variable' as const } }))],
    };
    const propose = automationProposals(classees).find((p) => p.founders.some((f) => ids.has(f.operationId)))!;
    expect(readLabelSearch(propose.selection.labelPattern)).toEqual({ texts: ['CARTE PHARMACIE'], exact: false });
  });

  it('7. en clair : « contient », « contient exactement », et jamais l’expression d’un critère flou', () => {
    const dire = (labelPattern: string) => selectionEnClair({ labelPattern }, []).text;
    expect(dire(fuzzyPattern(['CARTE PHARMACIE'])!)).toBe('Le libellé contient « CARTE PHARMACIE »');
    expect(dire(fuzzyPattern(['A', 'B'])!)).toBe('Le libellé contient « A » ou « B »');
    expect(dire('CARTE PHARMACIE')).toBe('Le libellé contient exactement « CARTE PHARMACIE »');
    expect(dire('CAF(E|É)')).toBe('Le libellé répond à l’expression régulière « CAF(E|É) »');
    expect(automationLabel({ id: 'a', rank: 'a', action: {}, selection: { labelPattern: fuzzyPattern(['épicerie', 'marché'])! } })).toBe('épicerie ou marché');
  });

  it('[niveau 1] I12 · 8. la ligne de commande : flou, répété, exact avec --regex', async () => {
    const appeler = async (...args: string[]) => {
      const e: string[] = [];
      const s: string[] = [];
      const code = await executer(args, { cwd: '.', sortie: (x) => void s.push(x), erreur: (x) => void e.push(x) });
      return { code, dit: e.join('\n'), doc: code === 0 ? JSON.parse(s.join('\n')) : undefined };
    };
    /** Propose, puis valide ce qui est proposé. */
    const valider = async (...args: string[]) => {
      const propose = await appeler(...args);
      return propose.code ? propose : appeler(...args, '--valider', propose.doc.proposal);
    };
    const lister = (...args: string[]) => appeler('operations', '--exemple', '--date', JOUR_DE_L_EXEMPLE, '--filtre', 'all', ...args);
    const l = exemple();
    const attendu = (labelPattern: string | string[], regex = false) => listedOperations(l, { filter: 'all', selection: searchSelection({ labelPattern, regex }), today: JOUR_DE_L_EXEMPLE }).map((o) => o.id);
    const ids = (r: { doc: { operations: Array<{ operationId: string }> } }) => r.doc.operations.map((o) => o.operationId);
    const flou = await lister('--libelle', 'pharmacie carte');
    expect(ids(flou)).toEqual(attendu('pharmacie carte'));
    expect(flou.doc.count).toBeGreaterThan(0);
    expect(ids(await lister('--libelle', 'pharmacie', '--libelle', 'épicerie'))).toEqual(attendu(['pharmacie', 'épicerie']));
    expect((await lister('--libelle', 'pharmacie carte', '--regex')).doc.count).toBe(0);
    expect((await lister('--libelle', 'PHARMACIE|EPICERIE', '--regex')).doc.selection).toEqual({ labelPattern: 'PHARMACIE|EPICERIE' });
    expect((await lister('--libelle', '***')).doc).toMatchObject({ count: 0, message: WORDLESS_TEXT });
    expect((await lister('--libelle', 'a', '--libelle', 'b', '--regex')).code).toBe(2);

    const dossier = await mkdtemp(join(tmpdir(), 'tirelire-1075-'));
    try {
      const store = await LedgerStore.create({ sqlJs: await initSqlJs() });
      for (const cle of LEDGER_KEYS) for (const x of l[cle] ?? []) store.upsert(cle, x as never);
      const fichier = join(dossier, 'essai.sqlite');
      await writeFile(fichier, store.export());
      store.close();
      const cree = await valider('automatisme', fichier, '--libelle', 'super u', '--libelle', 'pharmacie', '--nom', 'Essai');
      expect(cree.dit + cree.code).toBe(cree.dit + '0');
      const id = (cree.doc.automation as { id: string }).id;
      const lire = async () => (await appeler('automatismes', fichier, '--automatisme', id)).doc.automations[0];
      expect((await lire()).says.selection).toBe('Le libellé contient « super u » ou « pharmacie »');
      expect((await valider('modifier-automatisme', fichier, '--automatisme', id, '--libelle', 'Café (2)')).doc.selection).toBe('Le libellé contient « Café 2 »');
      expect((await valider('modifier-automatisme', fichier, '--automatisme', id, '--libelle', 'CAFE', '--regex')).doc.selection).toBe('Le libellé contient exactement « CAFE »');
      expect((await lire()).selection).toEqual({ labelPattern: 'CAFE' });
      const refus = await valider('automatisme', fichier, '--libelle', '***');
      expect(refus).toMatchObject({ code: 1 });
      expect(refus.dit).toContain(WORDLESS_TEXT);
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });

  it('[niveau 3] 9. sur 20 000 opérations, trois mots se lisent en moins d’une demi-seconde', () => {
    const ops = Array.from({ length: 20_000 }, (_, i) => op(`CARTE ${i % 28}/03/26 Épicerie inventée numéro ${i} SARL DUPOND LYON`, `PAIEMENT PAR CARTE ${i} EPICERIE INVENTEE ${'X '.repeat(40)}`));
    const s = searchSelection({ labelPattern: 'épicerie u dupuis' });
    const debut = performance.now();
    expect(ops.filter((o) => selects(s, o))).toHaveLength(0);
    expect(performance.now() - debut).toBeLessThan(500);
  });
});
