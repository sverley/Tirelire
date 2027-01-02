// @vitest-environment jsdom
/**
 * Harnais d'audit de #906, premier fichier : I7, C4 et C5, niveaux 0 et 1, au registre — composé des tests du codeur, complétés.
 * Se verrouiller, ouvrir de nouveau et refaire la protection, par les écrans, sans navigateur. Chaque titre dit le point du « Fait quand »
 * qu'il tranche. Les niveaux 2 à 4 sont dans `verrouiller-906-ecran-harnais.test.ts` ; ce qui demande une vraie page, dans
 * `navigateur/verrouiller-906-harnais.test.ts`. Données inventées (D84).
 */
import { acceptCopilot, fileKeyFromSecret, openSealedFile, saveCopilot } from '@tirelire/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contenu, pannes, toutOublier } from './baseEnMemoire';
import { app, attendre, ecran, pause, rendu, rouvrirLApplication, t, tous } from './ecran';
import { avecPasskey, dAilleurs, ouvrirAvec, parCode, parPasskey, remisApres, serruresDe, VALEUR } from './fichiersChiffresDEssai';
import { aLaCategorie, bouton, categorie, champ, deuxJeux, invite, presser, retenu } from './jeuxDEssai';
import { demandes, fenetre, passkeys, secretDe } from './passkeyDEssai';
import { appuyer, avis, base64, chaqueTestSurUnAppareilNeuf, h1, instantane, leCode, ouverte, taper } from './protectionDEssai';
import { appuyerIci, ecouler, estVerrouillee, FERMEE, geste, jusquAuNouveauCode, passer, profilTenu, refaire, refaireParLeCodeSeul, reglages, remettreLHeure, secondePage, section, visible } from './verrouillerDEssai';
import { faireEntrer } from './salonDEssai';

/** Rien de ce qui était ouvert ne se voit ni ne s'atteint. Partagée avec le témoin rouge. */
function verifierQueRienNeSeVoit(): void {
  expect(visible()).not.toMatch(/Jeu \d|Réglages|Minimum à garder/);
  expect(tous('.ouvert').every((e) => e.hidden && e.inert)).toBe(true);
}
/** Ce que l'appareil garde n'a pas bougé. Partagée avec le témoin rouge. */
const verifierQueRienNaChange = (avant: unknown) => expect(instantane().base).toEqual(avant);

