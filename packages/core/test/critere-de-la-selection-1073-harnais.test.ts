/** Harnais d'audit de #1073 — points 1 à 6 et 14 : le critère désigne toute la sélection ; sur l'exemple (D108), et sur des libellés inventés pour les cas limites. */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  alive, automationProposals, emptyLedger, exampleLedger, fuzzyPattern, JOUR_DE_L_EXEMPLE, LEDGER_KEYS, LedgerStore, normalizeLabel, readGatheringAutomation, readSimilarTo, selectionEnClair, selects,
  type GatheringReading, type Ledger, type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const RESTAURANT = 'CARTE RESTAURANT EN FAMILLE';
const EPICERIE = 'CARTE EPICERIE DU QUARTIER';

function projet(...libelles: string[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'cc', name: 'Courant', kind: 'principal', openingBalance: 0, openingDate: '2025-01-01' }, { id: 'aut', name: 'Autre', kind: 'courant', openingBalance: 0, openingDate: '2025-01-01' });
  l.categories.push({ id: 'courses', name: 'Courses', nature: 'expense' });
  libelles.forEach((label) => ajouter(l, label));
  return l;
}
function ajouter(l: Ledger, label: string, plus: Partial<Operation> = {}): string {
  const i = l.operations.length;
  l.operations.push({ id: `op-${i}`, accountId: 'cc', origin: 'imported', date: `2026-0${(i % 9) + 1}-03`, label, normalizedLabel: normalizeLabel(label), amount: -2000, state: 'untreated', ...plus });
  return `op-${i}`;
}
function reunir(l: Ledger, ids: string[]): GatheringReading {
  const r = readGatheringAutomation(l, ids);
  if (!r.ok) throw new Error(r.message);
  return r;
}
const phrase = (l: Ledger, ids: string[]) => reunir(l, ids).automation?.says;
const FIN = ' · compte « Courant » · dépense';

