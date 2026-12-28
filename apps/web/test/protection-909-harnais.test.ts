// @vitest-environment jsdom
/**
 * Harnais d'audit de #909, premier fichier : I7, I4, C4 et C5, niveaux 0 et 1, au registre — composé des tests du codeur, complétés.
 * Protéger l'appareil au premier lancement et l'ouvrir ensuite (D107), par les écrans, sans navigateur. Chaque titre dit le point
 * du « Fait quand » qu'il tranche. Les niveaux 2 et 3 sont dans `protection-909-ecran-harnais.test.ts` ; ce qui demande une vraie page,
 * dans `navigateur/protection-909-harnais.test.ts` ; le point 30, au cœur, dans `cle-de-fichier-909-harnais.test.ts`. Données inventées (D84).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fileKeyFromSecret, newRescueCode, type ProfileSecret } from '@tirelire/core';
import { fichierV04 } from '../../../packages/core/test/version-precedente/projet';
import { contenu, pannes, surLesTransactions } from './baseEnMemoire';
import { app, attendre, cliquer, ouvrirLApplication, pause, projet, rendu, rouvrirLApplication, t, tous } from './ecran';
import { ouvrirLeFichierRemis } from './fichierDEssai';
import { jeuGarde, lieuGarde, poserLeJeu, profilSuivi, suivreLeProfil, toutGarde } from './garde';
import { aLaCategorie, bouton, categorie, deuxJeux, page, presser, retenu } from './jeuxDEssai';
import { demandes, fenetre, installerLesPasskeys, passkeys, retirerLesPasskeys, secretDe } from './passkeyDEssai';
import { appuyer, aRemplir, autrePage, avis, base64, chaqueTestSurUnAppareilNeuf, CODE, COPIE, deuxJeuxEnClair, h1, instantane, leCode, libre, ouverte, PASSKEY, primaires, proteger, remis, taper, VERROU, verrouillee } from './protectionDEssai';

chaqueTestSurUnAppareilNeuf();

const VALEUR = new TextEncoder().encode('tirelire/passkey/prf/v1');
/** Point 13, 18 et 27 : ni donnée, ni nom, ni date, ni onglet, ni rien de l'accueil. Partagée avec le témoin rouge. */
function verifierQueLEcranNeDitRien(): void {
  expect([tous('.tabbar').length, tous('input[type="date"]').length]).toEqual([0, 0]);
  expect(`${document.title} ${page()}`).not.toMatch(/Jeu [12]|foyer|Sauvegarde à faire|Installer|Tout effacer|Réglages|copilote/i);
}
/** Point 2 : un seul bouton primaire, et rien à remplir. Partagée avec le témoin rouge. */
function verifierQuUnBoutonSuffit(primaire: string): void {
  expect([primaires(), aRemplir(), tous('.tabbar').length]).toEqual([[primaire], 0, 0]);
}
/** Point 9 : ce que le navigateur garde de chaque jeu, à l'octet, sous la protection. Partagée avec le témoin rouge. */
function verifierQueToutEstLa(avant: ReturnType<typeof toutGarde>): void {
  expect(toutGarde()).toEqual(avant);
}
/** Point 8 : la copie de chaque jeu se propose, rien n'étant encore protégé. Partagée avec le témoin rouge. */
function verifierLaCopieProposee(jeux: string[]): void {
  expect([h1(), ...jeux.map((j) => !!bouton(`Enregistrer une copie de « ${j} »`))]).toEqual([COPIE, ...jeux.map(() => true)]);
  expect([...contenu().keys()].some((c) => String(c).endsWith('/cle'))).toBe(false);
  expect(contenu().has('ledger.sqlite')).toBe(true);
}

