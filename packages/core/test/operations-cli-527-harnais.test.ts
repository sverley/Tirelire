/**
 * Harnais d'audit de #527 : ce que l'utilisateur fait dans les écrans Opérations et Saisie se fait par
 * la ligne de commande, par le code même de l'écran (principe 13, D89).
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. Tout y est de niveau 1, comme ce
 * que les lectures rendent et ce qui passe au cœur dans le harnais de #464 (principe 13, D89) : les
 * lectures des points 1 à 3 et 12, dont chaque valeur vient de la fonction du cœur que l'écran appelle
 * (point 13) ; chaque geste des points 4 à 10 et 12, qui écrit par la commande les mêmes lignes que la
 * fonction du cœur que l'écran appelle (point 13), sans rien choisir d'office de ce qui est repris ni
 * d'une tirelire (principe 4.4, D24, D88) ; la couverture du point 15. Sur l'exemple et sur un fichier
 * fabriqué de données inventées (D84). Ce que la proposition et la validation garantissent de toute
 * commande qui écrit — rien d'écrit sans validation, rien qui sorte — est au harnais de #526, qui joue
 * chaque commande de la table qui écrit (points 1 à 4 et 13 de #526).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as coeur from '../src/index.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  PROCESS_ALERT_CODES,
  acceptInternalTransfer,
  alive,
  applyBulkAction,
  applyBulkOccurrence,
  applyMatch,
  automationFromSearch,
  bulkOccurrencePlan,
  bulkOfferedFlows,
  bulkPreview,
  countedLines,
  designateTransfer,
  doublesRapprochements,
  linesAsRead,
  liveSubOperations,
  olderTransfersToSameAccount,
  resumptionOf,
  divisionLevel,
  draftAmounts,
  entryCandidates,
  exampleLedger,
  flowForTargets,
  flowFromOperations,
  flowPanelDefaults,
  flowPanelOccurrences,
  inferSelection,
  listedOperations,
  manualEntries,
  offeredFlows,
  operationsToProcess,
  readAlerts,
  readFlowPanel,
  readOrderAllocation,
  recordFlowPanel,
  removeOperations,
  resetOperation,
  resumeEntry,
  resumeOccurrence,
  saveDivision,
  saveEntry,
  readLabelSearch,
  searchSelection,
  suggestPattern,
  trancherDoubleRapprochement,
  undoResumption,
  unlock,
  withIdSource,
  writeEcriture,
  type Ecriture,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';
import { COMMANDES, executer, generateurIds, type Commande } from '../bin/commandes.js';

const SQL = await initSqlJs();
const RACINE = resolve(import.meta.dirname, '../../..');
const DATE = '2026-10-15';

async function jouer(args: string[], cwd: string, commandes?: readonly Commande[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') }, commandes);
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
const enJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** L'exemple, écrit ligne à ligne dans un fichier ; `plus` y ajoute des lignes inventées. */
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

const op = (id: string, accountId: string, date: string, label: string, amount: number, plus: Partial<Operation> = {}): Operation => ({
  id,
  accountId,
  origin: 'imported',
  date,
  label,
  normalizedLabel: label.toUpperCase(),
  amount,
  state: 'untreated',
  ...plus,
});
const LOYER: PlannedFlow = {
  id: 'flux-loyer',
  name: 'Loyer',
  kind: 'fixedCharge',
  amount: -80000,
  accountId: 'acc-principal',
  periodicity: { interval: 1, unit: 'month', anchorDate: '2026-08-05' },
  dateWindowDays: 5,
  labelPattern: 'LOYER',
};

/** Le fichier fabriqué : l'exemple, un flux de loyer, et des opérations importées qui ont de quoi se proposer. */
const FABRIQUE = await fichier((s) => {
  s.upsert('plannedFlows', LOYER);
  for (const o of [
    op('op-loyer-10', 'acc-principal', '2026-10-06', 'PRLV LOYER OCTOBRE', -80000),
    op('op-loyer-09', 'acc-principal', '2026-09-05', 'PRLV LOYER SEPTEMBRE', -80000, { state: 'reconciled', plannedFlowId: 'flux-loyer', plannedDate: '2026-09-05' }),
    op('op-loyer-08a', 'acc-principal', '2026-08-05', 'PRLV LOYER AOUT', -80000, { state: 'reconciled', plannedFlowId: 'flux-loyer', plannedDate: '2026-08-05' }),
    op('op-loyer-08b', 'acc-principal', '2026-08-06', 'PRLV LOYER AOUT BIS', -80000, { state: 'reconciled', plannedFlowId: 'flux-loyer', plannedDate: '2026-08-05' }),
    op('op-boul-1', 'acc-principal', '2026-10-10', 'CARTE BOULANGERIE (2)', -1240),
    op('op-boul-2', 'acc-principal', '2026-10-11', 'CARTE BOULANGERIE DU COIN', -980),
    op('op-vir-1', 'acc-principal', '2026-10-12', 'VIR VERS LIVRET', -15000),
    op('op-vir-2', 'acc-livret', '2026-10-12', 'VIR DEPUIS COMPTE', 15000),
    op('op-marche', 'acc-principal', '2026-10-09', 'CARTE MARCHE', -2500),
    op('saisie-marche', 'acc-principal', '2026-10-09', 'Marché', -2500, { origin: 'manual', state: 'locked' }),
    op('op-gaz', 'acc-principal', '2026-10-13', 'PRLV GAZ', -6000),
  ])
    s.upsert('operations', o);
  s.upsert('subOperations', { id: 'sub-marche', operationId: 'saisie-marche', share: { kind: 'variable' }, categoryId: 'cat-alim', replenishment: 'internal' });
});
const EXEMPLE = await fichier();

async function ledgerDe(octets: Uint8Array): Promise<Ledger> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
  const l = s.load();
  s.close();
  return l;
}
function poser(octets: Uint8Array): { dossier: string; chemin: string } {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-527-'));
  writeFileSync(join(dossier, 'budget.sqlite'), octets);
  return { dossier, chemin: join(dossier, 'budget.sqlite') };
}

