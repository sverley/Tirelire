// @vitest-environment jsdom
/**
 * Retirer le chiffrement (#983) : tout redevient en clair, ou rien ne change. Sans navigateur ; chaque titre dit le point du « Fait
 * quand ». Une « page » de plus est un autre exemplaire des modules, sur le même stockage. Données inventées (D84).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newRescueCode } from '@tirelire/core';
import { contenu, pannes, surLesTransactions } from './baseEnMemoire';
import { app, attendre, ecran, ouvrirLApplication, pause, rendu, rouvrirLApplication } from './ecran';
import { abrisGardes, poserUnRepere, repere, suivreLeProfil, toutGarde } from './garde';
import { aLaCategorie, categorie, deuxJeux, page, retenu } from './jeuxDEssai';
import { appuyer, chaqueTestSurUnAppareilNeuf, h1, ouverte, proteger, taper, VERROU } from './protectionDEssai';
import { cles, demanderLeRetrait, duProfil, EN_CLAIR, installerLesVerrous, protegerDansReglages, retirer, secondePage, section, sansVerrous, stockage } from './sansChiffrementDEssai';
import { protege, relie, leCodeDIci, nature } from './passkey927';

chaqueTestSurUnAppareilNeuf();
let code: string;
beforeEach(async () => {
  sansVerrous();
  await suivreLeProfil();
  await ouvrirLApplication('/', 'auVerrou');
});
/** Le navigateur emporte la page, une écriture en cours n'ayant pas abouti : la saisie est à l'abri. */
async function mourir(): Promise<void> {
  pannes.ecriture = () => true;
  window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  await pause(60);
  (app as unknown as { page: string }).page = 'attente';
}

describe('[niveau 4] #983 · retirer le chiffrement', () => {
  it('10 · deux jeux, la liste, les repères, un abri d’un jeu fermé : tout est là, en clair, à l’octet près ; l’identité ne change pas ; rechargée, l’application s’ouvre', async () => {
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
    expect(toutGarde()).toEqual(avant);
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
});

describe('[niveau 4] #983 · une autre page ouverte', () => {
  it('11 · elle enregistre sa saisie, rend la main et le dit ; elle n’écrit plus sous l’ancien profil', async () => {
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
});

describe('[niveau 4] #983 · une passkey membre du groupe', () => {
  it('10 · l’écran le dit avant et après, et mène à la radier ; elle reste membre', async () => {
    await protege();
    await relie();
    expect(nature('passkey').length).toBe(1);
    await ecran('Réglages');
    await appuyer('Retirer le chiffrement…');
    expect(page()).toContain('fera toujours entrer un appareil neuf');
    await appuyer('Renoncer');
    await retirer(leCodeDIci);
    expect(section()).toContain('fait encore entrer un appareil neuf');
    expect(nature('passkey').length).toBe(1);
    await appuyer('Radier cette passkey…');
    await attendre(() => page().includes('Radier «'), 'la radiation');
    expect(app.view).toBe('sync');
  });
});
