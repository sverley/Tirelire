// @vitest-environment jsdom
/**
 * #927, la passkey dans le groupe, sans navigateur : elle y entre dès que la page l'a, la liste et l'annonce la montrent, radier demande ce qu'un appareil peut encore
 * donner, et refaire la protection propose de radier l'ancienne. Chaque titre dit le point du « Fait quand ». Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findByPasskey, memberList, relaySync } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, rendu, rouvrirLApplication } from './ecran';
import { bouton, confirmer, inviterPar, lire, page, presser } from './groupeDEssai';
import { categorie, deuxJeux } from './jeuxDEssai';
import { fenetre, passkeys } from './passkeyDEssai';
import { carte, cocher, entrerDAilleurs, nature, prete, secretTire } from './passkey927';
import { appuyer, chaqueTestSurUnAppareilNeuf, ouverte, proteger, taper } from './protectionDEssai';
import { RELAIS, relais } from './salonDEssai';
import { appuyerIci, ecouler, refaire, refaireParLeCodeSeul, remettreLHeure } from './verrouillerDEssai';

chaqueTestSurUnAppareilNeuf();
afterEach(remettreLHeure);
let code = '';
beforeEach(async () => {
  await ouvrirLApplication('/', 'auVerrou');
  code = await proteger();
  categorie('ici');
});

/** Le jeu ouvert passe par le relais, et la passkey d'ici y est. */
async function relie(attendu = true) {
  app.switchTab('more');
  app.go('sync');
  await rendu();
  await inviterPar(RELAIS.url);
  await presser('Annuler l’invitation');
  if (attendu) await prete();
}
const synchroniser = async () => {
  await presser('Synchroniser maintenant');
  await attendre(() => !!bouton('Synchroniser maintenant') && !bouton('Synchroniser maintenant')!.disabled, 'la fin');
};
/** Confirme par le code : la fenêtre de la passkey, qui s'ouvre d'elle-même, est annulée. `ouvre` : le bouton qui mène à la confirmation. */
async function parLeCode(ouvre: string, avec = code) {
  fenetre.donner = 'annule';
  await presser(ouvre);
  await confirmer(avec);
  fenetre.donner = 'secret';
}
const trouves = async (n = 0) => (await findByPasskey(secretTire(n), RELAIS.url)).datasets.map((d) => [d.dataset, d.effect]);

describe('[niveau 4] #927 · la passkey d’ici entre dans le groupe', () => {
  it('1, 2 · relié après l’ouverture, sans geste : un appareil neuf y entrerait ; l’écran le dit, et que ce n’est pas une sauvegarde', async () => {
    await relie();
    expect([await trouves(), carte()]).toEqual([[[app.store.datasetId, 'join']], 'prete']);
    expect(page()).toMatch(/sans approbation\. Qui a cette passkey le peut aussi\. Ce n’est pas une sauvegarde/);
  });

  it('1, 2 · ouverte par le code, la passkey n’y entre pas ; l’écran le dit ; la donner la fait entrer', async () => {
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    await relie(false);
    expect([carte(), nature('passkey')]).toEqual(['attend', []]);
    await presser('Donner ma passkey');
    await prete();
    expect([await trouves(), carte()]).toEqual([[[app.store.datasetId, 'join']], 'prete']);
  });

  it('1 · verrouillée, la page l’oublie ; ouverte par la passkey, elle l’a de nouveau', async () => {
    await relie();
    await ecouler();
    expect(app.passkeyTenue).toBe(false);
    await taper(code);
    expect(app.passkeyTenue).toBe(false);
    await ecouler();
    await appuyer('Ouvrir avec ma passkey');
    expect(app.passkeyTenue).toBe(true);
  });

  it('1 · un autre jeu ouvert dans la même page suit de même', async () => {
    const second = await deuxJeux();
    expect(app.jeu).toBe(second);
    categorie('vacances');
    await relie();
    const d2 = app.store.datasetId;
    expect(await app.ouvrirJeu('premier')).toBe(true);
    await relie();
    expect((await trouves()).map(([d]) => d).sort()).toEqual([d2, app.store.datasetId].sort());
  });

  it('4 · le relais arrêté : la passkey n’y fera plus entrer, et ce qu’il garde s’efface en 90 jours au plus', async () => {
    await relie();
    await presser('Arrêter le relais');
    expect(carte()).toBe('arretee');
    expect(page()).toMatch(/votre passkey n’y fera plus entrer d’appareil neuf.*90 jours au plus/);
  });
});

describe('[niveau 4] #927 · la liste et l’annonce', () => {
  it('14, 15 · un appareil entré par la passkey : dit dans la liste, annoncé une fois, avec quoi faire', async () => {
    await relie();
    await entrerDAilleurs(secretTire(), 'Tablette');
    await synchroniser();
    expect(page()).toMatch(/« Tablette » est entré dans ce groupe le .* par la passkey « Tirelire · .*Si ce n’est pas vous.*radiez cet appareil et la passkey/);
    const ligne = (n: string) => [...document.querySelectorAll('.liste li')].map((x) => x.textContent!.replace(/\s+/g, ' ')).find((x) => x.includes(n))!;
    expect(ligne('Tablette')).toMatch(/Entré par la passkey « Tirelire ·/);
    const laPasskey = ligne('une passkey');
    expect(laPasskey).toContain('celle de cet appareil');
    expect(laPasskey).toContain('Ajoutée par cet appareil');
    expect(laPasskey).not.toMatch(/Vu d’ici|Pas encore vu/);
    expect(laPasskey).toContain(passkeys[0]!.nom.split(' · ')[1]!);
    await presser('J’ai vu');
    await synchroniser();
    expect(page()).not.toContain('est entré dans ce groupe');
  });
});

