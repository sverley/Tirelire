// @vitest-environment jsdom
// Harnais d'audit de #851, hors registre : ce que l'écran dit et propose (point 6, et « Changer la clé » en cours).
// Ce qui part : `relais-quitte-851-harnais.test.ts`.
/** #851 — Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { changeDatasetKey, createInvitation, joinWithInvitation, readInvitation, RELAY_STOPPED_TEXT, setRelayAddress } from '@tirelire/core';
import { app, attendre, rendu } from './ecran';
import { A, bouton, changement, laisser, page, presser, quitterEtRevenir, reliee, reprendre, retenir } from './relaisQuitte';
import { neuf } from './salonDEssai';

const PREVENIR = 'n’ont peut-être pas été prévenus';

describe('[niveau 2] #851 · 6. relais arrêté pendant « Changer la clé » : ce que l’écran dit', () => {
  for (const [repond, salons] of [[true, 1], [false, 1], [true, 2]] as const)
    for (const revient of [false, true])
      it(`${salons} ancien(s) salon(s), le premier ${repond ? 'répond' : 'échoue'}${revient ? ', écran quitté puis rouvert' : ''}`, async () => {
        const { porte } = await changement(salons);
        if (revient) await quitterEtRevenir();
        await presser('Arrêter le relais');
        porte.lacher(repond);
        await laisser();
        expect(page()).toContain(RELAY_STOPPED_TEXT);
        expect(page().includes(PREVENIR)).toBe(!repond || salons === 2); // tous prévenus, rien à redire
        expect(page()).not.toMatch(/prochaine synchronisation|pas encore au relais/);
      });

  it('l’ancien salon échoue pendant qu’un autre écran est affiché : l’avertissement se lit au retour', async () => {
    const { porte } = await changement(1);
    await presser('Arrêter le relais');
    app.switchTab('plan');
    await rendu();
    porte.lacher(false);
    await laisser();
    app.go('sync');
    await rendu();
    expect(page()).toContain(PREVENIR);
  });
});

describe('[niveau 2] #851 · pendant « Changer la clé », rien ne relance un échange à la place du changement', () => {
  it('« Synchroniser maintenant » et « Réessayer » sont inactifs, puis de nouveau actifs, et le changement aboutit', async () => {
    await reliee(true);
    const autre = await neuf('cccccccccccc');
    joinWithInvitation(autre, readInvitation(createInvitation(app.store)));
    changeDatasetKey(autre);
    setRelayAddress(autre, A);
    retenir((u) => u.origin === A).lacher(false);
    app.invitationRecue = createInvitation(autre);
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!bouton('Réessayer'), 'l’échec');
    reprendre();
    const porte = retenir((u, m) => u.origin === A && m === 'POST');
    await presser('Changer la clé');
    await attendre(() => porte.retenus() === 1, 'l’annonce');
    expect([bouton('Synchroniser maintenant')?.disabled, bouton('Réessayer')?.disabled]).toEqual([true, true]);
    porte.lacher();
    await attendre(() => !!bouton('Cacher') && !bouton('Changer la clé')!.disabled, 'la nouvelle invitation');
    await laisser();
    expect(page()).toContain('La clé est changée');
    await presser('Cacher'); // l’attente de l’autre appareil, qui retient « Synchroniser maintenant », s’arrête avec elle
    await attendre(() => !bouton('Synchroniser maintenant')!.disabled, 'le bouton de nouveau actif');
  });
});