/** Joue une lecture sur un fichier posé ; rend son document. */
async function lire(octets: Uint8Array, args: string[]) {
  const { dossier } = poser(octets);
  const r = await jouer([args[0]!, 'budget.sqlite', '--date', DATE, ...args.slice(1)], dossier);
  expect(r.code, r.erreur).toBe(0);
  return r.json();
}

/** Propose une écriture sur un fichier posé ; rend la proposition, et de quoi la valider. */
async function proposer(octets: Uint8Array, args: string[]) {
  const { dossier, chemin } = poser(octets);
  const full = [args[0]!, 'budget.sqlite', ...args.slice(1)];
  const r = await jouer(full, dossier);
  return { ...r, dossier, chemin, valider: () => jouer([...full, '--valider', r.json()['proposal']], dossier) };
}

/** Les lignes d'un fichier : table/id → valeurs. */
async function lignes(octets: Uint8Array): Promise<Map<string, Record<string, unknown>>> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
  const m = new Map(s.rowsNewerThan({}).map((r) => [`${r.t}/${r.id}`, r.v]));
  s.close();
  return m;
}

/**
 * Point 13 : la commande, validée, et la fonction du cœur que l'écran appelle, sur la même base, au même
 * instant et au nom de la même instance, écrivent les mêmes lignes, avec les mêmes valeurs.
 */
async function memesLignes(octets: Uint8Array, args: string[], parLeCoeur: (l: Ledger, s: LedgerStore) => Ecriture | void) {
  const p = await proposer(octets, args);
  expect(p.code, p.erreur).toBe(0);
  const [at, site] = (p.json()['proposal'] as string).split('.');
  const e = await p.valider();
  expect(e.code, e.erreur).toBe(0);
  const parCommande = await lignes(new Uint8Array(readFileSync(p.chemin)));
  const store = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true, instance: { siteId: site! }, now: () => Number(at) });
  withIdSource(generateurIds(Number(at), site!), () => {
    const w = parLeCoeur(store.load(), store);
    if (w) writeEcriture(store, w);
  });
  const parCoeur = await lignes(store.export());
  store.close();
  expect(parCommande.size).toBe(parCoeur.size);
  for (const [k, v] of parCoeur) expect(parCommande.get(k), k).toEqual(v);
  expect(p.json()['changes'].length).toBeGreaterThan(0);
  return p.json();
}

const CAS = [
  { nom: 'l’exemple', octets: EXEMPLE },
  { nom: 'un fichier fabriqué', octets: FABRIQUE },
];