describe('[niveau 0] I7 · #909 · ce que l’appareil garde ne se lit pas sans la passkey ou le code, et rien d’eux ne part', () => {
  let code: string;
  beforeEach(async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    categorie('foyer');
    await app.ecrireMaintenant();
    await rouvrirLApplication('/', 'auVerrou');
  });

  it('13, 18, 27 · le verrou ne montre rien, n’ouvre aucune fenêtre de lui-même, et aucun événement ne le passe', async () => {
    await taper(code);
    await ouverte();
    await deuxJeux(); // des noms, que l'écran pourrait montrer
    await rouvrirLApplication('/', 'auVerrou');
    verrouillee();
    expect(demandes, 'une seule : la création').toHaveLength(1);
    expect(primaires()).toEqual(['Ouvrir avec ma passkey']);
    verifierQueLEcranNeDitRien();
    const tel = instantane();
    for (const e of ['focus', 'popstate', 'hashchange', 'pagehide', 'beforeunload', 'online']) window.dispatchEvent(new Event(e));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(app.back()).toBe(false);
    await pause(60);
    verrouillee();
    expect(instantane()).toEqual(tel);
  });

  it.fails('témoin rouge · un écran verrouillé qui montre le nom d’un jeu', () => {
    document.querySelector('main')!.append('Jeu 1');
    verifierQueLEcranNeDitRien();
  });

  it('16 · chaque refus se dit, ne change rien et se retente', async () => {
    const tel = instantane();
    const autre = newRescueCode();
    await taper(autre);
    const mauvais = avis();
    expect(tous<HTMLInputElement>('main input[autocomplete="current-password"]')[0]!.value).toBe(autre);
    fenetre.donner = 'annule';
    await appuyer('Ouvrir avec ma passkey');
    const annulee = avis();
    fenetre.donner = 'sansSecret';
    await appuyer('Ouvrir avec ma passkey');
    const sansSecret = avis();
    fenetre.donner = 'secret';
    passkeys.push({ id: new Uint8Array(16).fill(7), nom: 'Tirelire d’ailleurs' });
    fenetre.laquelle = 1;
    await appuyer('Ouvrir avec ma passkey');
    const autrePasskey = avis();
    const dits = [mauvais, annulee, sansSecret, autrePasskey];
    expect(new Set(dits).size, dits.join('\n')).toBe(4);
    for (const d of dits) expect(d).not.toBe('');
    verrouillee();
    expect(instantane()).toEqual(tel);
    fenetre.laquelle = 0;
    await appuyer('Ouvrir avec ma passkey');
    await ouverte();
    expect(aLaCategorie('foyer')).toBe(true);
  });

  it('28 · à aucun moment la passkey, le code, la clé ni ce qui en dérive ne sont dans ce qui est gardé, un fichier, l’adresse, un message ou une requête', async () => {
    const requetes: unknown[] = [];
    const noter = (...a: unknown[]) => (requetes.push(a), true);
    vi.stubGlobal('fetch', async (...a: unknown[]) => (noter(...a), new Response('')));
    vi.stubGlobal('XMLHttpRequest', class { constructor() { noter('XMLHttpRequest'); } });
    vi.stubGlobal('WebSocket', class { constructor(url: string) { noter(url); } });
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: noter });
    try {
      const vus: string[] = [];
      const relever = () => vus.push(JSON.stringify(instantane()), location.href, JSON.stringify(history.state), avis());
      await ouvrirLApplication('/', 'auVerrou');
      await appuyer('Créer ma passkey');
      const neuf = leCode();
      relever();
      pannes.ecriture = () => true;
      await appuyer('J’ai gardé ce code');
      relever();
      pannes.ecriture = undefined;
      await appuyer('J’ai gardé ce code');
      await ouverte();
      await suivreLeProfil({ code: neuf });
      vus.push(page());
      await rouvrirLApplication('/', 'auVerrou');
      await taper(newRescueCode());
      relever();
      await taper(neuf);
      await ouverte();
      await app.saveBackup();
      await pause();
      relever();
      vus.push(page(), Buffer.from(await remis[0]!.octets).toString('latin1'));
      expect(requetes).toEqual([]);
      const partout = vus.join('\n');
      const passkey = secretDe(passkeys.at(-1)!, VALEUR);
      for (const texte of [neuf, neuf.replaceAll('-', '')]) expect(partout).not.toContain(texte);
      for (const s of [passkey, profilSuivi()!.cle as Uint8Array, fileKeyFromSecret({ code: neuf }), fileKeyFromSecret({ passkey })]) {
        expect(s.length).toBe(32);
        for (const f of ['base64', 'base64url', 'hex', 'latin1'] as const) expect(partout).not.toContain(Buffer.from(s).toString(f));
        expect(partout).not.toContain([...s].join(','));
      }
    } finally {
      vi.unstubAllGlobals();
      delete (navigator as { sendBeacon?: unknown }).sendBeacon;
    }
  });
});

