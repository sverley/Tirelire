// @vitest-environment jsdom
/**
 * Tests du codeur de #906, sans navigateur : se verrouiller après un délai ou sur demande, ouvrir de nouveau, et refaire la
 * protection. Chaque titre dit le point du « Fait quand ». Ce qui n'existe que dans un navigateur est dans
 * `navigateur/verrouiller-906.test.ts`. Données inventées (D84).
 */
import { fileKeyFromSecret, openSealedFile } from '@tirelire/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contenu, pannes, toutOublier } from './baseEnMemoire';
import { app, attendre, ecran, ouvrirLApplication, passerLeVerrou, pause, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { avecPasskey, dAilleurs, ouvrirAvec, parCode, parPasskey, remisApres, serruresDe, VALEUR } from './fichiersChiffresDEssai';
import { suivreLeProfil } from './garde';
import { aLaCategorie, bouton, categorie, champ, deuxJeux, presser, retenu } from './jeuxDEssai';
import { demandes, fenetre, passkeys, secretDe } from './passkeyDEssai';
import { appuyer, avis, base64, chaqueTestSurUnAppareilNeuf, h1, instantane, leCode, ouverte, taper, VERROU } from './protectionDEssai';

const MINUTE = 60_000;
/** Le temps passe, sans geste. */
const passer = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTE);
const geste = (nom = 'mousemove') => window.dispatchEvent(new Event(nom, { bubbles: true, cancelable: true }));
/** On revient à la page. */
const revenir = async () => {
  window.dispatchEvent(new Event('focus'));
  await rendu();
};
const ecouler = async (minutes = 15) => {
  passer(minutes);
  await revenir();
};
/** Ce qui se voit : le contenu caché d'une page verrouillée n'en est pas. */
const visible = () => voir(document.body);
const voir = (e: Element): string => (e.hasAttribute('hidden') ? '' : [...e.childNodes].map((n) => (n.nodeType === 3 ? n.textContent : n.nodeType === 1 ? voir(n as Element) : '')).join(' ')).replace(/\s+/g, ' ');
const estVerrouillee = () => [app.verrouillee, h1()];
const FERMEE = [true, VERROU];
const reglages = () => ecran('Réglages');
const section = () => t(document.querySelector('[data-reglage="protection"]'));
const delai = () => document.querySelector<HTMLSelectElement>('[data-reglage="protection"] select')!;
const libreDeRefaire = () => attendre(() => !app.refaire.occupe, 'la fin du geste');
const appuyerIci = async (nom: string) => {
  await presser(nom);
  await libreDeRefaire();
  await rendu();
};
/** Va jusqu'au nouveau code ; le rend. */
async function jusquAuNouveauCode(passkey = 'Créer ma passkey'): Promise<string> {
  await reglages();
  await appuyerIci('Refaire la protection…');
  await appuyerIci('Continuer');
  await appuyerIci(passkey);
  return leCode();
}
async function refaire(passkey?: string): Promise<string> {
  const code = await jusquAuNouveauCode(passkey);
  await appuyerIci('J’ai gardé ce code');
  expect(app.refaire.etape).toBe('fait');
  await suivreLeProfil({ code });
  return code;
}
const profilTenu = async () => (await import('../src/lib/profil')).profilOuvert()!;
/** Une seconde page du même navigateur, qui a ouvert le même profil. */
async function secondePage(code: string) {
  vi.resetModules();
  const { app: b } = await import('../src/lib/state.svelte');
  await b.init();
  await b.verrou.ouvrirParCode(code);
  await attendre(() => b.page === 'active' && b.ready, 'la seconde page');
  return b;
}

