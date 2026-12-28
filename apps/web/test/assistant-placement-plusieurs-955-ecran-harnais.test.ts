// @vitest-environment jsdom
// Harnais d'audit de #955 : sous « Où dort chaque tirelire ? », une tirelire placée sur plusieurs comptes.
// Un projet vierge, l'assistant accepté jusqu'à son résumé : « Épargne de précaution » de l'exemple y est
// sur le « Livret A » et le « Compte courant », avec une part fixe (#899, D108).
import { beforeAll, describe, expect, it } from 'vitest';
import { alive, comptesOuDort, tirelirePlaceeSur, type Tirelire } from '@tirelire/core';
import { app, arriverAuxComptes, avancer, cliquer, fixerLeJour, ouvrirLApplication, projet, rendu, saisir, t, tous } from './ecran';

fixerLeJour('2026-09-06');

const NOM = 'Épargne de précaution';
const LIBELLE = 'Livret A et Compte courant';
const precaution = (): Tirelire => alive(app.assistantLedger.tirelires).find((e) => e.name === NOM)!;
const menu = (id: string) => document.querySelector<HTMLSelectElement>(`main [data-placement="${id}"] select`)!;
const options = (id: string) => [...menu(id).options].map((o) => t(o));
const choisie = (id: string) => t(menu(id).selectedOptions[0]);
const offerts = (e: Tirelire) => comptesOuDort(app.assistantLedger, e, app.asOf).map((a) => a.name);
const compte = (nom: string) => alive(app.assistantLedger.accounts).find((a) => a.name === nom)!;
const choisir = async (id: string, texte: string) => saisir(menu(id), [...menu(id).options].find((o) => t(o) === texte)!.value);
const etat = (e: Tirelire) => JSON.parse(JSON.stringify({ placement: e.placement, openingBalances: e.openingBalances })) as { placement: Tirelire['placement'] };
const enregistree = (id: string) => etat(projet().tirelires.find((e) => e.id === id)!);

let id = '';
let origine: ReturnType<typeof etat>;

/** Le résumé de l'assistant sur un projet vierge, sans avoir touché à rien. */
async function auResume(): Promise<void> {
  await ouvrirLApplication();
  await arriverAuxComptes();
  for (let i = 0; i < 10 && !tous('main h3').some((h) => t(h) === 'Où dort chaque tirelire ?'); i++) await avancer();
  id = precaution().id;
  origine = etat(precaution());
}

describe('#955 · « Où dort chaque tirelire ? » sans rien toucher au placement', () => {
  beforeAll(auResume);

  it('[niveau 2] 1 : la ligne montre, choisie, une option qui nomme tous les comptes ; les autres sont celles d’aujourd’hui', () => {
    expect(choisie(id)).toBe(LIBELLE);
    expect(options(id)).toEqual(['Peu importe', ...offerts(precaution()), LIBELLE]);
  });

  it('[niveau 0] 2 : valider sans rien toucher enregistre le placement tel quel, parts comprises', async () => {
    // Le cas porte bien des parts : deux comptes, dont une part fixe.
    expect(origine.placement.map((p) => p.share.kind).sort()).toEqual(['fixed', 'variable']);
    expect(await cliquer('Valider mon budget')).toBe(true);
    expect(enregistree(id)).toEqual(origine);
  });
});

describe('#955 · « Où dort chaque tirelire ? » après un autre choix', () => {
  beforeAll(auResume);

  it('[niveau 0] 3 : un seul compte ou « Peu importe » le remplace ; revenir à l’option de plusieurs, puis valider, rend le placement d’origine', async () => {
    for (const choix of ['Livret A', 'Peu importe', 'Compte courant']) {
      await choisir(id, choix);
      expect(choisie(id)).toBe(choix);
      expect(precaution().placement.map((p) => p.accountId)).toEqual(choix === 'Peu importe' ? [] : [compte(choix).id]);
      expect(options(id)).toContain(LIBELLE);
    }
    await choisir(id, LIBELLE);
    expect(choisie(id)).toBe(LIBELLE);
    expect(etat(precaution())).toEqual(origine);
    expect(await cliquer('Valider mon budget')).toBe(true);
    expect(enregistree(id)).toEqual(origine);
  });
});

describe('#955 · ce que la ligne nomme', () => {
  beforeAll(auResume);

  it('[niveau 2] 1 : les comptes sont nommés dans l’ordre du placement', async () => {
    const e = precaution();
    app.assistantUpsert('tirelires', { ...e, placement: [...e.placement].reverse() });
    await rendu();
    expect(choisie(id)).toBe('Compte courant et Livret A');
    app.assistantUpsert('tirelires', e);
    await rendu();
  });

  it('[niveau 2] 4 : une tirelire sur un seul compte, ou sans placement, n’a pas d’option de plus', () => {
    const autres = alive(app.assistantLedger.tirelires).filter((e) => new Set(e.placement.map((p) => p.accountId)).size < 2);
    expect(autres.some((e) => e.placement.length === 1)).toBe(true);
    for (const e of autres) {
      expect(options(e.id)).toEqual(['Peu importe', ...offerts(e)]);
      expect(choisie(e.id)).toBe(e.placement.length ? alive(app.assistantLedger.accounts).find((a) => a.id === e.placement[0]!.accountId)!.name : 'Peu importe');
    }
  });

  it('[niveau 2] 4 : un compte clos du placement, que le menu n’offre plus seul, est nommé quand même', async () => {
    const e = precaution();
    // Le « Livret A » en second : le menu garde offert le compte de la première part, pas celui-ci.
    app.assistantUpsert('tirelires', { ...e, placement: [...e.placement].reverse() });
    app.assistantUpsert('accounts', { ...compte('Livret A'), activeTo: '2026-01-01' });
    await rendu();
    expect(options(id)).not.toContain('Livret A');
    expect(choisie(id)).toBe('Compte courant et Livret A');
  });
});

describe('#955 · 3 : le montant « Déjà de côté » d’une tirelire nouvelle revient avec le placement', () => {
  it('[niveau 0] sur le compte d’origine, pas sur le compte par défaut du placement ; une tirelire enregistrée ne le bouge pas', () => {
    const nouvelle = { principalId: 'courant' };
    const e: Tirelire = {
      id: 't', name: 'T', openingDate: '2026-09-01',
      placement: [{ accountId: 'livret', share: { kind: 'fixed', amount: 100 } }, { accountId: 'courant', share: { kind: 'variable' } }],
      openingBalances: [{ accountId: 'livret', amount: 500 }],
    };
    const remplacee = tirelirePlaceeSur(e, 'autre', nouvelle);
    expect(tirelirePlaceeSur(remplacee, e, nouvelle)).toEqual(e);
    const ailleurs = { ...e, openingBalances: [{ accountId: 'courant', amount: 500 }] };
    const suivie = tirelirePlaceeSur(ailleurs, 'autre', nouvelle);
    expect(suivie.openingBalances).toEqual([{ accountId: 'autre', amount: 500 }]);
    expect(tirelirePlaceeSur(suivie, ailleurs, nouvelle)).toEqual(ailleurs);
    expect(tirelirePlaceeSur(tirelirePlaceeSur(e, 'autre'), e)).toEqual(e);
  });
});
