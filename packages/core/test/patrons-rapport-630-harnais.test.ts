/**
 * Harnais d'audit de #630 (1/2) — les patrons de rapport de l'utilisateur, au cœur : points 1 à 13, sur des données
 * inventées (D84). Les points 14 à 16 : `patrons-rapport-630-commande-harnais.test.ts` ; le point 17 :
 * `format-depot-sqlite-harnais.test.ts` ; la convergence par les trois voies (point 13) : `apps/web/test/fichier-etat.test.ts`.
 *
 * Niveaux (D83) : 2, les règles de D101 et du format, comme `fichier-fabrique-harnais.test.ts` ; 0, la convergence
 * et le conflit, comme ceux de `fichier-etat.test.ts` (I8).
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  createReportTemplate,
  duplicateReportTemplate,
  editReportTemplate,
  exportBundle,
  findReportPattern,
  importBundle,
  LEDGER_KEYS,
  LedgerStore,
  makeReportTemplatePersonal,
  readReport,
  removeReportTemplate,
  REPORT_OFFER,
  reportComposition,
  reportPatterns,
  verifierFichier,
  type Ledger,
  type ReportOffer,
  type ReportTemplate,
  type ReportTemplateWrite,
} from '../src/index.js';
import { foyer, JOUR } from './rapport-628-foyer.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const avec = (...reportTemplates: ReportTemplate[]): Ledger => ({ ...foyer(), reportTemplates });
const ecrit = (r: ReportTemplateWrite): ReportTemplate => {
  if (!r.ok) throw new Error(r.message);
  return r.template;
};
const refus = (r: ReportTemplateWrite): string => (r.ok ? 'aucun refus' : r.message);
const lire = (l: Ledger, id: string, offer?: ReportOffer) => readReport(l, findReportPattern(l, id, offer)!, JOUR, offer);
const n = () => 'neuf';

/** L'application mise à jour : un catalogue aux défauts changés, un patron général recomposé. */
const MISE_A_JOUR: ReportOffer = {
  ...REPORT_OFFER,
  blocks: REPORT_OFFER.blocks.map((d) => ({ ...d, options: Object.fromEntries(Object.entries(d.options).map(([k, v]) => [k, k === 'periods' ? 3 : !v])) })),
  patterns: [{ id: 'general', name: 'Rapport neuf', description: 'Une autre phrase.', blocks: [{ block: 'categorySpending', options: { periods: 2 } }, { block: 'durationTotals' }] }],
};
const LIE: ReportTemplate = { id: 'mien', name: 'Le mien', follows: 'general', scope: { tirelires: ['courses'] } };

