// @vitest-environment jsdom
/**
 * Harnais d'audit de #983, premier fichier : I7, C4, C5 et I12, niveaux 0 et 1, au registre — composé des tests du codeur, complétés.
 * Se servir de Tirelire sans chiffrement, protéger ensuite, retirer le chiffrement (D107). Sans navigateur ; chaque titre dit le point du « Fait
 * quand ». Les autres niveaux sont dans `sans-chiffrement-983-ecran-harnais.test.ts`. Une « page » de plus est un autre exemplaire des modules,
 * sur le même stockage. Données inventées (D84).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FORMAT_VERSION, memberList, newRescueCode } from '@tirelire/core';
import { executer } from '../../../packages/core/bin/commandes';
import { differences, lire, type Lectures } from '../../../packages/core/test/formats-publies/lectures';
import { fichierDe, jsonDe, surLeDisque } from '../../../packages/core/test/formats-publies/verifier';
import { fichierV04 } from '../../../packages/core/test/version-precedente/projet';
import { contenu, pannes, surLesTransactions } from './baseEnMemoire';
import { app, attendre, ecran, ouvrirLApplication, pause, rendu, rouvrirLApplication, t, tous } from './ecran';
import { remisApres } from './fichiersChiffresDEssai';
import { abrisGardes, jeuGarde, poserLeJeu, poserUnRepere, repere, suivreLeProfil, toutGarde } from './garde';
import { aLaCategorie, categorie, deuxJeux, page, retenu } from './jeuxDEssai';
import { ailleurs, entrerDAilleurs, leCodeDIci, nature, parSynchronisation, passkeyDAilleurs, protege, relie, secretTire, synchroniser } from './passkey927';
import { appuyer, autrePage, avis, base64, chaqueTestSurUnAppareilNeuf, deuxJeuxEnClair, h1, leCode, ouverte, PASSKEY, proteger, remis, taper, VERROU } from './protectionDEssai';
import { sqlJs, sync } from './salonDEssai';
import { choisirSans, cles, demanderLeRetrait, duProfil, EN_CLAIR, installerLesVerrous, protegerDansReglages, retirer, SANS, secondePage, section, sansVerrous, stockage } from './sansChiffrementDEssai';
import { secondePage as pageProtegee } from './verrouillerDEssai';

vi.mock('../../../packages/core/bin/machine-page', async () => ({
  ...(await import('node:fs/promises')),
  ...(await import('node:path')),
  DEPOT: process.cwd(),
  dossierDAppel: () => process.cwd(),
}));

chaqueTestSurUnAppareilNeuf();
let code: string;
beforeEach(async () => {
  sansVerrous();
  await suivreLeProfil();
});
/** Le navigateur emporte la page, une écriture en cours n'ayant pas abouti : la saisie est à l'abri. */
async function mourir(): Promise<void> {
  pannes.ecriture = () => true;
  window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  await pause(60);
  (app as unknown as { page: string }).page = 'attente';
}
/** Le choix, là où l'application s'ouvre sur ce qui est à reprendre. */
async function choisirSansOuvrir(): Promise<void> {
  await appuyer('Continuer sans chiffrement…');
  await appuyer('Ouvrir sans chiffrement');
  await ouverte();
}
/** Hors du profil, la base ne garde rien. Partagée avec le témoin rouge. */
const verifierQueRienNEstEnClair = () => expect(cles().filter((c) => !/^(profil|efface)\//.test(c))).toEqual([]);
/** Ce que l'appareil garde, à l'octet près. Partagée avec le témoin rouge. */
const verifierQueToutEstLa = (avant: ReturnType<typeof toutGarde>) => expect(toutGarde()).toEqual(avant);
/** Une copie que rien ne ferme. Partagée avec le témoin rouge. */
const verifierLaCopieEnClair = (octets: Uint8Array) => expect(new TextDecoder().decode(octets.slice(0, 15))).toBe('SQLite format 3');

describe('[niveau 0] I7 · #983 · sans ce choix, rien ne s’ouvre, ne s’écrit ni ne sort en clair', () => {
  it('3 · le navigateur refuse de retenir le choix : dit, rien ne s’ouvre ni ne change ; recommencer aboutit', async () => {
    await deuxJeuxEnClair();
    const brut = stockage();
    await appuyer('Continuer sans chiffrement…');
    pannes.ecriture = () => true;
    await appuyer('Ouvrir sans chiffrement');
    expect([h1(), app.page]).toEqual([SANS, 'protection']);
    expect(avis()).toContain('votre choix n’est pas retenu');
    expect(stockage()).toEqual(brut);
    pannes.ecriture = undefined;
    await appuyer('Ouvrir sans chiffrement');
    await ouverte();
    expect(app.sansChiffrement).toBe(true);
  });

  it('3 · une autre page a protégé entre-temps : le choix ne passe pas, l’écran verrouillé paraît', async () => {
    await deuxJeuxEnClair();
    await appuyer('Continuer sans chiffrement…');
    await (await autrePage()).proteger({ code: newRescueCode() });
    const garde = stockage();
    await appuyer('Ouvrir sans chiffrement');
    expect([h1(), app.page]).toEqual([VERROU, 'protection']);
    expect(avis()).toContain('vient d’être protégé depuis une autre page');
    expect(avis()).not.toContain('le code que vous venez de voir');
    expect(stockage()).toEqual(garde);
  });

  it.each(['absente', 'abîmée'])('3 · une clé de profil %s ne vaut jamais ce choix, même si la base le portait : le verrou paraît, et rien ne change', async (quoi) => {
    await ouvrirLApplication('/', 'auVerrou');
    await proteger();
    categorie('foyer');
    await app.ecrireMaintenant();
    const cle = cles().find((c) => c.endsWith('/cle'))!;
    if (quoi === 'absente') contenu().delete(cle);
    else contenu().set(cle, new Uint8Array([1, 2, 3]));
    contenu().set('sans-chiffrement', true);
    const { base } = stockage();
    await rouvrirLApplication('/', 'auVerrou');
    expect([app.page, app.sansChiffrement, h1()]).toEqual(['protection', false, VERROU]);
    expect(stockage().base).toEqual(base);
  });

  it('5, 7 · des données retrouvées par une passkey : l’appareil reste sans chiffrement, et ne garde ni profil ni secret', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    const secret = passkeyDAilleurs();
    await ailleurs(secret, 'Bureau');
    await parSynchronisation();
    await app.ecrireMaintenant();
    expect([aLaCategorie('chez-Bureau'), app.sansChiffrement, duProfil()]).toEqual([true, true, []]);
    const garde = [...contenu().values()].map((v) => (v instanceof Uint8Array ? Buffer.from(v).toString('latin1') : JSON.stringify(v))).join(' ');
    for (const f of ['latin1', 'hex', 'base64', 'base64url'] as const) expect(garde).not.toContain(Buffer.from(secret).toString(f));
  });

  it('6 · le clair ne sort que par choix : ni sans avoir choisi, ni protégé avec des clés qui ne se lisent pas', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    await protegerDansReglages();
    const { enregistrerEnClair } = await import('../src/lib/fichierChiffre');
    const { profilOuvert } = await import('../src/lib/profil');
    const nombre = remis.length;
    await expect(enregistrerEnClair('x.sqlite', new Uint8Array(3))).rejects.toThrow('rien n’est enregistré en clair');
    const profil = profilOuvert()!;
    contenu().set(`profil/${profil.id}/fichiers`, new Uint8Array(40));
    profil.fichiers = new Uint8Array(40);
    expect(await app.saveBackup()).toBe(false);
    expect([app.copieImpossible !== '', remis.length]).toEqual([true, nombre]);
  });

  it('11 · une autre page protège : celle qui était sans chiffrement suit, et n’écrit plus en clair', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    categorie('ici');
    const code = newRescueCode();
    const p = await autrePage();
    await p.proteger({ code });
    await attendre(() => app.page === 'attente', 'l’attente');
    verifierQueRienNEstEnClair();
    const b = await pageProtegee(code);
    expect(b.ledger.categories.some((c) => c.id === 'ici')).toBe(true);
  });

  it.fails('témoin rouge · un appareil protégé qui garde encore un jeu en clair', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await proteger();
    contenu().set('ledger.sqlite', new Uint8Array(3));
    verifierQueRienNEstEnClair();
  });
});