describe('[niveau 0] I7 · #909 · de quoi fermer les fichiers', () => {
  beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

  it('29, 30 · les clés de fichier du code et de la passkey sont gardées, chiffrées, et se relisent par l’un ou par l’autre', async () => {
    const code = await proteger();
    const passkey = secretDe(passkeys[0]!, VALEUR);
    const attendues = [
      { par: 'code', cle: fileKeyFromSecret({ code }) },
      { par: 'passkey', cle: fileKeyFromSecret({ passkey }) },
    ];
    const { trouverLeProfil, clesDeFichier } = await autrePage();
    for (const secret of [{ code }, { passkey }] as ProfileSecret[]) expect(clesDeFichier(await trouverLeProfil(secret))).toEqual(attendues);
    const garde = JSON.stringify(instantane());
    for (const { cle } of attendues) expect(garde).not.toContain(JSON.stringify([...cle]).slice(1, -1));
  });
});

describe('[niveau 1] I4 · #909 · le premier lancement', () => {
  beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

  it('1, 2 · la passkey, le code, puis le Plan vide, par les seuls boutons primaires ; rien d’autre avant', async () => {
    expect(h1()).toBe(PASSKEY);
    verifierQuUnBoutonSuffit('Créer ma passkey');
    expect(page()).not.toMatch(/plus tard/i);
    expect(instantane().base).toEqual([]);
    tous<HTMLButtonElement>('main button.primary')[0]!.click();
    await attendre(() => h1() === CODE);
    verifierQuUnBoutonSuffit('J’ai gardé ce code');
    expect(instantane().base, 'rien ne se protège avant la fin').toEqual([]);
    tous<HTMLButtonElement>('main button.primary')[0]!.click();
    await ouverte();
    expect([app.view, projet().operations, !!bouton('Construire mon budget')]).toEqual(['plan', [], true]);
  });

  it.fails('témoin rouge · un premier écran qui donne un champ à remplir', () => {
    document.querySelector('main')!.append(document.createElement('input'));
    verifierQuUnBoutonSuffit('Créer ma passkey');
  });

  it('5 · la page ne peut pas demander de passkey : elle le dit, et les seuls boutons primaires mènent au Plan, par un code seul', async () => {
    retirerLesPasskeys();
    await ouvrirLApplication('/', 'auVerrou');
    expect(page()).toContain('ne peut pas demander de passkey');
    verifierQuUnBoutonSuffit('Continuer avec un code');
    await appuyer('Continuer avec un code');
    expect(page()).toContain('il est l’unique moyen');
    verifierQuUnBoutonSuffit('J’ai gardé ce code');
    await appuyer('J’ai gardé ce code');
    await ouverte();
    expect([app.view, demandes]).toEqual(['plan', []]);
  });
});

