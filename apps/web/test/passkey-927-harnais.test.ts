// @vitest-environment jsdom
/**
 * Harnais d'audit de #927, premier fichier : I8, I7 et C5, niveaux 0 et 1, au registre — composé des tests du codeur, complétés.
 * Entrer par la passkey, par les écrans, sans navigateur : elle est remplacée par ce qu'elle rend. Chaque titre dit les points du « Fait quand » qu'il
 * tranche. Les niveaux 2 et 3 sont dans `passkey-927-ecran-harnais.test.ts` ; ce qui demande une vraie page, dans
 * `navigateur/passkey-927-harnais.test.ts`. Données de l'exemple, et inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computePlan, findByPasskey, memberList, relaySync, removeMembers, type LedgerStore } from '@tirelire/core';
import { app, attendre, JOUR, ouvrirLApplication, pause, rendu, rouvrirLApplication } from './ecran';
import { contenu } from './baseEnMemoire';
import { suivreLeProfil, toutGarde } from './garde';
import { bouton, lire, page, presser } from './groupeDEssai';
import { categorie, deuxJeux, retenu } from './jeuxDEssai';
import { fenetre, passkeys } from './passkeyDEssai';
import { allerAuJeu,
  adresse, ailleurs, arrivee, arriverPar, carte, cocher, donneesExpirees, entrerDAilleurs, finie, leCodeDIci, nature, parLeCode, parSynchronisation, passkeyDAilleurs, prete, protege, relie, secretTire, synchroniser, trouves,
  versLaPasskey,
} from './passkey927';
import { appuyer, chaqueTestSurUnAppareilNeuf, CODE, h1, leCode, ouverte, proteger, taper } from './protectionDEssai';
import { ecrire, lignes, RELAIS, relais } from './salonDEssai';
import { ecouler, refaireParLeCodeSeul, remettreLHeure } from './verrouillerDEssai';

vi.setConfig({ testTimeout: 60_000 });
chaqueTestSurUnAppareilNeuf();
afterEach(remettreLHeure);
beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

/** Ce que le plan calcule de ces données, au centime. */
const chiffres = (s: LedgerStore) => computePlan(s.load(), JOUR);
/** Interrompt le système : la fenêtre de la passkey reste ouverte jusqu'à ce qu'on la rende. */
function retenirLaFenetre(): () => void {
  const vrai = navigator.credentials.get.bind(navigator.credentials);
  let rendre!: () => void;
  const rendue = new Promise<void>((suite) => (rendre = suite));
  navigator.credentials.get = async (o) => rendue.then(() => vrai(o));
  return rendre;
}
/** Sur un appareil qui a ses données, l'entrée dans un jeu échoue : le relais refuse le premier dépôt. Rend le jeu créé pour lui. */
async function entreeRefusee() {
  await protege();
  relais.accepte = 0;
  await parSynchronisation();
  relais.accepte = Infinity;
  return app.jeux.find((j) => j.id !== app.jeu);
}

