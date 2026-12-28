// @vitest-environment jsdom
/**
 * Tests du codeur de #955 : sous « Où dort chaque tirelire ? », une tirelire placée sur plusieurs comptes.
 * Un projet vierge, l'assistant accepté jusqu'à son résumé : « Épargne de précaution » de l'exemple y est
 * sur le « Livret A » et le « Compte courant » (#899).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { alive, comptesOuDort, tirelirePlaceeSur, type Tirelire } from '@tirelire/core';
import { app, arriverAuxComptes, avancer, cliquer, fixerLeJour, ouvrirLApplication, projet, saisir, t, tous } from './ecran';

fixerLeJour('2026-09-06');

const NOM = 'Épargne de précaution';
const precaution = (): Tirelire => alive(app.assistantLedger.tirelires).find((e) => e.name === NOM)!;
const menu = (id: string) => document.querySelector<HTMLSelectElement>(`main [data-placement="${id}"] select`)!;
const options = (id: string) => [...menu(id).options].map((o) => t(o));
const choisie = (id: string) => t(menu(id).selectedOptions[0]);
const offerts = (e: Tirelire) => comptesOuDort(app.assistantLedger, e, app.asOf).map((a) => a.name);
const nomDuCompte = (id: string) => alive(app.assistantLedger.accounts).find((a) => a.id === id)!.name;
const choisir = async (id: string, texte: string) => saisir(menu(id), [...menu(id).options].find((o) => t(o) === texte)!.value);
const etat = (e: Tirelire) => JSON.parse(JSON.stringify({ placement: e.placement, openingBalances: e.openingBalances })) as unknown;

let id = '';
let origine: unknown;
let plusieurs = '';

beforeAll(async () => {
  await ouvrirLApplication();
  await arriverAuxComptes();
  for (let i = 0; i < 10 && !tous('main h3').some((h) => t(h) === 'Où dort chaque tirelire ?'); i++) await avancer();
  id = precaution().id;
  origine = etat(precaution());
  plusieurs = precaution().placement.map((p) => nomDuCompte(p.accountId)).join(' et ');
});

describe('[niveau 4] #955 · « Où dort chaque tirelire ? » et le placement sur plusieurs comptes', () => {
  it('1 : la ligne montre, choisie, une option qui nomme tous les comptes dans l’ordre du placement ; les autres sont celles d’aujourd’hui', () => {
    expect(precaution().placement.length).toBe(2);
    expect(choisie(id)).toBe(plusieurs);
    expect(options(id)).toEqual(['Peu importe', ...offerts(precaution()), plusieurs]);
  });

  it('3 : un seul compte ou « Peu importe » le remplace ; revenir à l’option de plusieurs rend le placement d’origine, parts comprises', async () => {
    const livret = nomDuCompte(precaution().placement[0]!.accountId);
    for (const choix of [livret, 'Peu importe']) {
      await choisir(id, choix);
      expect(choisie(id)).toBe(choix);
      expect(precaution().placement.length).toBe(choix === 'Peu importe' ? 0 : 1);
      expect(options(id)).toContain(plusieurs);
    }
    await choisir(id, plusieurs);
    expect(etat(precaution())).toEqual(origine);
    expect(choisie(id)).toBe(plusieurs);
  });

  it('4 : une tirelire sur un seul compte, ou sans placement, n’a pas d’option de plus ; un compte clos du placement est nommé', async () => {
    const autres = alive(app.assistantLedger.tirelires).filter((e) => new Set(e.placement.map((p) => p.accountId)).size < 2);
    expect(autres.length).toBeGreaterThan(0);
    for (const e of autres) expect(options(e.id).length).toBe(1 + offerts(e).length);
    const clos = alive(app.assistantLedger.accounts).find((a) => a.id === precaution().placement[0]!.accountId)!;
    app.assistantUpsert('accounts', { ...clos, activeTo: '2026-01-01' });
    await Promise.resolve();
    expect(choisie(id)).toBe(plusieurs);
    app.assistantUpsert('accounts', clos);
  });

  it('2 : valider après n’avoir rien changé au placement le laisse tel quel, parts comprises', async () => {
    expect(await cliquer('Valider mon budget')).toBe(true);
    expect(etat(projet().tirelires.find((e) => e.id === id)!)).toEqual(origine);
  });
});

describe('[niveau 4] #955 · 3 : le montant « Déjà de côté » d’une tirelire nouvelle revient avec le placement', () => {
  const nouvelle = { principalId: 'courant' };
  const e: Tirelire = {
    id: 't', name: 'T', openingDate: '2026-09-01',
    placement: [{ accountId: 'livret', share: { kind: 'fixed', amount: 100 } }, { accountId: 'courant', share: { kind: 'variable' } }],
    openingBalances: [{ accountId: 'livret', amount: 500 }],
  };
  it('sur le compte d’origine, pas sur le compte par défaut du placement ; une tirelire enregistrée ne le bouge pas', () => {
    const remplacee = tirelirePlaceeSur(e, 'autre', nouvelle);
    expect(tirelirePlaceeSur(remplacee, e, nouvelle).openingBalances).toEqual(e.openingBalances);
    const ailleurs = { ...e, openingBalances: [{ accountId: 'courant', amount: 500 }] };
    const suivie = tirelirePlaceeSur(ailleurs, 'autre', nouvelle);
    expect(tirelirePlaceeSur(suivie, ailleurs, nouvelle)).toEqual(ailleurs);
    expect(tirelirePlaceeSur(tirelirePlaceeSur(e, 'autre'), e)).toEqual(e);
  });
});
