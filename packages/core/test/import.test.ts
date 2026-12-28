import { describe, expect, it } from 'vitest';
import {
  operationKey,
  applyPatchToLedger,
  bankMultiAccountProfile,
  decodeBytes,
  detectDelimiter,
  tirelireBalance,
  tirelireComponents,
  euros,
  exampleLedger,
  guessColumns,
  indexLedger,
  matchAccountByNumber,
  matchTirelireTransfers,
  missingFlows,
  newProfileFromRows,
  normalizeAccountNumber,
  pairInternalTransfers,
  parseCsv,
  parseRows,
  prepareImport,
  proposeMatches,
  applyMatch,
  applyAutomations,
  runPipeline,
  suggestPattern,
  unallocated,
  unallocatedAmount,
  type Account,
  type Ledger,
  type Patch,
} from '../src/index.js';
import { exempleSansReleve } from './exemple-sans-releve.js';

// Relevé inventé, dans la forme de l'export bancaire (latin-1, point-virgule, deux dates, deux libellés).
const CSV = [
  'Date transaction;Date comptabilisation;Num Compte;Libellé Compte;Libellé opération;Libellé complet;Catégorie;Sous-Catégorie;Montant;Pointée;',
  '28/08/2026;28/08/2026;00011111111;Compte Joint;VIR RECU DE: EMPLOYEUR SA;VIR RECU 123456789S DE: EMPLOYEUR SA MOTIF: SALAIRE AOUT REF: 1D0;Revenus du travail;Salaires;3400,00;Non;',
  '28/08/2026;28/08/2026;00011111111;Compte Joint;VIR PERM TIRELIRE LIVRET A;VIR PERM 000123 TIRELIRE LIVRET A;Mouvements internes débiteurs;;-100,00;Non;',
  '28/08/2026;28/08/2026;00011111111;Compte Joint;VIR PERM TIRELIRE CARTE ENFANTS;VIR PERM 000234 TIRELIRE CARTE ENFANTS;Mouvements internes débiteurs;;-200,00;Non;',
  '05/09/2026;05/09/2026;00011111111;Compte Joint;ECHEANCE PRET 0001234;ECHEANCE PRET 0001234 CAPITAL 700 INTERETS 250;Logement;Prêt;-950,00;Non;',
  '07/09/2026;07/09/2026;00011111111;Compte Joint;VIR RECU DE: CAF DU DEPARTEMENT;VIR RECU 9876543210S DE: CAF DU DEPARTEMENT MOTIF: 1111111CXXX REF: 831;Allocations;Allocations familiales;100,00;Non;',
  '03/09/2026;03/09/2026;00011111111;Compte Joint;CARTE X1234 02/09 SUPERMARCHE LYON;CARTE X1234 02/09 SUPERMARCHE LYON;Vie quotidienne;Alimentation;-85,40;Non;',
  '03/09/2026;03/09/2026;00011111111;Compte Joint;CARTE X1234 02/09 SUPERMARCHE LYON;CARTE X1234 02/09 SUPERMARCHE LYON;Vie quotidienne;Alimentation;-85,40;Non;',
  '04/09/2026;04/09/2026;00011111111;Compte Joint;PRELEVEMENT EUROPEEN DE: EAU DU VILLAGE;PRELEVEMENT EUROPEEN 1234567890 DE: EAU DU VILLAGE MOTIF: Facture;Logement;Eau;-76,00;Non;',
  '01/09/2026;01/09/2026;00022222222;Compte Enfant;CARTE X4321 31/08 LIBRAIRIE;CARTE X4321 31/08 LIBRAIRIE;Education et Famille;Fournitures;-24,90;Non;',
].join('\r\n');

function latin1(s: string): Uint8Array {
  return new Uint8Array([...s].map((c) => c.charCodeAt(0) & 0xff));
}

function ledgerWithBank(): { ledger: Ledger; profile: ReturnType<typeof bankMultiAccountProfile> } {
  const ledger = exempleSansReleve();
  // Aucune opération : le relevé les apporte. Seul reste le lissage décidé de la taxe foncière
  // (#184), une décision de l'utilisateur qu'aucun relevé ne porte.
  ledger.operations = ledger.operations.filter((o) => o.id === 'op-lissage-tf');
  ledger.subOperations = ledger.subOperations.filter((x) => x.operationId === 'op-lissage-tf');
  const profile = bankMultiAccountProfile('prof-bank');
  profile.accountMap = { '00011111111': 'acc-principal' };
  return { ledger, profile };
}

