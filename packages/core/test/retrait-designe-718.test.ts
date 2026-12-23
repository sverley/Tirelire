/** Tests du codeur de #718 : retirer une ligne que d'autres désignent encore (assistant et budget JSON). */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  alive,
  appliquerBudget,
  nouveauBrouillon,
  designationsDesRetraits,
  ecrireBudgetJson,
  exampleLedger,
  importerBudgetJson,
  LedgerStore,
  MAIN_ACCOUNT_ID,
  preparerValidation,
  resumeDeLAssistant,
  retirerDuBrouillon,
  validerLeBrouillon,
  verifierFichier,
  type Ledger,
  type LedgerKey,
} from '../src/index.js';

const SQL = await initSqlJs();
const LECTURE = '2026-09-06';

async function depot(): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 't' });
  const l = exampleLedger();
  for (const k of ['accounts', 'tirelires', 'needs', 'categories', 'plannedFlows', 'operations', 'subOperations', 'shortfallAnswers', 'automations', 'importProfiles'] as const)
    for (const r of l[k]) s.upsert(k, r as never);
  return s;
}

/** La ligne retirée dans l'assistant ; une tirelire emporte ses besoins. */
function retrait(projet: Ledger, key: LedgerKey, id: string) {
  const b = nouveauBrouillon(projet);
  retirerDuBrouillon(b, projet, key, id);
  if (key === 'tirelires') for (const n of alive(projet.needs).filter((n) => n.tirelireId === id)) retirerDuBrouillon(b, projet, 'needs', n.id);
  return b;
}

const CLES = ['categories', 'tirelires', 'needs', 'accounts', 'plannedFlows'] as const;

describe('[niveau 4] #718', () => {
  it('chaque ligne de l’exemple, retirée seule, se valide, sans que les opérations ni les automatismes changent (points 2 et 3)', async () => {
    const reference = (await depot()).load();
    for (const key of CLES)
      for (const ligne of alive(reference[key] as Array<{ id: string; deletedAt?: string }>)) {
        if (ligne.id === MAIN_ACCOUNT_ID) continue;
        const s = await depot();
        const avant = s.load();
        validerLeBrouillon(s, avant, retrait(avant, key, ligne.id));
        const apres = s.load();
        expect((apres[key] as Array<{ id: string; deletedAt?: string }>).find((x) => x.id === ligne.id)!.deletedAt, ligne.id).toBeTruthy();
        for (const k of ['operations', 'subOperations', 'shortfallAnswers', 'automations', 'importProfiles'] as const) expect(apres[k], `${ligne.id} ${k}`).toEqual(avant[k]);
        expect((await verifierFichier(s.export(), { sqlJs: SQL })).ouvre, ligne.id).toBe(true);
      }
  });

  it('la différence dit ce qui désigne encore chaque ligne retirée (point 6)', async () => {
    const projet = (await depot()).load();
    const dit = (key: LedgerKey, id: string) => {
      const r = resumeDeLAssistant(projet, retrait(projet, key, id), LECTURE);
      return r.difference.parties.find((p) => p.cle === key)!.encoreDesignees.find((d) => d.id === id);
    };
    expect(dit('categories', 'cat-enfants')?.operations).toBe(2);
    expect(dit('tirelires', 'env-enfants')?.operations).toBe(3);
    expect(dit('accounts', 'acc-enfants')?.operations).toBe(3);
  });

  it('une ligne retirée ou supprimée ne compte pas, et un profil d’import non plus (point 6)', async () => {
    const projet = (await depot()).load();
    const b = retrait(projet, 'tirelires', 'env-enfants');
    const { difference, preparation } = preparerValidation(projet, b);
    if (!preparation.ok) throw new Error(preparation.message);
    for (const d of designationsDesRetraits(difference, projet, preparation)) for (const l of d.lignes) expect(l.cle).not.toBe('needs');
  });

  it('les quatre budgets du constat s’appliquent (point 5)', async () => {
    const sans = (parties: Parameters<typeof ecrireBudgetJson>[1], table: string, id: string, retiree = false) => async () => {
      const s = await depot();
      const j = ecrireBudgetJson(s.load(), parties);
      const l = j[table] as Array<Record<string, unknown>>;
      j[table] = retiree ? l.map((x) => (x['id'] === id ? { ...x, deleted_at: '2026-09-01T00:00:00.000Z' } : x)) : l.filter((x) => x['id'] !== id);
      const r = importerBudgetJson(j, s.load());
      if (!r.ok) throw new Error(r.message);
      appliquerBudget(s, r.application);
    };
    await sans(['categories'], 'categories', 'cat-enfants')();
    await sans(['categories'], 'categories', 'cat-enfants', true)();
    await sans(['plannedFlows'], 'planned_flows', 'flow-salaire')();
    await sans(['accounts'], 'accounts', 'acc-livret')();
  });
});