describe('[niveau 0] C4 · #909 · protéger, par les écrans', () => {
  it('8, 9 · trois écrans, une copie par jeu, puis tout est là, et le dernier ouvert s’ouvre', async () => {
    const avant = await deuxJeuxEnClair();
    const tel = instantane();
    expect(page()).toContain('Rien ne sera perdu');
    expect(page()).not.toMatch(/Jeu 1|foyer/);
    await appuyer('Créer ma passkey');
    const code = leCode();
    await appuyer('J’ai gardé ce code');
    expect([h1(), primaires()]).toEqual([COPIE, ['Protéger mes données']]);
    expect(page()).toContain('Cette copie est chiffrée : votre passkey et le code que vous venez de garder l’ouvriront');
    await appuyer('Enregistrer une copie de « Jeu 1 »');
    await appuyer('Enregistrer une copie de « Jeu 2 »');
    expect(instantane(), 'rien de gardé n’a changé').toEqual(tel);
    const { LedgerStore } = await import('@tirelire/core');
    const { default: initSqlJs } = await import('sql.js');
    const copies = await Promise.all(remis.map(async (r) => (await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: await ouvrirLeFichierRemis(await r.octets, code) })).load().categories.map((c) => c.id)));
    expect(copies[0]).toContain('foyer');
    expect(copies[1]).toContain('vacances');
    await appuyer('Protéger mes données');
    await ouverte();
    await suivreLeProfil({ code });
    verifierQueToutEstLa(avant);
    expect([app.nomDuJeu, aLaCategorie('vacances'), app.sauvegarde]).toEqual(['Jeu 2', true, undefined]);
    expect(contenu().has('ledger.sqlite')).toBe(false);
  });

  it.fails('témoin rouge · une protection qui perd le jeu qui n’était pas ouvert', async () => {
    const avant = await deuxJeuxEnClair();
    const code = await proteger();
    await suivreLeProfil({ code });
    contenu().delete(lieuGarde().fichier);
    verifierQueToutEstLa(avant);
  });

  it('8 · une saisie mise à l’abri est dans la copie, et dans ce qui s’ouvre', async () => {
    await ouvrirLApplication('/', 'sansEcrans');
    categorie('foyer');
    await app.ecrireMaintenant();
    categorie('a-l-abri');
    pannes.ecriture = () => true;
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    await pause(60);
    (app as unknown as { page: string }).page = 'attente';
    pannes.ecriture = undefined;
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Créer ma passkey');
    const code = leCode();
    await appuyer('J’ai gardé ce code');
    await appuyer('Enregistrer une copie');
    expect(Buffer.from(await ouvrirLeFichierRemis(await remis[0]!.octets, code)).includes('Catégorie a-l-abri')).toBe(true);
    await appuyer('Protéger mes données');
    await ouverte();
    expect([aLaCategorie('foyer'), aLaCategorie('a-l-abri')]).toEqual([true, true]);
  });

  it.each([
    ['au format 11', fichierV04(), () => !!app.aReprendre],
    ['refusé', new TextEncoder().encode('ceci n’est pas une base'), () => !!app.refused],
  ] as Array<[string, Uint8Array, () => boolean]>)('8, 9 · un jeu %s se copie tel quel, se protège, et se dit ensuite comme avant', async (_quoi, octets, dit) => {
    await ouvrirLApplication('/', 'sansEcrans');
    await app.ecrireMaintenant();
    poserLeJeu({ fichier: octets, instance: null, marque: 'autre' });
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Créer ma passkey');
    const code = leCode();
    await appuyer('J’ai gardé ce code');
    await appuyer('Enregistrer une copie');
    expect(base64(await ouvrirLeFichierRemis(await remis[0]!.octets, code))).toBe(base64(octets));
    await appuyer('Protéger mes données');
    await ouverte();
    await suivreLeProfil({ code });
    expect(dit()).toBe(true);
    expect(base64(jeuGarde().fichier!)).toBe(base64(octets));
  });

  it('10 · une page qui ne ferme pas la base : dit en moins de dix secondes, rien n’a changé, et recommencer aboutit', async () => {
    await deuxJeuxEnClair();
    const autre = await new Promise<IDBDatabase>((fin) => {
      const r = indexedDB.open('tirelire');
      r.onsuccess = () => fin(r.result);
    });
    await appuyer('Créer ma passkey');
    const code = leCode();
    await appuyer('J’ai gardé ce code');
    const tel = instantane();
    bouton('Protéger mes données')!.click();
    await rendu();
    expect(page()).toContain('Tirelire protège vos données…');
    const debut = performance.now();
    while (app.verrou.occupe) await pause(50);
    await rendu();
    expect(performance.now() - debut).toBeLessThan(10_000);
    expect(avis()).toMatch(/Fermez ses autres pages.*Rien n’a changé/);
    expect([h1(), instantane()]).toEqual([COPIE, tel]);
    autre.close();
    await appuyer('Protéger mes données');
    await ouverte();
    expect(demandes).toHaveLength(1);
    await suivreLeProfil({ code });
    expect(app.nomDuJeu).toBe('Jeu 2');
  });
});

