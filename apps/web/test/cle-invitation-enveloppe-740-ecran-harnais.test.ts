// @vitest-environment jsdom
// Harnais d'audit de #740, hors registre : relier un appareil à l'écran (points 3, 5 et 10 à 15), sans navigateur.
// Tests du codeur retenus. Au registre : `cle-invitation-enveloppe-740-harnais.test.ts`. Données inventées (D84).
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { currentEntryRequest, exportBundle, inviteThroughRelay, inviteToGroup, LedgerStore, makeBundleFile, readEntryInvitation } from '@tirelire/core';
import { app, attendre, cliquer, cliquerExactement, ecran, ouvrirLApplication, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { approuverQuandIlVient, commencer, faireEntrer, relais, RELAIS } from './salonDEssai';
import { nombre, vienne } from './groupeDEssai';

const page = () => t(document.body);
const champ = (libelle: string) => tous<HTMLLabelElement>('label').find((l) => t(l).startsWith(libelle))?.querySelector<HTMLTextAreaElement>('input, textarea');
const bouton = (libelle: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === libelle);
const etat = () => ({ octets: Buffer.from(app.store.export()).toString('base64'), instance: app.store.instanceState() });
async function autre(siteId = 'autre'): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId });
  s.upsert('categories', { id: `cat-${siteId}`, name: `Courses de ${siteId}`, nature: 'expense' });
  return s;
}
async function coller(invitation: string): Promise<void> {
  await saisir(champ('Invitation reçue')! as unknown as HTMLInputElement, invitation);
  await rendu();
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('[niveau 2] #740 · l’écran Synchronisation', () => {
  it('12, 14 et 15 · sans clé, ni direct ni relais ; « Inviter » montre le texte, l’avertissement, et ouvre les deux', async () => {
    await ouvrirLApplication();
    app.setSetting('periodStartDay', 5);
    await ecran('Synchronisation');
    // Le direct passe par l'invitation, et le relais se choisit (#31).
    expect([bouton('Activer un relais'), bouton('Synchroniser maintenant')]).toEqual([undefined, undefined]);
    expect(app.store.instanceState().local?.['dataset_key']).toBeUndefined();
    expect(await cliquer('Inviter un autre appareil')).toBe(true);
    await attendre(() => !!bouton('Relier sans relais'), 'la question du relais');
    await cliquer('Relier sans relais');
    await attendre(() => !!champ('Invitation (texte)'), 'l’invitation');
    const texte = champ('Invitation (texte)')!.value;
    expect(readEntryInvitation(texte).dataset).toBe(app.store.datasetId);
    expect(texte).toMatch(/^http:\/\/localhost[^#]*#rejoindre=/);
    expect(page()).toContain('Ce texte ne donne accès à rien sans votre approbation.');
    await cliquer('Activer un relais');
    // Le relais ne demande que son adresse, et dit ce qui partira, à côté du bouton.
    expect(tous('input[type=password], input[placeholder="identifiant secret"]')).toEqual([]);
    const carte = bouton('Activer ce relais')!.closest('.card')!;
    expect([t(carte).includes('Vos données seront déposées, chiffrées, à l’adresse http://localhost'), carte.querySelectorAll('input').length]).toEqual([true, 0]);
    // Après réouverture, la même se montre encore, tant qu'elle vaut (#925).
    await rouvrirLApplication();
    await ecran('Synchronisation');
    await attendre(() => !!champ('Invitation (texte)'), 'l’invitation');
    const { secret, dataset } = readEntryInvitation(texte);
    expect(readEntryInvitation(champ('Invitation (texte)')!.value)).toMatchObject({ secret, dataset });
  });

  it('[niveau 1] 5 et 14 · rejoindre : l’écran dit ce qui se passera, rien ne change avant le geste, et, sans relais, rien n’est envoyé', async () => {
    const a = commencer(await autre(), 'Ordinateur');
    const texte = await inviteThroughRelay(a, RELAIS.url, { kind: 'appareil', name: 'Ordinateur' });
    const appels = vi.fn();
    vi.stubGlobal('fetch', appels);
    await ouvrirLApplication();
    await ecran('Synchronisation');
    const avant = etat();
    await coller(texte);
    expect(page()).toMatch(/Ordinateur.*n’a encore aucune donnée|n’a encore aucune donnée.*Ordinateur/);
    expect(etat()).toEqual(avant);
    expect(appels).not.toHaveBeenCalled();
    await cliquerExactement('Rejoindre sans relais');
    await attendre(() => !!nombre(), 'le nombre');
    expect([currentEntryRequest(app.store)?.dataset, app.store.datasetId === a.datasetId, app.aLaCle, app.relais]).toEqual([a.datasetId, false, false, undefined]);
    expect(appels).not.toHaveBeenCalled();
  });

  it('4 et 5 · un autre jeu s’annonce à côté ; un texte abîmé : le refus se lit, et « Rejoindre » ne se presse pas', async () => {
    await ouvrirLApplication();
    app.setSetting('periodStartDay', 5);
    await ecran('Synchronisation');
    const avant = etat();
    const texte = inviteToGroup(await autre(), { kind: 'appareil' });
    // Un autre jeu ne se refuse plus : il s'ouvrira à côté, et rien ne change avant le geste (#299, point 16).
    await coller(texte);
    expect(page()).toMatch(/un autre jeu de données.*s’ouvrira à côté de celui-ci, qui ne change pas/);
    expect(etat()).toEqual(avant);
    for (const [collee, dit] of [[texte.slice(0, -4), /incomplète ou abîmée/], ['bonjour', /ne vient pas de Tirelire/]] as const) {
      await coller(collee);
      expect(page()).toMatch(dit);
      expect(bouton('Rejoindre')!.disabled).toBe(true);
    }
    expect(etat()).toEqual(avant);
  });

  it('[niveau 0] 13 · l’adresse d’une invitation mène à l’écran, rempli ; elle quitte l’adresse, et rien ne change avant « Rejoindre »', async () => {
    relais.brancher();
    const a = commencer(await autre());
    const invitation = await inviteThroughRelay(a, RELAIS.url, { kind: 'appareil' });
    await ouvrirLApplication('/' + invitation);
    await attendre(() => app.view === 'sync', 'l’écran Synchronisation');
    expect([window.location.href.includes('rejoindre'), JSON.stringify(window.history.state ?? null).includes('rejoindre')]).toEqual([false, false]);
    expect([champ('Invitation reçue')!.value, app.store.isBlank(), app.aLaCle, app.store.datasetId === a.datasetId]).toEqual([invitation, true, false, false]);
    await cliquerExactement('Rejoindre');
    await vienne('En attente d’être approuvé');
    await approuverQuandIlVient(a);
    await vienne('Relié avec');
    expect(app.store.datasetId).toBe(a.datasetId);
    // Dans l'application déjà ouverte, de même.
    window.location.hash = invitation;
    const historique: string[] = [];
    for (const geste of ['pushState', 'replaceState'] as const) {
      const vrai = window.history[geste].bind(window.history);
      vi.spyOn(window.history, geste).mockImplementation((...a: Parameters<History['pushState']>) => (historique.push(`${geste} ${String(a[2] ?? '')}`), vrai(...a)));
    }
    window.dispatchEvent(new Event('hashchange'));
    await attendre(() => !!champ('Invitation reçue')?.value, 'l’invitation');
    expect([window.location.hash, page().includes('tient déjà ces données')]).toEqual(['', true]);
    // L'entrée de l'historique qui portait l'invitation est remplacée avant toute autre.
    expect(historique[0]).toMatch(/^replaceState \/[^#]*$/);
  });

  it('3 · la clé reste après réouverture et restauration du même jeu ; l’exemple et « Tout effacer » l’oublient', async () => {
    await ouvrirLApplication();
    app.setSetting('periodStartDay', 5);
    const cle = () => app.store.getLocal('dataset_key');
    commencer(app.store);
    const avant = cle();
    const copie = await app.exportBytes();
    app.reload();
    await rouvrirLApplication();
    expect(cle()).toBe(avant);
    await app.importFile(copie);
    expect(cle()).toBe(avant);
    await app.loadExample();
    expect([app.aLaCle, cle()]).toEqual([false, undefined]);
    commencer(app.store);
    expect(cle()).not.toBe(avant);
    await app.eraseAll();
    expect(app.aLaCle).toBe(false);
  });
});

describe('[niveau 2] #740 · 9 et 10. le paquet, dans Réglages', () => {
  async function importer(texte: string): Promise<void> {
    app.switchTab('plan');
    await rendu();
    app.go('settings');
    await rendu();
    const f = document.querySelector<HTMLInputElement>('input[type=file][accept^=".json"]')!;
    Object.defineProperty(f, 'files', { configurable: true, value: [{ text: async () => texte }] });
    f.dispatchEvent(new Event('change', { bubbles: true }));
    await attendre(() => /lignes mises à jour|Import impossible/.test(page()), 'le résultat de l’import');
  }

  it('un paquet sous enveloppe s’importe ; en clair ou d’une autre clé, il se refuse sans rien changer', async () => {
    await ouvrirLApplication();
    const a = await autre();
    commencer(a, 'Ordinateur');
    await faireEntrer(a, app.store);
    app.reload();
    await importer((await makeBundleFile(a, undefined, 'Ordinateur')).text);
    expect(page()).toContain('Paquet de Ordinateur : 1 lignes mises à jour');
    const jumelle = await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: a.export(), verifier: true });
    commencer(jumelle);
    const avant = etat();
    for (const [texte, dit] of [[JSON.stringify(exportBundle(a)), /version antérieure/], [(await makeBundleFile(jumelle)).text, /pas la même clé/]] as const) {
      await importer(texte);
      expect(page()).toMatch(dit);
      expect(etat()).toEqual(avant);
    }
  });
});
