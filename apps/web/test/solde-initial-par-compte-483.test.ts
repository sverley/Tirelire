/**
 * #483 — le solde initial d'une tirelire se saisit par compte : la lecture des lignes du formulaire, le
 * solde initial dit avec le nom de ses comptes (point 7), la différence que montre l'assistant, et le
 * montant « Déjà de côté » qui suit le placement préparé (point 5). Tests du codeur, tous de niveau 4.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LedgerStore, MAIN_ACCOUNT_ID, openingFollowingPlacement, type Ledger } from '@tirelire/core';
import { commeSoldeInitial, lignesDuSoldeInitial, lireLignesDuSoldeInitial, soldeInitialLisible } from '../src/lib/soldeInitial';
import { ecrire, nouveauBrouillon, preparerValidation } from '../src/lib/brouillon';
import { direDifference } from '../src/lib/differenceAssistant';

const SQL = await initSqlJs();
const L = 'livret';
const noms: Record<string, string> = { [L]: 'Livret A', [MAIN_ACCOUNT_ID]: 'Compte principal' };

describe('[niveau 4] #483 · 3 — les lignes du formulaire', () => {
  it('sans solde initial, une ligne sur le compte par défaut ; sinon, une ligne par montant', () => {
    expect(lignesDuSoldeInitial({ placement: [{ accountId: L, share: { kind: 'variable' } }], openingBalances: [] }, MAIN_ACCOUNT_ID)).toEqual([{ accountId: L, value: '0,00' }]);
    expect(lignesDuSoldeInitial({ placement: [], openingBalances: [] }, MAIN_ACCOUNT_ID)).toEqual([{ accountId: MAIN_ACCOUNT_ID, value: '0,00' }]);
    expect(lignesDuSoldeInitial({ placement: [], openingBalances: [{ accountId: L, amount: 40000 }] }, MAIN_ACCOUNT_ID)).toEqual([{ accountId: L, value: '400,00' }]);
  });

  it('refuse une ligne sans compte, deux lignes sur le même compte, un montant illisible ; une ligne à 0,00 € ne s’enregistre pas', () => {
    expect(lireLignesDuSoldeInitial([{ accountId: '', value: '1' }]).ok).toBe(false);
    expect(lireLignesDuSoldeInitial([{ accountId: L, value: '1' }, { accountId: L, value: '2' }]).ok).toBe(false);
    expect(lireLignesDuSoldeInitial([{ accountId: L, value: 'x' }]).ok).toBe(false);
    expect(lireLignesDuSoldeInitial([{ accountId: L, value: '0,00' }, { accountId: MAIN_ACCOUNT_ID, value: '50' }])).toEqual({ ok: true, parts: [{ accountId: MAIN_ACCOUNT_ID, amount: 5000 }] });
  });
});

describe('[niveau 4] #483 · 7 — le solde initial dit en euros avec le nom de ses comptes', () => {
  it('chaque montant avec le nom de son compte ; nul, 0,00 €', () => {
    const texte = soldeInitialLisible([{ accountId: L, amount: 40000 }, { accountId: MAIN_ACCOUNT_ID, amount: 5000 }], (id) => noms[id]);
    expect(texte.replace(/\s/g, ' ')).toMatch(/^400,00 € sur Livret A, 50,00 € sur Compte principal$/);
    expect(soldeInitialLisible([], (id) => noms[id]).replace(/\s/g, ' ')).toBe('0,00 €');
  });

  it('la valeur d’une colonne, texte JSON ou liste, se lit comme un solde initial', () => {
    expect(commeSoldeInitial('[{"accountId":"livret","amount":5}]')).toEqual([{ accountId: L, amount: 5 }]);
    expect(commeSoldeInitial(12)).toBeUndefined();
    expect(commeSoldeInitial('pas du json')).toBeUndefined();
  });

  it('la différence de l’assistant sur une tirelire dit le solde de départ avec le nom de ses comptes, et non un texte brut', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'test' });
    s.upsert('accounts', { id: L, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2026-09-01' });
    s.upsert('tirelires', { id: 't', name: 'Vacances', placement: [], openingBalances: [{ accountId: L, amount: 40000 }], openingDate: '2026-09-01' });
    const projet = s.load();
    const b = nouveauBrouillon(projet);
    ecrire(b, 'tirelires', { ...projet.tirelires.find((x) => x.id === 't')!, openingBalances: [{ accountId: L, amount: 40000 }, { accountId: MAIN_ACCOUNT_ID, amount: 5000 }] });
    const { difference } = preparerValidation(projet, b);
    const nommer = (l: Ledger) => (_prop: string, id: string) => l.accounts.find((a) => a.id === id)?.name;
    const dite = direDifference(difference, [], nommer(projet));
    const detail = dite.parties.find((p) => p.nom === 'Tirelires')!.modifications[0]!.detail!.replace(/\s/g, ' ');
    expect(detail).toMatch(/solde de départ : 400,00 € sur Livret A → 400,00 € sur Livret A, 50,00 € sur Compte principal/);
  });
});

describe('[niveau 4] #483 · 5 — le montant « Déjà de côté » suit le placement que l’assistant prépare', () => {
  it('placée sur le livret, la tirelire a son solde initial sur le livret ; « Peu importe », sur le compte principal', () => {
    const t = { placement: [], openingBalances: [{ accountId: MAIN_ACCOUNT_ID, amount: 300 }] };
    const surLivret = openingFollowingPlacement(t, [{ accountId: L, share: { kind: 'variable' } }], MAIN_ACCOUNT_ID);
    expect(surLivret).toEqual([{ accountId: L, amount: 300 }]);
    expect(openingFollowingPlacement({ placement: [{ accountId: L, share: { kind: 'variable' } }], openingBalances: surLivret }, [], MAIN_ACCOUNT_ID)).toEqual([{ accountId: MAIN_ACCOUNT_ID, amount: 300 }]);
  });
});