describe('[niveau 0] C4 · #909 · ce qui ouvrira', () => {
  beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

  it('3 · la passkey se demande toujours sous la même valeur : la changer fermerait tout ce qui existe', async () => {
    await proteger();
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Ouvrir avec ma passkey');
    expect(demandes.map((d) => [d.quoi, new TextDecoder().decode(d.options['extensions'].prf.eval.first)])).toEqual([['create', 'tirelire/passkey/prf/v1'], ['get', 'tirelire/passkey/prf/v1']]);
  });

  it('4 · deux créations font deux passkeys, et rien de gardé ne dit laquelle demander', async () => {
    await appuyer('Créer ma passkey');
    await rouvrirLApplication('/', 'auVerrou');
    const code = await proteger();
    const [a, b] = demandes.filter((d) => d.quoi === 'create').map((d) => base64(d.options['user'].id));
    expect(a).not.toBe(b);
    expect(code).not.toBe('');
    const garde = JSON.stringify(instantane());
    for (const p of passkeys) for (const id of [base64(p.id), Buffer.from(p.id).toString('base64url'), Buffer.from(p.id).toString('hex')]) expect(garde).not.toContain(id);
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Ouvrir avec ma passkey');
    expect(demandes.at(-1)!.options['allowCredentials']).toBeUndefined();
  });

  it('7 · le gestionnaire garde le code sous l’identifiant de la passkey : Tirelire, l’appareil, le jour et l’heure ; deux protections en ont deux', async () => {
    localStorage.setItem('tirelire.deviceName', 'Téléphone d’essai');
    const vus: string[] = [];
    for (let i = 0; i < 2; i++) {
      await rouvrirLApplication('/', 'auVerrou');
      await appuyer('Créer ma passkey');
      const [nom, mot] = ['username', 'new-password'].map((a) => tous<HTMLInputElement>(`main form input[autocomplete="${a}"]`)[0]!.value);
      expect([nom, mot]).toEqual([passkeys.at(-1)!.nom, leCode()]);
      expect(nom).toMatch(/^Tirelire · \d\d\/\d\d\/\d{4} \d\d:\d\d · .* · Téléphone d’essai$/);
      vus.push(nom!);
    }
    expect(vus[0]).not.toBe(vus[1]);
  });

  it('10 · le navigateur refuse : dit, l’écran reste, et recommencer reprend avec la même passkey et le même code', async () => {
    await appuyer('Créer ma passkey');
    const code = leCode();
    pannes.ecriture = () => true;
    await appuyer('J’ai gardé ce code');
    expect(h1()).toBe(CODE);
    expect(avis()).toMatch(/refuse d’enregistrer.*rien n’en a changé.*libérez-en/);
    expect([leCode(), instantane().base]).toEqual([code, []]);
    pannes.ecriture = undefined;
    // Deux appuis : un seul geste.
    bouton('J’ai gardé ce code')!.click();
    bouton('J’ai gardé ce code')!.click();
    await rendu();
    expect(page()).toContain('Tirelire protège cet appareil…');
    await ouverte();
    expect(demandes).toHaveLength(1);
    expect(instantane().base.filter(([c]) => String(c).endsWith('/cle'))).toHaveLength(1);
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
  });

  it('11 · rechargée avant la fin : rien n’est protégé, on repart, et le code suivant est un autre', async () => {
    await appuyer('Créer ma passkey');
    const code = leCode();
    await rouvrirLApplication('/', 'auVerrou');
    expect([h1(), instantane().base]).toEqual([PASSKEY, []]);
    await appuyer('Créer ma passkey');
    expect(leCode()).not.toBe(code);
  });

  it.each([true, false])('12 · une autre page a protégé entre-temps (des données ailleurs : %s) : pas de seconde protection ; le verrou, par ce que l’autre a donné', async (memeInstant) => {
    await appuyer('Créer ma passkey');
    const perdu = leCode();
    const code = newRescueCode();
    const autre = await autrePage();
    if (memeInstant) await Promise.all([autre.proteger({ code }), appuyer('J’ai gardé ce code')]);
    else {
      await autre.proteger({ code });
      await appuyer('J’ai gardé ce code');
    }
    await libre();
    expect(h1()).toBe(VERROU);
    expect(avis()).toContain('n’ouvre rien, ne le gardez pas');
    expect(instantane().base.filter(([c]) => String(c).endsWith('/cle'))).toHaveLength(1);
    expect(page()).not.toContain(perdu);
    await taper(perdu);
    expect(h1()).toBe(VERROU);
    await taper(code);
    await ouverte();
  });
});