describe('[niveau 0] I7 · #906 · verrouillée, rien ne se lit ni ne se fait sans la passkey ou le code', () => {
  chaqueTestSurUnAppareilNeuf();
  afterEach(remettreLHeure);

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

  it('7 · « Verrouiller maintenant » verrouille aussitôt cette page et l’autre ; 27 · entre elles ne passe qu’un mot', async () => {
    const dits: unknown[] = [];
    const vrai = BroadcastChannel.prototype.postMessage;
    vi.spyOn(BroadcastChannel.prototype, 'postMessage').mockImplementation(function (this: BroadcastChannel, m: unknown) {
      dits.push(m);
      vrai.call(this, m);
    });
    const code = await avecPasskey();
    const autre = await secondePage(code);
    await refaire();
    await app.changerLeDelai(5);
    await presser('Terminer');
    await presser('Verrouiller maintenant');
    expect(estVerrouillee()).toEqual(FERMEE);
    expect(visible()).toContain('Vous avez demandé à le verrouiller');
    await attendre(() => autre.verrouillee, 'l’autre page');
    expect(dits).toEqual(expect.arrayContaining(['profil', 'verrouiller']));
    for (const m of dits) expect(['profil', 'verrouiller', 'ouverture', 'active', 'cession']).toContain(m);
  });

  it('8, 9, 14 · rien ne se voit des données ; ouverte, la saisie en cours, l’écran et l’assistant sont là', async () => {
    const code = await avecPasskey();
    await deuxJeux();
    await reglages();
    const marge = champ('Minimum à garder')!;
    marge.focus();
    marge.value = '123';
    marge.dispatchEvent(new Event('input', { bubbles: true }));
    const n = demandes.length;
    await ecouler();
    expect(estVerrouillee()).toEqual(FERMEE);
    expect(visible()).toContain('vous retrouverez ce qui était en cours');
    expect(visible()).not.toMatch(/Jeu \d|Réglages|Minimum à garder/);
    expect(tous('.ouvert').every((e) => e.hidden && e.inert)).toBe(true);
    expect([demandes.length, document.activeElement]).toEqual([n, document.body]);
    await taper(code);
    expect([app.verrouillee, app.view, champ('Minimum à garder') === marge, marge.value, document.activeElement === marge]).toEqual([false, 'settings', true, '123', true]);
  });

  it.fails('témoin rouge · une page dont le délai est écoulé et qui montre encore ses réglages', async () => {
    await avecPasskey();
    await reglages();
    passer(20);
    await rendu();
    verifierQueRienNeSeVoit();
  });

  it('9 · la caméra s’arrête, et l’accord donné trop tard ne la rallume pas', async () => {
    const code = await avecPasskey();
    const arrets: string[] = [];
    const flux = (nom: string) => ({ getTracks: () => [{ stop: () => arrets.push(nom) }] });
    let accorder: Array<(f: unknown) => void> = [];
    vi.stubGlobal('BarcodeDetector', class { detect = async () => []; });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => new Promise((f) => accorder.push(f)) } });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    try {
      await ecran('Synchronisation');
      const scanner = () => tous<HTMLButtonElement>('main button').find((b) => /^Scanner/.test(t(b)))!;
      scanner().click();
      accorder.shift()!(flux('lue'));
      await pause(100);
      expect(arrets).toEqual([]);
      await ecouler();
      expect([...estVerrouillee(), arrets]).toEqual([...FERMEE, ['lue']]);
      await taper(code);
      scanner().click();
      await ecouler();
      accorder.shift()!(flux('tardive'));
      await pause(100);
      expect([app.verrouillee, arrets]).toEqual([true, ['lue', 'tardive']]);
    } finally {
      vi.unstubAllGlobals();
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    }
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

  it('10 · le copilote ne lit plus rien : l’appel qu’il demandait ne se joue pas, et rien d’autre ne part ; ouverte, la conversation est là', async () => {
    const code = await avecPasskey();
    saveCopilot(app.store, { address: 'https://service.exemple.fr/v1', key: 'cle-inventee-906' });
    acceptCopilot(app.store);
    await app.garderLeCopilote();
    let repondre!: (r: Response) => void;
    const appels = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((f) => (repondre = f)));
    void app.conversation.envoyer('Combien ai-je ?');
    await attendre(() => appels.mock.calls.length === 1, 'le message');
    await ecouler();
    expect(app.verrouillee).toBe(true);
    repondre(new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ id: 'x', type: 'function', function: { name: 'commande', arguments: '{"commande":"soldes","arguments":[]}' } }] } }] })));
    await pause(100);
    expect([appels.mock.calls.length, app.conversation.tours.map((x) => [x.message, x.etat, x.lectures.length])]).toEqual([1, [['Combien ai-je ?', 'arrete', 0]]]);
    await taper(code);
    expect(app.conversation.tours).toHaveLength(1);
  });

  it('6 · un fichier choisi pendant que le délai s’est écoulé se traite après l’ouverture, une fois ; aucune confirmation avant', async () => {
    const code = await avecPasskey();
    const { clair } = await dAilleurs();
    let lus = 0;
    await reglages();
    const confirmer = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const i = champ('Importer un fichier')!;
    Object.defineProperty(i, 'files', { configurable: true, value: [{ arrayBuffer: async () => (lus++, clair.slice().buffer) }] });
    passer(20);
    i.dispatchEvent(new Event('change', { bubbles: true }));
    await pause(100);
    await rendu();
    expect([...estVerrouillee(), lus, confirmer.mock.calls.length, aLaCategorie('ailleurs')]).toEqual([...FERMEE, 0, 0, false]);
    await taper(code);
    await attendre(() => aLaCategorie('ailleurs'), 'la suite du fichier');
    await pause(100);
    expect([lus, confirmer.mock.calls.length]).toEqual([1, 1]);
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

describe('[niveau 0] I7 · #906 · la protection refaite, les anciens n’ouvrent plus', () => {
  chaqueTestSurUnAppareilNeuf();
  afterEach(remettreLHeure);

  it('18, 19, 21 · ce qui change se dit d’abord ; la passkey qui ouvre déjà se refuse ; les nouveaux ouvrent, plus les anciens, tout étant tel quel', async () => {
    const ancien = await avecPasskey();
    await deuxJeux();
    categorie('vacances');
    await app.ecrireMaintenant();
    await retenu();
    const garder = () => instantane().base.filter(([c]) => !/\/(cle|fichiers|reglages)$/.test(String(c)));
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

describe('[niveau 0] C4 · #906 · ni se verrouiller ni refaire la protection ne perdent de donnée ni de saisie', () => {
  chaqueTestSurUnAppareilNeuf();
  afterEach(remettreLHeure);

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

  it('13 · verrouillée, elle rend la main à une autre page, tout enregistré ; ouverte, elle le dit', async () => {
    const code = await avecPasskey();
    categorie('foyer');
    await ecouler();
    await (app as unknown as { perdreLaMain(): Promise<void> }).perdreLaMain();
    await rendu();
    expect(estVerrouillee()).toEqual(FERMEE);
    expect(visible()).not.toContain('déjà ouvert ailleurs');
    const autre = await secondePage(code);
    expect(autre.ledger.categories.map((c) => c.id)).toContain('foyer');
    await taper(code);
    expect(visible()).toContain('déjà ouvert ailleurs');
  });

  it('10 · un échange et un enregistrement déjà lancés finissent, sans rien montrer', async () => {
    const code = await avecPasskey();
    const { a } = await invite('dddddddddddd');
    await faireEntrer(a, app.store);
    app.reload();
    app.go('sync');
    await rendu();
    const vrai = globalThis.fetch;
    let laisser!: () => void;
    const attente = new Promise<void>((f) => (laisser = f));
    let partis = 0;
    vi.stubGlobal('fetch', async (...a: Parameters<typeof fetch>) => (partis++, await attente, vrai(...a)));
    await presser('Synchroniser maintenant');
    await attendre(() => partis > 0, 'l’échange');
    await ecouler();
    laisser();
    await attendre(() => aLaCategorie('chez-dddddddddddd'), 'ce que l’autre appareil a déposé');
    await pause(700);
    expect(estVerrouillee()).toEqual(FERMEE);
    expect(visible()).not.toMatch(/Relais|chez-|Synchronisation/);
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    expect(aLaCategorie('chez-dddddddddddd')).toBe(true);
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
    // D'elle-même, sans autre saisie.
    await attendre(() => [...contenu().keys()].some((c) => String(c).endsWith('/ledger.sqlite')), 'les données, de nouveau gardées');
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    expect([aLaCategorie('foyer'), app.delai]).toEqual([true, 60]);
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

  it.fails('témoin rouge · une protection refaite en deux écritures, interrompue entre les deux', async () => {
    await avecPasskey();
    const avant = instantane().base;
    contenu().set(`profil/${(await profilTenu()).id}/fichiers`, new Uint8Array(9));
    verifierQueRienNaChange(avant);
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

  it('22 · deux pages qui la refont au même instant : une seule aboutit, et c’est la sienne qui ouvre', async () => {
    const ancien = await avecPasskey();
    const autre = await secondePage(ancien);
    const ici = await jusquAuNouveauCode();
    await autre.refaire.commencer();
    autre.refaire.continuer();
    await autre.refaire.creer();
    const ailleurs = autre.refaire.code;
    await Promise.all([app.refaire.garder(), autre.refaire.garder()]);
    await rendu();
    const issues = [app.refaire, autre.refaire].map((r) => r.etape);
    expect([...issues].sort()).toEqual(['', 'fait']);
    const [bon, refuse] = issues[0] === 'fait' ? [ici, ailleurs] : [ailleurs, ici];
    const { trouverLeProfil } = await import('../src/lib/profil');
    await trouverLeProfil({ code: bon });
    for (const code of [refuse, ancien]) await expect(trouverLeProfil({ code })).rejects.toThrow('n’est pas le bon');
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

describe('[niveau 1] C5 · #906 · les fichiers d’avant et d’après s’ouvrent par ce que l’écran en dit', () => {
  chaqueTestSurUnAppareilNeuf();
  afterEach(remettreLHeure);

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

  it.fails('témoin rouge · un fichier d’après que l’ancien code ouvrirait encore', async () => {
    const ancien = await avecPasskey();
    await refaire();
    await ouvrirAvec(await remisApres(() => app.saveBackup()), parCode(ancien));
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

  it('23, 25 · refaite par un code seul, puis abîmée : un fichier n’a toujours pas la serrure de l’ancienne passkey', async () => {
    await avecPasskey();
    const code = await refaireParLeCodeSeul();
    const cle = `profil/${(await profilTenu()).id}/cle`;
    contenu().set(cle, { ...(contenu().get(cle) as object), somme: 'abimee' });
    const ferme = await remisApres(() => app.saveBackup());
    await ouvrirAvec(ferme, parCode(code));
    expect(serruresDe(ferme)).toEqual(['code']);
  });
});