describe('[niveau 4] #927 · radier', () => {
  it('16, 19 · radier un appareil demande s’il peut encore donner une passkey, sans rien cocher ; cochée, elle part du même geste', async () => {
    await relie();
    const n = await entrerDAilleurs(secretTire(), 'Tablette');
    await synchroniser();
    await presser('Radier Tablette');
    expect(page()).toMatch(/peut-il encore donner cette passkey \?.*il rentrerait sans que personne l’approuve/);
    expect(document.querySelectorAll('main section input:checked')).toHaveLength(0);
    expect(bouton('Radier cet appareil')!.disabled).toBe(true);
    await cocher('Oui');
    expect(bouton('Radier cet appareil')!.disabled).toBe(true);
    await cocher('Tirelire ·');
    expect(page()).toContain('Vous radiez aussi la passkey de cet appareil');
    await parLeCode('Tout radier');
    await attendre(() => !nature('passkey').length, 'la radiation');
    await attendre(() => !app.groupe.cuts.length, 'la coupure');
    expect([nature('appareil').length, nature('passkey'), carte()]).toEqual([1, [], 'radiee']);
    await relaySync(n, RELAIS).catch(() => undefined);
    expect((await trouves()).filter(([, e]) => e !== 'refused')).toEqual([]);
  });

  it('16, 19 · « Non » : l’appareil seul part ; confirmé par le code sans passkey en mémoire, ce qui attend se dit, avec le jour', async () => {
    await relie();
    await entrerDAilleurs(secretTire(), 'Tablette');
    await synchroniser();
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    app.go('sync');
    await rendu();
    await presser('Radier Tablette');
    await cocher('Non');
    await parLeCode('Radier cet appareil');
    await attendre(() => carte() === 'attend' && !app.groupe.cuts.length, 'ce qui attend');
    expect(page()).toMatch(/la clé de ces données a changé.*au plus tard le \d\d\/\d\d\/\d{4}/);
    await presser('Donner ma passkey');
    await prete();
    expect([nature('passkey').length, await trouves()]).toEqual([1, [[app.store.datasetId, 'join']]]);
  });

  it('3, 17 · radier la passkey d’ici : dit ce que cela fait ; elle ne rentre pas d’elle-même', async () => {
    await relie();
    await entrerDAilleurs(secretTire(), 'Tablette');
    await synchroniser();
    await presser(`Radier ${passkeys[0]!.nom}`);
    for (const dit of ['ne fera plus entrer personne', 'ouvre toujours les appareils et les fichiers', 'reste chez le gestionnaire', 'C’est la passkey de cet appareil', 'Elle a fait entrer des appareils, qui restent']) expect(page()).toContain(dit);
    await presser('Radier cette passkey');
    await lire('radiée');
    await synchroniser();
    expect([nature('passkey'), nature('appareil').length, carte()]).toEqual([[], 2, 'radiee']);
    expect(page()).toMatch(/ouvre toujours cet appareil et ses fichiers, mais ne fait plus entrer.*refaites la protection/);
  });

  it('18 · dans un seul jeu : l’écran nomme l’autre, et y mène', async () => {
    const second = await deuxJeux();
    categorie('vacances');
    await relie();
    expect(await app.ouvrirJeu('premier')).toBe(true);
    await relie();
    await presser(`Radier ${passkeys[0]!.nom}`);
    await parLeCode('Radier cette passkey');
    await lire('fait encore entrer dans un autre');
    await presser('Ouvrir « Jeu 2 »');
    await attendre(() => app.jeu === second && app.view === 'sync', 'l’autre jeu');
    expect(nature('passkey')).toHaveLength(1);
  });
});

describe('[niveau 4] #927 · refaire la protection', () => {
  it('20 · la neuve entre ; radier l’ancienne se propose, avec ses raisons, et se fait depuis la liste', async () => {
    await relie();
    const neuf = await refaire();
    expect(app.passkeyTenue).toBe(true);
    await attendre(() => nature('passkey').length === 2 && !!app.passkeys.statut?.upToDate, 'la neuve');
    expect(page()).toMatch(/L’ancienne passkey fait encore entrer.*perdue ou volée.*D’autres de vos appareils s’en servent peut-être/);
    await presser('Radier l’ancienne passkey…');
    await attendre(() => app.view === 'sync' && !!bouton('Radier cette passkey'), 'la liste');
    expect(page()).toContain('d’une protection d’avant de cet appareil');
    await parLeCode('Radier cette passkey', neuf);
    await lire('radiée');
    await attendre(() => !app.groupe.cuts.length && !!app.passkeys.statut?.upToDate, 'la suite');
    expect(nature('passkey')).toEqual([passkeys[1]!.nom]);
    expect([(await trouves(0)).filter(([, e]) => e !== 'refused'), await trouves(1)]).toEqual([[], [[app.store.datasetId, 'join']]]);
  });

  it('20 · refaite par un code seul : plus aucune passkey d’ici ne fait entrer', async () => {
    await relie();
    fenetre.creer = 'annule';
    app.go('settings');
    await rendu();
    for (const b of ['Refaire la protection…', 'Continuer', 'Créer ma passkey', 'Protéger par un code seul', 'J’ai gardé ce code']) await appuyerIci(b);
    expect(page()).toMatch(/plus aucune passkey d’ici ne fait entrer un appareil neuf.*L’ancienne passkey fait encore entrer/);
    expect([app.passkeyTenue, memberList(app.store)!.members.length]).toEqual([false, 2]);
  });

  it('21 · sans relais, ou hors d’un groupe, rien ne part et rien n’est promis', async () => {
    app.go('sync');
    await rendu();
    expect([relais.requetes.length, carte()]).toEqual([0, undefined]);
    await refaireParLeCodeSeul();
    expect(relais.requetes.length).toBe(0);
  });
});