describe('[niveau 0] C4 · #909 · protégé, rien ne s’efface ni ne se remplace de soi-même', () => {
  let code: string;
  beforeEach(async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
  });

  it('23 · un jeu abîmé se dit, sans jeu vide à la place ; « Jeux de données » en ouvre un autre, ou le retire', async () => {
    const second = await deuxJeux();
    await app.ouvrirJeu('premier');
    await retenu();
    const octets = contenu().get(lieuGarde().fichier) as Uint8Array;
    contenu().set(lieuGarde().fichier, octets.slice(0, -5));
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await attendre(() => !!app.error, 'le refus');
    expect(app.ready).toBe(false);
    expect(page()).toMatch(/Impossible d'ouvrir la base/);
    await cliquer('Jeux de données');
    expect(page()).toContain('Abîmé');
    expect(contenu().has(lieuGarde().fichier)).toBe(true);
    await presser('Retirer « Jeu 1 » de cet appareil');
    await attendre(() => app.jeu === second && app.ready, 'le second jeu');
    await attendre(() => app.jeux.length === 1, 'le retrait');
    expect(contenu().has(lieuGarde().fichier)).toBe(false);
  });

  it('23 · la liste des jeux abîmée : dite, et l’entrée de qui a tout perdu s’ouvre ; aucun jeu vide', async () => {
    await deuxJeux();
    const cle = [...contenu().keys()].find((c) => String(c).endsWith('jeux.json'))!;
    contenu().set(cle, (contenu().get(cle) as Uint8Array).slice(0, -3));
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    expect(avis()).toContain('la liste de vos jeux de données ne se lit pas');
    expect([h1(), app.page, tous<HTMLDetailsElement>('main details')[0]!.open]).toEqual([VERROU, 'protection', true]);
  });

  it('26 · effacé depuis une autre page : celle qui le tenait le dit et n’écrit plus ; la verrouillée repart au premier lancement', async () => {
    const garde = profilSuivi()!.id;
    await (await autrePage()).effacerLeProfil(garde);
    categorie('perdue');
    await app.ecrireMaintenant().catch(() => undefined);
    await attendre(() => app.effaceAilleurs, 'le message');
    await rendu();
    expect(page()).toContain('effacées de cet appareil');
    expect(instantane().base.filter(([c]) => /cle|ledger|instance|marque|jeux/.test(String(c)))).toEqual([]);

    await ouvrirLApplication('/', 'auVerrou');
    let neuf = await proteger();
    // Celle qui tenait l'autre ne fait rien : l'événement que le navigateur envoie suffit.
    const id = profilSuivi()!.id;
    await (await autrePage()).effacerLeProfil(id);
    window.dispatchEvent(new StorageEvent('storage', { key: `tirelire/efface/${id}`, newValue: '1' }));
    await attendre(() => app.effaceAilleurs, 'le message');

    await ouvrirLApplication('/', 'auVerrou');
    neuf = await proteger();
    await rouvrirLApplication('/', 'auVerrou');
    await (await autrePage()).effacerLeSeulProfil();
    await taper(neuf);
    expect(h1()).toBe(PASSKEY);
    expect(avis()).toContain('effacé depuis une autre page');
  });
});

