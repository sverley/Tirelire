/**
 * #483 — le solde initial d'une tirelire se saisit par compte : la lecture des lignes du formulaire, le
 * solde initial dit avec le nom de ses comptes (point 7), la différence que montre l'assistant, et le
 * montant « Déjà de côté » qui suit le placement préparé (point 5). Tests du codeur, tous de niveau 4.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LedgerStore, MAIN_ACCOUNT_ID, exampleLedger, openingFollowingPlacement, type Ledger, type LedgerKey } from '@tirelire/core';
import { commeSoldeInitial, lignesDuSoldeInitial, lireLignesDuSoldeInitial, soldeInitialLisible } from '../src/lib/soldeInitial';
import { ecrire, montrer, nouveauBrouillon, preparerValidation, retirer, tirelireEnregistree, valider } from '../src/lib/brouillon';
import { direDifference } from '../src/lib/differenceAssistant';

// La section Comptes est un module à runes : hors du compilateur Svelte, son `$state` est une valeur simple.
(globalThis as unknown as { $state: <T>(v: T) => T }).$state = (v) => v;
const { SectionComptes } = await import('../src/lib/sectionComptes.svelte');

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
});

describe('[niveau 4] #483 · 5 — le montant « Déjà de côté » suit le placement que l’assistant prépare', () => {
  it('placée sur le livret, la tirelire a son solde initial sur le livret ; « Peu importe », sur le compte principal', () => {
    const t = { placement: [], openingBalances: [{ accountId: MAIN_ACCOUNT_ID, amount: 300 }] };
    const surLivret = openingFollowingPlacement(t, [{ accountId: L, share: { kind: 'variable' } }], MAIN_ACCOUNT_ID);
    expect(surLivret).toEqual([{ accountId: L, amount: 300 }]);
    expect(openingFollowingPlacement({ placement: [{ accountId: L, share: { kind: 'variable' } }], openingBalances: surLivret }, [], MAIN_ACCOUNT_ID)).toEqual([{ accountId: MAIN_ACCOUNT_ID, amount: 300 }]);
  });
});

describe('[niveau 4] #483 · 5 — le solde initial d’une tirelire enregistrée ne suit pas le placement (porteur, 20/12)', () => {
  it('une tirelire est enregistrée quand le projet la porte, vivante', () => {
    const projet = exampleLedger();
    expect(tirelireEnregistree(projet, 'env-vac')).toBe(true);
    expect(tirelireEnregistree(projet, 'neuve')).toBe(false);
    expect(tirelireEnregistree({ ...projet, tirelires: projet.tirelires.map((t) => (t.id === 'env-vac' ? { ...t, deletedAt: '2026-09-01T00:00:00Z' } : t)) }, 'env-vac')).toBe(false);
  });

  it('l’assistant retire le livret : la tirelire enregistrée garde son montant sur le livret, celle qu’il crée passe au compte principal', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 't' });
    const l = exampleLedger();
    for (const k of ['accounts', 'tirelires', 'needs', 'categories', 'plannedFlows'] as const) for (const r of l[k]) s.upsert(k, r as never);
    const projet = s.load();
    const b = nouveauBrouillon(projet);
    const livret = 'acc-livret';
    ecrire(b, 'tirelires', { id: 'neuve', name: 'Neuve', placement: [{ accountId: livret, share: { kind: 'variable' } }], openingBalances: [{ accountId: livret, amount: 30000 }], openingDate: '2026-08-28', rollover: { mode: 'none' } });
    const section = new SectionComptes({
      get ledger() {
        return montrer(projet, b);
      },
      upsert: (key, row) => ecrire(b, key, row),
      remove: (key: LedgerKey, id: string) => retirer(b, projet, key, id),
      newId: () => 'id-neuf',
      asOf: '2026-09-06',
      periodStart: () => '2026-08-28',
      mainAccountId: () => MAIN_ACCOUNT_ID,
      coussin: 0,
      setCoussin: () => undefined,
      tirelireEnregistree: (id) => tirelireEnregistree(projet, id),
    });
    section.retirer(projet.accounts.find((a) => a.id === livret)!);
    const montre = montrer(projet, b);
    const t = (id: string) => montre.tirelires.find((x) => x.id === id)!;
    expect(t('env-vac').placement).toEqual([]);
    expect(t('env-vac').openingBalances).toEqual([{ accountId: livret, amount: 40000 }]);
    expect(t('neuve').openingBalances).toEqual([{ accountId: MAIN_ACCOUNT_ID, amount: 30000 }]);
    // La validation écrit le compte retiré, et le montant qui reste sur lui : l'écart se lit au suivi (D38).
    valider(s, projet, b);
    const apres = s.load();
    expect(apres.accounts.find((a) => a.id === livret)!.deletedAt).toBeTruthy();
    expect(apres.tirelires.find((x) => x.id === 'env-vac')!.openingBalances).toEqual([{ accountId: livret, amount: 40000 }]);
    expect(apres.tirelires.find((x) => x.id === 'neuve')!.openingBalances).toEqual([{ accountId: MAIN_ACCOUNT_ID, amount: 30000 }]);
  });
});