describe('[niveau 2] #630 · le rapport d’un patron de l’utilisateur (points 1 à 5)', () => {
  it('un patron lié rend le patron fourni avec le périmètre et le nom de l’utilisateur, et dit ce qu’il suit', () => {
    const l = avec(LIE);
    const r = lire(l, 'mien');
    const fourni = readReport(l, { ...REPORT_OFFER.patterns[0]!, scope: LIE.scope! }, JOUR);
    expect(r).toMatchObject({ origin: { kind: 'linked', follows: 'general' }, pattern: { id: 'mien', name: 'Le mien' } });
    expect(r.blocks).toEqual(fourni.blocks);
    expect(r.blocks.length).toBeGreaterThan(2);
    expect(lire(l, 'general').origin).toEqual({ kind: 'provided' });
  });
  it('après une mise à jour, le lié suit la nouvelle composition ; le personnel garde blocs, ordre et options', () => {
    const l = avec(LIE);
    l.reportTemplates.push({ ...ecrit(makeReportTemplatePersonal(l, 'mien')), id: 'perso' });
    const avant = JSON.stringify(l.reportTemplates);
    expect(lire(l, 'mien', MISE_A_JOUR).blocks.map((b) => [b.block, b.options])).toEqual([['categorySpending', { periods: 2 }], ['durationTotals', { periods: 3 }]]);
    expect(lire(l, 'mien', MISE_A_JOUR).pattern).toMatchObject({ name: 'Le mien', description: 'Une autre phrase.', scope: LIE.scope });
    expect(lire(l, 'perso', MISE_A_JOUR).blocks).toEqual(lire(l, 'perso').blocks);
    expect(JSON.stringify(l.reportTemplates)).toBe(avant);
  });
  it('toute option du catalogue sans valeur par défaut est déclarée telle : sans quoi un patron personnel prendrait celle qu’une mise à jour lui donnerait', () => {
    for (const d of REPORT_OFFER.blocks) for (const [k, v] of Object.entries(d.options)) if (v === null) expect(d.mayStayUnset, `${d.id}.${k}`).toContain(k);
  });
  it('une option qui n’a pas de valeur au moment où il s’enregistre n’en prend pas une du nouveau catalogue', () => {
    const l = avec();
    l.reportTemplates.push(ecrit(createReportTemplate(l, { composition: { blocks: [{ block: 'missingFlows' }] } }, { name: 'Attendus' }, n)));
    expect(l.reportTemplates[0]!.blocks).toEqual([{ block: 'missingFlows' }]);
    expect(lire(l, 'neuf').blocks).toHaveLength(1);
    expect(lire(l, 'neuf', MISE_A_JOUR).blocks).toEqual(lire(l, 'neuf').blocks);
    // Renommé par la version neuve, il reste sans cette option ; un patron créé par elle la prend.
    expect(ecrit(editReportTemplate(l, 'neuf', { name: 'X' }, MISE_A_JOUR)).blocks).toEqual([{ block: 'missingFlows' }]);
    expect(ecrit(createReportTemplate(l, { composition: { blocks: [{ block: 'missingFlows' }] } }, { name: 'Y' }, n, MISE_A_JOUR)).blocks).toEqual([{ block: 'missingFlows', options: { periods: 3 } }]);
  });
  it('un patron fourni inconnu : le rapport n’a pas de bloc et dit lequel ; le patron se renomme, se duplique, se supprime, sans se rendre personnel', () => {
    const l = avec({ ...LIE, follows: 'savings' });
    expect(reportPatterns(l)[0]).toMatchObject({ id: 'mien', origin: { kind: 'linked', follows: 'savings', missing: true } });
    const r = lire(l, 'mien');
    expect(r.blocks).toEqual([]);
    expect(r.leftAside).toMatchObject([{ kind: 'pattern', pattern: 'savings' }]);
    expect(ecrit(editReportTemplate(l, 'mien', { name: 'Autre' }))).toEqual({ ...LIE, name: 'Autre', follows: 'savings' });
    expect(ecrit(removeReportTemplate(l, 'mien')).id).toBe('mien');
    for (const x of [makeReportTemplatePersonal(l, 'mien'), editReportTemplate(l, 'mien', { composition: { blocks: [{ block: 'durationTotals' }] } })]) expect(refus(x)).toContain('« savings »');
  });
  it('un bloc, une option ou un élément inconnus se nomment, et se gardent quand le reste change', () => {
    const blocks = [{ block: 'demain', options: { forme: 'ronde' } }, { block: 'durationTotals', options: { periods: 2, couleur: 'bleu' } }];
    const l = avec({ id: 'mien', name: 'Le mien', blocks, scope: { tirelires: ['courses', 'voyage'] } });
    l.tirelires.find((t) => t.id === 'voyage')!.deletedAt = '2031-05-01T00:00:00.000Z';
    const r = lire(l, 'mien');
    expect(r.blocks.map((b) => b.block)).toEqual(['durationTotals']);
    expect(r.leftAside.map((x) => x.kind).sort()).toEqual(['block', 'option', 'scopeElement']);
    expect(ecrit(editReportTemplate(l, 'mien', { name: 'Autre' }))).toEqual({ ...l.reportTemplates[0], name: 'Autre' });
    // Redonnés avec un bloc de plus et un périmètre élargi, ils restent ; ailleurs, ils ne s'ajoutent pas.
    const composition = { blocks: [...blocks, { block: 'adjustments' }] };
    expect(ecrit(editReportTemplate(l, 'mien', { composition, scope: { tirelires: ['voyage'], accounts: ['livret'] } }))).toMatchObject({ blocks: composition.blocks, scope: { tirelires: ['voyage'], accounts: ['livret'] } });
    expect(refus(createReportTemplate(l, { composition: { blocks } }, { name: 'X' }))).toContain('« demain »');
    expect(refus(createReportTemplate(l, { composition: { blocks: blocks.slice(1) } }, { name: 'X' }))).toContain('« couleur »');
    expect(refus(editReportTemplate(l, 'mien', { composition: { blocks: [blocks[0]!, blocks[0]!] } }))).toContain('« demain »');
  });
});

