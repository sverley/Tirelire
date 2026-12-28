/**
 * Harnais d'audit de #718, composé parmi les tests du codeur et complété : ce qui se supprime à un écran se retire
 * aussi dans l'assistant et par un budget JSON, au cœur et par la ligne de commande. La phrase du résumé :
 * `apps/web/test/retrait-designe-718-ecran-harnais.test.ts`. L'exemple de l'application, et des lignes inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  AccountsSection,
  CategorySection,
  IncomeChargesSection,
  LEDGER_KEYS,
  LedgerStore,
  MAIN_ACCOUNT_ID,
  TirelireSection,
  alive,
  budgetPeriodContaining,
  cibleDuBrouillon,
  ecrireBudgetJson,
  exampleLedger,
  importerBudgetJson,
  nouveauBrouillon,
  resumeDeLAssistant,
  validerLeBrouillon,
  verifierFichier,
  type Brouillon,
  type CibleDuBrouillon,
  type Ledger,
  type LedgerKey,
  type RemovalAnswer,
  type SectionAssistant,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LECTURE = '2026-09-06';
type Ligne = { id: string; deletedAt?: string };
const lignes = (l: Ledger, key: LedgerKey) => l[key] as unknown as Ligne[];

/** L'exemple, et ce qu'il n'a pas : des automatismes, un profil d'import, des réponses, des flux qui désignent par une part. */
function projet(): Ledger {
  const l = exampleLedger();
  const flux = { kind: 'fixedCharge' as const, accountId: MAIN_ACCOUNT_ID, periodicity: { interval: 1, unit: 'month' as const, anchorDate: '2026-09-20' }, dateWindowDays: 3 };
  l.plannedFlows.push(
    { ...flux, id: 'f-parts', name: 'Cantine', amount: -5000, action: { allocation: [{ categoryId: 'cat-enfants', tirelireId: 'env-enfants', share: { kind: 'variable' } }] } },
    { ...flux, id: 'f-marie', name: 'Mutuelle', amount: -3000, accountId: 'acc-marie' },
    { ...flux, id: 'f-virement', name: 'Argent de poche', kind: 'transfer', amount: -2000, accountId: 'acc-marie', counterpartAccountId: 'acc-enfants' },
  );
  l.automations.push(
    { id: 'a-categorie', selection: { labelPattern: 'JUDO' }, action: { categoryId: 'cat-enfants' }, rank: 'a' },
    { id: 'a-parts', selection: { labelPattern: 'ECOLE' }, action: { allocation: [{ categoryId: 'cat-enfants', tirelireId: 'env-enfants', share: { kind: 'fixed', amount: -100 } }, { categoryId: 'cat-enfants', share: { kind: 'variable' } }] }, rank: 'b' },
    { id: 'a-compte', selection: { accountId: 'acc-enfants' }, action: { tirelireId: 'env-enfants' }, rank: 'c' },
    { id: 'a-supprime', selection: { accountId: 'acc-enfants' }, action: { categoryId: 'cat-enfants', tirelireId: 'env-enfants' }, rank: 'd', deletedAt: '2026-09-01T00:00:00.000Z' },
  );
  l.importProfiles.push({ id: 'p', name: 'Banque', source: 'bank', encoding: 'auto', delimiter: ';', headerRow: 0, columns: { date: 'Date', label: 'Libellé', amount: 'Montant' }, dateFormat: 'DMY', accountMap: { ENF: 'acc-enfants', MAR: 'acc-marie' }, accountId: 'acc-livret' });
  return l;
}
async function depot(l: Ledger = projet()): Promise<LedgerStore> {
  // Rend la main à Vitest : sans elle, le fichier calcule d'une traite, et au-delà de 60 s Vitest
  // croit son processus perdu (« Timeout calling "onTaskUpdate" »), tous les tests étant verts.
  await new Promise((r) => setImmediate(r));
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 't' });
  for (const k of LEDGER_KEYS) for (const r of l[k]) s.upsert(k, r as never);
  for (const [k, v] of Object.entries(l.settings)) if (k !== 'siteId') s.setSetting(k as never, v as never);
  return s;
}
const REFERENCE = (await depot()).load();

const RETIRABLES = ['categories', 'tirelires', 'needs', 'accounts', 'plannedFlows'] as const;
type Retirable = (typeof RETIRABLES)[number];
const SECTIONS: Record<Retirable, SectionAssistant> = { categories: 'categories', tirelires: 'tirelires', needs: 'tirelires', accounts: 'comptes', plannedFlows: 'revenus' };
const CAS = RETIRABLES.flatMap((key) => alive(lignes(REFERENCE, key)).filter((x) => x.id !== MAIN_ACCOUNT_ID).map(({ id }) => ({ key, id })));

