// @vitest-environment jsdom
// Tests du codeur de #1004, au niveau 4 : ce qui reste, ou non, d'un retour, d'une acceptation et d'un lien. Android et la
// banque sont simulés, tout y est inventé (D84).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bankReturnServed, LedgerStore, markBankReturnServed, type BankName } from '@tirelire/core';
import { app, attendre, pause, saisir } from './ecran';
import { toutGarde } from './garde';
import { adresseDuLien } from '../src/lib/pageDeRetour';
import { accepter, allerALaBanque, banque, bouton, champ, demander, geste, ici, lien, lienDe, natifs, NOM, ouvrir, ouvertes, pret, renseigner, RETOUR, rouvrirLApplication } from './banque-1004';

const AUTRE: BankName = { name: 'Autre banque', country: 'FR' };
const accords = () => app.banque.reglage?.banks.map((b) => b.name) ?? [];
async function demanderA(nom: string): Promise<string> {
  await geste('Voir les banques', 'Nom de la banque');
  await geste(nom, 'Avant d’aller chez');
  await geste('Aller chez', 's’est ouverte dans votre navigateur');
  return lienDe(banque.retour());
}
async function finir(l: string): Promise<void> {
  await lien(l);
  await attendre(() => ici().includes('Vous revenez de'), 'le retour');
  await geste('Finir l’accord', 'a donné son accord');
}
async function changerLAdresse(adresse: string): Promise<void> {
  await geste('Modifier', 'Enregistrer ne fait rien partir');
  await saisir(champ('Adresse de retour'), adresse);
  await geste('Enregistrer', 'C’est enregistré.');
}

beforeEach(() => ouvrir());
afterEach(() => vi.unstubAllGlobals());

describe('[niveau 4] #1004 · ce qui reste d’un retour', () => {
  it('17. « Tout effacer » efface le retour qui attendait, à l’écran et en mémoire', async () => {
    await renseigner();
    await accepter();
    await demander();
    await lien(lienDe(banque.retour()));
    await attendre(() => ici().includes('Vous revenez de'), 'le retour');
    const n = natifs.length;
    await app.eraseAll();
    app.go('bank');
    await pause(60);
    expect(app.banque.retour).toBeUndefined();
    expect(ici()).not.toContain('Vous revenez de');
    expect(bouton('Finir l’accord')).toBeUndefined();
    await expect(app.banque.finirLeRetour()).rejects.toThrow('déjà servi');
    expect(natifs).toHaveLength(n);
  });

  it('9. deux accords, l’application rouverte : ni le premier lien ni le second ne disent ni ne font rien', async () => {
    await renseigner();
    await accepter();
    const premier = await demanderA(NOM);
    await finir(premier);
    const second = await demanderA(AUTRE.name);
    await finir(second);
    expect(accords()).toEqual([NOM, AUTRE.name]);
    const n = natifs.length;
    for (const l of [premier, second]) {
      await rouvrirLApplication();
      const vue = app.view;
      await lien(l);
      await pause(60);
      expect(app.view).toBe(vue);
      expect(app.banque.retour).toBeUndefined();
    }
    expect(natifs).toHaveLength(n);
    expect(JSON.stringify(toutGarde())).not.toContain('retour.invalid/tirelire?state');
  });

  it('9. une demande refaite clôt le retour de celle d’avant : son lien ne dit plus rien', async () => {
    await renseigner();
    await accepter();
    const premier = await demanderA(NOM);
    await lien(premier);
    await attendre(() => ici().includes('Vous revenez de'), 'le retour');
    await geste('Refaire la demande', 'Avant d’aller chez');
    await geste('Aller chez', 's’est ouverte dans votre navigateur');
    expect(ouvertes).toHaveLength(2);
    await rouvrirLApplication();
    await lien(premier);
    await pause(60);
    expect(app.banque.retour).toBeUndefined();
    await finir(lienDe(banque.retour()));
  });

  it('9. les empreintes gardées sont bornées, et aucune adresse ne se garde', async () => {
    const store = await LedgerStore.create();
    const adresses = Array.from({ length: 25 }, (_, i) => `${RETOUR}?state=${i}&code=c`);
    for (const a of adresses) await markBankReturnServed(store, a);
    const servies = await Promise.all(adresses.map((a) => bankReturnServed(store, a)));
    expect(servies).toEqual(adresses.map((_, i) => i >= 5));
    expect(JSON.stringify(store.instanceState())).not.toContain('retour.invalid');
  });

  it('16. retirer une banque laisse le retour d’une autre ; retirer celle du retour l’efface', async () => {
    await pret();
    const autre = await demanderA(AUTRE.name);
    await lien(autre);
    await attendre(() => ici().includes(`Vous revenez de ${AUTRE.name}`), 'le retour');
    await geste('Retirer cette banque', 'C’est effacé de cet appareil');
    expect(accords()).toEqual([]);
    expect(ici()).toContain(`Vous revenez de ${AUTRE.name}`);
    await geste('Abandonner', 'C’est effacé de cet appareil');
    expect(app.banque.retour).toBeUndefined();
    await rouvrirLApplication();
    await lien(autre);
    await pause(60);
    expect(app.banque.retour).toBeUndefined();
  });
});

describe('[niveau 4] #1004 · l’acceptation ne vaut que pour le site qu’elle a nommé', () => {
  it('6. une adresse d’un autre site redemande l’acceptation, et rien ne part avant', async () => {
    await renseigner();
    await accepter();
    await changerLAdresse(`${RETOUR}/banque.html`); // le même site
    expect(app.banque.reglage?.accepted).toBe(true);
    await changerLAdresse('https://ailleurs.invalid/banque.html');
    expect(ici()).toContain('ailleurs.invalid, verra passer le code');
    expect(bouton('Voir les banques')).toBeUndefined();
    await expect(app.banque.lister('FR')).rejects.toThrow('rien n’est parti');
    expect(natifs).toHaveLength(0);
    await accepter();
    await geste('Voir les banques', 'Nom de la banque');
  });

  it('6, 16. sans la nouvelle acceptation, « Tout retirer » efface tout, sans requête, et dit l’accord qui reste', async () => {
    await pret();
    await changerLAdresse('https://ailleurs.invalid/banque.html');
    const n = natifs.length;
    const demandes: string[] = [];
    window.confirm = (m) => !!demandes.push(m ?? '');
    await geste('Tout retirer', `L’accord reste à retirer chez Enable Banking ou à la banque (${NOM}).`);
    expect(demandes[0]).not.toContain('sera demandée');
    expect(natifs).toHaveLength(n);
    expect(app.banque.reglage).toBeUndefined();
    await rouvrirLApplication();
    await allerALaBanque();
    expect(ici()).toContain('Mettre en place');
  });
});

describe('[niveau 4] #1004 · le lien du bouton', () => {
  it('9. se lit sur une WebView dont `URL` ne voit pas d’hôte dans `tirelire://`', () => {
    const adresse = `${RETOUR}?state=a%20b&code=c+d#x`;
    vi.stubGlobal('URL', class { hostname = ''; pathname = '//banque'; protocol = 'tirelire:'; });
    expect(adresseDuLien(lienDe(adresse))).toBe(adresse);
    expect(adresseDuLien('tirelire://banque')).toBe('');
    for (const l of ['tirelire://banques?adresse=x', 'tirelire://autre?adresse=x', 'tirelire:banque?adresse=x', `https://banque?adresse=x`, '']) expect(adresseDuLien(l), l).toBeUndefined();
  });
});