describe('[niveau 1] #527 · 1 à 3. Lire ce que l’écran Opérations montre', () => {
  for (const k of CAS)
    describe(k.nom, () => {
      it('1. la liste, sous chaque filtre, avec ou sans période, sous la recherche, dans son ordre, avec les deux nombres', async () => {
        const l = await ledgerDe(k.octets);
        for (const filter of ['untreated', 'all', 'reconciled', 'locked', 'transfer'] as const)
          for (const periodOnly of [false, true]) {
            const doc = await lire(k.octets, ['operations', '--filtre', filter, ...(periodOnly ? ['--periode-courante'] : [])]);
            const attendu = listedOperations(l, { filter, periodOnly, today: DATE });
            expect(doc['operations'].map((o: { operationId: string }) => o.operationId), `${filter} ${periodOnly}`).toEqual(attendu.map((o) => o.id));
            expect(doc['count']).toBe(attendu.length);
            expect(doc['total']).toBe(alive(l.operations).length);
          }
        const recherches: Array<[string[], Parameters<typeof searchSelection>[0]]> = [
          [['--libelle', 'BOULANGERIE (2)'], { labelPattern: 'BOULANGERIE (2)' }],
          [['--libelle', 'BOULANGERIE (2)', '--regex'], { labelPattern: 'BOULANGERIE (2)', regex: true }],
          [['--libelle', 'LOYER|GAZ', '--regex', '--compte', 'acc-principal', '--montant-min', '-80000', '--montant-max', '-1000', '--du', '2026-09-01', '--au', '2026-10-31'], { labelPattern: 'LOYER|GAZ', regex: true, accountId: 'acc-principal', amountMin: -80000, amountMax: -1000, dateFrom: '2026-09-01', dateTo: '2026-10-31' }],
        ];
        for (const [args, champs] of recherches) {
          const doc = await lire(k.octets, ['operations', '--filtre', 'all', ...args]);
          const selection = searchSelection(champs);
          expect(doc['selection']).toMatchObject(selection);
          expect(doc['operations'].map((o: { operationId: string }) => o.operationId)).toEqual(listedOperations(l, { filter: 'all', selection, today: DATE }).map((o) => o.id));
        }
        // Un motif invalide ne retient rien, comme à l'écran.
        expect((await lire(k.octets, ['operations', '--filtre', 'all', '--libelle', '(', '--regex']))['count']).toBe(0);
        // « (2) » ne se lit pas comme un motif : la recherche floue n'en garde que le mot (#1075).
        expect(readLabelSearch(searchSelection({ labelPattern: ' BOULANGERIE (2) ' }).labelPattern)).toEqual({ texts: ['BOULANGERIE 2'], exact: false });
        // Sans recherche, sous « Non traitées », sans période : ce que rend la lecture de #464.
        const defaut = await lire(k.octets, ['operations']);
        expect(defaut['operations']).toMatchObject(
          enJson(operationsToProcess(l, readAlerts(l, { today: DATE }, PROCESS_ALERT_CODES)).map(({ operation: o, ...p }) => ({ operationId: o.id, date: o.date, label: o.label, accountId: o.accountId, amount: o.amount, state: o.state, ...p }))),
        );
      });

      it('2. l’opération ouverte : ce que le cœur rend pour elle ; une opération inconnue, code 1', async () => {
        const l = await ledgerDe(k.octets);
        for (const o of alive(l.operations)) {
          const doc = await lire(k.octets, ['operation', '--operation', o.id]);
          expect(doc['levels'][0]).toMatchObject(enJson({ levelId: null, amount: divisionLevel(l, o.id)!.amount, inherited: {} }));
          // La ligne d'un virement dont l'autre porte la répartition montre les parts de l'autre, sans identifiant à elle (#857).
          expect(doc['levels'][0].parts.map((p: { subOperationId: string }) => p.subOperationId)).toEqual(divisionLevel(l, o.id)!.parts.map((s) => s.id ?? null));
          expect(doc['suggestedPattern']).toBe(suggestPattern(o));
          expect(doc['offeredFlows'].map((f: { flowId: string }) => f.flowId)).toEqual(offeredFlows(l, o.id).map((f) => f.flow.id));
          expect(doc['entryCandidates'].map((e: { operationId: string }) => e.operationId)).toEqual(entryCandidates(l, o.id).map((e) => e.id));
          const f = flowFromOperations(l, [o.id], DATE, 'apercu-flux');
          if (f) expect(doc['flowProposal'].flow).toMatchObject(enJson(f.flow));
          else expect(doc['flowProposal']).toBeNull();
          expect(doc['matchProposals']).toEqual(enJson(readAlerts(l, { today: DATE }, PROCESS_ALERT_CODES).filter((a) => a.code === 'matchProposal' && a.operationId === o.id)).map((a) => expect.objectContaining(a)));
          // Ajouté par l'auditeur : le reste de ce que l'écran montre de l'opération, de la fonction du cœur.
          const alertes = readAlerts(l, { today: DATE }, PROCESS_ALERT_CODES);
          expect(doc['countedLines']).toMatchObject(enJson(linesAsRead(l).get(o.id) ?? countedLines(o, liveSubOperations(l.subOperations).filter((s) => s.operationId === o.id))));
          const reprise = resumptionOf(l, o);
          expect(doc['resumption']?.gap ?? null).toBe(reprise ? reprise.gap : null);
          expect(doc['resumedBy'].map((x: { operationId: string }) => x.operationId)).toEqual(alive(l.operations).filter((x) => x.resumedOperationId === o.id).map((x) => x.id));
          expect(doc['transferPairs']).toMatchObject(enJson(alertes.filter((a) => a.code === 'transferPairProposal' && (a.debitId === o.id || a.creditId === o.id))));
          const ordre = alertes.find((a) => a.code === 'transferToOrder' && a.operationId === o.id);
          if (ordre) expect(doc['transferToOrder']).toMatchObject(enJson(ordre));
          else expect(doc['transferToOrder']).toBeNull();
          expect(doc['olderTransfers'].map((x: { operationId: string }) => x.operationId)).toEqual(ordre ? olderTransfersToSameAccount(l, o.id, alertes).map((x) => x.id) : []);
          expect(doc['doubles'].length).toBe(doublesRapprochements(l).filter((d) => d.operations.some((x) => x.id === o.id)).length);
        }
        const { dossier } = poser(k.octets);
        const r = await jouer(['operation', 'budget.sqlite', '--operation', 'inconnue'], dossier);
        expect(r.code).toBe(1);
        expect(r.erreur).toContain('inconnue');
      }, 60_000);

      it('3. ce qui se propose pour plusieurs opérations : flux, reprises, flux prévu, recherche devinée', async () => {
        const l = await ledgerDe(k.octets);
        const ids = k.octets === FABRIQUE ? ['op-boul-1', 'op-boul-2'] : ['op-enfants-1', 'op-enfants-2'];
        const doc = await lire(k.octets, ['propositions-groupe', '--operations', ids.join(',')]);
        const offerts = bulkOfferedFlows(l, ids);
        expect(doc['occurrenceFlows']['flowIds']).toEqual(offerts.flows.map((f) => f.id));
        expect(doc['occurrenceFlows']['refusal']).toBe(offerts.refusal);
        const fpt = flowForTargets(l, ids, DATE, 'apercu-flux');
        expect(doc['flowForTargets']['concernedIds']).toEqual(fpt.concerned);
        if (fpt.proposal) expect(doc['flowForTargets']['flow']).toMatchObject(enJson(fpt.proposal.flow));
        else expect(doc['flowForTargets']['flow']).toBeUndefined();
        expect(doc['inferredSearch']).toMatchObject(enJson(inferSelection(l.operations.filter((o) => ids.includes(o.id)))));
        // Par une recherche : ce qu'elle retient.
        const parRecherche = await lire(k.octets, ['propositions-groupe', '--filtre', 'all', '--libelle', 'O']);
        expect(parRecherche['targets']).toEqual(listedOperations(l, { filter: 'all', selection: searchSelection({ labelPattern: 'O' }), today: DATE }).map((o) => o.id));
        // Sans désignation ni recherche : rien ne se choisit d'office.
        const { dossier } = poser(k.octets);
        expect((await jouer(['propositions-groupe', 'budget.sqlite'], dossier)).code).toBe(2);
      });
    });

  it('3. les reprises d’une reprise groupée, sur le fichier fabriqué', async () => {
    const l = await ledgerDe(FABRIQUE);
    const doc = await lire(FABRIQUE, ['propositions-groupe', '--operations', 'op-loyer-10']);
    expect(doc['occurrenceFlows']['flowIds']).toContain('flux-loyer');
    expect(doc['occurrencePlans'][0]).toMatchObject({ flowId: 'flux-loyer', outcomes: enJson(bulkOccurrencePlan(l, ['op-loyer-10'], 'flux-loyer')).map(({ occurrence, ...o }) => ({ ...o, ...(occurrence ? { occurrence: expect.objectContaining({ date: occurrence.date }) } : {}) })) });
  });
});