/** Le geste « Supprimer » d'une ligne par la section du cœur, celle de l'écran comme celle de l'assistant (D94). */
function geste(cible: CibleDuBrouillon, key: Retirable, id: string, reponse?: RemovalAnswer): string {
  const ligne = lignes(cible.ledger, key).find((x) => x.id === id)! as never;
  if (key === 'categories') {
    // Aucun flux de l'exemple n'y pose la question de #684 ; ses réponses : `categorie-sans-reecrire-684-harnais.test.ts`.
    const c = new CategorySection(cible, () => undefined as never).retirer(ligne);
    return c.ok ? '' : c.message;
  }
  if (key === 'accounts') return (new AccountsSection(cible).retirer(ligne), '');
  if (key === 'tirelires') return (new TirelireSection(cible).removeTirelire(ligne), '');
  const r = key === 'needs' ? new TirelireSection(cible).removeNeed(ligne, reponse) : new IncomeChargesSection(cible).retirer(ligne, reponse);
  return r.ok ? '' : r.message;
}
const compteur = () => {
  let k = 0;
  return () => `neuf-${++k}`;
};
function cibleDuProjet(s: LedgerStore): CibleDuBrouillon {
  return {
    get ledger() {
      return s.load();
    },
    upsert: (key: LedgerKey, row: never) => s.upsert(key, row),
    remove: (key: LedgerKey, id: string) => s.remove(key, id),
    newId: compteur(),
    asOf: LECTURE,
    periodStart: () => budgetPeriodContaining(LECTURE, s.load().settings.periodStartDay).start,
    mainAccountId: () => MAIN_ACCOUNT_ID,
    coussin: 0,
    setCoussin: () => {},
  } as never;
}
/** Un brouillon où la ligne est retirée. */
function brouillonSans(avant: Ledger, key: Retirable, id: string, section?: SectionAssistant, reponse?: RemovalAnswer): { b: Brouillon; refus: string } {
  const b = nouveauBrouillon(avant, section);
  return { b, refus: geste(cibleDuBrouillon(avant, b, LECTURE, compteur()), key, id, reponse) };
}
/** Le contenu d'un projet, aux horodatages et à l'ordre des lignes près. */
const contenu = (l: Ledger) => ({
  settings: l.settings,
  ...Object.fromEntries(LEDGER_KEYS.map((k) => [k, lignes(l, k).map((r) => JSON.stringify({ ...r, deletedAt: r.deletedAt ? 'oui' : 'non' }, [...new Set(cles({ ...r, deletedAt: '' }))].sort())).sort()])),
});
const cles = (x: unknown): string[] => (x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => [k, ...cles(v)]) : []);
const REPONSES = [undefined, 'arreter', 'supprimer'] as const;

describe('[niveau 0] #718 · 3 — retirer ne touche ni les opérations ni ce que l’utilisateur a réglé', () => {
  it('chaque ligne, retirée dans l’assistant : opérations, ventilations, réponses, automatismes et profils à la ligne près ; ce qui les désigne au budget reste', async () => {
    for (const { key, id } of CAS) {
      const s = await depot();
      const avant = s.load();
      const { b, refus } = brouillonSans(avant, key, id, undefined, 'supprimer');
      if (refus) {
        const cible = cibleDuBrouillon(avant, b, LECTURE, compteur());
        // Une catégorie parente ne se retire qu'après ses sous-catégories.
        if (key === 'categories') for (const fille of alive(avant.categories).filter((c) => c.parentId === id)) geste(cible, key, fille.id);
        geste(cible, key, id);
      }
      validerLeBrouillon(s, avant, b);
      const apres = s.load();
      expect(lignes(apres, key).find((x) => x.id === id)!.deletedAt, id).toBeTruthy();
      for (const k of ['operations', 'subOperations', 'shortfallAnswers', 'adjustmentAnswers', 'automations', 'importProfiles'] as const) expect(apres[k], `${id} ${k}`).toEqual(avant[k]);
      if (key === 'accounts') expect(apres.plannedFlows, id).toEqual(avant.plannedFlows);
    }
  }, 60_000);
});