describe('[niveau 4] #906 · se verrouiller, et refaire la protection', () => {
  chaqueTestSurUnAppareilNeuf();
  afterEach(() => vi.setSystemTime(new Date('2026-09-20T12:00:00+02:00')));

  describe('le réglage', () => {
    it('1, 2 · la section dit par quoi l’appareil s’ouvre ; quinze minutes, ou celui qu’on choisit, retrouvé après un rechargement', async () => {
      const code = await avecPasskey();
      await reglages();
      expect(section()).toContain('par votre passkey, ou par votre code de secours');
      expect([app.delai, delai().value, [...delai().options].map((o) => o.value)]).toEqual([15, '15', ['1', '5', '15', '60', '0']]);
      await saisir(delai(), '5');
      await attendre(() => app.delai === 5, 'le délai');
      await ecouler(4);
      expect(app.verrouillee).toBe(false);
      geste();
      await ecouler(5);
      expect(estVerrouillee()).toEqual(FERMEE);
      await rouvrirLApplication('/', 'auVerrou');
      await taper(code);
      await ouverte();
      expect(app.delai).toBe(5);
      await reglages();
      await saisir(delai(), '0');
      await attendre(() => app.delai === 0, 'le délai');
      expect(section()).toContain('restée en arrière-plan se rouvre alors sans rien demander');
      await ecouler(600);
      expect(app.verrouillee).toBe(false);
    });

    it('1 · protégé par le code seul, elle le dit ; 2 · refusé, le choix se dit non enregistré et l’ancien vaut ; illisible, quinze minutes', async () => {
      await avecPasskey();
      await refaireParLeCodeSeul();
      expect(section()).toContain('par votre code de secours seul');
      pannes.ecriture = (c) => c.endsWith('/reglages');
      await saisir(delai(), '1');
      await attendre(() => section().includes('le délai n’a pas changé'), 'le refus');
      expect([app.delai, delai().value]).toEqual([15, '15']);
      pannes.ecriture = undefined;
      await saisir(delai(), '60');
      await attendre(() => app.delai === 60, 'le délai');
      contenu().set(`profil/${(await profilTenu()).id}/reglages`, new Uint8Array(9));
      await app.relireLaProtection();
      expect(app.delai).toBe(15);
    });

    it('3 · au profil : un autre jeu, tout effacer, l’exemple, une restauration et la protection refaite le gardent ; il est gardé chiffré, dans aucun fichier', async () => {
      await avecPasskey();
      await app.changerLeDelai(5);
      const fichier = app.store.export();
      await app.eraseAll();
      await app.loadExample();
      await app.importFile(fichier);
      await deuxJeux();
      await refaire();
      expect(app.delai).toBe(5);
      await app.relireLaProtection();
      expect(app.delai).toBe(5);
      const { base } = instantane();
      const cle = `profil/${(await profilTenu()).id}/reglages`;
      expect(base.filter(([c]) => c === cle)).toHaveLength(1);
      expect(Buffer.from(contenu().get(cle) as Uint8Array).toString('latin1')).not.toMatch(/delai|5/);
      expect(Buffer.from(app.store.export()).toString('latin1')).not.toContain('"delai"');
    });
  });

  const refaireParLeCodeSeul = async () => {
    fenetre.creer = 'annule';
    await reglages();
    await appuyerIci('Refaire la protection…');
    await appuyerIci('Continuer');
    await appuyerIci('Créer ma passkey');
    await appuyerIci('Protéger par un code seul');
    const code = leCode();
    await appuyerIci('J’ai gardé ce code');
    await suivreLeProfil({ code });
    await appuyerIci('Terminer');
    fenetre.creer = 'secret';
    return code;
  };

  describe('se verrouiller', () => {
    it('4, 5 · chaque geste repousse le délai ; celui qui le trouve écoulé verrouille, et ne fait rien d’autre', async () => {
      await avecPasskey();
      for (const g of ['pointerdown', 'keydown', 'wheel', 'touchmove', 'scroll', 'mousemove', 'click']) {
        passer(14);
        geste(g);
      }
      expect(app.verrouillee).toBe(false);
      passer(15);
      const vue = app.view;
      tous<HTMLButtonElement>('.tabbar button').find((b) => t(b).includes('Plus'))!.click();
      await rendu();
      expect([...estVerrouillee(), app.view]).toEqual([...FERMEE, vue]);
      expect(visible()).toContain('15 minutes ont passé sans geste');
    });

    it('5 · l’heure qui recule d’une minute verrouille au retour ; moins, non', async () => {
      await avecPasskey();
      geste();
      await ecouler(-0.5);
      expect(app.verrouillee).toBe(false);
      geste();
      await ecouler(-2);
      expect(estVerrouillee()).toEqual(FERMEE);
      expect(visible()).toContain('L’heure de cet appareil a reculé');
    });

    it('4 · la page se verrouille d’elle-même, sans geste ni retour, page dépassée comprise', async () => {
      const code = await avecPasskey();
      await app.changerLeDelai(1);
      const { veille } = await import('../src/lib/veille.svelte');
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: new Date('2026-09-20T12:00:00+02:00') });
      try {
        geste();
        veille.regler(1);
        vi.advanceTimersByTime(59_000);
        expect(app.verrouillee).toBe(false);
        vi.advanceTimersByTime(2_000);
        expect(app.verrouillee).toBe(true);
      } finally {
        vi.useRealTimers();
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-20T12:02:00+02:00') });
      }
      await taper(code);
      expect(app.verrouillee).toBe(false);
      // Une autre page a pris la main.
      const page = app as unknown as { perdreLaMain(): Promise<void> };
      await page.perdreLaMain();
      await rendu();
      geste();
      await ecouler(1);
      expect(estVerrouillee()).toEqual(FERMEE);
      expect(visible()).not.toContain('déjà ouvert ailleurs');
      await taper(code);
      expect(visible()).toContain('déjà ouvert ailleurs');
    });

    it('6 · une fenêtre de passkey ne laisse pas la page se verrouiller ; le délai repart quand elle se ferme', async () => {
      await avecPasskey();
      await reglages();
      await appuyerIci('Refaire la protection…');
      await appuyerIci('Continuer');
      let rendre!: () => void;
      const vraie = navigator.credentials.create.bind(navigator.credentials);
      vi.spyOn(navigator.credentials, 'create').mockImplementation(async (o) => {
        await new Promise<void>((r) => (rendre = r));
        return vraie(o);
      });
      await presser('Créer ma passkey');
      await ecouler(40);
      expect(app.verrouillee).toBe(false);
      rendre();
      await libreDeRefaire();
      await rendu();
      await ecouler(14);
      expect([app.verrouillee, app.refaire.etape]).toEqual([false, 'code']);
      await ecouler(1);
      expect(app.verrouillee).toBe(true);
    });

    it('6 · un fichier choisi pendant que le délai s’est écoulé se traite après l’ouverture, une fois ; aucune confirmation avant', async () => {
      const code = await avecPasskey();
      const { clair } = await dAilleurs();
      await reglages();
      const confirmer = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const i = champ('Importer un fichier')!;
      Object.defineProperty(i, 'files', { configurable: true, value: [{ arrayBuffer: async () => clair.slice().buffer }] });
      passer(20);
      i.dispatchEvent(new Event('change', { bubbles: true }));
      await pause(100);
      await rendu();
      expect([...estVerrouillee(), confirmer.mock.calls.length, aLaCategorie('ailleurs')]).toEqual([...FERMEE, 0, false]);
      await taper(code);
      await attendre(() => aLaCategorie('ailleurs'), 'la suite du fichier');
      await pause(100);
      expect(confirmer).toHaveBeenCalledTimes(1);
    });

    it('7 · « Verrouiller maintenant » verrouille aussitôt cette page et l’autre', async () => {
      const code = await avecPasskey();
      const autre = await secondePage(code);
      await reglages();
      await presser('Verrouiller maintenant');
      expect(estVerrouillee()).toEqual(FERMEE);
      expect(visible()).toContain('Vous avez demandé à le verrouiller');
      await attendre(() => autre.verrouillee, 'l’autre page');
    });
  });

  describe('verrouillée, puis ouverte', () => {
    it('8, 9, 14 · rien ne se voit des données ; ouverte, la saisie en cours, l’écran et l’assistant sont là', async () => {
      const code = await avecPasskey();
      await deuxJeux();
      await reglages();
      const marge = champ('Marge minimum')!;
      marge.focus();
      marge.value = '123';
      marge.dispatchEvent(new Event('input', { bubbles: true }));
      const n = demandes.length;
      await ecouler();
      expect(estVerrouillee()).toEqual(FERMEE);
      expect(visible()).toContain('vous retrouverez ce qui était en cours');
      expect(visible()).not.toMatch(/Jeu \d|Réglages|Marge/);
      expect(tous('.ouvert')[0]!).toMatchObject({ hidden: true, inert: true });
      expect([demandes.length, document.activeElement]).toEqual([n, document.body]);
      await taper(code);
      expect([app.verrouillee, app.view, champ('Marge minimum') === marge, marge.value, document.activeElement === marge]).toEqual([false, 'settings', true, '123', true]);
    });

    it('10 · la réponse en cours du copilote s’interrompt ; 13 · une adresse donnée attend l’ouverture', async () => {
      const code = await avecPasskey();
      const interrompre = vi.spyOn(app.conversation, 'interrompre');
      await ecouler();
      expect(interrompre).toHaveBeenCalled();
      window.history.replaceState(null, '', '/#budget=%7B%7D');
      window.dispatchEvent(new Event('hashchange'));
      await rendu();
      expect([app.refusAdresse, window.location.hash]).toEqual([undefined, '#budget=%7B%7D']);
      await taper(code);
      expect([!!app.refusAdresse, window.location.hash]).toEqual([true, '']);
    });

    it('11, 12 · des modifications refusées : l’écran verrouillé le dit, et fermer se confirme ; ouverte, elles s’enregistrent', async () => {
      const code = await avecPasskey();
      pannes.ecriture = () => true;
      categorie('foyer');
      await app.ecrireMaintenant();
      await ecouler();
      expect(visible()).toContain('Des modifications ne sont pas enregistrées');
      expect(visible()).toContain('Gardez cette page ouverte');
      const fermer = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(fermer);
      expect(fermer.defaultPrevented).toBe(true);
      pannes.ecriture = undefined;
      await taper(code);
      await app.ecrireMaintenant();
      expect([aLaCategorie('foyer'), app.enregistrementRefuse]).toEqual([true, false]);
    });

    it('12 · une saisie pas encore enregistrée, page verrouillée puis fermée, se retrouve', async () => {
      const code = await avecPasskey();
      categorie('foyer');
      app.verrouiller({ quoi: 'demande' });
      await rouvrirLApplication('/', 'auVerrou');
      await taper(code);
      await ouverte();
      expect(aLaCategorie('foyer')).toBe(true);
    });

    it('16 #909 · un mauvais code n’ouvre rien, et se retente ; 14 · la passkey ouvre', async () => {
      await avecPasskey();
      await ecouler();
      await taper('ABCD');
      expect([avis(), app.verrouillee]).toEqual([expect.stringContaining('Ce code n’est pas le bon'), true]);
      await appuyer('Ouvrir avec ma passkey');
      expect(app.verrouillee).toBe(false);
    });

    it('15 · effacé depuis une autre page : premier lancement, rien de l’ancien profil ne revient', async () => {
      const code = await avecPasskey();
      categorie('foyer');
      await app.ecrireMaintenant();
      const { id } = await profilTenu();
      await ecouler();
      vi.resetModules();
      const autre = await import('../src/lib/protection');
      await autre.effacerLeProfil(id);
      await taper(code);
      expect([app.verrouillee, h1(), app.ledger.categories]).toEqual([false, 'Protégez Tirelire sur cet appareil', []]);
      expect(avis()).toContain('effacé depuis une autre page');
      await pause(600);
      expect([...contenu().keys()].filter((c) => String(c).startsWith('profil/'))).toEqual([]);
    });

    it('15 · le navigateur a tout effacé : le secret d’avant ouvre encore, et tout s’enregistre de nouveau, délai compris', async () => {
      const code = await avecPasskey();
      categorie('foyer');
      await app.changerLeDelai(60);
      await app.ecrireMaintenant();
      await ecouler(60);
      toutOublier();
      localStorage.clear();
      await taper('2345-6789-ABCD-EFGH-JKMN-PQRS-TUVW');
      expect([app.verrouillee, h1()]).toEqual(FERMEE);
      await taper(code);
      expect([app.verrouillee, aLaCategorie('foyer')]).toEqual([false, true]);
      await app.ecrireMaintenant();
      await rouvrirLApplication('/', 'auVerrou');
      await taper(code);
      await ouverte();
      expect([aLaCategorie('foyer'), app.delai]).toEqual([true, 60]);
    });

    it('16 · un secret qui ouvre un autre profil ne montre rien du premier', async () => {
      await avecPasskey();
      categorie('foyer');
      await app.ecrireMaintenant();
      await reglages();
      vi.resetModules();
      const { proteger } = await import('../src/lib/protection');
      const { newRescueCode } = await import('@tirelire/core');
      const autre = newRescueCode();
      await proteger({ code: autre });
      await ecouler();
      await taper(autre);
      await ouverte();
      await rendu();
      expect([app.verrouillee, app.ledger.categories, app.view]).toEqual([false, [], 'plan']);
    });

    it('17 · passkey et code perdus : renoncer ne change rien ; effacer repart au premier lancement, et rien ne se récrit', async () => {
      const code = await avecPasskey();
      categorie('foyer');
      await ecouler();
      window.confirm = () => false;
      await appuyer('Effacer ce que garde cet appareil…');
      expect(estVerrouillee()).toEqual(FERMEE);
      window.confirm = () => true;
      await appuyer('Effacer ce que garde cet appareil…');
      expect([app.verrouillee, h1(), app.ledger.categories]).toEqual([false, 'Protégez Tirelire sur cet appareil', []]);
      await pause(600);
      window.dispatchEvent(new Event('beforeunload'));
      expect([...contenu().keys()].filter((c) => String(c).startsWith('profil/'))).toEqual([]);
      expect(Object.keys(localStorage).filter((c) => c.includes('abri'))).toEqual([]);
      await appuyer('Créer ma passkey');
      expect(leCode()).not.toBe(code);
      await appuyer('J’ai gardé ce code');
      await ouverte();
      expect(app.ledger.categories).toEqual([]);
    });
  });

  describe('refaire la protection', () => {
    it('18, 19, 21 · ce qui change se dit d’abord ; la passkey qui ouvre déjà se refuse ; les nouveaux ouvrent, plus les anciens, tout étant tel quel', async () => {
      const ancien = await avecPasskey();
      await deuxJeux();
      categorie('vacances');
      await app.ecrireMaintenant();
      await retenu();
      const garder = () => instantane().base.filter(([c]) => !/\/(cle|fichiers)$/.test(String(c)));
      await reglages();
      const avant = garder();
      await appuyerIci('Refaire la protection…');
      for (const dit of ['une nouvelle passkey et un nouveau code', 'Les anciens ne l’ouvriront plus', 'Vos données ne changent pas', 'ni aucun LLM, n’est écarté']) expect(section()).toContain(dit);
      await appuyerIci('Continuer');
      await appuyerIci('Choisir une passkey déjà faite pour Tirelire');
      expect([app.refaire.etape, section()]).toEqual(['passkey', expect.stringContaining('Cette passkey ouvre déjà cet appareil')]);
      await appuyerIci('Créer ma passkey');
      const nouveau = leCode();
      expect(nouveau).not.toBe(ancien);
      await appuyerIci('J’ai gardé ce code');
      expect(section()).toContain('La protection est refaite');
      expect(garder()).toEqual(avant);
      for (const page of ['verrouillée', 'rechargée']) {
        if (page === 'verrouillée') await ecouler();
        else await rouvrirLApplication('/', 'auVerrou');
        await taper(ancien);
        expect(avis()).toContain('Ce code n’est pas le bon');
        fenetre.laquelle = 0;
        await appuyer('Ouvrir avec ma passkey');
        expect(avis()).toContain('Cette passkey n’ouvre rien ici');
        fenetre.laquelle = 1;
        await appuyer('Ouvrir avec ma passkey');
        await ouverte();
        expect([app.verrouillee, aLaCategorie('vacances')]).toEqual([false, true]);
      }
      await rouvrirLApplication('/', 'auVerrou');
      await taper(nouveau);
      await ouverte();
    });

    it('20 · renoncer, quitter l’écran, recharger : l’ancienne vaut, et le code montré n’ouvre rien ; verrouillée au milieu, le même code revient', async () => {
      const ancien = await avecPasskey();
      const avant = instantane().base;
      const vu = await jusquAuNouveauCode();
      await ecouler();
      await taper(vu);
      expect(app.verrouillee).toBe(true);
      await taper(ancien);
      expect([app.refaire.etape, leCode()]).toEqual(['code', vu]);
      await appuyerIci('Renoncer');
      expect(app.refaire.code).toBe('');
      const autre = await jusquAuNouveauCode();
      expect(autre).not.toBe(vu);
      await ecran('Comptes');
      await reglages();
      expect(app.refaire.etape).toBe('');
      expect(instantane().base).toEqual(avant);
      await jusquAuNouveauCode();
      await rouvrirLApplication('/', 'auVerrou');
      await taper(autre);
      expect(avis()).toContain('Ce code n’est pas le bon');
      await taper(ancien);
      await ouverte();
    });

    it('21 · refusé par le navigateur, rien ne change, et recommencer reprend avec le même code', async () => {
      const ancien = await avecPasskey();
      const code = await jusquAuNouveauCode();
      const avant = instantane().base;
      for (const quoi of ['/cle', '/fichiers']) {
        pannes.ecriture = (c) => c.endsWith(quoi);
        await appuyerIci('J’ai gardé ce code');
        expect(section()).toContain('la protection n’est pas refaite, et l’ancienne vaut toujours');
        expect([instantane().base, leCode()]).toEqual([avant, code]);
      }
      pannes.ecriture = undefined;
      const n = passkeys.length;
      await appuyerIci('J’ai gardé ce code');
      expect([app.refaire.etape, passkeys.length]).toEqual(['fait', n]);
      const { trouverLeProfil } = await import('../src/lib/profil');
      await trouverLeProfil({ code });
      await trouverLeProfil({ passkey: secretDe(passkeys[1]!, VALEUR) });
      await expect(trouverLeProfil({ code: ancien })).rejects.toThrow('n’est pas le bon');
    });

    it('22 · l’autre page continue, ferme par les nouveaux, et ne remet pas l’ancienne ; la seconde à refaire se refuse', async () => {
      const ancien = await avecPasskey();
      const autre = await secondePage(ancien);
      const vu = await jusquAuNouveauCode();
      const { Refaire } = await import('../src/lib/refaire.svelte');
      expect(autre.refaire).toBeInstanceOf(Refaire);
      await autre.refaire.commencer();
      autre.refaire.continuer();
      await autre.refaire.creer();
      const nouveau = autre.refaire.code;
      await autre.refaire.garder();
      expect(autre.refaire.etape).toBe('fait');
      await appuyerIci('J’ai gardé ce code');
      expect(section()).toContain('vient d’être refaite depuis une autre page');
      expect(section()).toContain('n’ouvre rien');
      expect(app.verrouillee).toBe(false);
      const ferme = await remisApres(() => app.saveBackup());
      await ouvrirAvec(ferme, parCode(nouveau));
      for (const code of [ancien, vu]) await expect(ouvrirAvec(ferme, parCode(code))).rejects.toThrow();
      // Le navigateur perd tout : c'est la nouvelle que cette page remet.
      toutOublier();
      categorie('foyer');
      await app.ecrireMaintenant();
      await rouvrirLApplication('/', 'auVerrou');
      await taper(ancien);
      expect(avis()).toContain('Ce code n’est pas le bon');
      await taper(nouveau);
      await ouverte();
      expect(aLaCategorie('foyer')).toBe(true);
    });

    it('23, 24 · le fichier d’après s’ouvre par les nouveaux, celui d’avant ici sans rien demander, même refaite deux fois ; la copie neuve se date', async () => {
      const premier = await avecPasskey();
      const davant = await remisApres(() => app.saveBackup());
      await refaire();
      app.sauvegarde = undefined;
      const neuf = await remisApres(() => presser('Enregistrer une copie neuve'));
      expect([app.sauvegarde !== undefined, serruresDe(neuf)]).toEqual([true, ['code', 'passkey']]);
      await ouvrirAvec(neuf, parPasskey(1));
      for (const cle of [parCode(premier), parPasskey(0)]) await expect(ouvrirAvec(neuf, cle)).rejects.toThrow();
      await appuyerIci('Terminer');
      const dernier = await refaireParLeCodeSeul();
      const seul = await remisApres(() => app.saveBackup());
      expect(serruresDe(seul)).toEqual(['code']);
      await ouvrirAvec(seul, parCode(dernier));
      for (const f of [davant, neuf]) expect((await openSealedFile(f, await app.clesPourOuvrir())).kind).toBe('dataset');
      await ouvrirAvec(davant, parCode(premier));
    });

    it('23 · les clés d’avant ne se lisent pas : refaire réussit, et ces fichiers redemandent leur secret', async () => {
      await avecPasskey();
      const davant = await remisApres(() => app.saveBackup());
      contenu().set(`profil/${(await profilTenu()).id}/fichiers`, new Uint8Array(7));
      await refaire();
      await expect(openSealedFile(davant, await app.clesPourOuvrir())).rejects.toThrow();
      expect(serruresDe(await remisApres(() => app.saveBackup()))).toEqual(['code', 'passkey']);
    });

    it('25 · une protection abîmée qu’une serrure ouvre encore : « Protection » le dit, un fichier s’enregistre, et refaite elle est intacte', async () => {
      const code = await avecPasskey();
      const cle = `profil/${(await profilTenu()).id}/cle`;
      contenu().set(cle, { ...(contenu().get(cle) as object), somme: 'abimee' });
      await rouvrirLApplication('/', 'auVerrou');
      await taper(code);
      await ouverte();
      await reglages();
      expect(section()).toContain('est abîmé');
      expect(serruresDe(await remisApres(() => app.saveBackup()))).toEqual(['code', 'passkey']);
      await refaire();
      expect(app.protection).toEqual({ par: ['passkey', 'code'], etat: 'intacte' });
    });

    it('C8 · une protection qu’une version plus récente vient d’écrire ne se refait pas d’ici', async () => {
      await avecPasskey();
      await jusquAuNouveauCode();
      const cle = `profil/${(await profilTenu()).id}/cle`;
      const recente = { ...(contenu().get(cle) as object), v: 2 };
      contenu().set(cle, recente);
      await appuyerIci('J’ai gardé ce code');
      expect(section()).toContain('version plus récente');
      expect(contenu().get(cle)).toEqual(recente);
    });
  });

  describe('ouvert par le code', () => {
    const propose = () => t(document.body).includes('Si votre passkey est perdue');
    it('26 · propose de refaire, mène à « Protection », se ferme jusqu’au prochain chargement ; par la passkey, rien', async () => {
      const code = await avecPasskey();
      expect(propose()).toBe(false);
      await ecouler();
      await appuyer('Ouvrir avec ma passkey');
      expect(propose()).toBe(false);
      await ecouler();
      await taper(code);
      expect(propose()).toBe(true);
      await presser('Voir la protection');
      expect(app.view).toBe('settings');
      await presser('Fermer');
      expect(propose()).toBe(false);
      await ecouler();
      await taper(code);
      expect(propose()).toBe(false);
      await rouvrirLApplication('/', 'auVerrou');
      await taper(code);
      await ouverte();
      await rendu();
      expect(propose()).toBe(true);
    });

    it('26 · protégé par le code seul, rien', async () => {
      await avecPasskey();
      const code = await refaireParLeCodeSeul();
      await ecouler();
      expect(bouton('Ouvrir avec ma passkey')).toBeUndefined();
      await taper(code);
      expect(propose()).toBe(false);
    });
  });

  it('27 · ni secret, ni code, ni clé en clair dans ce que le navigateur garde, l’adresse ou l’historique ; aucune requête', async () => {
    const requete = vi.spyOn(globalThis, 'fetch');
    const ancien = await avecPasskey();
    const nouveau = await refaire();
    await ecouler();
    await taper(nouveau);
    const profil = await profilTenu();
    const tout = JSON.stringify([instantane(), window.location.href, window.history.state]);
    for (const code of [ancien, nouveau]) expect(tout.replace(/-/g, '')).not.toContain(code.replace(/-/g, ''));
    for (const o of [profil.cle, secretDe(passkeys[1]!, VALEUR), fileKeyFromSecret({ code: nouveau })]) for (const f of [base64(o), String([...o])]) expect(tout).not.toContain(f);
    expect(requete).not.toHaveBeenCalled();
  });
});

describe('[niveau 4] #906 · l’entrée commune des tests', () => {
  it('28 · l’entrée commune des tests rouvre une page verrouillée', async () => {
    await ouvrirLApplication();
    await ecouler();
    expect(app.verrouillee).toBe(true);
    await passerLeVerrou();
    expect(app.verrouillee).toBe(false);
  });
});
