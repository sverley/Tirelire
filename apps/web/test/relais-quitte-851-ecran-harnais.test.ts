// @vitest-environment jsdom
// Harnais d'audit de #851, hors registre : ce que l'écran dit et propose (point 6, et « Radier » en cours).
// Ce qui part : `relais-quitte-851-harnais.test.ts`.
/** #851 — Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { pendingCuts, RELAY_STOPPED_TEXT } from '@tirelire/core';
import { app, attendre, rendu } from './ecran';
import { A, bouton, changement, laisser, page, presser, quitterEtRevenir, radierParLEcran, reliee, retenir, unDePlus } from './relaisQuitte';
import { sync } from './salonDEssai';

/** Ce que l'écran dit d'une coupure restée à faire (#925, point 21). */
const A_COUPER = /n’est pas (encore )?(finie|coupé)/;

describe('[niveau 2] #851 · 6. relais arrêté pendant « Radier » : ce que l’écran dit', () => {
  for (const [repond, salons] of [[true, 1], [false, 1], [true, 2]] as const)
    for (const revient of [false, true])
      it(`${salons} ancien(s) salon(s), le premier ${repond ? 'répond' : 'échoue'}${revient ? ', écran quitté puis rouvert' : ''}`, async () => {
        const { porte } = await changement(salons);
        if (revient) await quitterEtRevenir();
        await presser('Arrêter le relais');
        porte.lacher(repond);
        await laisser();
        expect(page()).toContain(RELAY_STOPPED_TEXT);
        // Arrêtée en route, la coupure se dit à finir, même si le relais l'a déjà faite : l'écran ne promet que ce qu'il sait.
        expect(page()).toMatch(A_COUPER);
        expect(page()).toContain('Aucun relais n’est en service : elle attend que vous en activiez un');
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
    expect(page()).toMatch(A_COUPER);
  });
});

describe('[niveau 2] #851 · pendant « Radier », rien ne relance un échange à sa place', () => {
  it('« Synchroniser maintenant » et « Inviter » sont inactifs, puis de nouveau actifs, et la radiation aboutit', async () => {
    await reliee();
    await unDePlus();
    await sync(app.store);
    app.reload();
    await rendu();
    const porte = retenir((u, m) => u.origin === A && m !== 'GET');
    await radierParLEcran();
    await attendre(() => porte.retenus() === 1, 'l’annonce');
    expect([bouton('Synchroniser maintenant')?.disabled, bouton('Inviter un autre appareil')?.disabled]).toEqual([true, true]);
    porte.lacher();
    await attendre(() => page().includes('La coupure est finie'), 'la fin de la coupure');
    expect([pendingCuts(app.store), bouton('Synchroniser maintenant')!.disabled]).toEqual([[], false]);
  });
});