describe('[niveau 2] #1073 · le critère de plusieurs groupes', () => {
  it('points 2 et 3 : les lignes du tableau, avec une troisième opération de même tête ou de même ville, qui n’est pas retenue', () => {
    for (const [a, b, c, textes] of [
      ['CARTE BOULANGERIE MARTIN', 'CARTE GARAGE DUPUIS', 'CARTE FLEURISTE', ['CARTE BOULANGERIE MARTIN', 'CARTE GARAGE DUPUIS']],
      ['PRLV SEPA ELECTRICITE NORD', 'PRLV SEPA ASSUR SUD', 'PRLV SEPA MUTUELLE', ['PRLV SEPA ASSUR SUD', 'PRLV SEPA ELECTRICITE NORD']],
      ['PAIEMENT PAR CARTE BOULANGERIE', 'PAIEMENT PAR CARTE GARAGE', 'PAIEMENT PAR CARTE FLEURISTE', ['PAIEMENT PAR CARTE BOULANGERIE', 'PAIEMENT PAR CARTE GARAGE']],
      ['BOULANGERIE MARTIN LYON', 'GARAGE DUPUIS LYON', 'FLEURISTE LYON', ['BOULANGERIE MARTIN LYON', 'GARAGE DUPUIS LYON']],
      ['BOULANGERIE MARTIN', 'GARAGE DUPUIS', 'FLEURISTE', ['BOULANGERIE MARTIN', 'GARAGE DUPUIS']],
    ] as const) {
      const l = projet(a, b, c);
      const r = reunir(l, ['op-0', 'op-1']);
      if (!r.automation) throw new Error(r.message);
      expect(r.automation.says).toBe(`Le libellé contient « ${textes[0]} » ou « ${textes[1]} »${FIN}`);
      expect([r.others, r.count, r.retained.map((o) => o.operationId).sort()]).toEqual([[], 0, ['op-0', 'op-1']]);
      expect(reunir(l, ['op-1', 'op-0']).automation).toEqual(r.automation);
    }
  });

  it('point 2 : un texte commun qui ne retient rien d’autre se propose ; d’un autre compte ou d’un autre sens, l’opération ne l’empêche pas', () => {
    const l = projet('SUPERMARCHE NORD', 'SUPERMARCHE SUD');
    ajouter(l, 'SUPERMARCHE EST', { accountId: 'aut' });
    ajouter(l, 'SUPERMARCHE EST', { amount: 500 });
    expect(phrase(l, ['op-0', 'op-1'])).toBe(`Le libellé contient « SUPERMARCHE »${FIN}`);
    // Une semblable de l'une d'elles n'est pas « autre chose ».
    ajouter(l, 'SUPERMARCHE NORD', { state: 'locked' });
    expect(reunir(l, ['op-0', 'op-1'])).toMatchObject({ automation: { says: `Le libellé contient « SUPERMARCHE »${FIN}` }, count: 1 });
    ajouter(l, 'SUPERMARCHE EST');
    expect(phrase(l, ['op-0', 'op-1'])).toBe(`Le libellé contient « SUPERMARCHE NORD » ou « SUPERMARCHE SUD »${FIN}`);
  });

  it('point 3 : sur l’exemple, les deux textes, six opérations retenues, dont quatre autres', () => {
    const l = exampleLedger();
    const ids = [RESTAURANT, EPICERIE].map((x) => alive(l.operations).find((o) => o.label === x && o.state === 'untreated')!.id);
    const r = reunir(l, ids);
    if (!r.automation) throw new Error(r.message);
    expect(r.automation.says).toBe(`Le libellé contient « ${EPICERIE} » ou « ${RESTAURANT} » · compte « Compte courant » · dépense`);
    expect([r.retained.length, r.count]).toEqual([6, 4]);
    expect(r.others).toEqual(r.retained.filter((o) => !ids.includes(o.operationId)));
    for (const o of l.operations.filter((x) => [RESTAURANT, EPICERIE].includes(x.label))) expect(selects(r.automation.selection, o)).toBe(true);
  });

  it('point 3 : une partie variable au milieu ne sépare pas les mots d’un texte (#1075) ; « puis » et la virgule, dans un critère exact', () => {
    const l = projet('CARTE 0109 BOULANGERIE MARTIN', 'GARAGE DUPUIS', 'CARTE FLEURISTE');
    expect(phrase(l, ['op-0', 'op-1'])).toBe(`Le libellé contient « CARTE BOULANGERIE MARTIN » ou « GARAGE DUPUIS »${FIN}`);
    expect(selectionEnClair({ labelPattern: 'A|B.*C' }, []).text).toBe('Le libellé contient exactement « A », ou « B » puis « C »');
    for (const labelPattern of ['A.*B|', 'A.*B|.*', '(A|B).*C']) expect(selectionEnClair({ labelPattern }, []).regex).toBe(true);
  });

  it('points 3 et 5 : cinq textes se proposent, six non ; deux motifs identiques n’en font qu’un', () => {
    const l = projet('BOULANGERIE', 'GARAGE', 'FLEURISTE', 'LIBRAIRIE', 'COIFFEUR', 'PRESSING');
    const ids = l.operations.map((o) => o.id);
    expect(phrase(l, ids.slice(1))!.match(/ ou /g)).toHaveLength(4);
    expect(reunir(l, ids)).toMatchObject({ automation: null, refusal: 'tooManyTexts', message: expect.stringContaining('plus de cinq textes') });
    // Le même libellé sur un autre compte est un autre groupe, de même motif.
    const autre = ajouter(l, 'GARAGE', { accountId: 'aut' });
    expect(reunir(l, [...ids.slice(1), autre])).toMatchObject({ automation: { selection: { labelPattern: fuzzyPattern(['COIFFEUR', 'FLEURISTE', 'GARAGE', 'LIBRAIRIE', 'PRESSING']) } } });
  });
});