describe('[niveau 2] #718 · 1, 2, 4 — l’assistant retire ce que l’écran supprime', () => {
  it('chaque ligne, avec chaque réponse, dans l’assistant complet et sur sa section : le projet de l’écran, et un fichier sans problème', async () => {
    const joues: string[] = [];
    for (const { key, id } of CAS)
      for (const reponse of key === 'needs' || key === 'plannedFlows' ? REPONSES : [undefined]) {
        const ecran = await depot();
        const refusEcran = key === 'accounts' ? (ecran.remove('accounts', id), '') : geste(cibleDuProjet(ecran), key, id, reponse);
        for (const section of [undefined, SECTIONS[key]]) {
          const cas = `${id} ${reponse ?? ''} ${section ?? 'complet'}`;
          const s = await depot();
          const avant = s.load();
          const { b, refus } = brouillonSans(avant, key, id, section, reponse);
          expect(refus, cas).toBe(refusEcran);
          if (refus) continue;
          validerLeBrouillon(s, avant, b);
          const attendu = contenu(ecran.load()) as Record<string, unknown>;
          const obtenu = contenu(s.load()) as Record<string, unknown>;
          if (key === 'accounts') {
            const sansLui = (l: Ledger) => l.tirelires.map((t) => ({ ...t, placement: t.placement.filter((p) => p.accountId !== id) }));
            expect(s.load().tirelires, cas).toEqual(sansLui(ecran.load()));
            attendu['tirelires'] = obtenu['tirelires'];
          }
          expect(obtenu, cas).toEqual(attendu);
          expect((await verifierFichier(s.export(), { sqlJs: SQL })).ouvre, cas).toBe(true);
          joues.push(key);
        }
      }
    for (const key of RETIRABLES) expect(joues.filter((k) => k === key).length, key).toBeGreaterThan(3);
  }, 120_000);

  it('une ligne que le même budget écrit peut désigner la ligne retirée, quelle que soit sa table ; une ligne que rien ne porte refuse et se nomme (points 1 et 8)', async () => {
    const s = await depot();
    const l = s.load();
    const j = ecrireBudgetJson(l, ['categories', 'tirelires', 'needs', 'accounts', 'plannedFlows']);
    const t = (nom: string) => j[nom] as Array<Record<string, unknown>>;
    const quitter = (nom: string, id: string) => (t(nom).find((x) => x['id'] === id)!['deleted_at'] = '2026-09-02T00:00:00.000Z');
    quitter('categories', 'cat-enfants');
    quitter('tirelires', 'env-enfants');
    quitter('accounts', 'acc-enfants');
    t('categories').push({ id: 'cat-neuve', name: 'Neuve', nature: 'expense', parent_id: 'cat-enfants', tirelire_id: 'env-enfants' });
    t('needs').push({ ...t('needs')[0]!, id: 'need-neuf', tirelire_id: 'env-enfants' });
    t('tirelires').push({ ...t('tirelires').find((x) => x['id'] === 'env-vac')!, id: 'env-neuve', name: 'Neuve', placement: [{ accountId: 'acc-enfants', share: { kind: 'variable' } }] });
    t('planned_flows').push({ ...t('planned_flows').find((x) => x['id'] === 'f-marie')!, id: 'f-neuf', name: 'Neuf', account_id: 'acc-enfants' });
    const r = importerBudgetJson(j, l);
    expect(r.ok ? '' : r.message).toBe('');

    const seule = ecrireBudgetJson(l, ['plannedFlows']);
    (seule['planned_flows'] as Array<Record<string, unknown>>).find((x) => x['id'] === 'f-marie')!['account_id'] = 'inconnu';
    const refus = importerBudgetJson(seule, l);
    expect(refus.ok ? '' : refus.message).toMatch(/ligne « f-marie ».*« inconnu », absent/);
    const interne = ecrireBudgetJson(l, ['categories', 'plannedFlows']);
    interne['categories'] = (interne['categories'] as Ligne[]).filter((c) => c.id !== 'cat-enfants');
    const nomme = importerBudgetJson(interne, l);
    expect(nomme.ok ? '' : nomme.message).toMatch(/« f-parts ».*« cat-enfants ».*du budget JSON/);
  });
});

