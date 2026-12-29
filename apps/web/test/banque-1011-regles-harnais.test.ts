// @vitest-environment jsdom
// Harnais d'audit de #1011 : niveau 2, hors registre ; au registre, sous I7 : `banque-1011-harnais.test.ts`.
// Tests du codeur retenus et complétés par l'auditeur. Les numéros sont ceux du « Fait quand ». Android et la banque sont simulés, tout y est inventé (D84).
import { describe, expect, it, vi } from 'vitest';
import { sameOperationPairs } from '@tirelire/core';
import { app, attendre, presser, projet, rendu, saisir, tous } from './ecran';
import { accepte, applicationNeuve, arrive, avancer, finie, libelles, revenir } from './banque-1011-essai';
import { banque, bouton, ici, natifs, op, refuserDEcrire } from './banque-1004';

describe('[niveau 2] #1011 · l’APK lit la banque à son ouverture : ce qu’elle dit et ce qu’elle ne gêne pas', () => {
  applicationNeuve();



  it('9, 15, 17. un doute reste à répondre dans Opérations ; un refus se dit sur l’écran, à l’accueil après trois jours ; l’heure refusée par l’appareil, rien ne part', async () => {
    await accepte();
    const la = projet().operations.find((o) => o.label === 'PREMIERE INVENTEE')!;
    avancer(8);
    const hier = new Date(Date.parse(la.date) - 86_400_000).toISOString().slice(0, 10);
    banque.comptes[0]!.operations = [op(hier, '-5.00', 'CARTE PREMIERE INVENTEE')];
    await revenir();
    await attendre(() => libelles().includes('CARTE PREMIERE INVENTEE'), 'le doute importé');
    await finie();
    expect(sameOperationPairs(projet())).toHaveLength(1);
    await presser(tous<HTMLButtonElement>('.accueil-entree')[0]!);
    expect(ici()).toContain('Une ressemble à une opération déjà là');

    banque.interception = () => 'coupe';
    avancer(8);
    await revenir();
    await finie();
    expect(ici()).not.toContain('ne répond pas');
    avancer(72);
    await revenir();
    await finie();
    await attendre(() => ici().includes('Enable Banking ne répond pas'), 'le message de trois jours');
    await presser(tous<HTMLButtonElement>('[data-accueil="banque-attend"] button')[0]!);
    expect(app.view).toBe('bank');
    expect(ici()).toContain('Enable Banking n’a pas répondu');

    delete banque.interception;
    avancer(8);
    const n = natifs.length;
    refuserDEcrire(true);
    await revenir();
    await finie();
    refuserDEcrire(false);
    expect(natifs.length).toBe(n);
  });

  it('7. ce qui se tape pendant qu’elle importe reste, sur le même écran', async () => {
    await accepte();
    await presser(bouton('Modifier')!);
    const champ = () => tous<HTMLInputElement>('main input').find((c) => c.value.startsWith('https://retour.invalid'))!;
    await saisir(champ(), 'https://retour.invalid/en-cours');
    arrive();
    await revenir();
    await attendre(() => libelles().includes('ARRIVEE INVENTEE'), 'l’opération');
    await finie();
    expect(app.view).toBe('bank');
    expect(champ().value).toBe('https://retour.invalid/en-cours');
  });

  it('12, 16. l’import qui échoue se défait, et l’écran « Lire la banque » le dit', async () => {
    await accepte();
    arrive();
    const avant = JSON.stringify(projet());
    const espion = vi.spyOn(app.store, 'upsert').mockImplementation(() => {
      throw new Error('refus inventé');
    });
    await revenir();
    await finie();
    espion.mockRestore();
    await rendu();
    expect(JSON.stringify(projet())).toBe(avant);
    expect(JSON.stringify(app.ledger)).toBe(avant);
    expect(app.banque.vue!.last[0]).toMatch(/à l’ouverture de Tirelire\. .*(import|Import)/);
    expect(ici()).toContain(app.banque.vue!.last[0]!.slice(0, 40));
    expect(app.banque.vue!.arrived).toBeUndefined();
  });
});
