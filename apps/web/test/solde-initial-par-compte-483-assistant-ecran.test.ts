// @vitest-environment jsdom
/**
 * #483 · 5 — tests du codeur, tous de niveau 4 : dans l'assistant rouvert sur un projet existant, une
 * tirelire enregistrée dont l'assistant change le placement garde son solde initial sur son compte
 * (porteur, 20/12) ; l'écart avec le placement voulu se lit au suivi (D38). L'application est montée
 * sous jsdom (`ecran.ts`).
 */
import { describe, expect, it } from 'vitest';
import { alive, MAIN_ACCOUNT_ID } from '@tirelire/core';
import { arriverAuxComptes, avancer, ouvrirLApplication, projet, rouvrirAuxComptes, saisir, t, tous, validerTelQuel } from './ecran';

/** Le sélecteur « Où dort chaque tirelire ? » de la tirelire nommée. */
const selecteurDe = (nom: string) =>
  tous('main .card').find((c) => t(c.querySelector('.label')) === nom)?.querySelector('select') as HTMLSelectElement | undefined;

describe('[niveau 4] #483 · 5 — l’assistant qui change le placement d’une tirelire enregistrée ne déplace pas son solde initial', () => {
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
});
