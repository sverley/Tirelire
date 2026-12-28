// @vitest-environment jsdom
/**
 * #927, entrer par la passkey, sans navigateur : retrouver ses jeux au premier lancement et sur un appareil déjà protégé, ce qui manque, ce qui s'interrompt, et ce
 * qui part. Chaque titre dit le point du « Fait quand ». La passkey est remplacée par ce qu'elle rend. Données inventées (D84).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { memberList, removeMembers, relaySync } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, rendu, rouvrirLApplication } from './ecran';
import { bouton, page, presser } from './groupeDEssai';
import { demandes, fenetre, retirerLesPasskeys } from './passkeyDEssai';
import { adresse, ailleurs, arrivee, arriverPar, finie, nature, passkeyDAilleurs } from './passkey927';
import { appuyer, chaqueTestSurUnAppareilNeuf, CODE, h1, PASSKEY, primaires, proteger, taper } from './protectionDEssai';
import { lignes, RELAIS, relais } from './salonDEssai';
import { contenu } from './baseEnMemoire';
import { suivreLeProfil, toutGarde } from './garde';

chaqueTestSurUnAppareilNeuf();
beforeEach(() => ouvrirLApplication('/', 'auVerrou'));
const noms = () => app.ledger.categories.map((c) => c.name).sort();

describe('[niveau 4] #927 · « J’ai déjà Tirelire ailleurs », au premier lancement', () => {
  it('5, 6 · second bouton ; l’écran dit ce qui va se passer, l’adresse et l’avertissement ; revenir ne change rien', async () => {
    expect([primaires(), !!bouton('J’ai déjà Tirelire ailleurs'), !!bouton('Choisir une passkey déjà faite pour Tirelire')]).toEqual([['Créer ma passkey'], true, false]);
    await appuyer('J’ai déjà Tirelire ailleurs');
    for (const dit of ['elle protégera aussi cet appareil', 'vos comptes arriveront par le relais', 'Votre passkey n’est pas sur cet appareil ?', 'approuver depuis un autre']) expect(page()).toContain(dit);
    await adresse(RELAIS.url);
    expect(page()).toContain('chiffré');
    expect(primaires()).toEqual(['Donner ma passkey']);
    await presser('Revenir');
    expect([h1(), demandes.length, relais.requetes.length]).toEqual([PASSKEY, 0, 0]);
  });

  it('6, 21 · une adresse en http:// hors de la machine se refuse, et rien ne se demande', async () => {
    await appuyer('J’ai déjà Tirelire ailleurs');
    await adresse('http://relais.exemple.invalid');
    expect([bouton('Donner ma passkey')!.disabled, relais.requetes.length]).toEqual([true, 0]);
  });

  it('6, 7 · prise sans rien demander au relais : l’appareil est protégé, et rien ne part', async () => {
    await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    relais.requetes = [];
    await appuyer('J’ai déjà Tirelire ailleurs');
    await presser('Prendre ma passkey sans rien demander au relais');
    await attendre(() => h1() === CODE, 'le code');
    await presser('J’ai gardé ce code');
    await attendre(() => app.ready, 'l’application');
    await rendu();
    expect([relais.requetes.length, app.arrivee.etape]).toEqual([0, '']);
  });

  it('7 · annulée, puis sans secret : dit, et recommencer refait ce geste', async () => {
    passkeyDAilleurs();
    fenetre.donner = 'annule';
    await appuyer('J’ai déjà Tirelire ailleurs');
    await adresse(RELAIS.url);
    await appuyer('Donner ma passkey');
    expect([primaires(), page().includes('Aucune passkey n’a été donnée')]).toEqual([['Recommencer'], true]);
    fenetre.donner = 'sansSecret';
    await appuyer('Recommencer');
    expect(page()).toContain('ne donne pas à Tirelire de quoi protéger');
    expect([primaires(), relais.requetes.length]).toEqual([['Continuer avec un code'], 0]);
  });

  it('7, 8 · un jeu : rien ne part avant le code gardé ; tout est là, il est ouvert, et il ne reste aucun jeu vide', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    relais.requetes = [];
    await appuyer('J’ai déjà Tirelire ailleurs');
    await adresse(RELAIS.url);
    await appuyer('Donner ma passkey');
    expect([h1(), relais.requetes.length]).toEqual([CODE, 0]);
    await presser('J’ai gardé ce code');
    await finie();
    expect([app.arrivee.etape, app.jeux.length, app.store.datasetId]).toEqual(['fait', 1, a.datasetId]);
    expect(lignes(app.store)).toEqual(lignes(a));
    expect(arrivee()).toMatch(/Vos comptes sont là.*ouvert ici.*Toutes les données sont là.*Dernier envoi d’un autre appareil/);
    expect(new Set(relais.requetes.map((r) => r.url.origin))).toEqual(new Set([RELAIS.url]));
    await presser('Continuer');
    expect(arrivee()).toBe('');
  });

  it('8 · trois jeux arrivent d’un geste, entiers, sans les ouvrir un par un', async () => {
    const secret = passkeyDAilleurs();
    const autres = [await ailleurs(secret, 'Foyer'), await ailleurs(secret, 'Vacances'), await ailleurs(secret, 'Asso')];
    await arriverPar();
    await finie();
    expect(app.jeux.length).toBe(3);
    const { lireLesJeux } = await import('../src/lib/jeux');
    expect((await lireLesJeux()).jeux.map((j) => j.dataset).sort()).toEqual(autres.map((a) => a.datasetId).sort());
    for (const a of autres) {
      const j = app.jeuTenu(a.datasetId)!;
      if (j.id !== app.jeu) expect(await app.ouvrirJeu(j.id)).toBe(true);
      expect(lignes(app.store)).toEqual(lignes(a));
    }
  });

  it('9 · une passkey radiée d’un jeu : dit pour lui seul, l’autre arrive', async () => {
    const secret = passkeyDAilleurs();
    const [a, b] = [await ailleurs(secret, 'Foyer'), await ailleurs(secret, 'Vacances')];
    removeMembers(b, [memberList(b)!.members.find((m) => m.kind === 'passkey')!.id]);
    await relaySync(b, RELAIS);
    await arriverPar();
    await finie();
    expect([app.jeux.length, app.store.datasetId]).toEqual([1, a.datasetId]);
    expect(arrivee()).toMatch(/radiée de ces données.*Me faire approuver/);
  });

  it('10 · rien trouvé : les causes, réessayer, un autre relais, se faire approuver, commencer ici ; jamais « perdues »', async () => {
    const secret = passkeyDAilleurs();
    const a = await ailleurs(secret, 'Ordinateur', { url: 'https://autre.exemple.invalid' });
    await arriverPar();
    await finie();
    for (const dit of ['une autre passkey', 'une autre adresse de Tirelire', 'un autre relais', '90 jours', 'jamais été reliées']) expect(arrivee()).toContain(dit);
    expect(arrivee()).not.toMatch(/perdu/);
    for (const b of ['Réessayer', 'Changer de relais', 'Me faire approuver', 'Commencer ici']) expect(!!bouton(b), b).toBe(true);
    await presser('Changer de relais');
    await adresse('https://autre.exemple.invalid');
    await presser('Chercher à cette adresse');
    await attendre(() => app.arrivee.etape === 'fait', 'l’arrivée');
    expect(lignes(app.store)).toEqual(lignes(a));
  });

  it('9, 10, 11 · le relais muet, puis coupé au milieu : dit ; réessayer achève, sans doubler', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    relais.muet = true;
    await arriverPar();
    await finie();
    expect(arrivee()).toContain('Le relais n’a pas répondu');
    relais.muet = false;
    relais.accepte = 0;
    await presser('Réessayer');
    await finie();
    expect(arrivee()).toContain('ne sont pas arrivées');
    relais.accepte = Infinity;
    await presser('Réessayer');
    await attendre(() => app.arrivee.etape === 'fait' && !app.arrivee.occupe && !!memberList(app.store), 'l’arrivée');
    await relaySync(a, RELAIS);
    expect([app.jeux.length, memberList(a)!.members.filter((m) => m.kind === 'appareil').length, lignes(app.store)]).toEqual([1, 2, lignes(a)]);
  });

  it('11 · verrouillée en chemin : ce qui est arrivé reste, et redonner la passkey reprend sans rien doubler', async () => {
    const secret = passkeyDAilleurs();
    const autres = [await ailleurs(secret, 'Foyer'), await ailleurs(secret, 'Vacances')];
    await appuyer('J’ai déjà Tirelire ailleurs');
    await adresse(RELAIS.url);
    await appuyer('Donner ma passkey');
    const code = document.querySelector('main .code')!.textContent!.trim();
    await presser('J’ai gardé ce code');
    await attendre(() => app.arrivee.lignes.length === 1, 'le premier jeu');
    app.verrouillerPartout();
    await finie();
    expect(app.arrivee.etape).toBe('interrompue');
    await taper(code);
    expect(arrivee()).toContain('Ce qui est arrivé reste');
    await presser('Reprendre avec ma passkey');
    await attendre(() => app.arrivee.etape === 'fait' && !app.arrivee.occupe, 'la suite');
    expect(app.jeux.map((j) => j.dataset).sort()).toEqual(autres.map((a) => a.datasetId).sort());
    for (const a of autres) {
      for (let i = 0; i < 2; i++) await relaySync(a, RELAIS);
      expect(memberList(a)!.members.filter((m) => m.kind === 'appareil')).toHaveLength(2);
    }
  });

  it('13 · sans passkey possible : rien ne la propose, et l’approbation est nommée', async () => {
    retirerLesPasskeys();
    await ouvrirLApplication('/', 'auVerrou');
    expect([!!bouton('J’ai déjà Tirelire ailleurs'), page().includes('approuver par un autre')]).toEqual([false, true]);
    await rouvrirLApplication();
    app.go('sync');
    await rendu();
    expect([!!bouton('J’ai déjà Tirelire ailleurs'), page().includes('Faites approuver cet appareil')]).toEqual([false, true]);
  });
});

describe('[niveau 4] #927 · sur un appareil déjà protégé', () => {
  async function parSynchronisation() {
    app.go('sync');
    await rendu();
    await presser('J’ai déjà Tirelire ailleurs');
    await adresse(RELAIS.url);
    await presser('Donner ma passkey');
    await attendre(() => !!app.arrivee.etape, 'la recherche');
    await finie();
  }

  it('12 · des données d’ici : le jeu trouvé se range à côté, celui d’ici ne change pas ; une autre passkey n’ouvre pas l’appareil', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    await proteger();
    app.upsert('categories', { id: 'ici', name: 'Courses d’ici', nature: 'expense' });
    const [ici, avant] = [app.jeu, lignes(app.store)];
    await parSynchronisation();
    expect([app.jeu, lignes(app.store), app.jeux.length]).toEqual([ici, avant, 2]);
    expect(await app.ouvrirJeu(app.jeuTenu(a.datasetId)!.id)).toBe(true);
    expect(lignes(app.store)).toEqual(lignes(a));
    await parSynchronisation();
    expect([app.jeux.length, arrivee().includes('déjà')]).toEqual([2, true]);
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Ouvrir avec ma passkey');
    expect(page()).toContain('n’ouvre rien ici');
  });

  it('12 · un code seul et une base vide : le jeu prend sa place, et ce qui ouvre l’appareil ne change pas', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    fenetre.creer = 'annule';
    await appuyer('Créer ma passkey');
    await appuyer('Protéger par un code seul');
    await presser('J’ai gardé ce code');
    await attendre(() => app.ready, 'l’application');
    await parSynchronisation();
    expect([app.jeux.length, noms(), app.protection!.par]).toEqual([1, a.load().categories.map((c) => c.name).sort(), ['code']]);
  });

  it('12 · un appareil radié y rentre avec ce qu’il a écrit, et l’écran le lui propose', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    await arriverPar();
    await finie();
    await relaySync(a, RELAIS);
    removeMembers(a, [app.groupe.members!.find((m) => m.here)!.id]);
    await relaySync(a, RELAIS);
    app.go('sync');
    await rendu();
    await presser('Synchroniser maintenant');
    await attendre(() => app.groupe.standing?.status === 'removed', 'la radiation');
    app.upsert('categories', { id: 'dehors', name: 'Écrit dehors', nature: 'expense' });
    await rendu();
    expect(page()).toContain('Ou donnez une passkey de ce groupe');
    await parSynchronisation();
    expect(app.groupe.standing).toBeUndefined();
    await relaySync(a, RELAIS);
    expect(a.load().categories.map((c) => c.name)).toContain('Écrit dehors');
    expect(nature('appareil')).toHaveLength(2);
  });

  it('22 · ni le secret, ni la passkey, dans ce que le navigateur garde, l’adresse ou la page, ni au relais', async () => {
    const secret = passkeyDAilleurs();
    await ailleurs(secret, 'Ordinateur');
    const code = await arriverPar();
    await finie();
    await app.ecrireMaintenant();
    const brut = Buffer.concat([...contenu().values()].flatMap((v) => (v instanceof Uint8Array ? [Buffer.from(v)] : [Buffer.from(JSON.stringify(v))])));
    expect(brut.includes(Buffer.from(secret))).toBe(false);
    await suivreLeProfil({ code });
    const tout = [JSON.stringify(Object.entries(toutGarde() as object).map(([c, v]) => [c, typeof v === 'string' ? v : JSON.stringify(v)])), JSON.stringify({ ...localStorage, ...sessionStorage }), location.href, JSON.stringify(history.state), document.body.innerHTML, relais.requetes.map((r) => `${r.url.href}${JSON.stringify(r.corps)}`).join('')].join('\n');
    for (const forme of ['base64', 'base64url', 'hex'] as const) expect(tout.includes(Buffer.from(secret).toString(forme)), forme).toBe(false);
    expect(tout.includes(code)).toBe(false);
  });
});
