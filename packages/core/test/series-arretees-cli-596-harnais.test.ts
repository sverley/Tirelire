/**
 * Harnais d'audit de #596 : les séries arrêtées se lisent et se gardent par la ligne de commande, comme au Bilan.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés ; données inventées (D84). Niveau 1 :
 * la lecture, le geste et les lignes écrites (points 1, 2, 3 et 6 ; I12, principe 13). Niveau 2 : la
 * règle avec les corrections et hors d'une série arrêtée (points 4 et 5). Le point 7 se relit.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  alive,
  emptyLedger,
  euros,
  flowFromOperations,
  flowPanelDefaults,
  flowPanelOccurrences,
  normalizeLabel,
  readDetectedSeries,
  readFlowPanel,
  recordFlowPanel,
  withIdSource,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';
import { executer, generateurIds } from '../bin/commandes.js';

const SQL = await initSqlJs();
const DATE = '2026-12-20';
const CC = 'acc-principal';

const op = (id: string, date: string, label: string, amount: number): Operation => ({ id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' });

/** Une mensuelle de `n` opérations le 05 depuis janvier 2021, la dernière au jour `dernier` s'il est donné. */
function serie(prefixe: string, label: string, n: number, dernier?: string): Operation[] {
  return Array.from({ length: n }, (_, i) => {
    const m = i % 12;
    const date = `${2021 + Math.floor(i / 12)}-${String(m + 1).padStart(2, '0')}-05`;
    return op(`${prefixe}-${String(i).padStart(2, '0')}`, i === n - 1 && dernier ? dernier : date, label, -euros(29));
  });
}

