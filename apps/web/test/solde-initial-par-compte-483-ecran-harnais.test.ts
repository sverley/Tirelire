// @vitest-environment jsdom
/**
 * Harnais d'audit de #483 — le solde initial d'une tirelire se saisit par compte (interface).
 * L'application montée sous jsdom (`ecran.ts`), sans navigateur : le formulaire de l'écran Tirelires et
 * la carte (points 3 et 4), la validation de l'assistant (point 5), la différence qu'il montre
 * (point 7), la tirelire enregistrée que l'assistant ne déplace pas (point 5 bis). Niveaux : 2 pour les
 * points 3, 4, 5 et 5 bis (des règles, l'usage restant possible) ; 3 pour le point 7 (le résultat reste
 * juste, moins lisible). Écrit par le codeur, sauf le point 5, et retenu par l'auditeur. Données inventées (D84).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { alive, euros, exampleLedger, LedgerStore, MAIN_ACCOUNT_ID, type Ledger, type LedgerKey, type Tirelire } from '@tirelire/core';
import { ecrire, montrer, nouveauBrouillon, preparerValidation, retirer, tirelireEnregistree, valider } from '../src/lib/brouillon';
import { SectionComptes } from '../src/lib/sectionComptes.svelte';
import { direDifference } from '../src/lib/differenceAssistant';
import { app, arriverAuxComptes, avancer, cliquer, ecran, etape, ouvrirLApplication, presser, projet, rendu, rouvrirAuxComptes, rouvrirLApplication, saisir, t, tous, validerTelQuel } from './ecran';

const LIVRET = 'acc-livret-483';

/** Le sélecteur « Où dort chaque tirelire ? » de la tirelire nommée. */
const selecteurDe = (nom: string) =>
  tous('main .card').find((c) => t(c.querySelector('.label')) === nom)?.querySelector('select') as HTMLSelectElement | undefined;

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

describe('[niveau 2] #483 · 3 — le formulaire d’une tirelire montre son solde initial en lignes, compte par compte', () => {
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

describe('[niveau 2] #483 · 4 — la carte montre la somme du solde initial', () => {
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

describe('[niveau 2] #483 · 5 — à sa validation, l’assistant pose « Déjà de côté » sur le compte par défaut du placement qu’il a préparé', () => {
  it('placée sur le Livret A, la tirelire a son solde initial sur lui ; « Peu importe », sur le compte principal', async () => {
    await ouvrirLApplication();
    await arriverAuxComptes();
    await etape('Pas tous les mois');
    const deja = (nom: string) => tous('main .card.tirelire').find((x) => (x.querySelector('.ligne-tirelire input.nom') as HTMLInputElement | null)?.value === nom)?.querySelector('.deja input') as HTMLInputElement;
    await saisir(deja('Vacances'), '500,00');
    await saisir(deja('Taxe foncière'), '900,00');
    await etape('Résumé');
    const placer = async (nom: string, compte: string) => {
      const sel = tous('main .card').find((c) => t(c.querySelector('.label strong')) === nom && c.querySelector('select'))?.querySelector('select') as HTMLSelectElement;
      const option = [...sel.options].find((o) => t(o) === compte);
      expect(option, `pas de placement « ${compte} » pour ${nom}`).toBeTruthy();
      await saisir(sel, option!.value);
    };
    await placer('Vacances', 'Peu importe');
    // Taxe foncière part du Livret A, passe par « Peu importe » et y revient : le montant suit chaque fois.
    await placer('Taxe foncière', 'Peu importe');
    await placer('Taxe foncière', 'Livret A');
    expect(await cliquer('Valider mon budget')).toBe(true);
    const p = projet();
    const livretA = alive(p.accounts).find((a) => a.name === 'Livret A')!.id;
    const ouverture = (nom: string) => alive(p.tirelires).find((e) => e.name === nom)!.openingBalances;
    expect(ouverture('Vacances')).toEqual([{ accountId: MAIN_ACCOUNT_ID, amount: euros(500) }]);
    expect(ouverture('Taxe foncière')).toEqual([{ accountId: livretA, amount: euros(900) }]);
  });
});

describe('[niveau 3] #483 · 7 — la différence de l’assistant dit le solde de départ en euros, avec le nom de chaque compte', () => {
  it('et non un texte brut', async () => {
    const SQL = await initSqlJs();
    const L = 'livret';
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'test' });
    s.upsert('accounts', { id: L, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2026-09-01' });
    s.upsert('tirelires', { id: 't', name: 'Vacances', placement: [], openingBalances: [{ accountId: L, amount: 40000 }], openingDate: '2026-09-01' });
    const avant = s.load();
    const b = nouveauBrouillon(avant);
    ecrire(b, 'tirelires', { ...avant.tirelires.find((x) => x.id === 't')!, openingBalances: [{ accountId: L, amount: 40000 }, { accountId: MAIN_ACCOUNT_ID, amount: 5000 }] });
    const { difference } = preparerValidation(avant, b);
    const nommer = (l: Ledger) => (_prop: string, id: string) => l.accounts.find((a) => a.id === id)?.name;
    const detail = direDifference(difference, [], nommer(avant)).parties.find((x) => x.nom === 'Tirelires')!.modifications[0]!.detail!.replace(/\s/g, ' ');
    expect(detail).toMatch(/solde de départ : 400,00 € sur Livret A → 400,00 € sur Livret A, 50,00 € sur Compte principal/);
  });
});

describe('[niveau 2] #483 · 5 bis — le solde initial d’une tirelire enregistrée reste sur ses comptes quand l’assistant change son placement ou retire un compte', () => {
  it('Vacances, enregistrée avec 400 € sur le livret, passe à « Peu importe » : ses 400 € restent sur le livret', async () => {
    await ouvrirLApplication();
    await arriverAuxComptes();
    await validerTelQuel();
    const avant = alive(projet().tirelires).find((x) => x.name === 'Vacances')!;
    const livret = avant.placement[0]!.accountId;
    expect(livret).not.toBe(MAIN_ACCOUNT_ID);
    expect(avant.openingBalances).toEqual([{ accountId: livret, amount: 40000 }]);

    await rouvrirAuxComptes();
    for (let i = 0; i < 14 && !selecteurDe('Vacances'); i++) await avancer();
    await saisir(selecteurDe('Vacances')!, '');
    await validerTelQuel();
    const apres = alive(projet().tirelires).find((x) => x.id === avant.id)!;
    expect(apres.placement).toEqual([]);
    expect(apres.openingBalances).toEqual([{ accountId: livret, amount: 40000 }]);
  });

  it('l’assistant retire le livret : la tirelire enregistrée garde son montant sur le livret, celle qu’il crée passe au compte principal', async () => {
    const s = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 't' });
    const l = exampleLedger();
    for (const k of ['accounts', 'tirelires', 'needs', 'categories', 'plannedFlows'] as const) for (const r of l[k]) s.upsert(k, r as never);
    const projet = s.load();
    const b = nouveauBrouillon(projet);
    const livret = 'acc-livret';
    ecrire(b, 'tirelires', { id: 'neuve', name: 'Neuve', placement: [{ accountId: livret, share: { kind: 'variable' } }], openingBalances: [{ accountId: livret, amount: 30000 }], openingDate: '2026-08-28', rollover: [{ mode: 'none' }] });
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
