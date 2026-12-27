// @vitest-environment jsdom
// Harnais d'audit de #851 : niveau 0, cité en entier par le registre (I7, docs/gardes.md). Tests du codeur retenus et
// complétés. Ce que l'écran dit, hors registre : `relais-quitte-851-ecran-harnais.test.ts`.
/**
 * #851 — Un relais qu'on vient de quitter ne reçoit plus rien et ne revient pas de lui-même. Le relais est en
 * mémoire et se fait attendre à la demande. Données inventées (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import { currentEntryRequest, inviteThroughRelay, keyId, relayRoom } from '@tirelire/core';
import { app, attendre, rendu } from './ecran';
import { A, activer, B, bouton, changement, departs, enConflit, laisser, presser, quitterEtRevenir, reliee, retenir, saisir, vers } from './relaisQuitte';
import { faireEntrer, neuf } from './salonDEssai';

/** « Arrêter le relais » pendant « Radier » : ensuite, rien ne part. `apres` : ce que ferait en plus une version cassée. */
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
      it(`5. relais arrêté pendant « Radier », ${salons} ancien(s) salon(s), le premier ${repond ? 'répond' : 'échoue'}${revient ? ', écran quitté puis rouvert' : ''}`, () => rienApresLArret(salons, repond, revient));

  for (const geste of ['Activer ce relais', 'Rejoindre sans relais', 'Rejoindre'])
    it(`7. « ${geste} » pendant « Radier » : rien ne reprend sur A`, async () => {
      const { porte, neuf: salonNeuf, ...debut } = await changement();
      let { depuis } = debut;
      if (geste === 'Activer ce relais') await activer(B);
      else {
        // Un appareil du même groupe, qui passe par B, invite celui-ci de nouveau.
        const autre = await neuf('cccccccccccc');
        await faireEntrer(app.store, autre);
        app.invitationRecue = await inviteThroughRelay(autre, B, { kind: 'appareil' });
        await rendu();
        depuis = departs.length;
        await presser(geste);
      }
      await laisser();
      porte.lacher();
      await laisser();
      // Vers A, seule la coupure restée due peut partir : lire l'ancien salon une dernière fois, puis le fermer (#913, #923), par le relais B mis en service (#742, point 2).
      expect(vers(A, depuis).filter((d) => d.startsWith('POST ') || d.endsWith(salonNeuf))).toEqual([]);
      if (geste !== 'Activer ce relais') expect(vers(A, depuis)).toEqual([]);
      // Demander à entrer ne change pas le relais d'ici : il ne change qu'une fois approuvé (#925, point 11).
      expect([app.relais, !!currentEntryRequest(app.store)]).toEqual(geste === 'Activer ce relais' ? [B, false] : [A, true]);
    });

  it('8. une demande d’entrer qui attend au relais de l’invitation ne le ramène pas après la mise en service d’un autre', async () => {
    await reliee(true);
    // Un membre qui passe par A invite celui-ci de nouveau : la demande y attend. Puis B est mis en service.
    const autre = await neuf('cccccccccccc');
    await faireEntrer(app.store, autre);
    app.invitationRecue = await inviteThroughRelay(autre, A, { kind: 'appareil' });
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!currentEntryRequest(app.store)?.number, 'la demande');
    await laisser();
    await activer(B);
    await attendre(() => app.relais === B, 'B');
    const depuis = departs.length;
    // La demande se relit encore à A : c'est cette lecture que l'on juge, et ce qui la suit.
    await vi.waitFor(() => expect(vers(A, depuis).length).toBeGreaterThan(0), { timeout: 10_000 });
    await laisser();
    // A ne reçoit que ce qui concerne la demande, jamais rien du jeu d'ici.
    expect([app.relais, !!currentEntryRequest(app.store), vers(A, depuis).filter((d) => d.includes(relayRoom(app.store)))]).toEqual([B, true, []]);
  });

  it.fails('témoin rouge · une requête partie vers un relais quitté', () => rienApresLArret(1, true, false, () => fetch(`${A}/r/salon?site=b&after=0`)));
});