describe('[niveau 1] harnais du registre · I3 (U3, U5)', () => {
  describe('[niveau 0] lecture CSV : un relevé mal lu s’écrit en opérations fausses (D09, D57)', () => {
    it('décode le latin-1 et détecte le point-virgule', () => {
      const text = decodeBytes(latin1(CSV));
      expect(text).toContain('Libellé opération');
      expect(detectDelimiter(text)).toBe(';');
      const rows = parseCsv(text);
      expect(rows.length).toBe(10);
      expect(rows[0]!.length).toBe(11);
    });

    it('devine les colonnes et le format de date', () => {
      const rows = parseCsv(decodeBytes(latin1(CSV)));
      const cols = guessColumns(rows[0]!);
      expect(cols.date).toBe('Date transaction');
      expect(cols.account).toBe('Num Compte');
      expect(cols.label).toBe('Libellé opération');
      expect(cols.fullLabel).toBe('Libellé complet');
      expect(cols.amount).toBe('Montant');
      expect(cols.category).toBe('Catégorie');
      expect(cols.subCategory).toBe('Sous-Catégorie');
      const p = newProfileFromRows('p', 'test', rows);
      expect(p.dateFormat).toBe('DMY');
      expect(p.headerRow).toBe(0);
    });

    it('lit les lignes avec le profil banque', () => {
      const rows = parseCsv(decodeBytes(latin1(CSV)));
      const res = parseRows(rows, bankMultiAccountProfile('p'));
      expect(res.errors).toEqual([]);
      expect(res.rows.length).toBe(9);
      expect(res.rows[0]).toMatchObject({ date: '2026-08-28', amount: euros(3400), accountKey: '00011111111', suggestedCategory: 'Revenus du travail', suggestedSubcategory: 'Salaires' });
      expect(res.rows[6]!.amount).toBe(euros(-85.4));
    });
  });

  describe('[niveau 0] préparation de l’import : une opération n’est ni doublée ni écrasée (D09)', () => {
    it('clés déterministes, rang pour les identiques, comptes non mappés', () => {
      const { ledger, profile } = ledgerWithBank();
      const rows = parseRows(parseCsv(decodeBytes(latin1(CSV))), profile).rows;
      const prep = prepareImport(ledger, rows, profile);
      expect(prep.unmappedAccounts).toEqual(['00022222222']);
      expect(prep.counts.new).toBe(8);
      const twins = prep.candidates.filter((c) => c.operation.amount === euros(-85.4));
      expect(twins.length).toBe(2);
      expect(twins[0]!.operation.id).not.toBe(twins[1]!.operation.id);
      const t0 = twins[0]!.operation;
      // Le rang parmi les identiques du jour n'entre que dans la clé (D09) : 0 puis 1.
      expect(twins.map((t) => t.operation.id)).toEqual([0, 1].map((rang) => operationKey(t0.accountId, t0.date, t0.amount, t0.normalizedLabel, rang)));
      expect(twins[0]!.operation.details).toBeUndefined(); // libellé complet identique : rien à garder
      expect(prep.candidates.find((c) => c.operation.amount === euros(-950))!.operation.details).toContain('CAPITAL 700');
    });

    it('réimporter le même fichier : tout est en doublon exact', () => {
      const { ledger, profile } = ledgerWithBank();
      const rows = parseRows(parseCsv(decodeBytes(latin1(CSV))), profile).rows;
      const first = prepareImport(ledger, rows, profile);
      const l2 = { ...ledger, operations: first.candidates.map((c) => c.operation) };
      const second = prepareImport(l2, rows, profile);
      expect(second.counts.exact).toBe(8);
      expect(second.counts.new).toBe(0);
    });

    it('doublon probable : même montant à ±3 jours, libellé réécrit', () => {
      const { ledger, profile } = ledgerWithBank();
      const rows = parseRows(parseCsv(decodeBytes(latin1(CSV))), profile).rows;
      const first = prepareImport(ledger, rows, profile);
      const l2 = { ...ledger, operations: first.candidates.map((c) => c.operation) };
      // Même prélèvement d'eau vu par une autre source : date décalée d'un jour, libellé simplifié.
      const again = prepareImport(l2, [{ line: 2, date: '2026-09-05', label: 'Eau du village', amount: euros(-76), accountKey: '00011111111' }], profile);
      expect(again.counts.probable).toBe(1);
      expect(again.candidates[0]!.probable?.amount).toBe(euros(-76));
    });
  });

  describe('rapprochement', () => {
    function imported(): Ledger {
      const { ledger, profile } = ledgerWithBank();
      const rows = parseRows(parseCsv(decodeBytes(latin1(CSV))), profile).rows;
      const prep = prepareImport(ledger, rows, profile);
      // Le lissage décidé de la taxe foncière (#184) est une décision de l'utilisateur, pas une ligne
      // de relevé : il reste à côté des opérations importées.
      const lissage = ledger.operations.filter((o) => o.id === 'op-lissage-tf');
      return { ...ledger, operations: [...lissage, ...prep.candidates.filter((c) => !c.exact).map((c) => c.operation)] };
    }

    it('virements « TIRELIRE <COMPTE> » reconnus par compte, sans ventilation d’office : leur montant reste non affecté (D11, D21)', () => {
      const l = imported();
      const patch = matchTirelireTransfers(l);
      expect(patch.operations.length).toBe(2);
      expect(patch.subOperations).toEqual([]);
      const l2 = applyPatchToLedger(l, patch);
      const avant = indexLedger(l);
      const idx = indexLedger(l2);
      // Aucun flux ne reprend ces virements : aucune tirelire ne bouge (domaine rapprochement et bilan, hypothèse 1).
      for (const id of ['env-tf', 'env-enfants', 'env-vac', 'env-precaution'])
        expect(Object.fromEntries(tirelireComponents(idx.tireliresById.get(id)!, idx, '2026-09-06')), id).toEqual(
          Object.fromEntries(tirelireComponents(avant.tireliresById.get(id)!, avant, '2026-09-06')),
        );
      const op = l2.operations.find((o) => o.normalizedLabel.includes('LIVRET A'))!;
      expect(op.state).toBe('reconciled');
      expect(op.transferAccountId).toBe('acc-livret');
      expect(unallocatedAmount(op, idx)).toBe(-euros(100));
      const enfants = l2.operations.find((o) => o.normalizedLabel.includes('CARTE ENFANTS'))!;
      expect(enfants.transferAccountId).toBe('acc-enfants');
      expect(unallocatedAmount(enfants, idx)).toBe(-euros(200));
    });

    it('rapprochement de flux : automatique quand libellé et montant concordent', () => {
      const l = imported();
      const proposals = proposeMatches(l, '2026-08-01', '2026-09-30');
      const byFlow = new Map(proposals.map((p) => [p.flowId, p]));
      expect(byFlow.get('flow-credit')?.auto).toBe(true); // ECHEANCE PRET, montant exact
      expect(byFlow.get('flow-caf')?.auto).toBe(true); // CAF, 100 exact, fenêtre 5 j
      // Salaire : variable → proposé, jamais automatique
      const sal = byFlow.get('flow-salaire');
      expect(sal).toBeDefined();
      expect(sal!.auto).toBe(false);
      // Le virement « TIRELIRE LIVRET A » de 100 €, que le motif de l'ordre de 600 € reconnaît hors de sa
      // tolérance : proposé, jamais d'office (D12 amendée, #512).
      expect(byFlow.get('flow-vir-livret')).toMatchObject({ auto: false });
      // Une occurrence par opération : les deux courses ne sont pas des flux
      expect(proposals.length).toBe(4);
    });

    it('applyMatch pose le statut, le flux et la ventilation', () => {
      const l = imported();
      const m = proposeMatches(l, '2026-08-01', '2026-09-30').find((p) => p.flowId === 'flow-credit')!;
      const l2 = applyPatchToLedger(l, applyMatch(l, m));
      const op = l2.operations.find((o) => o.id === m.operationId)!;
      expect(op.state).toBe('reconciled');
      expect(op.plannedFlowId).toBe('flow-credit');
      expect(l2.subOperations.find((a) => a.operationId === op.id)?.categoryId).toBe('cat-logement');
      // La même occurrence n'est plus proposée.
      expect(proposeMatches(l2, '2026-08-01', '2026-09-30').some((p) => p.flowId === 'flow-credit')).toBe(false);
    });

    it('règles : motif → catégorie et tirelire du budget', () => {
      const l = imported();
      l.automations.push({ id: 'r1', selection: { labelPattern: 'SUPERMARCHE' }, action: { categoryId: 'cat-alim', state: 'reconcile' }, rank: 'm' });
      const patch = applyAutomations(l);
      expect(patch.operations.length).toBe(2);
      expect(patch.subOperations[0]!.tirelireId).toBe('env-alim');
      const l2 = applyPatchToLedger(l, patch);
      const idx = indexLedger(l2);
      expect(tirelireBalance(idx.tireliresById.get('env-alim')!, idx, '2026-09-06')).toBe(euros(900 - 170.8));
      expect(suggestPattern(l.operations.find((o) => o.normalizedLabel.includes('EAU'))!)).toBe('EAU.*VILLAGE');
    });

    it('pipeline complet et flux manquants', () => {
      let l = imported();
      l.automations.push({ id: 'r1', selection: { labelPattern: 'SUPERMARCHE' }, action: { categoryId: 'cat-alim', state: 'reconcile' }, rank: 'm' });
      const report = runPipeline(l, '2026-08-01', '2026-09-30', (p: Patch) => (l = applyPatchToLedger(l, p)));
      expect(report.tirelireTransfers).toBe(2);
      expect(report.autoMatched).toBe(2);
      expect(report.ruled).toBe(2);
      // Le salaire, variable, et le virement vers le « Livret A », hors de la tolérance de l'ordre (#512) : à confirmer.
      expect(report.proposals.map((p) => p.flowId)).toEqual(['flow-salaire', 'flow-vir-livret']);
      const pending = l.operations.filter((o) => o.state === 'untreated');
      // Restent : salaire (à confirmer) et l'eau (aucune règle)
      expect(pending.length).toBe(2);
      // Le loyer locatif du 5 septembre n'est pas arrivé (fenêtre 5 j écoulée au 20 septembre)
      // #600 : le relevé du compte va au-delà de la fenêtre.
      const releve = { ...l.operations.find((o) => o.origin === 'imported' && o.accountId === 'acc-principal')!, id: 'op-releve', date: '2026-09-15', label: 'CB', normalizedLabel: 'CB', amount: -100 };
      const missing = missingFlows({ ...l, operations: [...l.operations, releve] }, '2026-08-01', '2026-09-20');
      expect(missing.map((m) => m.flowId)).toContain('flow-loyer');
      expect(missing.map((m) => m.flowId)).not.toContain('flow-credit');
      // Non affecté du compte principal : solde bancaire − composantes portées, dotations non encore virées comprises
      // (taxe foncière 150, assurance auto 50 et son matelas 5, vacances 200, précaution 300, enfants 200, budgets du compte
      // principal) : les deux virements « TIRELIRE » ne sont repris par aucun flux, et ne ventilent rien (D21).
      const idx = indexLedger(l);
      const principal = idx.accountsById.get('acc-principal')!;
      const bank = 2340 + 3400 - 100 - 200 - 950 + 100 - 170.8 - 76;
      const reserved = 150 + 55 + 200 + 300 + 200 + (900 - 170.8) + 200 + 250 + 100;
      expect(unallocated(principal, l, idx, '2026-09-20')).toBe(euros(bank - reserved));
    });

    it('virements internes appariés entre deux comptes importés', () => {
      const l = imported();
      l.operations.push({
        id: 'op-livret-in',
        accountId: 'acc-livret',
        origin: 'imported',
        date: '2026-08-29',
        label: 'VIR TIRELIRE LIVRET A',
        normalizedLabel: 'VIR TIRELIRE LIVRET A',
        amount: euros(100),
        state: 'untreated',
      });
      const patch = pairInternalTransfers(l);
      expect(patch.operations.length).toBe(2);
      expect(patch.operations.every((o) => o.state === 'reconciled' && o.transferAccountId)).toBe(true);
      // Puis le virement n'est pas ventilé d'office, ni côté principal ni côté livret (D21) : la taxe
      // foncière garde ce qu'elle avait, sans double compte.
      let l2 = applyPatchToLedger(l, patch);
      l2 = applyPatchToLedger(l2, matchTirelireTransfers(l2));
      const idx = indexLedger(l2);
      const tf = tirelireComponents(idx.tireliresById.get('env-tf')!, idx, '2026-09-06');
      expect(tf.get('acc-livret')).toBe(euros(900));
      expect(tirelireBalance(idx.tireliresById.get('env-tf')!, idx, '2026-09-06')).toBe(euros(1050));
    });
  });

  describe('[niveau 0] correspondance des comptes par numéro (D18)', () => {
    const principal: Account = { id: 'acc-principal', name: 'Principal', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01', accountNumber: 'FR76 1234 5678 9012 3456 7890 123' };
    const livret: Account = { id: 'acc-livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01', accountNumber: '00012345678' };
    const sansNumero: Account = { id: 'acc-autre', name: 'Autre', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' };
    const accounts = [principal, livret, sansNumero];

    it('normalise en retirant espaces et ponctuation, insensible à la casse', () => {
      expect(normalizeAccountNumber('fr76 1234-5678.9012')).toBe('FR76123456789012');
    });

    it('retrouve un compte par IBAN malgré les espaces', () => {
      expect(matchAccountByNumber(accounts, 'FR7612345678901234567890123')?.id).toBe('acc-principal');
    });

    it('retrouve un compte quand seuls les derniers chiffres sont fournis', () => {
      expect(matchAccountByNumber(accounts, '5678')?.id).toBe('acc-livret');
    });

    it('ignore les valeurs trop courtes pour être fiables', () => {
      expect(matchAccountByNumber(accounts, '78')).toBeUndefined();
    });

    it("ne renvoie rien si aucun compte n'a de numéro mémorisé correspondant", () => {
      expect(matchAccountByNumber(accounts, '999999999999')).toBeUndefined();
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Témoins rouges des harnais U3 et U5 (docs/gardes.md) : les assertions du rapprochement et des
  // doublons, rejouées sur des versions volontairement cassées du besoin. Ils doivent échouer ;
  // `it.fails` tient l'échec attendu, et `pnpm test` rougit s'ils se mettaient à passer (#66).
  // ─────────────────────────────────────────────────────────────────────────────────────────────

  /** Le relevé inventé, importé sur le grand livre d'exemple — comme dans « rapprochement ». */
  function importé(): Ledger {
    const { ledger, profile } = ledgerWithBank();
    const rows = parseRows(parseCsv(decodeBytes(latin1(CSV))), profile).rows;
    const prep = prepareImport(ledger, rows, profile);
    return { ...ledger, operations: prep.candidates.filter((c) => !c.exact).map((c) => c.operation) };
  }

  it.fails('témoin rouge · un virement reconnu par son seul libellé, ventilé d’office', () => {
    const l = importé();
    const patch = matchTirelireTransfers(l);
    // Version cassée : le libellé est bien reconnu, et le virement est versé d'office à une tirelire du
    // compte, sans qu'aucun flux le reprenne — une ventilation supposée (D21, U4).
    const op = patch.operations.find((o) => o.normalizedLabel.includes('LIVRET A'))!;
    const cassé: Patch = { ...patch, subOperations: [{ id: 'cassé', operationId: op.id, tirelireId: 'env-vac', share: { kind: 'variable' } }] };
    const idx = indexLedger(applyPatchToLedger(l, cassé));

    expect(unallocatedAmount(op, idx)).toBe(-euros(100));
  });

  describe('[niveau 0] témoin de la préparation de l’import (D09)', () => {
    it.fails('témoin rouge · un import qui ne cherche les doublons que dans le fichier', () => {
      const { ledger, profile } = ledgerWithBank();
      const rows = parseRows(parseCsv(decodeBytes(latin1(CSV))), profile).rows;
      const l2 = { ...ledger, operations: prepareImport(ledger, rows, profile).candidates.map((c) => c.operation) };
      // Version cassée : le grand livre n'est pas consulté. Ni doublon exact au réimport, ni doublon
      // probable quand une autre source réécrit le libellé et décale la date.
      const oublieuse = (lignes: Parameters<typeof prepareImport>[1]) => prepareImport({ ...l2, operations: [] }, lignes, profile);

      const encore = oublieuse([{ line: 2, date: '2026-09-05', label: 'Eau du village', amount: euros(-76), accountKey: '00011111111' }]);
      expect(encore.counts.probable).toBe(1);
      expect(oublieuse(rows).counts.exact).toBe(8);
    });
  });
});