describe('[niveau 2] #718 · 6 — ce qui désigne encore chaque ligne retirée', () => {
  const dit = (key: Retirable, id: string, l: Ledger = REFERENCE) => {
    // Un besoin qui a déjà servi demande une réponse : « supprimer ».
    const { b } = brouillonSans(l, key, id, undefined, key === 'needs' ? 'supprimer' : undefined);
    const d = resumeDeLAssistant(l, b, LECTURE).difference;
    const x = d.parties.find((p) => p.cle === key)!.encoreDesignees.find((e) => e.id === id);
    return x && { operations: x.operations, automatismes: x.automatismes, lignes: x.lignes.map((y) => y.ligne.id).sort() };
  };
  /** Les opérations vivantes de l'exemple qui désignent une ligne : elles-mêmes, ou une de leurs parts. */
  const designent = (...champs: Array<(x: Record<string, unknown>) => boolean>) =>
    alive(REFERENCE.operations).filter((o) => [o, ...alive(REFERENCE.subOperations).filter((s) => s.operationId === o.id)].some((x) => champs.some((c) => c(x as never)))).length;
  const tirelire = (id: string) => designent((x) => x['tirelireId'] === id);
  const compte = (id: string) => designent((x) => x['accountId'] === id || x['transferAccountId'] === id);
  it('opérations et automatismes comptés une fois, lignes du budget nommées ; ni ce qui est supprimé, ni ce que le même budget retire, ni les réponses, ni les profils', () => {
    expect(dit('categories', 'cat-enfants')).toEqual({ operations: 2, automatismes: 2, lignes: ['f-parts'] });
    expect(dit('tirelires', 'env-enfants')).toEqual({ operations: tirelire('env-enfants'), automatismes: 2, lignes: ['f-parts'] }); // ses besoins partent avec elle
    expect(dit('accounts', 'acc-enfants')).toEqual({ operations: compte('acc-enfants'), automatismes: 1, lignes: ['f-virement'] });
    expect(dit('accounts', 'acc-marie')).toEqual({ operations: compte('acc-marie'), automatismes: 0, lignes: ['f-marie', 'f-virement'] });
    expect(dit('tirelires', 'env-tf')).toEqual({ operations: tirelire('env-tf'), automatismes: 0, lignes: [] }); // deux parts d'une même opération, et l'ordre a sa phrase
    expect(dit('needs', 'need-tf')).toBeUndefined(); // seule une réponse le vise
    // Les soldes initiaux y restent (#483) ; l'ordre a sa phrase (#407), le profil ne se dit pas.
    expect(dit('accounts', 'acc-livret')).toEqual({ operations: compte('acc-livret'), automatismes: 0, lignes: ['env-auto', 'env-precaution', 'env-tf', 'env-vac'] });
    const sansOperation = { ...REFERENCE, operations: REFERENCE.operations.map((o) => (o.id === 'op-enfants-1' ? { ...o, deletedAt: '2026-09-05T00:00:00.000Z' } : o)) };
    expect(dit('categories', 'cat-enfants', sansOperation)?.operations).toBe(1);
  });
});

describe('[niveau 2] #718 · 5, 7 — le budget JSON et la ligne de commande', () => {
  it('appliquer-budget accepte les quatre budgets du constat, dit ce qui désigne encore, et écrit les lignes que le budget définit', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-718-'));
    const cas = [
      { partie: 'categories', table: 'categories', garde: (id: string) => id !== 'cat-enfants', dit: ['cat-enfants', 2, 2, ['Cantine']] },
      { partie: 'categories', table: 'categories', garde: (id: string) => id !== 'cat-enfants', marquee: true, dit: ['cat-enfants', 2, 2, ['Cantine']] },
      { partie: 'plannedFlows', table: 'planned_flows', garde: (id: string) => id !== 'flow-salaire', dit: ['flow-salaire', alive(REFERENCE.operations).filter((o) => o.plannedFlowId === 'flow-salaire').length, 0, []] },
      { partie: 'accounts', table: 'accounts', garde: (id: string) => id !== 'acc-livret', dit: ['acc-livret', alive(REFERENCE.operations).filter((o) => o.accountId === 'acc-livret' || o.transferAccountId === 'acc-livret').length, 0, ['Assurance auto', 'Épargne de précaution', 'Taxe foncière', 'Vacances']] },
    ] as const;
    for (const [i, c] of cas.entries()) {
      const fichier = join(dossier, `${i}.sqlite`);
      writeFileSync(fichier, (await depot()).export());
      const j = ecrireBudgetJson(REFERENCE, [c.partie]);
      const venues = j[c.table] as Array<Record<string, unknown> & Ligne>;
      j[c.table] = 'marquee' in c ? venues.map((x) => (c.garde(x.id) ? x : { ...x, deleted_at: '2026-09-01T00:00:00.000Z' })) : venues.filter((x) => c.garde(x.id));
      const budget = join(dossier, `${i}.json`);
      writeFileSync(budget, JSON.stringify(j));
      const jouer = async (...plus: string[]) => {
        const sortie: string[] = [];
        const code = await executer(['appliquer-budget', fichier, '--budget', budget, '--date', LECTURE, ...plus], { sortie: (x: string) => sortie.push(x), erreur: (x: string) => sortie.push(x) } as never);
        expect(code, sortie.join('\n').slice(0, 400)).toBe(0);
        return JSON.parse(sortie.join('\n'));
      };
      const { summary, proposal } = await jouer();
      await jouer('--valider', proposal);
      const part = summary.difference.parts.find((p: { removed: unknown[] }) => p.removed.length);
      const refs = (part.stillReferenced ?? []).map((d: { id: string; operations: number; automations: number; rows: Array<{ name: string }> }) => [d.id, d.operations, d.automations, d.rows.map((r) => r.name)]);
      expect(refs).toEqual([c.dit]);
      const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
      const apres = s.load();
      expect(alive(lignes(apres, c.partie)).map((x) => x.id).sort()).toEqual(venues.map((x) => x.id).filter(c.garde).sort());
      expect([apres.operations, apres.subOperations, apres.automations]).toEqual([REFERENCE.operations, REFERENCE.subOperations, REFERENCE.automations]);
      s.close();
    }
  });
});