async function fichier(ops: Operation[]): Promise<Uint8Array> {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.operations.push(op('der', '2026-11-30', 'CB BOULANGERIE DU COIN', -euros(4)), ...ops);
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  for (const [k, v] of Object.entries(l.settings)) s.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) s.upsert(key, row);
  const octets = s.export();
  s.close();
  return octets;
}
async function ledgerDe(octets: Uint8Array): Promise<Ledger> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
  const l = s.load();
  s.close();
  return l;
}
async function lignes(octets: Uint8Array) {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
  const m = new Map(s.rowsNewerThan({}).map((r) => [`${r.t}/${r.id}`, r.v]));
  s.close();
  return m;
}
async function jouer(octets: Uint8Array, args: string[]) {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-596-'));
  const chemin = join(dossier, 'budget.sqlite');
  writeFileSync(chemin, octets);
  const lancer = async (plus: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([args[0]!, 'budget.sqlite', '--date', DATE, ...args.slice(1), ...plus], { cwd: dossier, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
    return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  };
  return { chemin, lancer };
}
async function proposer(octets: Uint8Array, ...args: string[]) {
  return (await jouer(octets, ['faire-flux', ...args])).lancer([]);
}
const ids = (ops: Operation[]) => ops.map((o) => o.id).join(',');

const ALPHA = serie('a', 'PRLV SEPA ABONNEMENT ALPHA', 18);
const RETARD = serie('r', 'PRLV SEPA SALLE BETA', 12, '2021-12-08');
const AVANCE = serie('v', 'PRLV SEPA CLUB GAMMA', 12, '2021-12-02');
const UNE = await fichier(ALPHA);
/** Une mensuelle qui court encore : de janvier 2021 à novembre 2026. */
const COURS = serie('c', 'PRLV SEPA ASSURANCE DELTA', 71);

describe('#596', () => {
  it('[niveau 1] 1. series-reperees rend les séries arrêtées à part, avec leur date de fin ; sans série arrêtée, liste vide', async () => {
    const doc = (await (await jouer(UNE, ['series-reperees'])).lancer([])).json();
    expect(doc['series']).toEqual([]);
    expect(doc['stopped']).toHaveLength(1);
    expect(doc['stopped'][0]).toMatchObject({ flow: { activeTo: '2022-06-05' }, operationIds: ALPHA.map((o) => o.id) });
    expect(doc['stopped'][0].key).toBeTruthy();
    const vide = (await (await jouer(await fichier([]), ['series-reperees'])).lancer([])).json();
    expect(vide['stopped']).toEqual([]);
    // Plusieurs séries : celles que le cœur rend au Bilan, dans son ordre, les séries en cours à part.
    const octets = await fichier([...ALPHA, ...RETARD, ...COURS]);
    const lue = (await (await jouer(octets, ['series-reperees'])).lancer([])).json();
    const coeur = readDetectedSeries(await ledgerDe(octets), DATE);
    expect([coeur.series.length, coeur.stopped.length]).toEqual([1, 2]);
    for (const k of ['series', 'stopped'] as const) {
      expect(lue[k]).toMatchObject(coeur[k].map((x) => ({ flow: { name: x.flow.name }, operationIds: x.operations.map((o) => o.id) })));
    }
    expect(lue['stopped'].map((x: { flow: PlannedFlow }) => x.flow.activeTo)).toEqual(coeur.stopped.map((x) => x.flow.activeTo));
    expect(lue['series'][0].flow.activeTo).toBeUndefined();
    expect(lue['history']).toMatchObject({ first: coeur.first, last: coeur.last, tooShortFor: coeur.tooShortFor });
  });

  it('[niveau 1] 2 et 3. garder une série arrêtée clôt le flux à F et le dit ; « La série continue » le laisse ouvert', async () => {
    for (const [ops, fin] of [[ALPHA, '2022-06-05'], [RETARD, '2021-12-08'], [AVANCE, '2021-12-05']] as const) {
      const octets = await fichier(ops);
      const doc = (await proposer(octets, '--operations', ids([...ops].reverse()))).json();
      expect(doc['flow'].activeTo).toBe(fin);
      expect(doc['presumedEnd']).toBe(fin);
      expect(doc['checkedIds']).toHaveLength(ops.length);
      const continue_ = (await proposer(octets, '--operations', ids(ops), '--serie-continue')).json();
      expect(continue_['flow'].activeTo).toBeUndefined();
      expect(continue_['presumedEnd']).toBe(fin);
    }
  });

  it('[niveau 2] 4. F s’applique avec les corrections ; aucune occurrence après F, et une demandée qui n’en est pas est refusée', async () => {
    // Plus tard, hors de la série par son montant ; la tolérance corrigée le reconnaîtrait, la date de fin non.
    const octets = await fichier([...ALPHA, op('tard', '2022-09-05', 'PRLV SEPA ABONNEMENT ALPHA', -euros(60))]);
    const corrections = ['--operations', ids(ALPHA), '--nom', 'Alpha', '--tolerance', '200'];
    const doc = (await proposer(octets, ...corrections)).json();
    expect(doc['flow']).toMatchObject({ name: 'Alpha', activeTo: '2022-06-05' });
    expect(doc['occurrences'].map((o: { operationId: string }) => o.operationId)).not.toContain('tard');
    const libre = (await proposer(octets, ...corrections, '--serie-continue')).json();
    expect(libre['occurrences'].map((o: { operationId: string }) => o.operationId)).toContain('tard');
    const r = await proposer(octets, ...corrections, '--reprendre', 'tard');
    expect(r.code).toBe(1);
    expect(r.erreur).toContain('pas une occurrence passée');
  });

  it('[niveau 2] 5. toute autre sélection : pas de date de fin ni de fin présumée, et « La série continue » refusé', async () => {
    const porte = (await proposer(UNE, '--operations', ids(ALPHA), '--serie-continue')).json()['flow'];
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: UNE, verifier: true });
    s.upsert('plannedFlows', { ...porte, id: 'deja-porte' });
    const portee = s.export();
    s.close();
    for (const [o, choix] of [
      [UNE, ids(ALPHA.slice(0, -1))],
      [UNE, `${ids(ALPHA)},der`],
      [UNE, ALPHA[0]!.id],
      [portee, ids(ALPHA)],
      [await fichier(COURS), ids(COURS)],
    ] as const) {
      const r = await proposer(o, '--operations', choix);
      if (r.code === 0) {
        expect(r.json()['flow'].activeTo, choix).toBeUndefined();
        expect(r.json()['presumedEnd'], choix).toBeUndefined();
      }
      const refus = await proposer(o, '--operations', choix, '--serie-continue');
      expect(refus.code, choix).toBe(1);
    }
    for (const [o, choix] of [[UNE, ids(ALPHA.slice(0, -1))], [portee, ids(ALPHA)], [await fichier(COURS), ids(COURS)]] as const) {
      expect((await proposer(o, '--operations', choix)).code).toBe(0);
      expect((await proposer(o, '--operations', choix, '--serie-continue')).erreur).toContain('La série continue');
    }
  });

  it('[niveau 1] 6. la commande validée écrit les mêmes lignes que le panneau du Bilan, avec et sans « La série continue »', async () => {
    for (const continuer of [false, true]) {
      const c = await jouer(UNE, ['faire-flux', '--operations', ids(ALPHA), ...(continuer ? ['--serie-continue'] : [])]);
      const p = await c.lancer([]);
      const [at, site] = (p.json()['proposal'] as string).split('.');
      const e = await c.lancer(['--valider', p.json()['proposal']]);
      expect(e.code, e.erreur).toBe(0);

      const s = await LedgerStore.create({ sqlJs: SQL, bytes: UNE, verifier: true });
      withIdSource(generateurIds(Number(at), site!), () => {
        const ledger = s.load();
        const designees = ALPHA.map((o) => o.id);
        const base = flowFromOperations(ledger, designees, DATE, 'apercu-flux')!;
        const lu = readFlowPanel(ledger, designees, DATE, { tirelires: alive(ledger.tirelires), categories: alive(ledger.categories), retirees: [] }, { fields: flowPanelDefaults(base.flow) });
        if (!lu.ok) throw new Error(lu.message);
        const fin = readDetectedSeries(ledger, DATE).stopped[0]!.flow.activeTo!;
        const flux = continuer ? lu.flow : { ...lu.flow, activeTo: fin };
        const r = recordFlowPanel(ledger, flux, flowPanelOccurrences(ledger, flux, designees).checked.map((o) => o.operation.id));
        if (!r.ok) throw new Error(r.message);
        for (const [k, rows] of Object.entries(r.ecriture)) if (k !== 'removedSubOperations') for (const row of rows as never[]) s.upsert(k as never, row);
      });
      const attendu = await lignes(s.export());
      s.close();
      expect(await lignes(new Uint8Array(readFileSync(c.chemin)))).toEqual(attendu);
      // Ce que porte le fichier écrit : le flux clos à F, ou ouvert, et les 18 reprises.
      const ecrit = await ledgerDe(new Uint8Array(readFileSync(c.chemin)));
      const flux = alive(ecrit.plannedFlows);
      expect(flux.map((f) => f.activeTo)).toEqual([continuer ? undefined : '2022-06-05']);
      expect(ecrit.operations.filter((o) => o.plannedFlowId === flux[0]!.id)).toHaveLength(18);
    }
  });
});
