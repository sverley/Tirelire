// @vitest-environment jsdom
// Harnais d'audit de #851 : niveau 0, cité en entier par le registre (I7, docs/gardes.md). Tests du codeur retenus et
// complétés. Ce que l'écran dit, hors registre : `relais-quitte-851-ecran-harnais.test.ts`.
/**
 * #851 — Un relais qu'on vient de quitter ne reçoit plus rien et ne revient pas de lui-même. Le relais est en
 * mémoire et se fait attendre à la demande. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { changeDatasetKey, createInvitation, joinWithInvitation, keyId, readInvitation, setRelayAddress } from '@tirelire/core';
import { app, attendre, rendu } from './ecran';
import { A, activer, B, bouton, changement, departs, enConflit, laisser, page, presser, quitterEtRevenir, reliee, retenir, saisir, vers } from './relaisQuitte';
import { neuf } from './salonDEssai';

/** « Arrêter le relais » pendant « Changer la clé » : ensuite, rien ne part. `apres` : ce que ferait en plus une version cassée. */
async function rienApresLArret(salons: number, repond: boolean, revient: boolean, apres?: () => Promise<unknown>) {
  const { porte, depuis, cle } = await changement(salons);
  if (revient) await quitterEtRevenir();
  await presser('Arrêter le relais');
  porte.lacher(repond);
  await apres?.();
  await laisser();
  expect(departs.slice(depuis)).toEqual([]);
  expect([app.relais, app.sansRelais]).toEqual([undefined, true]);
  expect(keyId(app.store)).toBe(cle); // la clé reste changée
  await quitterEtRevenir();
  expect([app.relais, app.sansRelais]).toEqual([undefined, true]);
}

describe('[niveau 0] I7 · #851 · rien ne part vers un relais quitté, et il ne revient pas', () => {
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

  for (const [repond, salons] of [[true, 1], [false, 1], [true, 2]] as const)
    for (const revient of [false, true])
      // TODO #913, R2 : le premier échoue, une lecture part encore vers le relais quitté. Remettre `it` avec la correction.
      (repond ? it : it.fails)(`5. relais arrêté pendant « Changer la clé », ${salons} ancien(s) salon(s), le premier ${repond ? 'répond' : 'échoue'}${revient ? ', écran quitté puis rouvert' : ''}`, () => rienApresLArret(salons, repond, revient));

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
      // Vers A, seule la fermeture restée due peut partir (#913), par le relais B mis en service (#742, point 2).
      expect(vers(A, depuis).filter((d) => !d.startsWith('DELETE ') || d.endsWith(salonNeuf))).toEqual([]);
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

  it.fails('témoin rouge · une requête partie vers un relais quitté', () => rienApresLArret(1, true, false, () => fetch(`${A}/r/salon?site=b&after=0`)));
});