describe('[niveau 2] #630 · les gestes (points 6 à 11)', () => {
  it('créer : lié, personnel d’un patron fourni ou d’une composition ; le nom et le périmètre', () => {
    const l = avec();
    expect(ecrit(createReportTemplate(l, { follows: 'general' }, { scope: { tirelires: [], accounts: [] } }, n))).toEqual({ id: 'neuf', name: 'Rapport général', follows: 'general' });
    // #631, point 7 : un patron lié à un patron dédié ne s’enregistre pas sans périmètre.
    expect(refus(createReportTemplate(l, { follows: 'works' }, { scope: { tirelires: [] } }, n))).toContain('demande un périmètre');
    const p = ecrit(createReportTemplate(l, { from: 'works' }, { name: ' Toiture ', scope: { tirelires: ['voyage', 'voyage'], flows: ['f-loyer'] } }, n));
    expect(p).toMatchObject({ name: 'Toiture', description: REPORT_OFFER.patterns[1]!.description, scope: { tirelires: ['voyage'], flows: ['f-loyer'] } });
    expect(p.blocks).toContainEqual({ block: 'goalProgress', options: { countSpent: true } });
    // Toutes les options que chaque bloc lit y sont, défauts compris.
    const general = ecrit(createReportTemplate(l, { from: 'general' }, {}, n));
    for (const b of general.blocks!) {
      const valeurs = Object.entries(REPORT_OFFER.blocks.find((d) => d.id === b.block)!.options).filter(([, v]) => v !== null);
      expect(b.options ?? {}, b.block).toEqual(Object.fromEntries(valeurs));
    }
    expect(refus(createReportTemplate(l, { follows: 'general' }, { name: ' ' }))).toContain('nom');
    expect(refus(createReportTemplate(l, { composition: { blocks: [{ block: 'adjustments' }] } }))).toContain('nom');
    expect(refus(createReportTemplate(l, { follows: 'absent' }))).toContain('« absent »');
  });
  it('modifier : nom et périmètre laissent lié ; la même composition aussi ; une autre rend personnel, en le disant', () => {
    const l = avec(LIE);
    expect(editReportTemplate(l, 'mien', { name: 'Autre', scope: {} })).toEqual({ ok: true, template: { id: 'mien', name: 'Autre', follows: 'general' } });
    const c = reportComposition(findReportPattern(l, 'mien')!)!;
    expect(editReportTemplate(l, 'mien', { composition: JSON.parse(JSON.stringify(c)) })).toEqual({ ok: true, template: LIE });
    expect(editReportTemplate(l, 'mien', { composition: { blocks: REPORT_OFFER.patterns[0]!.blocks } })).toEqual({ ok: true, template: LIE });
    for (const composition of [{ ...c, blocks: [...c.blocks].reverse() }, { ...c, description: 'Ma phrase.' }, { blocks: c.blocks.map((b) => (b.block === 'durationTotals' ? { ...b, options: { periods: 2 } } : b)) }]) {
      const r = editReportTemplate(l, 'mien', { composition });
      expect(ecrit(r)).toEqual({ id: 'mien', name: 'Le mien', scope: LIE.scope, description: c.description, ...composition });
      expect(r.ok && r.unlinked).toMatchObject({ follows: 'general', message: expect.stringContaining('ne suivra plus les mises à jour de « Rapport général »') });
    }
  });
  it('rendre personnel : même identifiant, mêmes blocs, mêmes valeurs', () => {
    const l = avec(LIE);
    const apres = avec(ecrit(makeReportTemplatePersonal(l, 'mien')));
    expect(lire(apres, 'mien')).toMatchObject({ origin: { kind: 'personal' }, blocks: lire(l, 'mien').blocks });
    expect(refus(makeReportTemplatePersonal(apres, 'mien'))).toContain('déjà personnel');
  });
  it('dupliquer : même sorte, même contenu, un autre identifiant', () => {
    const perso: ReportTemplate = { id: 'mien', name: 'Le mien', description: 'Ma phrase.', blocks: [{ block: 'demain' }], scope: LIE.scope! };
    expect(ecrit(duplicateReportTemplate(avec(perso), 'mien', n))).toEqual({ ...perso, id: 'neuf', name: 'Le mien (copie)' });
    expect(ecrit(duplicateReportTemplate(avec(LIE), 'mien', n))).toEqual({ ...LIE, id: 'neuf', name: 'Le mien (copie)' });
  });
  it('un patron fourni ne se modifie ni ne se supprime, même si une ligne d’un fichier fabriqué porte son identifiant', () => {
    const l = avec({ ...LIE, id: 'general' });
    for (const r of [editReportTemplate(l, 'general', { name: 'X' }), removeReportTemplate(l, 'general'), makeReportTemplatePersonal(l, 'general'), duplicateReportTemplate(l, 'general')])
      expect(refus(r)).toMatch(/fourni avec l’application.*Créez un patron à partir de lui/);
    expect(findReportPattern(l, 'general')!.origin!.kind).toBe('provided');
  });
  it.each([
    ['sans bloc', { composition: { blocks: [] } }, 'au moins un bloc'],
    ['une option impossible', { composition: { blocks: [{ block: 'durationTotals', options: { periods: 0 } }] } }, 'periods'],
    ['un champ de trop', { composition: { blocks: [{ block: 'durationTotals', taille: 2 }] } }, 'taille'],
    ['un élément inconnu', { scope: { categories: ['absente'] } }, '« absente »'],
    ['un genre inconnu', { scope: { needs: ['b-voyage'] } }, '« needs »'],
  ])('refusé en disant quoi : %s', (_nom, donne, dit) => {
    expect(refus(editReportTemplate(avec(LIE), 'mien', donne))).toContain(dit);
  });
});

