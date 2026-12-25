/** #835 : un virement plus petit que son ordre reprend son occurrence. Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { acceptTransferSplit, applyPatchToLedger, missingFlows, transferSplits, type Ledger } from '../src/index.js';
import { flowAdjustments } from '../src/flux-contredits.js';
import { livre, op, ordre } from './virement-cumule-817.js';

const today = '2026-08-31';
const fin = op('fin', '2026-08-30', -500, 'acc-principal', 'CARTE KIOSQUE');
const petit = () => livre([op('aout', '2026-08-03', -15000), fin], [ordre()]);
const split = (l: Ledger) => transferSplits(l, today).find((s) => s.operationId === 'aout')!;
function valider(l: Ledger, declined: string[] = []): Ledger {
  const r = acceptTransferSplit(l, 'aout', today, { declined });
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
}
const manques = (l: Ledger) => missingFlows(l, '2026-08-01', today).map((m) => m.expectedDate);

describe('[niveau 4] #835 virement plus petit que son ordre', () => {
  it('1-3. l’occurrence se reprend, sans « non reçu » ni marque ponctuelle, et l’écart reste proposé', () => {
    const l = petit();
    expect(split(l).occurrences.map((o) => `${o.gesture} ${o.date}`)).toEqual(['resumed 2026-08-01']);
    expect(split(l).oneOff).toBe(false);
    const v = valider(l);
    const o = v.operations.find((x) => x.id === 'aout')!;
    expect(o).toMatchObject({ state: 'locked', plannedFlowId: 'ordre', plannedDate: '2026-08-01' });
    expect(o.oneOff).toBeUndefined();
    expect(manques(v)).toEqual([]);
    expect(v.plannedFlows[0]!.amount).toBe(-25000);
    expect(flowAdjustments(v, today)).toMatchObject([{ flowId: 'ordre', proposedAmount: -15000 }]);
  });

  it('4. écartée, l’occurrence se dit « non reçue »', () => {
    const l = petit();
    expect(manques(valider(l, [split(l).occurrences[0]!.key]))).toEqual(['2026-08-01']);
  });
});