describe('[niveau 1] C5 · #909 · avant de protéger des données déjà là', () => {
  it('8 · la copie de chaque jeu se propose, dite chiffrée, avant que rien n’ait changé', async () => {
    await deuxJeuxEnClair();
    await appuyer('Créer ma passkey');
    await appuyer('J’ai gardé ce code');
    verifierLaCopieProposee(['Jeu 1', 'Jeu 2']);
    expect(page()).toContain('Cette copie est chiffrée : votre passkey et le code que vous venez de garder l’ouvriront');
  });

  it.fails('témoin rouge · des données protégées sans que leur copie ait été proposée', async () => {
    await deuxJeuxEnClair();
    await proteger();
    verifierLaCopieProposee(['Jeu 1', 'Jeu 2']);
  });
});

describe('[niveau 1] C5 · #909 · passkey et code perdus', () => {
  let code: string;
  beforeEach(async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    categorie('foyer');
    await app.ecrireMaintenant();
    await rouvrirLApplication('/', 'auVerrou');
  });

  it.each([
    ['abîmée', () => new Uint8Array([1, 2, 3]), /abîm/],
    ['plus récente', (v: unknown) => (v instanceof Uint8Array ? Uint8Array.from([99, ...v.slice(1)]) : { ...(v as object), v: 99 }), /plus récente.*[Mm]ettez/],
  ] as Array<[string, (v: unknown) => unknown, RegExp]>)('16, 21 · une protection %s se dit ; effacer reste possible', async (_quoi, changer, dit) => {
    const cle = [...contenu().keys()].find((c) => String(c).endsWith('/cle'))!;
    contenu().set(cle, changer(contenu().get(cle)));
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    expect(h1()).toBe(VERROU);
    expect(avis()).toMatch(dit);
    await appuyer('Effacer ce que garde cet appareil…');
    expect(h1()).toBe(PASSKEY);
  });

  it('20, 21 · perdus : l’entrée repliée dit ce qui reste ; renoncer ne change rien, refusé se dit, confirmé repart de rien', async () => {
    const entree = tous<HTMLDetailsElement>('main details')[0]!;
    expect(entree.open).toBe(false);
    for (const dit of ['un autre appareil relié', 'une copie chiffrée, enregistrée d’ici : sans passkey ni code, elle ne s’ouvre plus que sur un autre appareil relié', 'elle se rouvre toujours', 'Rien d’autre n’ouvre']) expect(t(entree)).toContain(dit);
    const tel = instantane();
    let demande = '';
    window.confirm = (m) => ((demande = String(m)), false);
    await appuyer('Effacer ce que garde cet appareil…');
    expect(demande).toMatch(/partent.*sans retour/s);
    expect(instantane()).toEqual(tel);
    window.confirm = () => true;
    surLesTransactions<unknown>((ouvrir, mode) => {
      if (mode === 'readwrite') throw new DOMException('plein', 'QuotaExceededError');
      return ouvrir();
    });
    await appuyer('Effacer ce que garde cet appareil…');
    expect(avis()).toMatch(/refuse.*rien n’a été effacé/);
    expect(instantane()).toEqual(tel);
    surLesTransactions<unknown>((ouvrir) => ouvrir());
    await appuyer('Effacer ce que garde cet appareil…');
    expect(h1()).toBe(PASSKEY);
    expect(instantane().base.filter(([c]) => /cle|ledger|instance|marque|jeux/.test(String(c)))).toEqual([]);
    const neuf = await proteger();
    expect(aLaCategorie('foyer')).toBe(false);
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    expect(h1()).toBe(VERROU);
    await taper(neuf);
    await ouverte();
  });

  it('22 · plusieurs profils : aucun ne s’efface d’ici, et chacun s’ouvre par son secret', async () => {
    const second = newRescueCode();
    await (await autrePage()).proteger({ code: second });
    const tel = instantane();
    await appuyer('Effacer ce que garde cet appareil…');
    expect(avis()).toMatch(/plus récente.*Mettez Tirelire à jour/);
    expect(instantane()).toEqual(tel);
    await taper(second);
    await ouverte();
    expect(aLaCategorie('foyer')).toBe(false);
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    expect(aLaCategorie('foyer')).toBe(true);
  });
});
