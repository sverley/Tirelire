// @vitest-environment jsdom
/**
 * Protéger l'appareil au premier lancement, l'ouvrir ensuite (#909, D107), par les écrans, sans navigateur : la passkey est
 * remplacée par ce qu'elle rend (`passkeyDEssai.ts`). Chaque titre dit le point du « Fait quand » qu'il vérifie. Ce qui
 * demande une vraie page est dans `navigateur/protection-909.test.ts`. Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ecrireBudgetJson, exampleLedger, fileKeyFromSecret, newRescueCode, type ProfileSecret } from '@tirelire/core';
import { fichierV04 } from '../../../packages/core/test/version-precedente/projet';
import { contenu, pannes, surLesTransactions } from './baseEnMemoire';
import { app, attendre, cliquer, ecran, ouvrirLApplication, pause, projet, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { jeuGarde, lieuGarde, poserLeJeu, profilSuivi, suivreLeProfil, toutGarde } from './garde';
import { aLaCategorie, bouton, categorie, deuxJeux, page, presser, retenu } from './jeuxDEssai';
import { demandes, fenetre, installerLesPasskeys, passkeys, retirerLesPasskeys, secretDe } from './passkeyDEssai';

const h1 = () => t(document.querySelector('main h1'));
const avis = () => t(document.querySelector('main [role="alert"]'));
const PASSKEY = 'Protégez Tirelire sur cet appareil';
const CODE = 'Gardez votre code de secours';
const COPIE = 'Protéger vos données';
const VERROU = 'Tirelire est verrouillé';
const primaires = () => tous<HTMLButtonElement>('main button.primary').map(t);
/** Ce que l'écran donne à remplir : le gestionnaire de mots de passe a les siens, hors de la vue. */
const aRemplir = () => tous('main input:not(.cache), main select, main textarea').length;
const leCode = () => t(document.querySelector('main .code'));
const libre = () => attendre(() => !app.verrou.occupe, 'la fin du geste');
async function appuyer(nom: string): Promise<void> {
  await presser(nom);
  await libre();
  await rendu();
}
const ouverte = () => attendre(() => app.page === 'active' && (app.ready || !!app.refused || !!app.aReprendre), 'l’application');
/** Tout ce que le navigateur garde, tel quel. */
const instantane = () => ({ base: [...contenu()].map(([c, v]) => [c, v instanceof Uint8Array ? Buffer.from(v).toString('base64') : JSON.stringify(v)]), local: { ...localStorage }, page: { ...sessionStorage } });
/** Le code tapé sur l'écran verrouillé, envoyé. */
async function taper(code: string): Promise<void> {
  await saisir(tous<HTMLInputElement>('main input[autocomplete="current-password"]')[0]!, code);
  await appuyer('Ouvrir avec le code');
}
/** Protège par la passkey et le code, jusqu'à l'application ; rend le code. */
async function proteger(): Promise<string> {
  await appuyer('Créer ma passkey');
  const code = leCode();
  await appuyer('J’ai gardé ce code');
  if (h1() === COPIE) await appuyer('Protéger mes données');
  await ouverte();
  await suivreLeProfil({ code });
  return code;
}
/** Une autre page du même navigateur : un autre exemplaire des modules. */
async function autrePage() {
  vi.resetModules();
  return { ...(await import('../src/lib/profil')), ...(await import('../src/lib/protection')) };
}
/** Ce que l'application remet : son nom, et ses octets. */
let remis: Array<{ nom: string; octets: Promise<Uint8Array> }>;
const lireLeBlob = (b: Blob) =>
  new Promise<Uint8Array>((fin) => {
    const r = new FileReader();
    r.onload = () => fin(new Uint8Array(r.result as ArrayBuffer));
    r.readAsArrayBuffer(b);
  });
const base64 = (o: Uint8Array) => Buffer.from(o).toString('base64');

beforeEach(() => {
  sessionStorage.clear();
  installerLesPasskeys();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  remis = [];
  let dernier: Blob;
  URL.createObjectURL = (b) => ((dernier = b as Blob), 'blob:essai');
  URL.revokeObjectURL = () => undefined;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (this.download) remis.push({ nom: this.download, octets: lireLeBlob(dernier) });
  };
  window.confirm = () => true;
});
afterEach(() => {
  retirerLesPasskeys();
  pannes.ecriture = undefined;
  surLesTransactions<unknown>((ouvrir) => ouvrir());
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  vi.restoreAllMocks();
});