describe('[niveau 0] C4 · #983 · choisir, protéger et retirer ne perdent aucune donnée ni saisie', () => {
  it('2, 3 · des données d’avant, en clair : elles ne valent pas choix, et rien ne s’écrit avant ; choisi, aucun octet n’en change', async () => {
    const avant = await deuxJeuxEnClair();
    const brut = stockage();
    expect(h1()).toBe(PASSKEY);
    await rouvrirLApplication('/', 'auVerrou');
    expect([h1(), stockage()]).toEqual([PASSKEY, brut]);
    await choisirSans();
    await pause(500);
    verifierQueToutEstLa(avant);
    expect(app.jeux.map((j) => j.nom)).toEqual(['Jeu 1', 'Jeu 2']);
    expect(aLaCategorie('vacances')).toBe(true);
    await rouvrirLApplication('/', 'auVerrou');
    expect(aLaCategorie('vacances')).toBe(true);
    verifierQueToutEstLa(avant);
  });

  it('2, 3 · une saisie que la version précédente avait mise à l’abri revient', async () => {
    await ouvrirLApplication('/', 'sansEcrans');
    categorie('foyer');
    await app.ecrireMaintenant();
    categorie('à l’abri');
    await mourir();
    pannes.ecriture = undefined;
    await rouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    expect([aLaCategorie('foyer'), aLaCategorie('à l’abri')]).toEqual([true, true]);
  });

  it('2, 9, 10 · des données d’un format plus ancien : gardées à l’octet près sans chiffrement, protégées puis retirées, puis reprises', async () => {
    const octets = fichierV04();
    await ouvrirLApplication('/', 'sansEcrans');
    await app.ecrireMaintenant();
    poserLeJeu({ fichier: octets, instance: null, marque: 'autre' });
    await rouvrirLApplication('/', 'auVerrou');
    await choisirSansOuvrir();
    expect([!!app.aReprendre, base64(jeuGarde().fichier!)]).toEqual([true, base64(octets)]);
    expect(page()).toContain('Elle n’est pas chiffrée, comme ces données ici');
    const code = newRescueCode();
    await app.proteger({ code });
    await suivreLeProfil({ code });
    expect([app.sansChiffrement, base64(jeuGarde().fichier!)]).toEqual([false, base64(octets)]);
    await app.retirerLeChiffrement();
    await suivreLeProfil();
    expect([!!app.aReprendre, app.sansChiffrement, base64(jeuGarde().fichier!)]).toEqual([true, true, base64(octets)]);
    await app.ouvrirMesDonnees();
    await attendre(() => app.ready, 'les données reprises');
    const lues = app.ledger.operations.length;
    expect(lues).toBeGreaterThan(0);
    await rouvrirLApplication('/', 'auVerrou');
    expect(app.ledger.operations.length).toBe(lues);
  });

  it('10 · un appareil relié le reste : même clé, mêmes membres, et les saisies passent dans les deux sens sans approbation', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await protege();
    await relie();
    const autre = await entrerDAilleurs(secretTire(0), 'Portable');
    await synchroniser();
    const groupe = () => [app.store.siteId, app.store.getLocal('dataset_key'), memberList(app.store)!.members.map((m) => m.id).sort()];
    const avant = groupe();
    await retirer(leCodeDIci);
    expect(groupe()).toEqual(avant);
    categorie('après');
    app.go('sync');
    await rendu();
    await synchroniser();
    autre.upsert('categories', { id: 'de-l-autre', name: 'x', nature: 'expense' });
    await sync(autre);
    await synchroniser();
    expect([autre.load().categories.some((c) => c.id === 'après'), aLaCategorie('de-l-autre')]).toEqual([true, true]);
    await rouvrirLApplication('/', 'sansEcrans'); // la page s'arrête avant que le relais du test ne disparaisse
  });

  it('5 · plusieurs jeux, l’exemple, une saisie à l’abri quand la page se ferme : tout revient', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    const second = await deuxJeux();
    await app.loadExample();
    await app.ecrireMaintenant();
    await retenu();
    pannes.ecriture = () => true;
    categorie('dernière');
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    await pause(60);
    expect(Object.keys({ ...localStorage }).some((c) => c.startsWith(`tirelire/jeu/${second}/abri/`))).toBe(true);
    (app as unknown as { page: string }).page = 'attente';
    const suite = rouvrirLApplication('/', 'auVerrou');
    await pause(35);
    pannes.ecriture = undefined;
    await suite;
    expect([app.jeu, aLaCategorie('dernière')]).toEqual([second, true]);
    expect(await app.ouvrirJeu('premier')).toBe(true);
    expect(aLaCategorie('foyer')).toBe(true);
  });

  it('9 · la section dit l’appareil sans chiffrement ; renoncer, ou quitter l’écran, ne change rien ; protégé, rien n’est en clair ni perdu, le brouillon de l’assistant compris', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    const second = await deuxJeux();
    categorie('vacances');
    await app.ecrireMaintenant();
    await retenu();
    const avant = toutGarde();
    const brut = stockage();
    await ecran('Réglages');
    expect(section()).toContain(EN_CLAIR);
    await appuyer('Chiffrer mes données…');
    expect(t(document.querySelector('[data-reglage="protection"] h3'))).toBe(PASSKEY);
    expect(page()).not.toContain('Continuer sans chiffrement');
    await appuyer('Créer ma passkey');
    await appuyer('Renoncer');
    expect(section()).toContain(EN_CLAIR);
    await appuyer('Chiffrer mes données…');
    app.go('sync');
    await rendu();
    expect(app.verrou.depuisReglages).toBe(false);
    expect(stockage()).toEqual(brut);
    app.assistant = { essai: 1 } as never;
    const code = await protegerDansReglages({ passkey: true });
    expect([app.jeu, app.sansChiffrement, app.protection?.par.toSorted(), (app.assistant as unknown as { essai: number }).essai]).toEqual([second, false, ['code', 'passkey'], 1]);
    expect(toutGarde()).toEqual({ ...avant, 'jeux.json': toutGarde()['jeux.json'] });
    verifierQueRienNEstEnClair();
    app.assistant = undefined;
    await rouvrirLApplication('/', 'auVerrou');
    expect(h1()).toBe(VERROU);
    await app.verrou.ouvrirParCode(code);
    await ouverte();
    expect(aLaCategorie('vacances')).toBe(true);
  });

  it('9 · le navigateur refuse : dit, l’appareil reste sans chiffrement et s’enregistre ; recommencer aboutit avec le même code', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    categorie('ici');
    await app.ecrireMaintenant();
    await ecran('Réglages');
    await appuyer('Chiffrer mes données…');
    app.verrou.montrerLeCode();
    await rendu();
    const code = leCode();
    await appuyer('J’ai gardé ce code');
    // La copie offerte avant de protéger sort chiffrée, comme son écran le dit.
    expect(page()).toContain('Cette copie est chiffrée');
    const copie = await remisApres(async () => tous<HTMLButtonElement>('[data-reglage="protection"] button').find((b) => t(b) === 'Enregistrer une copie')!.click());
    expect(new TextDecoder().decode(copie.slice(0, 15))).not.toBe('SQLite format 3');
    expect(remis.at(-1)!.nom).toMatch(/\.tirelire$/);
    const brut = stockage();
    pannes.ecriture = (c) => c.endsWith('ledger.sqlite');
    await appuyer('Protéger mes données');
    pannes.ecriture = undefined;
    expect(section()).toContain('vos données ne sont pas protégées');
    expect(stockage()).toEqual(brut);
    expect(app.sansChiffrement).toBe(true);
    categorie('après');
    expect(await app.ecrireMaintenant()).toBe(true);
    const octets = await remisApres(() => app.saveBackup());
    expect(new TextDecoder().decode(octets.slice(0, 6))).toBe('SQLite');
    await appuyer('Protéger mes données');
    await ouverte();
    await suivreLeProfil({ code });
    expect([aLaCategorie('ici'), aLaCategorie('après'), !!jeuGarde().fichier]).toEqual([true, true, true]);
  });

  it('10 · deux jeux, la liste, les repères, un abri d’un jeu fermé : tout est là, en clair, à l’octet près ; l’identité ne change pas ; rechargée, l’application s’ouvre', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    const second = await deuxJeux();
    categorie('vacances');
    poserUnRepere('dernierPatron', 'general');
    poserUnRepere('blocsVus.x', '[1]', second);
    await app.ecrireMaintenant();
    await retenu();
    // Une saisie du second jeu reste à l'abri ; la page se rouvre sur le premier.
    categorie('à l’abri');
    await mourir();
    const abris = abrisGardes(second).length;
    expect(abris).toBeGreaterThan(0);
    sessionStorage.clear();
    pannes.ecriture = undefined;
    const suite = rouvrirLApplication('/', 'auVerrou');
    await suite;
    sessionStorage.setItem(`tirelire/profil/${cles().find((c) => c.endsWith('/cle'))!.split('/')[1]}/jeu`, 'premier');
    await taper(code);
    await ouverte();
    await suivreLeProfil({ code });
    await retenu();
    const site = app.store.siteId;
    const avant = toutGarde();
    await retirer(code);
    expect([app.jeu, app.sansChiffrement, app.protection, app.store.siteId]).toEqual(['premier', true, undefined, site]);
    verifierQueToutEstLa(avant);
    expect(duProfil()).toEqual([]);
    expect([repere('dernierPatron'), repere('blocsVus.x', second)]).toEqual(['general', '[1]']);
    expect(section()).toContain(EN_CLAIR);
    await rouvrirLApplication('/', 'auVerrou');
    expect([app.page, aLaCategorie('foyer')]).toEqual(['active', true]);
    expect(await app.ouvrirJeu(second)).toBe(true);
    expect([aLaCategorie('vacances'), aLaCategorie('à l’abri')]).toEqual([true, true]);
    await app.ecrireMaintenant();
    expect(cles().filter((c) => c.endsWith('abris'))).toEqual([]);
  });

  it('10, 12 · un abri recueilli, puis protéger de nouveau : la saisie suit, la clé est neuve, et l’ancien code n’ouvre plus', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    const second = await deuxJeux();
    await app.ecrireMaintenant();
    categorie('à l’abri');
    await mourir();
    sessionStorage.clear();
    pannes.ecriture = undefined;
    await rouvrirLApplication('/', 'auVerrou');
    const id = cles().find((c) => c.endsWith('/cle'))!.split('/')[1]!;
    sessionStorage.setItem(`tirelire/profil/${id}/jeu`, 'premier');
    await taper(code);
    await ouverte();
    await suivreLeProfil({ code });
    await retirer(code);
    expect(cles()).toContain(`jeu/${second}/abris`);
    const neuf = await protegerDansReglages();
    expect(cles().filter((c) => !/^(profil|efface)\//.test(c))).toEqual([]);
    expect(cles().find((c) => c.endsWith('/cle'))!.split('/')[1]).not.toBe(id);
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    expect(h1()).toBe(VERROU);
    await taper(neuf);
    await ouverte();
    expect(await app.ouvrirJeu(second)).toBe(true);
    expect(aLaCategorie('à l’abri')).toBe(true);
    await suivreLeProfil({ code: neuf });
    await app.ouvrirJeu('premier');
    await rendu();
    await retirer(neuf);
    expect(await app.ouvrirJeu(second)).toBe(true);
    expect(aLaCategorie('à l’abri')).toBe(true);
  });

  it('10 · refusé à n’importe quelle écriture : dit, rien ne change, la page continue sous le profil ; recommencer aboutit', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    await deuxJeux();
    await app.ecrireMaintenant();
    await retenu();
    const brut = stockage();
    let ecritures = Infinity;
    for (let n = 0; n < ecritures; n++) {
      let i = 0;
      pannes.ecriture = () => i++ === n;
      const refus = await demanderLeRetrait(code);
      pannes.ecriture = undefined;
      if (!refus) {
        ecritures = n;
        break;
      }
      expect(refus).toContain('le chiffrement n’est pas retiré, rien n’a changé');
      expect(stockage()).toEqual(brut);
      expect([app.sansChiffrement, app.page]).toEqual([false, 'active']);
    }
    expect(ecritures).toBeGreaterThan(12);
    await ouverte();
    expect([app.sansChiffrement, duProfil()]).toEqual([true, []]);
  });

  it('10 · une saisie faite pendant le retrait est gardée, que l’abri tienne ou non', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    for (const plein of [false, true]) {
      await suivreLeProfil();
      await ouvrirLApplication('/', 'auVerrou');
      code = await proteger();
      await app.ecrireMaintenant();
      await retenu();
      const panne = plein
        ? vi.spyOn(Storage.prototype, 'setItem').mockImplementation((cle: string) => {
            if (cle.includes('abri/')) throw new DOMException('plein', 'QuotaExceededError');
          })
        : undefined;
      let fait = false;
      surLesTransactions<unknown>((ouvrir, mode) => {
        const { profil } = { profil: cles().some((c) => c.endsWith('/cle')) };
        if (mode === 'readwrite' && profil && !fait) {
          fait = true;
          queueMicrotask(() => app.setSetting('periodStartDay', 17));
        }
        return ouvrir();
      });
      await retirer(code);
      surLesTransactions<unknown>((ouvrir) => ouvrir());
      expect([fait, app.ledger.settings.periodStartDay, app.enregistrementRefuse]).toEqual([true, 17, false]);
      await app.ecrireMaintenant();
      panne?.mockRestore();
      await rouvrirLApplication('/', 'auVerrou');
      expect(app.ledger.settings.periodStartDay).toBe(17);
    }
  });

  it('10 · un jeu abîmé fait refuser en le nommant, et un mauvais code aussi : rien ne change', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    const second = await deuxJeux();
    await app.ecrireMaintenant();
    await app.ouvrirJeu('premier');
    await retenu();
    const cle = cles().find((c) => c.endsWith(`${second}/ledger.sqlite`))!;
    contenu().set(cle, new Uint8Array(80));
    const brut = stockage();
    expect(await demanderLeRetrait(newRescueCode())).not.toBe('');
    expect(await demanderLeRetrait(code)).toContain('« Jeu 2 » est abîmé');
    expect(stockage()).toEqual(brut);
    expect(app.sansChiffrement).toBe(false);
  });

  it('10 · des données en clair à côté, ou rangées par une version plus récente : refusé, rien n’est remplacé', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    await app.ecrireMaintenant();
    await retenu();
    const id = cles().find((c) => c.endsWith('/cle'))!.split('/')[1]!;
    for (const [cle, dit] of [['ledger.sqlite', 'aussi des données non chiffrées'], [`profil/${id}/nouveau`, 'version plus récente'], ['profil/autre/cle', 'plusieurs personnes']] as const) {
      contenu().set(cle, new Uint8Array([1, 2]));
      const brut = stockage();
      expect(await demanderLeRetrait(code)).toContain(dit);
      expect(stockage()).toEqual(brut);
      contenu().delete(cle);
    }
  });

  it('10 · interrompu avant de finir hors de la base : l’ouverture suivante y remet les repères, et rien du profil ne reste', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    poserUnRepere('dernierPatron', 'general');
    await app.ecrireMaintenant();
    const avant = { ...localStorage };
    await retirer(code);
    localStorage.clear();
    for (const [c, v] of Object.entries(avant)) localStorage.setItem(c, v);
    expect(repere('dernierPatron')).toBeNull();
    await rouvrirLApplication('/', 'auVerrou');
    expect([repere('dernierPatron'), duProfil()]).toEqual(['general', []]);
  });

  it('11 · elle enregistre sa saisie, rend la main et le dit ; elle n’écrit plus sous l’ancien profil', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    const second = await deuxJeux();
    await app.ecrireMaintenant();
    installerLesVerrous();
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    await suivreLeProfil({ code });
    const b = await secondePage();
    await b.verrou.ouvrirParCode(code);
    await b.ouvrirJeu('premier');
    await attendre(() => b.page === 'active' && b.ready, 'la seconde page');
    b.upsert('categories', { id: 'de-b', name: 'Catégorie de b', nature: 'expense' });
    expect(app.jeu).toBe(second);
    await retirer(code);
    await attendre(() => b.page === 'attente' && b.retireeAilleurs, 'l’autre page prévenue');
    expect([b.saisiesNonEnregistrees, b.copieGardee]).toEqual([false, undefined]);
    await b.relireLesJeux();
    b.verrouillerPartout();
    expect(b.verrouillee).toBe(false);
    expect(duProfil()).toEqual([]);
    expect(await app.ouvrirJeu('premier')).toBe(true);
    expect([aLaCategorie('foyer'), aLaCategorie('de-b')]).toEqual([true, true]);
  });

  it('11 · verrouillée, elle ne demande plus la passkey ni le code pour rien', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    await app.ecrireMaintenant();
    installerLesVerrous();
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    await suivreLeProfil({ code });
    app.verrouiller({ quoi: 'demande' });
    await rendu();
    expect(h1()).toBe(VERROU);
    const b = await secondePage();
    await b.verrou.ouvrirParCode(code);
    await b.utiliserIci();
    await attendre(() => b.page === 'active' && b.ready, 'la seconde page');
    await b.retirerLeChiffrement();
    await attendre(() => app.retireeAilleurs, 'la page prévenue');
    await rendu();
    expect(app.verrouillee).toBe(false);
    expect(page()).toContain('Vos données ne sont plus chiffrées sur cet appareil');
  });

  it('11 · une page figée, qui garde la main, fait refuser en moins de dix secondes, et rien ne change', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    await deuxJeux();
    await app.ecrireMaintenant();
    await retenu();
    const noms = installerLesVerrous();
    const premier = cles().find((c) => c.endsWith('/premier/ledger.sqlite'))!;
    void navigator.locks.request(`tirelire/${premier}`, {}, () => new Promise(() => undefined));
    await pause();
    expect(noms.size).toBe(1);
    const brut = stockage();
    const debut = performance.now();
    expect(await demanderLeRetrait(code)).toContain('Fermez ses autres pages');
    expect(performance.now() - debut).toBeLessThan(10_000);
    expect(stockage()).toEqual(brut);
    expect(app.sansChiffrement).toBe(false);
  });

  it('11 · sans verrous, une page que rien n’a prévenue ne récrit rien, et garde de quoi faire une copie de sa saisie', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    await app.ecrireMaintenant();
    const b = await secondePage();
    await b.verrou.ouvrirParCode(code);
    await attendre(() => b.page === 'active' && b.ready, 'la seconde page');
    pannes.ecriture = () => true;
    b.upsert('categories', { id: 'de-b', name: 'Catégorie de b', nature: 'expense' });
    await pause(500);
    pannes.ecriture = undefined;
    await (await import('../src/lib/protection')).retirerLeChiffrement((await import('../src/lib/profil')).profilOuvert()!);
    await b.ecrireMaintenant().catch(() => undefined);
    await attendre(() => b.page === 'attente' && !!b.copieGardee, 'la copie gardée');
    expect(cles().filter((c) => c.startsWith('profil/'))).toEqual([]);
  });

  it.fails('témoin rouge · un retrait qui perd le jeu qui n’était pas ouvert', async () => {
    const avant = await deuxJeuxEnClair();
    contenu().delete('ledger.sqlite');
    verifierQueToutEstLa(avant);
  });
});