describe('[niveau 0] I8 · #927 · par la passkey, tous les jeux arrivent entiers, et rien ne se perd', () => {
  it('7, 8 · un jeu : rien ne part avant le code gardé ; tout est là, il est ouvert, et il ne reste aucun jeu vide', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur', { exemple: true });
    relais.requetes = [];
    await appuyer('J’ai déjà Tirelire ailleurs');
    await adresse(RELAIS.url);
    await appuyer('Donner ma passkey');
    expect([h1(), relais.requetes.length]).toEqual([CODE, 0]);
    await presser('J’ai gardé ce code');
    await finie();
    expect([app.arrivee.etape, app.jeux.length, app.store.datasetId]).toEqual(['fait', 1, a.datasetId]);
    expect(lignes(app.store)).toEqual(lignes(a));
    expect(chiffres(app.store)).toEqual(chiffres(a));
    expect(arrivee()).toMatch(/Vos comptes sont là.*ouvert ici.*Toutes les données sont là.*Dernier envoi d’un autre appareil/);
    expect(new Set(relais.requetes.map((r) => r.url.origin))).toEqual(new Set([RELAIS.url]));
    await presser('Continuer');
    expect(arrivee()).toBe('');
  });

  it('8 · trois jeux arrivent d’un geste, entiers, sans les ouvrir un par un', async () => {
    const secret = passkeyDAilleurs();
    const autres = [await ailleurs(secret, 'Foyer', { exemple: true }), await ailleurs(secret, 'Vacances'), await ailleurs(secret, 'Asso')];
    await arriverPar();
    await finie();
    expect(app.jeux.length).toBe(3);
    const { lireLesJeux } = await import('../src/lib/jeux');
    expect((await lireLesJeux()).jeux.map((j) => j.dataset).sort()).toEqual(autres.map((a) => a.datasetId).sort());
    for (const a of autres) {
      const j = app.jeuTenu(a.datasetId)!;
      await allerAuJeu(j.id);
      expect([lignes(app.store), chiffres(app.store)]).toEqual([lignes(a), chiffres(a)]);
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

  it('11 · rechargée en chemin : ce qui est arrivé reste, et redonner la passkey achève, sans rien doubler', async () => {
    const secret = passkeyDAilleurs();
    const autres = [await ailleurs(secret, 'Foyer'), await ailleurs(secret, 'Vacances')];
    await appuyer('J’ai déjà Tirelire ailleurs');
    await adresse(RELAIS.url);
    await appuyer('Donner ma passkey');
    const code = leCode();
    await presser('J’ai gardé ce code');
    await attendre(() => app.arrivee.lignes.length === 1, 'le premier jeu');
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Ouvrir avec ma passkey');
    await ouverte();
    await suivreLeProfil({ code });
    await parSynchronisation();
    expect(app.jeux.map((j) => j.dataset).sort()).toEqual(autres.map((a) => a.datasetId).sort());
    for (const a of autres) {
      await allerAuJeu(app.jeuTenu(a.datasetId)!.id);
      expect(lignes(app.store)).toEqual(lignes(a));
      for (let i = 0; i < 2; i++) await relaySync(a, RELAIS);
      expect(memberList(a)!.members.filter((m) => m.kind === 'appareil')).toHaveLength(2);
    }
  });

  it('8, 11 · l’entrée a échoué, et l’on a écrit dans le jeu créé pour elle : fermer l’écran ne l’efface pas', async () => {
    await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    const cree = await entreeRefusee();
    const ici = app.jeu;
    if (cree) {
      await app.ouvrirJeu(cree.id);
      await retenu();
      categorie('saisie');
      await app.ecrireMaintenant();
      await app.ouvrirJeu(ici);
      await retenu();
      await rendu();
      await presser('Continuer');
      await pause(100);
      expect(await app.ouvrirJeu(cree.id).catch(() => false), 'le jeu où l’on a écrit').toBe(true);
      await retenu();
      expect(app.ledger.categories.map((c) => c.id)).toContain('saisie');
    }
    expect(app.jeux.length).toBe(cree ? 2 : 1);
  });

  it('8, 9, 11 · de même, puis réessayer : le jeu trouvé arrive à côté, et ce qu’on a écrit reste', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    const cree = await entreeRefusee();
    const ici = app.jeu;
    if (cree) {
      await app.ouvrirJeu(cree.id);
      await retenu();
      categorie('saisie');
      await app.ecrireMaintenant();
      await app.ouvrirJeu(ici);
      await retenu();
      await rendu();
    }
    await presser('Réessayer');
    await finie();
    expect(app.jeuTenu(a.datasetId), arrivee()).toBeDefined();
    if (cree) expect(app.jeux.map((j) => j.id)).toContain(cree.id);
  });

  it('12 · des données d’ici : le jeu trouvé se range à côté, celui d’ici ne change pas ; une autre passkey n’ouvre pas l’appareil', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    await proteger();
    app.upsert('categories', { id: 'ici', name: 'Courses d’ici', nature: 'expense' });
    const [ici, avant] = [app.jeu, lignes(app.store)];
    await parSynchronisation();
    expect([app.jeu, lignes(app.store), app.jeux.length]).toEqual([ici, avant, 2]);
    expect(await app.ouvrirJeu(app.jeuTenu(a.datasetId)!.id)).toBe(true);
    await retenu();
    expect(lignes(app.store)).toEqual(lignes(a));
    await parSynchronisation();
    expect([app.jeux.length, arrivee().includes('déjà')]).toEqual([2, true]);
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Ouvrir avec ma passkey');
    expect(page()).toContain('n’ouvre rien ici');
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

  it('1, 2 · relié après l’ouverture, sans geste : un appareil neuf y entrerait ; l’écran le dit, et que ce n’est pas une sauvegarde', async () => {
    await protege();
    await relie();
    expect([await trouves(), carte()]).toEqual([[[app.store.datasetId, 'join']], 'prete']);
    expect(page()).toMatch(/sans approbation\. Qui a cette passkey le peut aussi\. Ce n’est pas une sauvegarde/);
  });

  it('1 · un autre jeu ouvert dans la même page suit de même', async () => {
    await protege();
    const second = await deuxJeux();
    expect(app.jeu).toBe(second);
    categorie('vacances');
    await relie();
    const d2 = app.store.datasetId;
    expect(await app.ouvrirJeu('premier')).toBe(true);
    await retenu();
    await relie();
    expect((await trouves()).map(([d]) => d).sort()).toEqual([d2, app.store.datasetId].sort());
  });

  it('1 · le relais changé : la passkey fait entrer par le nouveau, sans autre geste', async () => {
    await protege();
    await relie();
    await presser("Changer d'adresse");
    await adresse('https://neuf.exemple.invalid');
    await presser('Activer ce relais');
    await attendre(() => app.relais === 'https://neuf.exemple.invalid' && !!app.passkeys.statut?.upToDate, 'le trousseau');
    expect((await findByPasskey(secretTire(), 'https://neuf.exemple.invalid')).datasets.map((d) => [d.dataset, d.effect])).toEqual([[app.store.datasetId, 'join']]);
  });

  it('16, 19 · radier un appareil demande s’il peut encore donner une passkey, sans rien cocher ; cochée, elle part du même geste', async () => {
    await protege();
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

  it('3, 17 · radier la passkey d’ici : dit ce que cela fait ; elle ne rentre pas d’elle-même', async () => {
    await protege();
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

  it.fails('témoin rouge · un jeu dont le relais n’a plus toutes les données', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    donneesExpirees();
    await arriverPar();
    await finie();
    expect(lignes(app.store)).toEqual(lignes(a));
  });
});

/** Rien du secret de la passkey, ni du code, dans ce que garde le navigateur, la page, son adresse et son histoire, ni au relais. */
async function rienDuSecret(secret: Uint8Array, code: string) {
  await app.ecrireMaintenant();
  await suivreLeProfil({ code });
  const brut = Buffer.concat([...contenu().values()].flatMap((v) => (v instanceof Uint8Array ? [Buffer.from(v)] : [Buffer.from(JSON.stringify(v))])));
  expect(brut.includes(Buffer.from(secret))).toBe(false);
  const tout = [
    brut.toString('latin1'), JSON.stringify(Object.entries(toutGarde() as object).map(([c, v]) => [c, typeof v === 'string' ? v : JSON.stringify(v)])), JSON.stringify({ ...localStorage, ...sessionStorage }), location.href, JSON.stringify(history.state), document.body.innerHTML,
    relais.requetes.map((r) => `${r.url.href}${JSON.stringify(r.corps)}`).join(''),
  ].join('\n');
  for (const forme of ['base64', 'base64url', 'hex'] as const) expect(tout.includes(Buffer.from(secret).toString(forme).replace(/=+$/, '')), forme).toBe(false);
  expect(tout.includes(code)).toBe(false);
}

describe('[niveau 0] I7 · #927 · rien ne part avant l’avertissement et la protection, et rien du secret ne sort ni ne se garde', () => {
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
    await pause(300); // ce qui partirait aurait eu le temps de partir
    expect([relais.requetes.length, app.arrivee.etape]).toEqual([0, '']);
  });

  it('21 · sans relais, ou hors d’un groupe, rien ne part et rien n’est promis', async () => {
    await protege();
    app.go('sync');
    await rendu();
    expect([relais.requetes.length, carte()]).toEqual([0, undefined]);
    await refaireParLeCodeSeul();
    expect(relais.requetes.length).toBe(0);
  });

  it('1 · verrouillée, la page l’oublie ; ouverte par la passkey, elle l’a de nouveau', async () => {
    await protege();
    await relie();
    await ecouler();
    expect(app.passkeyTenue).toBe(false);
    await taper(leCodeDIci);
    expect(app.passkeyTenue).toBe(false);
    await ecouler();
    await appuyer('Ouvrir avec ma passkey');
    expect(app.passkeyTenue).toBe(true);
  });

  it('1, 11 · verrouillée d’une autre page pendant que la fenêtre de la passkey est ouverte : rien ne part, et rien n’arrive derrière l’écran verrouillé', async () => {
    await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    await proteger();
    await versLaPasskey();
    relais.requetes = [];
    const rendre = retenirLaFenetre();
    await presser('Donner ma passkey');
    app.verrouiller({ quoi: 'demande' });
    rendre();
    await pause(300);
    expect([app.verrouillee, relais.requetes.length, memberList(app.store)]).toEqual([true, 0, undefined]);
  });

  it('1, 11 · de même quand on la redonne pour reprendre', async () => {
    await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    relais.muet = true;
    const code = await arriverPar();
    await finie();
    app.verrouiller({ quoi: 'demande' });
    await taper(code);
    relais.muet = false;
    relais.requetes = [];
    const rendre = retenirLaFenetre();
    await presser('Réessayer');
    app.verrouiller({ quoi: 'demande' });
    rendre();
    await pause(300);
    expect([app.verrouillee, relais.requetes.length, memberList(app.store)]).toEqual([true, 0, undefined]);
  });

  it('22 · arrivé par elle : ni le secret, ni le code, dans ce que le navigateur garde, l’adresse ou la page, ni au relais', async () => {
    const secret = passkeyDAilleurs();
    await ailleurs(secret, 'Ordinateur');
    const code = await arriverPar();
    await finie();
    await rienDuSecret(secret, code);
  });

  it('22 · la passkey d’ici, dans un groupe : de même', async () => {
    await protege();
    await relie();
    await rienDuSecret(secretTire(), leCodeDIci);
  });

  it.fails('témoin rouge · le secret de la passkey gardé par la page', async () => {
    await protege();
    localStorage.setItem('passkey', Buffer.from(secretTire()).toString('base64'));
    await rienDuSecret(secretTire(), leCodeDIci);
  });
});

describe('[niveau 1] C5 · #927 · l’écran dit ce qui manque, et ne promet pas une sauvegarde', () => {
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

  it('9 · des jeux dont le relais n’a plus toutes les données : dit pour chacun, redit dans Synchronisation, jusqu’à ce qu’un autre appareil envoie le reste', async () => {
    const secret = passkeyDAilleurs();
    const autres = [await ailleurs(secret, 'Foyer'), await ailleurs(secret, 'Vacances')];
    donneesExpirees();
    await arriverPar();
    await finie();
    expect(arrivee().match(/Tout n’est pas encore là\. Le relais n’a plus toutes ces données : ouvrez Tirelire sur un autre appareil/g)).toHaveLength(2);
    expect(arrivee()).not.toContain('Vos comptes sont là');
    await presser('Continuer');
    for (const a of autres) {
      await allerAuJeu(app.jeuTenu(a.datasetId)!.id);
      app.go('sync');
      await rendu();
      expect(page()).toContain('Il manque des données à cet appareil');
      await relaySync(a, RELAIS);
      await synchroniser();
      expect(page()).not.toContain('Il manque des données à cet appareil');
      expect(lignes(app.store)).toEqual(lignes(a));
    }
  });

  it('1, 2 · ouverte par le code, la passkey n’y entre pas ; l’écran le dit ; la donner la fait entrer', async () => {
    await protege();
    await rouvrirLApplication('/', 'auVerrou');
    await taper(leCodeDIci);
    await ouverte();
    await relie(false);
    expect([carte(), nature('passkey')]).toEqual(['attend', []]);
    await presser('Donner ma passkey');
    await prete();
    expect([await trouves(), carte()]).toEqual([[[app.store.datasetId, 'join']], 'prete']);
  });

  it('4 · le relais arrêté : la passkey n’y fera plus entrer, et ce qu’il garde s’efface en 90 jours au plus', async () => {
    await protege();
    await relie();
    await presser('Arrêter le relais');
    expect(carte()).toBe('arretee');
    expect(page()).toMatch(/votre passkey n’y fera plus entrer d’appareil neuf.*90 jours au plus/);
  });

  it.fails('témoin rouge · un appareil sans relais, à qui l’on promettrait de retrouver ses données', async () => {
    await protege();
    app.go('sync');
    await rendu();
    expect(page()).toMatch(/un appareil neuf retrouve ces données/);
  });
});