async function depot(siteId: string, l?: Ledger): Promise<LedgerStore> {
  const s = await relie({ sqlJs: SQL, siteId });
  if (l) for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) s.upsert(k, r);
  return s;
}

describe('[niveau 2] #630 · le fichier et la synchronisation (points 12 et 13)', () => {
  const BLOCS = [{ block: 'demain' }, { block: 'durationTotals', options: { periods: 'all', couleur: 'bleu' } }];
  it('la contrainte et les formes se vérifient à l’écriture, et à la réception', async () => {
    const s = await depot('a', foyer());
    const ligne = (r: object) => () => s.upsert('reportTemplates', { id: 'x', name: 'X', ...r } as ReportTemplate);
    for (const r of [{}, { follows: 'general', blocks: BLOCS }, { follows: 'general', description: 'Non.' }, { blocks: [] }, { blocks: [{ block: '' }] }, { blocks: [{ block: 'durationTotals', options: { periods: 0 } }] }, { follows: 'general', scope: { needs: [] } }]) {
      expect(ligne(r), JSON.stringify(r)).toThrow(/report_templates\./);
      // Un champ inconnu ne se refuse plus à la réception : il se garde (#43, D100).
      if ('scope' in r) continue;
      const v = Object.fromEntries(Object.entries({ name: 'X', ...r }).map(([k, x]) => [k, typeof x === 'string' ? x : JSON.stringify(x)]));
      expect(() => s.receive([{ t: 'report_templates', id: 'x', hlc: '1930000000000:0000:b', v }], { senderKnowledge: {} }), JSON.stringify(r)).toThrow(/report_templates\./);
    }
    ligne({ blocks: BLOCS })();
    expect(s.load().reportTemplates).toEqual([{ id: 'x', name: 'X', blocks: BLOCS }]);
    // Le fichier lui-même le refuse.
    expect(() => s.query(`INSERT INTO report_templates (id, name, hlc) VALUES ('y', 'Y', 'h')`)).toThrow(/report_templates\.sorte/);
  });
  it('un périmètre vers une ligne supprimée s’ouvre, vers une ligne absente non ; le fichier rouvert rend les patrons', async () => {
    const s = await depot('a', avec(LIE));
    s.remove('tirelires', 'courses');
    expect(await verifierFichier(s.export(), { sqlJs: SQL })).toMatchObject({ ouvre: true });
    const rouvert = await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true });
    // La ligne du patron lié, et rien du patron fourni qu'il suit.
    expect(rouvert.load().reportTemplates).toEqual([LIE]);
    s.upsert('reportTemplates', { ...LIE, scope: { flows: ['absent'] } });
    expect(await verifierFichier(s.export(), { sqlJs: SQL })).toMatchObject({ ouvre: false, problemes: [{ table: 'report_templates', id: 'mien', colonne: 'scope' }] });
  });
  it('un fichier sans la table s’ouvre sans patron ; un fichier de la version précédente est refusé en le disant', async () => {
    const modifie = async (sql: string) => {
      const db = new SQL.Database((await depot('a', avec(LIE))).export());
      db.run(sql);
      return LedgerStore.create({ sqlJs: SQL, bytes: db.export(), verifier: true });
    };
    expect((await modifie('DROP TABLE report_templates')).load().reportTemplates).toEqual([]);
    await expect(modifie(`UPDATE meta SET value = '12' WHERE key = 'format_version'`)).rejects.toThrow(/version antérieure/);
  });
  it('supprimer un patron en garde la ligne, datée', async () => {
    const s = await depot('a', avec(LIE));
    s.remove('reportTemplates', ecrit(removeReportTemplate(s.load(), 'mien')).id);
    expect(reportPatterns(s.load()).map((p) => p.id)).not.toContain('mien');
    expect(s.query('SELECT id FROM report_templates WHERE deleted_at IS NOT NULL')).toHaveLength(1);
  });
  it('[niveau 0] deux instances convergent ; le même patron modifié et supprimé est un conflit rendu', async () => {
    const [a, b] = [await depot('a', foyer()), await depot('b')];
    const echanger = (de: LedgerStore, vers: LedgerStore) => importBundle(vers, exportBundle(de));
    echanger(a, b);
    a.upsert('reportTemplates', LIE);
    b.upsert('reportTemplates', { id: 'autre', name: 'Autre', blocks: BLOCS });
    echanger(a, b);
    echanger(b, a);
    expect(new Set(a.load().reportTemplates.map((t) => t.id))).toEqual(new Set(['mien', 'autre']));
    a.upsert('reportTemplates', { ...LIE, name: 'Renommé' });
    b.remove('reportTemplates', 'mien');
    const { conflicts } = echanger(a, b);
    expect(conflicts).toMatchObject([{ table: 'report_templates', rowId: 'mien' }]);
    echanger(b, a);
    // La suppression, plus récente, l'emporte partout ; l'autre patron reste.
    expect(reportPatterns(a.load()).filter((p) => p.origin!.kind !== 'provided').map((p) => p.id)).toEqual(['autre']);
    const tries = (s: LedgerStore) => [...s.load().reportTemplates].sort((x, y) => (x.id < y.id ? -1 : 1));
    expect(tries(a)).toEqual(tries(b));
  });
});