describe('[niveau 4] #909 · protéger, sans rien déjà là', () => {
  beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

  it('1, 2 · la passkey, le code, puis le Plan vide, par les seuls boutons primaires ; rien d’autre avant', async () => {
    expect([h1(), primaires(), aRemplir(), tous('.tabbar').length]).toEqual([PASSKEY, ['Créer ma passkey'], 0, 0]);
    expect(page()).not.toMatch(/plus tard/i);
    expect(instantane().base).toEqual([]);
    tous<HTMLButtonElement>('main button.primary')[0]!.click();
    await attendre(() => h1() === CODE);
    expect([primaires(), aRemplir()]).toEqual([['J’ai gardé ce code'], 0]);
    expect(instantane().base, 'rien ne se protège avant la fin').toEqual([]);
    tous<HTMLButtonElement>('main button.primary')[0]!.click();
    await ouverte();
    expect([app.view, projet().operations, !!bouton('Construire mon budget')]).toEqual(['plan', [], true]);
  });

  it('3 · la passkey se demande chaque fois déverrouillée, sous la même valeur ; une déjà faite sert telle quelle', async () => {
    expect(page()).toContain('deux fois de suite');
    await appuyer('Créer ma passkey');
    const [creation] = demandes;
    expect(creation!.options['authenticatorSelection']).toMatchObject({ residentKey: 'required', userVerification: 'required' });
    // La changer fermerait tout ce qui existe : elle est figée ici.
    expect(new TextDecoder().decode(creation!.options['extensions'].prf.eval.first)).toBe('tirelire/passkey/prf/v1');
    await ouvrirLApplication('/', 'auVerrou');
    await appuyer('Choisir une passkey déjà faite pour Tirelire');
    expect(h1()).toBe(CODE);
    const choix = demandes.at(-1)!;
    expect([choix.quoi, choix.options['userVerification'], choix.options['allowCredentials'], passkeys.length]).toEqual(['get', 'required', undefined, 1]);
    expect(new TextDecoder().decode(choix.options['extensions'].prf.eval.first)).toBe('tirelire/passkey/prf/v1');
  });

  it('3 · le système ne rend le secret qu’en la redemandant : c’est cette passkey-là, et elle ouvre ensuite', async () => {
    fenetre.creer = 'apresCoup';
    await proteger();
    expect(demandes.map((d) => d.quoi)).toEqual(['create', 'get']);
    expect(base64(demandes[1]!.options['allowCredentials'][0].id)).toBe(base64(passkeys[0]!.id));
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Ouvrir avec ma passkey');
    await ouverte();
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

  it('5 · la page ne peut pas en demander : elle le dit, et le bouton primaire mène au code, seul moyen d’ouvrir', async () => {
    retirerLesPasskeys();
    await ouvrirLApplication('/', 'auVerrou');
    expect(page()).toContain('ne peut pas demander de passkey');
    expect(primaires()).toEqual(['Continuer avec un code']);
    await appuyer('Continuer avec un code');
    expect(page()).toContain('il est l’unique moyen');
  });

  it('5 · sans secret : dit, avec le nom de celle qui vient de naître pour rien ; choisie, aucun nom', async () => {
    fenetre.creer = 'sansSecret';
    await appuyer('Créer ma passkey');
    expect(t(document.querySelector('main .nom'))).toBe(passkeys[0]!.nom.replace(/\s+/g, ' '));
    expect(primaires()).toEqual(['Continuer avec un code']);
    await ouvrirLApplication('/', 'auVerrou');
    fenetre.donner = 'sansSecret';
    await appuyer('Choisir une passkey déjà faite pour Tirelire');
    expect(page()).toContain('ne donne pas à Tirelire de quoi protéger');
    expect(document.querySelector('main .nom')).toBeNull();
  });

  it('5 · la fenêtre annulée : dit ; recommencer, ou le code seul, jamais d’office', async () => {
    expect(bouton('Protéger par un code seul')).toBeUndefined();
    fenetre.creer = 'annule';
    await appuyer('Créer ma passkey');
    expect([h1(), primaires()]).toEqual([PASSKEY, ['Recommencer']]);
    expect(avis()).toContain('Recommencez');
    fenetre.creer = 'secret';
    await appuyer('Recommencer');
    expect(page()).not.toContain('l’unique moyen');
    await ouvrirLApplication('/', 'auVerrou');
    fenetre.creer = 'annule';
    await appuyer('Créer ma passkey');
    await appuyer('Protéger par un code seul');
    expect(page()).toContain('l’unique moyen');
  });

  it('5 · née, puis pas donnée : recommencer la redemande, sans en créer une autre', async () => {
    fenetre.creer = 'apresCoup';
    fenetre.donner = 'annule';
    await appuyer('Créer ma passkey');
    fenetre.donner = 'secret';
    await appuyer('Recommencer');
    expect([h1(), passkeys.length]).toEqual([CODE, 1]);
  });

  it('6 · le code, et ce qu’il faut en savoir ; le copier dit s’il a réussi', async () => {
    await appuyer('Créer ma passkey');
    expect(leCode()).toMatch(/^([0-9A-Z]{4}-){6}[0-9A-Z]{4}$/);
    for (const dit of ['Il ne se montrera plus', 'gestionnaire de mots de passe', 'Ne le donnez à personne', 'est perdu, sauf sur un autre appareil relié, ou dans une copie']) expect(page()).toContain(dit);
    expect(page(), 'les fichiers ne se chiffrent pas encore (#905)').not.toMatch(/fichiers? enregistrés? .*code/);
    await appuyer('Copier le code');
    expect(page()).toContain('Rien n’a été copié');
    const copies: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x: string) => void copies.push(x) } });
    await appuyer('Copier le code');
    await attendre(() => page().includes('Code copié'));
    expect(copies).toEqual([leCode()]);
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

  it('14 · un budget porté par l’adresse attend la protection, puis le verrou, et se traite une fois', async () => {
    const l = { ...exampleLedger(), operations: [], subOperations: [], shortfallAnswers: [] };
    const adresse = `/#budget=${encodeURIComponent(JSON.stringify(ecrireBudgetJson({ ...l, categories: [{ ...l.categories[0]!, name: 'Budget inventé' }, ...l.categories.slice(1)] })))}`;
    await ouvrirLApplication(adresse, 'auVerrou');
    expect(h1()).toBe(PASSKEY);
    expect(page()).not.toContain('inventé');
    await proteger();
    await attendre(() => !!app.assistant && JSON.stringify(app.assistant).includes('inventé'), 'le budget de l’adresse');
    await rouvrirLApplication(adresse, 'auVerrou');
    await rouvrirLApplication(window.location.pathname + window.location.hash, 'auVerrou');
    expect(h1()).toBe(VERROU);
    expect(page()).not.toContain('inventé');
    await appuyer('Ouvrir avec ma passkey');
    await ouverte();
    await attendre(() => !!app.assistant && JSON.stringify(app.assistant).includes('inventé'), 'le budget de l’adresse');
  });

  it('29, 30 · les clés de fichier du code et de la passkey sont gardées, chiffrées, et se relisent par l’un ou par l’autre', async () => {
    const code = await proteger();
    const passkey = secretDe(passkeys[0]!, new TextEncoder().encode('tirelire/passkey/prf/v1'));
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

describe('[niveau 4] #909 · protéger des données déjà là', () => {
  /** Deux jeux en clair, « Jeu 1 » (la catégorie « foyer ») et « Jeu 2 » (« vacances », le dernier ouvert). */
  async function deuxJeuxEnClair() {
    await ouvrirLApplication('/', 'sansEcrans');
    await deuxJeux();
    categorie('vacances');
    await app.ecrireMaintenant();
    const avant = toutGarde();
    await rouvrirLApplication('/', 'auVerrou');
    return avant;
  }

  it('8, 9 · trois écrans, une copie par jeu, puis tout est là, et le dernier ouvert s’ouvre', async () => {
    const avant = await deuxJeuxEnClair();
    const tel = instantane();
    expect(page()).toContain('Rien ne sera perdu');
    expect(page()).not.toMatch(/Jeu 1|foyer/);
    await appuyer('Créer ma passkey');
    const code = leCode();
    await appuyer('J’ai gardé ce code');
    expect([h1(), primaires()]).toEqual([COPIE, ['Protéger mes données']]);
    expect(page()).toContain('n’est pas chiffrée');
    await appuyer('Enregistrer une copie de « Jeu 1 »');
    await appuyer('Enregistrer une copie de « Jeu 2 »');
    expect(instantane(), 'rien de gardé n’a changé').toEqual(tel);
    const { LedgerStore } = await import('@tirelire/core');
    const { default: initSqlJs } = await import('sql.js');
    const copies = await Promise.all(remis.map(async (r) => (await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: await r.octets })).load().categories.map((c) => c.id)));
    expect(copies[0]).toContain('foyer');
    expect(copies[1]).toContain('vacances');
    await appuyer('Protéger mes données');
    await ouverte();
    await suivreLeProfil({ code });
    expect(toutGarde()).toEqual(avant);
    expect([app.nomDuJeu, aLaCategorie('vacances'), app.sauvegarde]).toEqual(['Jeu 2', true, undefined]);
    expect(contenu().has('ledger.sqlite')).toBe(false);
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
    await appuyer('J’ai gardé ce code');
    await appuyer('Enregistrer une copie');
    expect(Buffer.from(await remis[0]!.octets).includes('Catégorie a-l-abri')).toBe(true);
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
    expect(base64(await remis[0]!.octets)).toBe(base64(octets));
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

describe('[niveau 4] #909 · ouvrir', () => {
  let code: string;
  beforeEach(async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    categorie('foyer');
    await app.ecrireMaintenant();
    await rouvrirLApplication('/', 'auVerrou');
  });
  const verrouillee = () => expect([h1(), app.page, app.ledger.categories]).toEqual([VERROU, 'protection', []]);

  it('13, 18, 27 · le verrou ne montre rien, n’ouvre aucune fenêtre de lui-même, et aucun événement ne le passe', async () => {
    verrouillee();
    expect(demandes, 'une seule : la création').toHaveLength(1);
    expect(primaires()).toEqual(['Ouvrir avec ma passkey']);
    expect([tous('.tabbar').length, tous('input[type="date"]').length, document.title]).toEqual([0, 0, document.title.replace(/foyer/i, '')]);
    expect(page()).not.toMatch(/Jeu 1|foyer|Sauvegarde à faire|Installer|Tout effacer|Réglages|copilote/i);
    const tel = instantane();
    for (const e of ['focus', 'popstate', 'hashchange', 'pagehide', 'beforeunload', 'online']) window.dispatchEvent(new Event(e));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(app.back()).toBe(false);
    await pause(60);
    verrouillee();
    expect(instantane()).toEqual(tel);
  });

  it('14 · une adresse qui arrive pendant que l’écran est verrouillé attend, n’est pas montrée, puis se lit une fois', async () => {
    const adresse = `#budget=${encodeURIComponent('pas un budget')}`;
    window.location.hash = adresse;
    await pause(60);
    await rendu();
    verrouillee();
    expect([window.location.hash, page().includes("Le budget de l'adresse")]).toEqual([adresse, false]);
    await taper(code);
    await ouverte();
    await attendre(() => page().includes("Le budget de l'adresse n'a pas été importé"), 'la lecture');
    expect(window.location.hash).toBe('');
  });

  it('13 · protégé par le code seul, ou sans passkey possible d’ici : le code, et l’écran le dit', async () => {
    retirerLesPasskeys();
    await rouvrirLApplication('/', 'auVerrou');
    expect([primaires(), !!bouton('Ouvrir avec ma passkey')]).toEqual([['Ouvrir avec le code'], false]);
    expect(page()).toContain('seul le code de secours');
    await taper(code);
    await ouverte();
    expect(aLaCategorie('foyer')).toBe(true);
  });

  it('15, 17 · le code en minuscules, avec des espaces, relu à la demande, par la touche Entrée ; la passkey n’est pas demandée', async () => {
    const champ = tous<HTMLInputElement>('main input[autocomplete="current-password"]')[0]!;
    expect(champ.type).toBe('password');
    tous<HTMLInputElement>('main .lisible input')[0]!.click();
    await rendu();
    expect(champ.type).toBe('text');
    await saisir(champ, ` ${code.toLowerCase().replaceAll('-', ' ')} `);
    champ.form!.requestSubmit();
    await ouverte();
    expect(demandes).toHaveLength(1);
    expect(aLaCategorie('foyer')).toBe(true);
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

  it.each([
    ['abîmée', () => new Uint8Array([1, 2, 3])],
    ['plus récente', (v: unknown) => (v instanceof Uint8Array ? Uint8Array.from([99, ...v.slice(1)]) : { ...(v as object), v: 99, format: 99, version: 99 })],
  ] as Array<[string, (v: unknown) => unknown]>)('16, 21 · une protection %s se dit ; effacer reste possible', async (_quoi, changer) => {
    const cle = [...contenu().keys()].find((c) => String(c).endsWith('/cle'))!;
    contenu().set(cle, changer(contenu().get(cle)));
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    expect(h1()).toBe(VERROU);
    expect(avis()).not.toBe('');
    await appuyer('Effacer ce que garde cet appareil…');
    expect(h1()).toBe(PASSKEY);
  });

  it('18 · une nouvelle version prête se propose sur l’écran verrouillé', async () => {
    const { miseAJour } = await import('../src/lib/miseAJour.svelte');
    miseAJour.prete = true;
    await rendu();
    expect(page()).toContain('Une nouvelle version de Tirelire est prête');
    expect(!!bouton('Recharger')).toBe(true);
    miseAJour.prete = false;
  });

  it('19 · ouverte : un autre jeu, l’exemple, « Tout effacer » ne redemandent rien, et la même passkey ouvre ensuite', async () => {
    await taper(code);
    await ouverte();
    await suivreLeProfil({ code });
    await deuxJeux();
    expect(await app.ouvrirJeu('premier')).toBe(true);
    await app.loadExample();
    await app.eraseAll();
    await app.ecrireMaintenant();
    await retenu();
    expect(app.page).toBe('active');
    expect(demandes).toHaveLength(1);
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Ouvrir avec ma passkey');
    await ouverte();
    expect(app.jeux).toHaveLength(2);
  });

  it('20, 21 · perdus : l’entrée repliée dit ce qui reste ; renoncer ne change rien, refusé se dit, confirmé repart de rien', async () => {
    const entree = tous<HTMLDetailsElement>('main details')[0]!;
    expect(entree.open).toBe(false);
    for (const dit of ['un autre appareil relié', 'une copie que vous avez enregistrée', 'Rien d’autre n’ouvre']) expect(t(entree)).toContain(dit);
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

  it('28 · ni la passkey, ni le code, ni ce qui en dérive ne sont dans ce qui est gardé, un fichier ou une requête', async () => {
    const requetes: string[] = [];
    vi.stubGlobal('fetch', async (...a: unknown[]) => (requetes.push(JSON.stringify(a)), new Response('')));
    try {
      await taper(newRescueCode());
      const refus = avis();
      await taper(code);
      await ouverte();
      await app.saveBackup();
      await pause();
      expect(requetes).toEqual([]);
      const passkey = secretDe(passkeys[0]!, new TextEncoder().encode('tirelire/passkey/prf/v1'));
      const secrets = [passkey, profilSuivi()!.cle as Uint8Array, fileKeyFromSecret({ code }), fileKeyFromSecret({ passkey })];
      const fichier = Buffer.from(await remis[0]!.octets).toString('latin1');
      const partout = [JSON.stringify(instantane()), fichier, location.href, JSON.stringify(history.state), refus, page()].join('\n');
      for (const texte of [code, code.replaceAll('-', '')]) expect(partout).not.toContain(texte);
      for (const s of secrets) {
        expect(s.length).toBe(32);
        for (const f of ['base64', 'base64url', 'hex', 'latin1'] as const) expect(partout).not.toContain(Buffer.from(s).toString(f));
        expect(partout).not.toContain([...s].join(','));
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('[niveau 4] #909 · ce que #908 refuse, dit à l’écran', () => {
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

  it('24 · une saisie mise à l’abri illisible se signale une fois, sans rien bloquer', async () => {
    categorie('foyer');
    await app.ecrireMaintenant();
    await rouvrirLApplication('/', 'auVerrou');
    localStorage.setItem(`${lieuGarde().abri}abime`, 'n’importe quoi');
    await taper(code);
    await ouverte();
    await attendre(() => app.abriIllisible, 'le signal');
    await rendu();
    expect(page()).toMatch(/n’a pas pu être (?:relue|lue|reprise)/);
    expect(aLaCategorie('foyer')).toBe(true);
    await presser('J’ai vu');
    expect(app.abriIllisible).toBe(false);
    // Il reste jusqu'au prochain enregistrement (#908, point 23), et ne se dit plus ensuite.
    categorie('apres');
    await app.ecrireMaintenant();
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    await rendu();
    expect(app.abriIllisible).toBe(false);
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
    const neuf = await proteger();
    await rouvrirLApplication('/', 'auVerrou');
    await (await autrePage()).effacerLeSeulProfil();
    await taper(neuf);
    expect(h1()).toBe(PASSKEY);
    expect(avis()).toContain('effacé depuis une autre page');
  });

  it('25 · la base retenue par une autre page : le message dit de fermer les autres pages, et que la saisie est à l’abri', async () => {
    app.enregistrementRefuse = true;
    app.enregistrementRetenu = 'abri';
    await rendu();
    const m = t(document.querySelector('.refus-enregistrement'));
    expect(m).toMatch(/fermez les autres onglets.*à l’abri/);
    expect(m).not.toMatch(/navigateur les refuse|seront perdues/);
  });
});