describe('[niveau 2] #1073 · jamais le seul vocabulaire bancaire, et la raison', () => {
  it('points 4 et 5 : un groupe qui n’a que les mots de la banque n’a aucun automatisme, et n’en laisse aucun à la sélection', () => {
    for (const label of ['CARTE', 'PRLV SEPA', 'PAIEMENT PAR CARTE', 'PAIEMENT PAR CARTE 1234', 'ACHAT CB 12', 'FACTURE CARTE DU 010926', 'VIREMENT INSTANTANE', 'VIR INST']) {
      const l = projet(label, label, 'BOULANGERIE MARTIN');
      for (const ids of [['op-0'], ['op-0', 'op-1'], ['op-0', 'op-2']]) expect(reunir(l, ids), label).toMatchObject({ automation: null, refusal: 'noPattern', message: expect.any(String) });
      const lue = readSimilarTo(l, 'op-0');
      expect(lue.ok && (lue.group?.automation ?? null), label).toBeNull();
    }
  });

  it('point 4 : ni parmi les automatismes proposés (D99)', () => {
    const l = projet('PAIEMENT PAR CARTE 1', 'PAIEMENT PAR CARTE 2', 'PAIEMENT PAR CARTE 3', 'PAIEMENT PAR CARTE 4');
    for (const o of l.operations.slice(0, 3)) {
      o.state = 'locked';
      l.subOperations.push({ id: `p-${o.id}`, operationId: o.id, categoryId: 'courses', share: { kind: 'variable' } });
    }
    expect(automationProposals(l)).toEqual([]);
    for (const o of l.operations) o.normalizedLabel = o.label = o.label.replace('PAR CARTE', 'PAR CARTE LIBRAIRIE');
    expect(automationProposals(l)).toHaveLength(1);
  });

  it('point 5 : il retiendrait ce qu’un flux ou un appariement a établi ; un signe d’expression régulière n’empêche rien (#1075)', () => {
    const l = projet('BOULANGERIE MARTIN', 'GARAGE DUPUIS');
    ajouter(l, 'GARAGE DUPUIS', { transferAccountId: 'aut', state: 'reconciled' });
    expect(reunir(l, ['op-0', 'op-1'])).toMatchObject({ automation: null, refusal: 'established' });
    const nonDit = ajouter(l, '*', { normalizedLabel: 'ABCD? EFGH' });
    expect(reunir(l, ['op-0', nonDit])).toMatchObject({ automation: { says: expect.stringContaining('« ABCD EFGH » ou « BOULANGERIE MARTIN »') } });
  });
});

it('[niveau 1] #1073 · I12 · points 6 et 14 : appliquer-choix enregistre le critère que rend choix-operations, ou refuse avec sa phrase, sans rien écrire', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'crit-'));
  const chemin = join(dossier, 'budget.sqlite');
  const l = exampleLedger();
  const modele = l.operations.find((o) => o.label === EPICERIE)!;
  l.operations.push({ ...modele, id: 'muette', label: 'CARTE 1234', normalizedLabel: 'CARTE 1234', state: 'untreated' });
  const s = await LedgerStore.create({ sqlJs: SQL });
  for (const key of LEDGER_KEYS) for (const row of l[key]) s.upsert(key, row as never);
  for (const [key, v] of Object.entries(l.settings)) if (key !== 'siteId') s.setSetting(key as never, v as never);
  writeFileSync(chemin, s.export());
  const jouer = async (nom: string, ...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([nom, 'budget.sqlite', '--date', JOUR_DE_L_EXEMPLE, ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  };
  const ids = [RESTAURANT, EPICERIE].map((x) => l.operations.find((o) => o.label === x && o.state === 'untreated')!.id);
  const avec = (designees: string[]) => ['appliquer-choix', '--operations', designees.join(','), '--categorie', 'cat-sante', '--automatisme', 'avec'] as const;
  const refus = (await jouer('choix-operations', '--operations', `${ids[0]},muette`)).json()['gathering'];
  expect(refus).toMatchObject({ automation: null, refusal: 'noPattern' });
  const refuse = await jouer(...avec([ids[0]!, 'muette']));
  expect([refuse.code, refuse.erreur.includes(refus.message)]).toEqual([1, true]);
  const { gathering } = (await jouer('choix-operations', '--operations', ids.join(','))).json();
  const lue = reunir(l, ids);
  if (!lue.automation) throw new Error(lue.message);
  expect(gathering.automation.says).toBe(lue.automation.says);
  expect(gathering.retained).toHaveLength(6);
  expect(gathering.retained.map((o: { operationId: string; state: string }) => [o.operationId, o.state])).toEqual(lue.retained.map((o) => [o.operationId, o.state]));
  const p = await jouer(...avec(ids));
  const avant = new Uint8Array(readFileSync(chemin));
  expect(avant).toEqual(s.export());
  expect((await jouer(...avec(ids), '--valider', p.json()['proposal'])).code).toBe(0);
  const ecrit = (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) })).load();
  const neufs = alive(ecrit.automations).filter((a) => !l.automations.some((x) => x.id === a.id));
  expect(neufs).toHaveLength(1);
  // La commande nomme aussi le compte, à côté de son identifiant.
  const { accountName: _nom, ...selection } = gathering.automation.selection;
  expect(neufs[0]!.selection).toEqual(selection);
});
