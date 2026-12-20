// @vitest-environment jsdom
/**
 * #483 — le solde initial d'une tirelire se saisit par compte : le formulaire de l'écran Tirelires et la
 * carte (points 3 et 4), l'application montée sous jsdom (`ecran.ts`). Tests du codeur, tous de niveau 4.
 * Données inventées (D84).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { alive, MAIN_ACCOUNT_ID, type Tirelire } from '@tirelire/core';
import { app, cliquer, ecran, ouvrirLApplication, presser, projet, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';

const LIVRET = 'acc-livret-483';

async function ouvrir(): Promise<void> {
  expect(await ecran('Tirelires')).toBe(true);
}

/** Une base avec un livret et une tirelire placée sur lui, de ce solde initial. */
async function decor(openingBalances: Tirelire['openingBalances']): Promise<void> {
  await ouvrirLApplication();
  app.upsert('accounts', { id: LIVRET, name: 'Livret bleu', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' });
  app.upsert('tirelires', { id: 't-483', name: 'Réserve', placement: [{ accountId: LIVRET, share: { kind: 'variable' } }], openingBalances, openingDate: '2026-01-01' });
  await rouvrirLApplication();
  await ouvrir();
}

const carte = () => tous('main .card.tirelire').find((c) => (c.querySelector('input.nom') as HTMLInputElement).value === 'Réserve')!;
const enregistree = () => alive(projet().tirelires).find((x) => x.id === 't-483')!;

async function modifier(): Promise<HTMLFormElement> {
  const b = tous<HTMLButtonElement>('button', carte()).find((x) => t(x) === 'Modifier');
  expect(b, 'pas de bouton « Modifier » sur la carte').toBeDefined();
  await presser(b!);
  return document.querySelector('main form.edit') as HTMLFormElement;
}

const lignes = (f: HTMLFormElement) => tous('.solde-initial > .grid', f).map((g) => ({ compte: (g.querySelector('select') as HTMLSelectElement).value, montant: (g.querySelector('input') as HTMLInputElement).value }));

async function enregistrer(f: HTMLFormElement): Promise<void> {
  f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await rendu();
}

describe('[niveau 4] #483 · 3 — le formulaire d’une tirelire montre son solde initial en lignes, compte par compte', () => {
  beforeEach(async () => {
    await decor([]);
  });

  it('sans solde initial, une ligne sur le compte par défaut : le seul compte du placement', async () => {
    expect(lignes(await modifier())).toEqual([{ compte: LIVRET, montant: '0,00' }]);
  });

  it('une ligne ajoutée pour un autre compte s’enregistre, et se relit telle quelle en rouvrant le formulaire', async () => {
    let f = await modifier();
    await saisir(f.querySelector('.solde-initial > .grid input') as HTMLInputElement, '400,00');
    await cliquer('Ajouter un compte au solde initial');
    const derniere = tous('.solde-initial > .grid', f).at(-1)!;
    await saisir(derniere.querySelector('select') as HTMLSelectElement, MAIN_ACCOUNT_ID);
    await saisir(derniere.querySelector('input') as HTMLInputElement, '50,00');
    await enregistrer(f);
    expect(enregistree().openingBalances).toEqual([{ accountId: LIVRET, amount: 40000 }, { accountId: MAIN_ACCOUNT_ID, amount: 5000 }]);
    await rouvrirLApplication();
    await ouvrir();
    f = await modifier();
    expect(lignes(f)).toEqual([{ compte: LIVRET, montant: '400,00' }, { compte: MAIN_ACCOUNT_ID, montant: '50,00' }]);
  });

  it('refuse, en le disant, une ligne sans compte, deux lignes sur le même compte et un montant illisible ; une ligne à 0,00 € ne s’enregistre pas', async () => {
    const f = await modifier();
    await cliquer('Ajouter un compte au solde initial');
    await enregistrer(f);
    expect(t(f.querySelector('.err'))).toMatch(/vise un compte/);
    const derniere = tous('.solde-initial > .grid', f).at(-1)!;
    await saisir(derniere.querySelector('select') as HTMLSelectElement, LIVRET);
    await enregistrer(f);
    expect(t(f.querySelector('.err'))).toMatch(/même compte/);
    await saisir(derniere.querySelector('select') as HTMLSelectElement, MAIN_ACCOUNT_ID);
    await saisir(derniere.querySelector('input') as HTMLInputElement, 'beaucoup');
    await enregistrer(f);
    expect(t(f.querySelector('.err'))).toMatch(/invalide/);
    expect(enregistree().openingBalances).toEqual([]);
    await saisir(derniere.querySelector('input') as HTMLInputElement, '12,00');
    await enregistrer(f);
    expect(enregistree().openingBalances, 'la ligne à 0,00 € du livret ne s’enregistre pas').toEqual([{ accountId: MAIN_ACCOUNT_ID, amount: 1200 }]);
  });

  it('chaque ligne se retire', async () => {
    const f = await modifier();
    await presser(tous<HTMLButtonElement>('.solde-initial > .grid button', f)[0]!);
    expect(lignes(f)).toEqual([]);
  });
});

describe('[niveau 4] #483 · 4 — la carte montre la somme du solde initial', () => {
  it('sur un seul compte au plus, le montant saisi s’écrit sur ce compte, ou sur le compte par défaut', async () => {
    await decor([]);
    const champ = () => carte().querySelector('.deja input') as HTMLInputElement;
    await saisir(champ(), '30,00');
    expect(enregistree().openingBalances).toEqual([{ accountId: LIVRET, amount: 3000 }]);
    await saisir(champ(), '-5,00');
    expect(enregistree().openingBalances, 'un montant négatif est refusé').toEqual([{ accountId: LIVRET, amount: 3000 }]);
    await saisir(champ(), '0');
    expect(enregistree().openingBalances).toEqual([]);
  });

  it('sur plusieurs comptes, la carte montre la somme sans la laisser modifier, et dit où elle se modifie', async () => {
    await decor([{ accountId: LIVRET, amount: 40000 }, { accountId: MAIN_ACCOUNT_ID, amount: 5000 }]);
    const champ = carte().querySelector('.deja input') as HTMLInputElement;
    expect(champ.value).toBe('450,00');
    expect(champ.readOnly).toBe(true);
    expect(t(carte())).toMatch(/se modifie par le formulaire de la tirelire/);
  });
});
