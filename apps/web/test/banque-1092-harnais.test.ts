// @vitest-environment jsdom
// Harnais d'audit de #1092 : le journal à l'écran de la banque, monté comme dans l'APK.
// Tests du codeur retenus par l'auditeur ; les numéros sont ceux du « Fait quand ». Tout y est inventé (D84).
import { beforeEach, describe, expect, it } from 'vitest';
import { app, attendre, presser, rendu, t } from './ecran';
import { accepter, allerALaBanque, banque, BanqueSimulee, bouton, geste, ici, ouvrir, pret, renseigner, rouvrirLApplication } from './banque-1004';

const journal = () => document.querySelector<HTMLDetailsElement>('main [data-journal-de-la-banque]')!;
const texte = () => journal().querySelector('pre')?.textContent;
const dit = () => t(journal().querySelector('[role="status"]'));
const le = (nom: string) => [...journal().querySelectorAll('button')].find((b) => t(b) === nom)!;
const presse = (writeText: ((x: string) => Promise<void>) | undefined) => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: writeText && { writeText } });

describe('[niveau 2] #1092 · le journal à l’écran', () => {
  beforeEach(() => ouvrir());

  it('1. replié en bas ; vide, il dit ce qui le remplit ; un refus s’y montre, se copie tel quel, et s’efface', async () => {
    await renseigner();
    await accepter();
    expect(journal().open).toBe(false);
    expect(journal().nextElementSibling).toBeNull();
    expect(t(journal())).toContain('Aucun échange pour l’instant');
    banque.interception = () => BanqueSimulee.erreur('ASPSP_ERROR', 400);
    await presser(bouton('Voir les banques')!);
    await attendre(() => ici().includes('ASPSP_ERROR') && !!texte(), 'le refus');
    expect(texte()).toMatch(/· la liste des banques\n[^]*error : ASPSP_ERROR/);
    const copies: string[] = [];
    presse(async (x) => void copies.push(x));
    await presser(le('Copier'));
    await attendre(() => dit() === 'Journal copié.', 'la copie');
    expect(copies).toEqual([texte()]);
    presse(undefined);
    await presser(le('Copier'));
    await attendre(() => dit().includes('Rien n’a été copié'), 'l’échec dit');
    expect(window.getSelection()!.toString()).toBe(texte());
    await presser(le('Effacer'));
    await attendre(() => dit() === 'Journal effacé.', 'l’effacement');
    expect([texte(), app.store.getLocal('banque-journal')]).toEqual([undefined, undefined]);
  });

  it('[niveau 1] 7. il se garde d’une ouverture à l’autre ; « Tout retirer » et « Tout effacer » l’emportent', async () => {
    await pret();
    const avant = texte();
    expect(avant).toContain('accounts : 1 compte');
    await app.ecrireMaintenant();
    await rouvrirLApplication();
    await allerALaBanque();
    expect(texte()).toBe(avant);
    await geste('Tout retirer', 'C’est effacé de cet appareil');
    expect(app.store.getLocal('banque-journal')).toBeUndefined();
    await ouvrir();
    await pret();
    await app.eraseAll();
    await rendu();
    expect(app.store.getLocal('banque-journal')).toBeUndefined();
  });
});