describe('[niveau 1] C5 · I12 · #983 · une copie en clair se rouvre partout', () => {
  it('6 · une copie sort en clair, à l’octet près, sous son nom ; l’écran le dit ; rouverte, tout revient', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    categorie('ici');
    await ecran('Réglages');
    expect(page()).toContain('Elle n’est pas chiffrée');
    expect(page()).not.toMatch(/passkey ou le code|passkey et code/);
    const octets = await remisApres(() => app.saveBackup());
    expect(remis.at(-1)!.nom).toMatch(/\.sqlite$/);
    verifierLaCopieEnClair(octets);
    expect(app.sauvegarde).toBeTruthy();
    await app.eraseAll();
    expect(aLaCategorie('ici')).toBe(false);
    await app.importFile(octets, true);
    expect([aLaCategorie('ici'), app.fichierEnClair]).toEqual([true, false]);
  });

  it('6 · la ligne de commande lit la copie, et rend les soldes, le plan et les opérations de la référence', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    await app.importFile(fichierDe(sqlJs, FORMAT_VERSION), true);
    const copie = await remisApres(() => app.saveBackup());
    const { luLe, lectures } = jsonDe<Lectures>(surLeDisque, `fichier-${FORMAT_VERSION}/lectures.json`);
    const voulues = ['soldes', 'plan', 'operations'];
    const lu = await lire(copie, executer, luLe, Object.fromEntries(voulues.map((n) => [n, lectures[n]!.commande])));
    for (const n of voulues) expect(differences(lectures[n]!.rendu, lu.lectures[n]!.rendu, { exact: false }), n).toEqual([]);
  });

  it.fails('témoin rouge · une copie qui resterait chiffrée', () => verifierLaCopieEnClair(new Uint8Array(20)));
});