describe('[niveau 1] #527 · 4 à 12 et 13. Chaque geste, par la commande et par le cœur : les mêmes lignes', () => {
  it('4. ventiler : parts, catégorie nouvelle, automatisme ; la proposition rend le niveau, la part variable, le non affecté, la tirelire proposée', async () => {
    const parts = [
      { kind: 'fixed', amount: -500, categoryId: 'cat-alim' },
      { kind: 'percent', pct: 10, tirelireId: 'env-divers', replenishment: 'external' },
      { kind: 'variable' },
    ];
    const l = await ledgerDe(FABRIQUE);
    const drafts = [
      { categoryId: 'cat-alim', share: { kind: 'fixed' as const, amount: -500 } },
      { tirelireId: 'env-divers', replenishment: 'external' as const, share: { kind: 'percent' as const, pct: 10 } },
      { share: { kind: 'variable' as const } },
    ];
    const doc = await memesLignes(FABRIQUE, ['ventiler', '--operation', 'op-boul-1', '--parts', JSON.stringify(parts), '--nouvelle-categorie', 'Boulangerie', '--automatisme', 'BOULANGERIE', '--ponctuelle', 'oui'], (ledger) => {
      const r = saveDivision(ledger, 'op-boul-1', drafts, { oneOff: true, newCategory: 'Boulangerie', automationPattern: 'BOULANGERIE' });
      if (!r.ok) throw new Error(r.message);
      return r.ecriture;
    });
    const m = draftAmounts(-1240, drafts);
    expect(doc).toMatchObject({ levelAmount: -1240, amounts: m.amounts, variableRest: m.variableRest, unallocated: m.unallocated });
    expect(m).toEqual({ amounts: [-500, -124, -616], variableRest: -616, unallocated: 0 });
    // La tirelire que la catégorie propose ne s'écrit pas d'office.
    expect(doc['proposedTirelires']).toEqual([{ part: 1, categoryId: 'cat-alim', categoryName: 'Alimentation', tirelireId: 'env-alim', tirelireName: 'Alimentation' }]);
    const sub = doc['changes'].find((c: { table: string; columns: Array<{ column: string; after: unknown }> }) => c.table === 'sub_operations' && c.columns.some((x) => x.column === 'category_id' && x.after === 'cat-alim'));
    expect(sub.columns.some((x: { column: string; after: unknown }) => x.column === 'tirelire_id' && x.after)).toBe(false);
    // La catégorie créée, l'automatisme au premier rang, l'opération verrouillée.
    expect(doc['changes'].filter((c: { table: string }) => c.table === 'categories').length).toBe(1);
    expect(doc['changes'].filter((c: { table: string }) => c.table === 'automations').length).toBe(1);
    expect(doc['changes'].find((c: { table: string; id: string }) => c.table === 'operations' && c.id === 'op-boul-1').columns).toContainEqual({ column: 'state', before: 'untreated', after: 'locked' });
    // Une catégorie qui existe se retrouve par son nom.
    const retrouvee = await proposer(FABRIQUE, ['ventiler', '--operation', 'op-boul-1', '--parts', '[{"kind":"variable"}]', '--nouvelle-categorie', 'alimentation']);
    expect(retrouvee.json()['changes'].filter((c: { table: string }) => c.table === 'categories')).toEqual([]);
    // Des parts que le cœur refuse : son message, code 1, rien d'écrit.
    const refus = await proposer(FABRIQUE, ['ventiler', '--operation', 'op-boul-1', '--parts', '[{"kind":"variable"},{"kind":"variable"}]']);
    expect(refus.code).toBe(1);
    const r = saveDivision(l, 'op-boul-1', [{ share: { kind: 'variable' } }, { share: { kind: 'variable' } }], { oneOff: false });
    expect(r.ok).toBe(false);
    expect(refus.erreur).toContain((r as { message: string }).message);
  });

  it('4. ventiler un niveau : le montant de la part divisée, et ce qui vaut pour elle', async () => {
    const l = await ledgerDe(FABRIQUE);
    const sub = divisionLevel(l, 'op-salaire-08')!.division[0]!;
    const parts = [{ kind: 'fixed', amount: 1000 }, { kind: 'variable' }];
    const doc = await memesLignes(FABRIQUE, ['ventiler', '--operation', 'op-salaire-08', '--niveau', sub.id, '--parts', JSON.stringify(parts)], (ledger) => {
      const r = saveDivision(ledger, 'op-salaire-08', [{ share: { kind: 'fixed', amount: 1000 } }, { share: { kind: 'variable' } }], { oneOff: !!ledger.operations.find((o) => o.id === 'op-salaire-08')!.oneOff, level: sub.id });
      if (!r.ok) throw new Error(r.message);
      return r.ecriture;
    });
    expect(doc['levelAmount']).toBe(divisionLevel(l, 'op-salaire-08', sub.id)!.amount);
    expect(doc['inherited']).toMatchObject(enJson(divisionLevel(l, 'op-salaire-08', sub.id)!.inherited));
  });

  it('5. déverrouiller, tout remettre à zéro (l’autre côté d’une paire libéré), supprimer', async () => {
    await memesLignes(FABRIQUE, ['deverrouiller', '--operation', 'op-dentiste'], (l, s) => void s.upsert('operations', unlock(l.operations.find((o) => o.id === 'op-dentiste')!)));
    const apparie = await fichier((s) => {
      s.upsert('operations', op('p-1', 'acc-principal', '2026-10-12', 'VIR VERS LIVRET', -15000, { state: 'locked', transferAccountId: 'acc-livret', transferOperationId: 'p-2' }));
      s.upsert('operations', op('p-2', 'acc-livret', '2026-10-12', 'VIR DEPUIS COMPTE', 15000, { state: 'locked', transferAccountId: 'acc-principal', transferOperationId: 'p-1' }));
    });
    const doc = await memesLignes(apparie, ['remettre-a-zero', '--operation', 'p-1'], (l) => resetOperation(l, 'p-1'));
    expect(doc['changes'].find((c: { id: string }) => c.id === 'p-2').columns).toContainEqual({ column: 'transfer_operation_id', before: 'p-1', after: null });
    await memesLignes(apparie, ['supprimer', '--operations', 'p-1,op-dentiste'], (l) => removeOperations(l, ['p-1', 'op-dentiste'], false).ecriture);
  });

  it('5. une saisie reprise ne se supprime pas tant que la reprise tient : refus nommant l’opération, code 1 ; avec --defaire-reprise, elle se supprime', async () => {
    const repris = await fichier((s) => {
      s.upsert('operations', op('saisie', 'acc-principal', '2026-10-09', 'Marché', -2500, { origin: 'manual', state: 'locked' }));
      s.upsert('operations', op('banque', 'acc-principal', '2026-10-10', 'CARTE MARCHE', -2500, { state: 'locked', resumedOperationId: 'saisie' }));
    });
    const refus = await proposer(repris, ['supprimer', '--operations', 'saisie']);
    expect(refus.code).toBe(1);
    expect(refus.erreur).toContain('« CARTE MARCHE »');
    expect(refus.erreur).toContain('--defaire-reprise');
    const doc = await memesLignes(repris, ['supprimer', '--operations', 'saisie', '--defaire-reprise'], (l) => removeOperations(l, ['saisie'], true).ecriture);
    expect(doc['undone'].map((o: { operationId: string }) => o.operationId)).toEqual(['banque']);
  });

  it('6. reprendre : accepter une reprise proposée, une occurrence nommée, une saisie nommée, défaire, trancher un double, une reprise groupée', async () => {
    const l = await ledgerDe(FABRIQUE);
    const proposee = readAlerts(l, { today: DATE }, PROCESS_ALERT_CODES).find((a) => a.code === 'matchProposal' && a.operationId === 'op-loyer-10');
    expect(proposee).toBeDefined();
    await memesLignes(FABRIQUE, ['accepter-reprise', '--date', DATE, '--operation', 'op-loyer-10', '--flux', 'flux-loyer'], (ledger) => applyMatch(ledger, proposee as never));
    await memesLignes(FABRIQUE, ['reprendre-occurrence', '--operation', 'op-loyer-10', '--flux', 'flux-loyer', '--occurrence', '2026-10-05'], (ledger) => resumeOccurrence(ledger, 'op-loyer-10', 'flux-loyer', '2026-10-05'));
    expect(entryCandidates(l, 'op-marche').map((o) => o.id)).toContain('saisie-marche');
    await memesLignes(FABRIQUE, ['reprendre-saisie', '--operation', 'op-marche', '--saisie', 'saisie-marche'], (ledger) => resumeEntry(ledger, 'op-marche', 'saisie-marche'));
    await memesLignes(FABRIQUE, ['defaire-reprise', '--operation', 'op-loyer-09'], (ledger) => undoResumption(ledger, 'op-loyer-09'));
    await memesLignes(FABRIQUE, ['trancher-double', '--garder', 'op-loyer-08b'], (ledger) => trancherDoubleRapprochement(ledger, 'op-loyer-08b'));
    await memesLignes(FABRIQUE, ['reprendre-groupe', '--date', DATE, '--operations', 'op-loyer-10', '--flux', 'flux-loyer'], (ledger) => applyBulkOccurrence(ledger, ['op-loyer-10'], 'flux-loyer', bulkOccurrencePlan(ledger, ['op-loyer-10'], 'flux-loyer')));
    // Une demande qui ne nomme pas ce qui est repris : code 2, rien ne se choisit d'office.
    for (const args of [['reprendre-occurrence', '--operation', 'op-loyer-10'], ['reprendre-occurrence', '--operation', 'op-loyer-10', '--flux', 'flux-loyer'], ['reprendre-saisie', '--operation', 'op-marche'], ['accepter-reprise', '--operation', 'op-loyer-10'], ['reprendre-groupe', '--operations', 'op-loyer-10']])
      expect((await proposer(FABRIQUE, args)).code, args.join(' ')).toBe(2);
    // Un geste que le cœur refuse en entier : son message, code 1. L'occurrence d'août est déjà rapprochée.
    const refus = await proposer(FABRIQUE, ['reprendre-occurrence', '--operation', 'op-loyer-10', '--flux', 'flux-loyer', '--occurrence', '2026-09-05']);
    expect(refus.code).toBe(1);
    const patch = resumeOccurrence(l, 'op-loyer-10', 'flux-loyer', '2026-09-05');
    for (const r of patch.refus ?? []) expect(refus.erreur).toContain(r.message);
  }, 30_000);

  // L'auditeur : le refus partiel d'une reprise groupée naît, à l'écran, d'une occurrence rapprochée entre l'aperçu et
  // « Appliquer ». La commande refait l'aperçu et l'écriture sur le même fichier, à la proposition comme à sa
  // validation, et un fichier changé entre les deux refuse le tout (#526, point 3) : il ne peut pas naître. Ce test
  // tranche ce qui reste observable : deux reprises, aucun refus, les deux écrites, comme par le cœur.
  it('6. une reprise groupée : les refus que rend le cœur, ici aucun, et toutes ses reprises écrites', async () => {
    const deux = await fichier((s) => {
      s.upsert('plannedFlows', LOYER);
      s.upsert('operations', op('a', 'acc-principal', '2026-09-06', 'PRLV LOYER', -80000));
      s.upsert('operations', op('b', 'acc-principal', '2026-10-06', 'PRLV LOYER', -80000));
    });
    const l = await ledgerDe(deux);
    const plan = bulkOccurrencePlan(l, ['a', 'b'], 'flux-loyer');
    const p = applyBulkOccurrence(l, ['a', 'b'], 'flux-loyer', plan);
    const doc = await memesLignes(deux, ['reprendre-groupe', '--operations', 'a,b', '--flux', 'flux-loyer'], (ledger) => applyBulkOccurrence(ledger, ['a', 'b'], 'flux-loyer', bulkOccurrencePlan(ledger, ['a', 'b'], 'flux-loyer')));
    expect(doc['refusals'].map((r: { message: string }) => r.message)).toEqual((p.refus ?? []).map((r) => r.message));
    expect(doc['refusals']).toEqual([]);
    expect(doc['outcomes'].filter((o: { occurrence?: unknown }) => o.occurrence).map((o: { operationId: string }) => o.operationId)).toEqual(['a', 'b']);
    expect(doc['changes'].filter((c: { table: string }) => c.table === 'operations').map((c: { id: string }) => c.id).sort()).toEqual(['a', 'b']);
  });

  it('7. apparier une paire proposée ; désigner un virement vers un compte : verrouillée, appariée au seul candidat', async () => {
    await memesLignes(FABRIQUE, ['apparier', '--debit', 'op-vir-1', '--credit', 'op-vir-2', '--laisser-non-affecte'], (l) => acceptInternalTransfer(l, { debitId: 'op-vir-1', creditId: 'op-vir-2' }));
    const doc = await memesLignes(FABRIQUE, ['designer-virement', '--operation', 'op-vir-1', '--compte', 'acc-livret', '--laisser-non-affecte'], (l) => designateTransfer(l, 'op-vir-1', 'acc-livret'));
    expect(doc['paired']).toBe('op-vir-2');
    expect((await proposer(FABRIQUE, ['apparier', '--debit', 'op-gaz', '--credit', 'op-vir-2'])).code).toBe(1);
  });

  it('8. l’action groupée, aux désignées ou à la recherche : la proposition rend l’aperçu de l’écran', async () => {
    const l = await ledgerDe(FABRIQUE);
    const action = { categoryId: 'cat-alim', tirelireId: 'env-alim', oneOff: false, state: 'reconcile' as const };
    const doc = await memesLignes(FABRIQUE, ['action-groupee', '--operations', 'op-boul-1,op-boul-2', '--categorie', 'cat-alim', '--tirelire', 'env-alim', '--ponctuelle', 'non', '--etat', 'reconcile'], (ledger) => applyBulkAction(ledger, ['op-boul-1', 'op-boul-2'], action));
    expect(doc['preview']).toEqual(bulkPreview(l, ['op-boul-1', 'op-boul-2'], action).map((p) => ({ ...p, operationLabel: p.label })));
    const cibles = listedOperations(l, { filter: 'all', selection: searchSelection({ labelPattern: 'BOULANGERIE' }), today: DATE }).map((o) => o.id);
    const parRecherche = await memesLignes(FABRIQUE, ['action-groupee', '--date', DATE, '--filtre', 'all', '--libelle', 'BOULANGERIE'], (ledger) => applyBulkAction(ledger, cibles, { state: 'lock' }));
    expect(parRecherche['targets']).toEqual(cibles);
  });

  it('9. l’automatisme : au premier rang, appliqué aussitôt ; le nombre d’opérations reprises ; sans critère, le message de l’écran', async () => {
    const l = await ledgerDe(FABRIQUE);
    const doc = await memesLignes(FABRIQUE, ['automatisme', '--libelle', 'BOULANGERIE', '--categorie', 'cat-alim', '--etat', 'reconcile', '--nom', 'Pain'], (ledger) => {
      const r = automationFromSearch(ledger, searchSelection({ labelPattern: 'BOULANGERIE' }), { categoryId: 'cat-alim', state: 'reconcile' }, 'Pain');
      if (!r.ok) throw new Error(r.message);
      return r.ecriture;
    });
    const r = automationFromSearch(l, searchSelection({ labelPattern: 'BOULANGERIE' }), { categoryId: 'cat-alim', state: 'reconcile' }, 'Pain');
    expect(r.ok && doc['touched']).toBe(r.ok && r.touched);
    expect(doc['touched']).toBe(2);
    expect(doc['automation']).toMatchObject({ name: 'Pain', selection: searchSelection({ labelPattern: 'BOULANGERIE' }) });
    expect(doc['automation'].action.plannedFlowId).toBeUndefined();
    const sans = await proposer(FABRIQUE, ['automatisme', '--categorie', 'cat-alim']);
    expect(sans.code).toBe(1);
    expect(sans.erreur).toContain('Renseignez au moins un critère de recherche avant d’enregistrer.');
  });

  it('10. le flux prévu : corrections, reprises par défaut les désignées ; la proposition rend le flux, ses occurrences, son début ; les refus de l’écran', async () => {
    const l = await ledgerDe(FABRIQUE);
    const ids = ['op-boul-1', 'op-boul-2'];
    const base = flowFromOperations(l, ids, DATE, 'apercu-flux')!;
    expect(base).toBeDefined();
    const fields = { ...flowPanelDefaults(base.flow), name: 'Pain', rhythm: { interval: 1, unit: 'week' as const } };
    const doc = await memesLignes(FABRIQUE, ['faire-flux', '--date', DATE, '--operations', ids.join(','), '--nom', 'Pain', '--rythme', '1:week'], (ledger) => {
      const lu = readFlowPanel(ledger, ids, DATE, { tirelires: alive(ledger.tirelires), categories: alive(ledger.categories), retirees: [] }, { fields });
      if (!lu.ok) throw new Error(lu.message);
      const occ = flowPanelOccurrences(ledger, lu.flow, ids);
      const r = recordFlowPanel(ledger, lu.flow, occ.checked.map((o) => o.operation.id));
      if (!r.ok) throw new Error(r.message);
      return r.ecriture;
    });
    expect(doc['flow']).toMatchObject({ name: 'Pain', periodicity: { interval: 1, unit: 'week' } });
    const lu = readFlowPanel(l, ids, DATE, { tirelires: [], categories: [] }, { fields });
    const occ = flowPanelOccurrences(l, (lu as { flow: PlannedFlow }).flow, ids);
    expect(doc['checkedIds']).toEqual(occ.checked.map((o) => o.operation.id));
    expect(doc['uncheckedBefore']).toBe(occ.uncheckedBefore);
    expect(doc['keepOwnAllocation']).toBe(occ.keepOwnAllocation);
    expect(doc['start']).toBe(occ.start);
    // Les refus : une tolérance qui ne se lit pas, un rythme inconnu, des opérations qui ne donnent aucun flux.
    for (const [args, message] of [
      [['--tolerance', 'beaucoup'], 'Indiquez la tolérance du montant en pourcentage, plus grande que zéro.'],
      [['--rythme', 'aucun'], 'Choisissez le rythme du flux avant de l’enregistrer.'],
      [['--motif', '('], 'Motif de libellé invalide (expression régulière).'],
      [['--montant', '0'], 'Indiquez le montant du flux, en euros, plus grand que zéro.'],
    ] as const) {
      const r = await proposer(FABRIQUE, ['faire-flux', '--date', DATE, '--operations', ids.join(','), ...(args[0] === '--rythme' ? [] : ['--rythme', '1:week']), ...args]);
      expect(r.code, args.join(' ')).toBe(1);
      expect(r.erreur).toContain(message);
    }
    // Ajouté par l'auditeur : par défaut, seules les désignées sont reprises, pas les autres occurrences passées (#457, point 8).
    const gaz = await fichier((s) => {
      for (const m of ['07', '08', '09', '10']) s.upsert('operations', op(`gaz-${m}`, 'acc-principal', `2026-${m}-13`, 'PRLV GAZ', -6000));
    });
    const gl = await ledgerDe(gaz);
    const designees = ['gaz-08', 'gaz-09', 'gaz-10'];
    const parDefaut = await memesLignes(gaz, ['faire-flux', '--date', DATE, '--operations', designees.join(',')], (ledger) => {
      const f = flowFromOperations(ledger, designees, DATE, 'apercu-flux')!;
      const lu = readFlowPanel(ledger, designees, DATE, { tirelires: alive(ledger.tirelires), categories: alive(ledger.categories), retirees: [] }, { fields: flowPanelDefaults(f.flow) });
      if (!lu.ok) throw new Error(lu.message);
      const r = recordFlowPanel(ledger, lu.flow, flowPanelOccurrences(ledger, lu.flow, designees).checked.map((o) => o.operation.id));
      if (!r.ok) throw new Error(r.message);
      return r.ecriture;
    });
    expect(flowFromOperations(gl, designees, DATE, 'apercu-flux')).toBeDefined();
    expect(parDefaut['occurrences'].map((o: { operationId: string }) => o.operationId)).toContain('gaz-07');
    expect([...parDefaut['checkedIds']].sort()).toEqual(designees);
    const aucun = await proposer(FABRIQUE, ['faire-flux', '--date', DATE, '--operations', 'op-boul-1,op-vir-2']);
    expect(aucun.code).toBe(1);
    expect(aucun.erreur).toContain('aucun flux prévu');
  });

  it('11. l’ordre d’un virement : sa ventilation, chaque part en positif et le non affecté, du cœur ; sa correction refusée par le cœur', async () => {
    // L'ordre vers le livret retiré : le budget en demande un, et le virement importé le propose.
    const vir = await fichier((s) => {
      s.remove('plannedFlows', 'flow-vir-livret');
      s.upsert('operations', op('op-vir-livret', 'acc-principal', '2026-10-03', 'VIR PERMANENT LIVRET', -40000, { state: 'locked', transferAccountId: 'acc-livret' }));
    });
    const l = await ledgerDe(vir);
    expect(readAlerts(l, { today: DATE }, PROCESS_ALERT_CODES).some((a) => a.code === 'transferToOrder' && a.operationId === 'op-vir-livret')).toBe(true);
    const p = await proposer(vir, ['faire-flux', '--date', DATE, '--operations', 'op-vir-livret']);
    expect(p.code, p.erreur).toBe(0);
    const doc = p.json();
    expect(doc['order']).toBe(true);
    const lue = readOrderAllocation(doc['flow'].amount, doc['flow'].action?.allocation, { tirelires: alive(l.tirelires), categories: alive(l.categories) });
    expect(doc['allocation']).toMatchObject(enJson({ lines: lue.lines, unallocated: lue.unallocated }));
    expect(lue.lines.length).toBeGreaterThan(0);
    expect(lue.lines.every((x) => x.amount >= 0)).toBe(true);
    // Corrigé : le montant et les parts donnés, que le cœur vérifie.
    const corrige = await proposer(vir, ['faire-flux', '--date', DATE, '--operations', 'op-vir-livret', '--montant', '30000', '--parts', '[{"kind":"fixed","amount":10000,"tirelireId":"env-vac"},{"kind":"variable","tirelireId":"env-tf"}]']);
    expect(corrige.code, corrige.erreur).toBe(0);
    expect(corrige.json()['allocation']).toMatchObject({ lines: [{ amount: 10000, tirelireId: 'env-vac' }, { amount: 20000, tirelireId: 'env-tf' }], unallocated: 0 });
    const refus = await proposer(vir, ['faire-flux', '--date', DATE, '--operations', 'op-vir-livret', '--parts', '[{"kind":"variable","tirelireId":"env-vac"},{"kind":"variable","tirelireId":"env-tf"}]']);
    expect(refus.code).toBe(1);
    expect(refus.erreur).toContain('Une seule part peut prendre le reste');
  });

  it('12. saisir : neuve, verrouillée, signée, une part variable ; modifiée, la part garde son identifiant ; les refus de l’écran ; un compte clos refusé', async () => {
    const l = await ledgerDe(FABRIQUE);
    const champs = { accountId: 'acc-marie', date: '2026-10-14', label: 'Pharmacie', nature: 'expense' as const, amount: 1250, categoryId: 'cat-sante', tirelireId: '' };
    const doc = await memesLignes(FABRIQUE, ['saisir', '--compte', 'acc-marie', '--le', '2026-10-14', '--libelle', 'Pharmacie', '--montant', '1250', '--categorie', 'cat-sante'], (ledger) => {
      const r = saveEntry(ledger, champs);
      if (!r.ok) throw new Error(r.message);
      return r.ecriture;
    });
    expect(doc['operation']).toMatchObject({ amount: -1250, state: 'locked', origin: 'manual' });
    expect(doc['proposedTirelire']).toMatchObject({ tirelireId: 'env-sante' });
    // Modifiée : la seule part garde son identifiant et ce qu'elle porte.
    const mod = await memesLignes(FABRIQUE, ['saisir', '--saisie', 'saisie-marche', '--montant', '3000', '--nature', 'income'], (ledger) => {
      const r = saveEntry(ledger, { accountId: 'acc-principal', date: '2026-10-09', label: 'Marché', nature: 'income', amount: 3000, categoryId: 'cat-alim', tirelireId: '' }, 'saisie-marche');
      if (!r.ok) throw new Error(r.message);
      return r.ecriture;
    });
    const part = mod['changes'].find((c: { table: string }) => c.table === 'sub_operations');
    expect(part?.id ?? 'sub-marche').toBe('sub-marche');
    // Ajouté par l'auditeur : écrite, la saisie modifiée n'a toujours qu'une part, la même, avec ce qu'elle porte.
    const modifiee = await proposer(FABRIQUE, ['saisir', '--saisie', 'saisie-marche', '--montant', '3000', '--nature', 'income']);
    expect((await modifiee.valider()).code).toBe(0);
    const apres = await ledgerDe(new Uint8Array(readFileSync(modifiee.chemin)));
    expect(apres.operations.find((o) => o.id === 'saisie-marche')).toMatchObject({ amount: 3000, state: 'locked' });
    expect(liveSubOperations(apres.subOperations).filter((x) => x.operationId === 'saisie-marche')).toEqual([expect.objectContaining({ id: 'sub-marche', categoryId: 'cat-alim', replenishment: 'internal', share: { kind: 'variable' } })]);
    // Une saisie divisée garde ses parts.
    const divisee = await fichier((s) => {
      s.upsert('operations', op('div', 'acc-marie', '2026-10-01', 'Courses', -5000, { origin: 'manual', state: 'locked' }));
      s.upsert('subOperations', { id: 'd1', operationId: 'div', share: { kind: 'fixed', amount: -2000 }, categoryId: 'cat-alim' });
      s.upsert('subOperations', { id: 'd2', operationId: 'div', share: { kind: 'variable' }, categoryId: 'cat-sante' });
    });
    const d = await proposer(divisee, ['saisir', '--saisie', 'div', '--libelle', 'Courses du mois']);
    expect(d.json()['changes'].map((c: { table: string }) => c.table)).toEqual(['operations']);
    // Les refus de l'écran, code 1, rien d'écrit.
    for (const [args, message] of [
      [['--libelle', 'X', '--montant', '100'], 'Choisissez le compte.'],
      [['--compte', 'acc-marie', '--montant', '100'], 'Le libellé est obligatoire.'],
      [['--compte', 'acc-marie', '--libelle', 'X'], 'Montant invalide (en positif).'],
      [['--compte', 'acc-marie', '--libelle', 'X', '--montant', '0'], 'Montant invalide (en positif).'],
      [['--compte', 'acc-marie', '--libelle', 'X', '--montant', '100', '--nature', 'transfer'], 'Choisissez le compte de contrepartie.'],
      [['--compte', 'acc-livret-jeune', '--libelle', 'X', '--montant', '100'], 'est clos'],
    ] as const) {
      const r = await proposer(FABRIQUE, ['saisir', ...args]);
      expect(r.code, args.join(' ')).toBe(1);
      expect(r.erreur).toContain(message);
    }
    expect(saveEntry(l, { ...champs, accountId: 'acc-livret-jeune' }).ok).toBe(true); // l'écran, lui, ne le refuse pas : il ne l'offre pas
    // La liste de la Saisie, la plus récente d'abord.
    const liste = await lire(FABRIQUE, ['saisies']);
    expect(liste['entries'].map((e: { operationId: string }) => e.operationId)).toEqual(manualEntries(l).map((o) => o.id));
  });
});

