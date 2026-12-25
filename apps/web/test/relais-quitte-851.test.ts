// @vitest-environment jsdom
/**
 * #851 — Un relais qu'on vient de quitter ne reçoit plus rien et ne revient pas de lui-même. Le relais est en
 * mémoire et se fait attendre à la demande. Données inventées (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import { changeDatasetKey, createInvitation, joinWithInvitation, keyId, pendingKeyNotices, readInvitation, RELAY_STOPPED_TEXT, relayRoom, setRelayAddress } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, pause, rendu, t, tous } from './ecran';
import { ecrire, neuf, relais, RELAIS, sync } from './salonDEssai';

const A = new URL(RELAIS.url).origin;
const B = 'https://autre.exemple.invalid';

const page = () => t(document.body);
const bouton = (nom: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === nom);
async function presser(nom: string) {
  await attendre(() => !!bouton(nom) && !bouton(nom)!.disabled, `« ${nom} »`);
  bouton(nom)!.click();
  await rendu();
}
async function saisir(adresse: string) {
  if (!document.querySelector('input[inputmode="url"]')) await presser('Utiliser une autre adresse');
  const champ = document.querySelector<HTMLInputElement>('input[inputmode="url"]')!;
  champ.value = adresse;
  champ.dispatchEvent(new Event('input', { bubbles: true }));
  await rendu();
}
async function quitterEtRevenir() {
  app.switchTab('plan');
  await rendu();
  app.go('sync');
  await rendu();
}
const laisser = async () => {
  for (let i = 0; i < 20; i++) await pause(5);
  await rendu();
};

/** Les requêtes parties, dans l'ordre : « méthode adresse ». */
let departs: string[] = [];
/** Ce qui fait attendre les requêtes qu'il vise. */
let portes: Array<{ vise: (url: URL, methode: string) => boolean; porte: Promise<boolean>; retenus: number }> = [];
/** Note chaque requête au moment où elle part, puis la retient s'il le faut. */
function compter() {
  const enMemoire = globalThis.fetch;
  [departs, portes] = [[], []];
  vi.stubGlobal('fetch', async (entree: string, init?: RequestInit) => {
    const [url, methode] = [new URL(entree), init?.method ?? 'GET'];
    departs.push(`${methode} ${url.origin}${url.pathname}`);
    const p = portes.find((x) => x.vise(url, methode));
    if (p) {
      p.retenus++;
      if (!(await p.porte)) throw new TypeError('relais en panne');
      init?.signal?.throwIfAborted();
    }
    return enMemoire(entree, init);
  });
}
/** Retient ce qui part désormais vers les adresses que `vise` désigne ; `lacher(false)` : le relais échoue. */
function retenir(vise: (url: URL, methode: string) => boolean) {
  let lacher!: (repond: boolean) => void;
  const p = { vise, porte: new Promise<boolean>((ok) => (lacher = ok)), retenus: 0 };
  portes.push(p);
  return { lacher: (repond = true) => lacher(repond), retenus: () => p.retenus };
}
const vers = (origine: string, depuis: number) => departs.slice(depuis).filter((d) => d.includes(origine));

/** L'application a la clé et, sauf `sansAdresse`, se synchronise par A ; l'écran Synchronisation est ouvert. */
async function reliee(sansAdresse = false) {
  await ouvrirLApplication();
  app.inviter();
  ecrire(app.store, 'un');
  if (!sansAdresse) {
    setRelayAddress(app.store, A);
    await sync(app.store);
    ecrire(app.store, 'deux'); // il reste à déposer
  }
  app.reload();
  app.go('sync');
  await rendu();
  compter();
}
/** Un pair, qui a la clé, et a modifié la même ligne que l'application : le prochain échange montre un conflit. */
async function enConflit() {
  await reliee();
  const a = await neuf('aaaaaaaaaaaa');
  joinWithInvitation(a, readInvitation(createInvitation(app.store)));
  setRelayAddress(a, A);
  for (const s of [a, app.store, a, app.store]) await sync(s);
  ecrire(a, 'un', 'vu par A');
  vi.setSystemTime(Date.now() + 60_000);
  ecrire(app.store, 'un', 'vu ici');
  await sync(a);
  app.reload();
  await rendu();
}
async function activer(adresse: string) {
  await presser("Changer d'adresse");
  await saisir(adresse);
  await presser('Activer ce relais');
}

