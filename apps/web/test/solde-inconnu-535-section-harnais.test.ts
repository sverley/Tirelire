/**
 * Harnais d'audit de #535, point 2 — saisir, ou laisser vide : la section des comptes, la même dans
 * l'écran Comptes et dans l'assistant (D94), laisse un solde vide non saisi, enregistre 0 comme un
 * solde saisi, retire le solde et sa date quand on le vide, et date le premier solde saisi du début
 * de la période. Sans navigateur, sur la classe de la section.
 *
 * Les tests du codeur, repris tels quels de `solde-inconnu-535-section.test.ts`. Niveau 1 (D83) : un
 * solde laissé vide qui deviendrait 0 serait une hypothèse (principe 1.3), et aucun champ ne devient
 * obligatoire (I4). Le reste du harnais : `solde-inconnu-535-harnais.test.ts` (les écrans) et
 * `packages/core/test/solde-inconnu-535-harnais.test.ts` (le cœur).
 */
import { describe, expect, it } from 'vitest';
import { MAIN_ACCOUNT_ID, defaultMainAccount, emptyLedger, hasOpeningBalance, type Account, type Ledger, type LedgerKey } from '@tirelire/core';

// La section Comptes est un module à runes : hors du compilateur Svelte, son `$state` est une valeur simple.
(globalThis as unknown as { $state: <T>(v: T) => T }).$state = (v) => v;
const { SectionComptes } = await import('../src/lib/sectionComptes.svelte');

const DEBUT = '2026-06-01';

function section(comptes: Account[] = []) {
  const ledger: Ledger = { ...emptyLedger({ periodStartDay: 1 }), accounts: [defaultMainAccount(), ...comptes] };
  let n = 0;
  const s = new SectionComptes({
    get ledger() {
      return ledger;
    },
    upsert: <K extends LedgerKey>(key: K, row: Ledger[K][number]) => {
      const t = ledger[key] as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === (row as { id: string }).id);
      if (i >= 0) t[i] = row as { id: string };
      else t.push(row as { id: string });
    },
    remove: () => undefined,
    newId: () => `acc-${++n}`,
    asOf: '2026-06-15',
    periodStart: () => DEBUT,
    mainAccountId: () => MAIN_ACCOUNT_ID,
    coussin: 0,
    setCoussin: () => undefined,
  });
  const compte = (id: string) => ledger.accounts.find((a) => a.id === id)!;
  return { s, ledger, compte };
}

describe('[niveau 1] #535 · point 2. saisir, ou laisser vide', () => {
  it('[niveau 1] un compte ajouté avec un solde laissé vide n’a ni solde initial ni date', () => {
    const { s, ledger } = section();
    s.saisie = { name: 'Livret', kind: 'epargne', balance: '' };
    s.ajouter();
    const a = ledger.accounts.find((x) => x.name === 'Livret')!;
    expect(hasOpeningBalance(a)).toBe(false);
    expect('openingBalance' in a || 'openingDate' in a).toBe(false);
  });

  it('[niveau 1] un compte ajouté avec 0 a un solde saisi de 0, au début de la période', () => {
    const { s, ledger } = section();
    s.saisie = { name: 'Livret', kind: 'epargne', balance: '0' };
    s.ajouter();
    const a = ledger.accounts.find((x) => x.name === 'Livret')!;
    expect(a.openingBalance).toBe(0);
    expect(a.openingDate).toBe(DEBUT);
  });

  it('[niveau 1] le compte principal naît sans solde ; un solde saisi sur sa ligne lui donne le début de la période', () => {
    const { s, compte } = section();
    expect(hasOpeningBalance(compte(MAIN_ACCOUNT_ID))).toBe(false);
    s.editAccountBalance(compte(MAIN_ACCOUNT_ID), '1 200,00');
    expect(compte(MAIN_ACCOUNT_ID)).toMatchObject({ openingBalance: 120000, openingDate: DEBUT });
  });

  it('[niveau 1] saisir 0 sur la ligne d’un compte sans solde le rend saisi, à la date du début de la période', () => {
    const { s, compte } = section([{ id: 'acc-l', name: 'Livret', kind: 'epargne' }]);
    s.editAccountBalance(compte('acc-l'), '0');
    expect(compte('acc-l')).toMatchObject({ openingBalance: 0, openingDate: DEBUT });
  });

  it('[niveau 1] vider le solde d’un compte qui en avait un le rend non saisi, sans date ; une date déjà posée n’est pas retouchée par un nouveau montant', () => {
    const { s, compte } = section([{ id: 'acc-l', name: 'Livret', kind: 'epargne', openingBalance: 5000, openingDate: '2025-12-31' }]);
    s.editAccountBalance(compte('acc-l'), '75,00');
    expect(compte('acc-l')).toMatchObject({ openingBalance: 7500, openingDate: '2025-12-31' });
    s.editAccountBalance(compte('acc-l'), '  ');
    expect(hasOpeningBalance(compte('acc-l'))).toBe(false);
    expect('openingBalance' in compte('acc-l') || 'openingDate' in compte('acc-l')).toBe(false);
  });
});