describe('[niveau 1] #527 · 15. Chaque fonction que ces écrans appellent est faite par une commande', () => {
  const FICHIERS = [
    'apps/web/src/views/Operations.svelte',
    'apps/web/src/views/Entries.svelte',
    'apps/web/src/lib/PanneauFlux.svelte',
    'apps/web/src/lib/RepriseOccurrence.svelte',
    'apps/web/src/lib/VentilationOrdre.svelte',
    'apps/web/src/lib/PanneauVentilation.svelte',
    'apps/web/src/lib/ventilationOrdre.ts',
    'apps/web/src/lib/suppression.ts',
  ];
  /** Les fonctions du cœur qu'un fichier importe de `@tirelire/core`. */
  const appelees = (f: string): string[] =>
    [...readFileSync(join(RACINE, f), 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'@tirelire\/core'/g)]
      .flatMap((m) => m[1]!.split(','))
      .map((n) => n.trim())
      .filter((n) => n && !n.startsWith('type '))
      .map((n) => n.split(/\s+as\s+/)[0]!.trim())
      .filter((n) => typeof (coeur as Record<string, unknown>)[n] === 'function');
  const manques = (table: readonly Commande[]) => {
    const faites = new Set<unknown>(table.flatMap((c) => c.fait));
    return FICHIERS.flatMap((f) => appelees(f).filter((n) => !faites.has((coeur as Record<string, unknown>)[n])).map((n) => `${f} : ${n}`));
  };
  it('aucune fonction appelée sans commande ; témoin : une table sans « ventiler » rougit', () => {
    expect(FICHIERS.flatMap(appelees).length).toBeGreaterThan(30);
    expect(manques(COMMANDES)).toEqual([]);
    expect(manques(COMMANDES.filter((c) => c.nom !== 'ventiler'))).toContain('apps/web/src/views/Operations.svelte : saveDivision');
  });
});
