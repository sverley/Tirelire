/** Tests du codeur de #622 : deux achats du même montant à quelques jours d'écart. Données inventées. */
import { describe, expect, it } from 'vitest';
import { emptyLedger, prepareImport, preparerReleve, type Ledger, type ParsedRow } from '../src/index.js';

const profil = { columns: {}, accountMap: {}, accountId: 'acc' };
const vide = () => emptyLedger() as Ledger;
const ligne = (date: string, label: string, plus: Partial<ParsedRow> = {}, line = 1): ParsedRow => ({ line, date, label, amount: -1000, ...plus });
const apres = (...rows: ParsedRow[]): Ledger => {
  const l = vide();
  l.operations = prepareImport(l, rows, profil).candidates.map((c) => c.operation);
  return l;
};
const comptes = (l: Ledger, ...rows: ParsedRow[]) => prepareImport(l, rows, profil).counts;

const fevrier = ligne('2026-02-27', 'CARTE X0000 26/02 CANTINE EXEMPLE');

describe('#622', () => {
  it('[niveau 4] l’exemple : la ligne de mars est nouvelle', () => {
    expect(comptes(apres(fevrier), ligne('2026-03-02', 'CARTE X0000 27/02 CANTINE EXEMPLE'))).toMatchObject({ new: 1, probable: 0 });
  });

  it('[niveau 4] dates et numéros de carte opposent ou non', () => {
    const cas: Array<[string, string, number, Partial<ParsedRow>?]> = [
      ['CARTE X0000 26/02 CANTINE EXEMPLE', 'CARTE X1111 26/02 CANTINE EXEMPLE', 0],
      ['CARTE X0000 26/02 CANTINE EXEMPLE', 'Cantine Exemple', 1],
      ['CARTE X0000 26/02 CANTINE EXEMPLE', 'Cantine Exemple', 0, { fullLabel: 'CANTINE EXEMPLE 27/02' }],
      ['CANTINE 26.02.26 EXEMPLE', 'CANTINE 26-02-2026 EXEMPLE', 1],
      ['CANTINE 26/02/2025 EXEMPLE', 'CANTINE 26/02/26 EXEMPLE', 0],
      ['CANTINE 26/02/25 EXEMPLE', 'CANTINE 26/02 EXEMPLE', 1],
      ['CANTINE 02/26 EXEMPLE', 'CANTINE 27/02 EXEMPLE', 1],
      ['CANTINE 31/02 EXEMPLE', 'CANTINE 27/02 EXEMPLE', 1],
      ['CB ****120000 CANTINE EXEMPLE', 'CARD X0000 CANTINE EXEMPLE', 1],
      ['X0000 CANTINE EXEMPLE', 'CB ****1111 CANTINE EXEMPLE', 0],
    ];
    for (const [a, b, probable, plus] of cas) {
      expect(comptes(apres(ligne('2026-02-27', a)), ligne('2026-02-28', b, plus)).probable, `${a} / ${b}`).toBe(probable);
    }
  });

  it('[niveau 4] une opération qui a sa propre ligne n’est le doublon d’aucune autre, dans les deux ordres', () => {
    const paiement = ligne('2026-02-27', 'CANTINE EXEMPLE');
    for (const autre of [ligne('2026-02-27', 'CANTINE EXEMPLE', {}, 2), ligne('2026-03-02', 'CANTINE EXEMPLE', {}, 2)]) {
      for (const rows of [[paiement, autre], [autre, paiement]]) {
        expect(comptes(apres(paiement), ...rows)).toMatchObject({ exact: 1, new: 1, probable: 0 });
      }
    }
  });

  it('[niveau 4] le relevé réimporté n’ajoute rien ; l’attente puis comptabilisé reste décochée', () => {
    expect(comptes(apres(fevrier), fevrier)).toMatchObject({ exact: 1, new: 0, probable: 0 });
    const attente = apres(ligne('2026-02-26', 'CARTE X0000 26/02 CANTINE EXEMPLE'));
    const parsed = { rows: [ligne('2026-02-27', 'CARTE X0000 26/02 CANTINE EXEMPLE')], errors: [], headers: [] };
    const r = preparerReleve(attente, { parsed, profile: profil as never });
    expect(r.ok && r.prep.counts.probable).toBe(1);
    expect(r.ok && r.decisions[1]).toBe(false);
  });

  it('[niveau 4] l’opération écartée laisse sa place à une autre qui ressemble', () => {
    const l = apres(ligne('2026-02-27', 'CARTE X0000 26/02 CANTINE EXEMPLE'), ligne('2026-02-28', 'CANTINE EXEMPLE SARL', {}, 2));
    const [c] = prepareImport(l, [ligne('2026-02-28', 'CARTE X0000 27/02 CANTINE EXEMPLE')], profil).candidates;
    expect(c!.probable?.label).toBe('CANTINE EXEMPLE SARL');
  });
});