describe('[niveau 4] #851 · un relais quitté ne reçoit plus rien et ne revient pas', () => {
  for (const [ordre, aDabord] of [['avant', true], ['après', false]] as const)
    for (const repond of [true, false])
      it(`1. adresse changée pendant un échange, A ${repond ? 'répond' : 'échoue'} ${ordre} B`, async () => {
        await reliee();
        const a = retenir((u) => u.origin === A);
        await presser('Synchroniser maintenant');
        await quitterEtRevenir();
        const b = retenir((u) => u.origin === B);
        const depuis = departs.length;
        await activer(B);
        if (aDabord) a.lacher(repond);
        await laisser();
        b.lacher();
        await laisser();
        a.lacher(repond);
        await laisser();
        expect(vers(A, depuis)).toEqual([]);
        expect(app.relais).toBe(B);
      });

  it('2. A attend « Continuer » : la liste s’en va, et rien ne part vers A', async () => {
    await enConflit();
    await presser('Synchroniser maintenant');
    await attendre(() => !!app.aLire, 'le conflit');
    await quitterEtRevenir();
    const depuis = departs.length;
    await activer(B);
    await attendre(() => app.relais === B, 'B');
    await laisser();
    expect([app.aLire, bouton('Continuer'), vers(A, depuis)]).toEqual([undefined, undefined, []]);
  });

  it('3. « Utiliser ce relais » avec B, à l’invitation, pendant qu’un premier échange avec A attend', async () => {
    await reliee(true);
    const a = retenir((u) => u.origin === A);
    await presser('Inviter un autre appareil');
    await saisir(A);
    await presser('Utiliser ce relais');
    await quitterEtRevenir();
    const depuis = departs.length;
    await presser('Inviter un autre appareil');
    await saisir(B);
    await presser('Utiliser ce relais');
    await attendre(() => app.relais === B, 'B');
    a.lacher();
    await laisser();
    expect([app.relais, vers(A, depuis)]).toEqual([B, []]);
  });

  it('4. le dernier geste l’emporte : « Synchroniser maintenant » avec A, puis B répond', async () => {
    await reliee();
    const b = retenir((u) => u.origin === B);
    await activer(B);
    await quitterEtRevenir();
    await presser('Synchroniser maintenant');
    await laisser();
    const depuis = departs.length;
    b.lacher();
    await laisser();
    expect([app.relais, vers(B, depuis)]).toEqual([A, []]);
  });

  /** « Changer la clé », avec `salons` anciens salons à prévenir, un ou deux : l'annonce au premier attend. */
  async function changement(salons = 2) {
    await reliee();
    await sync(app.store);
    if (salons === 2) await unDeDu();
    const porte = retenir((u, m) => u.origin === A && m === 'POST');
    await presser('Changer la clé');
    await attendre(() => porte.retenus() === 1, 'l’annonce');
    expect(pendingKeyNotices(app.store)).toHaveLength(salons);
    return { porte, depuis: departs.length, cle: keyId(app.store), neuf: `${A}/r/${relayRoom(app.store)}` };
  }
  /** Une clé déjà changée, dont l'annonce n'est pas partie. */
  async function unDeDu() {
    const premier = `${A}/r/${relayRoom(app.store)}`;
    changeDatasetKey(app.store);
    const vrai = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => (i?.method === 'POST' && u.startsWith(premier) ? Promise.reject(new TypeError('mort')) : vrai(u, i)));
    await sync(app.store);
    vi.stubGlobal('fetch', vrai);
    app.lireDates();
    await rendu();
    expect(pendingKeyNotices(app.store)).toHaveLength(1);
  }
  const PREVENIR = 'n’ont peut-être pas été prévenus';

  for (const [repond, salons] of [[true, 1], [false, 1], [true, 2]] as const)
    for (const revient of [false, true])
      it(`5 et 6. relais arrêté pendant « Changer la clé », ${salons} ancien(s) salon(s), le premier ${repond ? 'répond' : 'échoue'}${revient ? ', écran quitté puis rouvert' : ''}`, async () => {
        const { porte, depuis, cle } = await changement(salons);
        if (revient) await quitterEtRevenir();
        await presser('Arrêter le relais');
        porte.lacher(repond);
        await laisser();
        expect(departs.slice(depuis)).toEqual([]);
        expect([app.relais, app.sansRelais]).toEqual([undefined, true]);
        expect(page()).toContain(RELAY_STOPPED_TEXT);
        expect(page().includes(PREVENIR)).toBe(!repond || salons === 2); // tous prévenus, rien à redire
        expect(page()).not.toMatch(/prochaine synchronisation|pas encore au relais/);
        expect(keyId(app.store)).toBe(cle); // la clé reste changée
        await quitterEtRevenir();
        expect([app.relais, app.sansRelais]).toEqual([undefined, true]);
      });

  for (const geste of ['Activer ce relais', 'Rejoindre sans relais', 'Rejoindre'])
    it(`7. « ${geste} » pendant « Changer la clé » : rien ne reprend sur A`, async () => {
      const { porte, depuis, neuf: salonNeuf } = await changement();
      if (geste === 'Activer ce relais') await activer(B);
      else {
        const autre = await neuf('cccccccccccc');
        joinWithInvitation(autre, readInvitation(createInvitation(app.store)));
        changeDatasetKey(autre);
        setRelayAddress(autre, B);
        await presser('Cacher');
        app.invitationRecue = createInvitation(autre);
        await presser(geste);
      }
      await laisser();
      porte.lacher();
      await laisser();
      // Vers A, seule l'annonce restée due peut partir, par le relais B mis en service (#742, point 2).
      expect(vers(A, depuis).filter((d) => !d.startsWith('POST ') || d.endsWith(salonNeuf))).toEqual([]);
      if (geste === 'Rejoindre sans relais') expect(vers(A, depuis)).toEqual([]);
      expect(app.relais).toBe(geste === 'Rejoindre sans relais' ? undefined : B);
    });

  it('8. « Réessayer » ne ramène pas le relais de l’invitation après la mise en service d’un autre', async () => {
    await reliee(true);
    const autre = await neuf('cccccccccccc');
    joinWithInvitation(autre, readInvitation(createInvitation(app.store)));
    changeDatasetKey(autre);
    setRelayAddress(autre, A);
    const a = retenir((u) => u.origin === A);
    a.lacher(false);
    app.invitationRecue = createInvitation(autre);
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!bouton('Réessayer'), 'l’échec');
    await presser('Inviter un autre appareil');
    await attendre(() => page().includes("l'invitation n'est pas encore faite"), 'l’échec de l’invitation');
    await presser("Changer d'adresse"); // celui de l'échec, avant celui de la section du relais
    await saisir(B);
    await presser('Utiliser ce relais');
    await attendre(() => app.relais === B, 'B');
    const depuis = departs.length;
    if (bouton('Réessayer')) await presser('Réessayer');
    await laisser();
    expect([app.relais, vers(A, depuis)]).toEqual([B, []]);
  });
});
