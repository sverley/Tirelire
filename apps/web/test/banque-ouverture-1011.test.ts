// @vitest-environment jsdom
// Tests du codeur de #1011, au niveau 4 : quand l'application lit la banque d'elle-même, ce qui l'arrête, et ce qu'elle en dit. Android et la banque sont simulés, tout y est inventé (D84).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sameOperationPairs } from '@tirelire/core';
import { app, allerA, attendre, codeDeSecours, donnerLeCode, pause, presser, projet, rendu, t, tous } from './ecran';
import { allerALaBanque, banque, bouton, geste, ici, natifs, op, ouvrir, pret, refuserDEcrire, retenue, rouvrirLApplication } from './banque-1004';

const H = 3_600_000;
let decalage = 0;
let cachee = false;
const vraie = Date.now.bind(Date);

const lus = () => natifs.filter((n) => String(n['url']).includes('/transactions')).length;
const JOUR = () => new Date(Date.now()).toISOString().slice(0, 10);
const avancer = (heures: number) => void (decalage += heures * H);
/** L'application passe à l'arrière-plan, puis revient. */
async function revenir(): Promise<void> {
  for (const c of [true, false]) {
    cachee = c;
    document.dispatchEvent(new Event('visibilitychange'));
    await rendu();
  }
}
const finie = () => attendre(() => !app.banque.litALOuverture, 'la fin de la lecture');
const libelles = () => projet().operations.map((o) => o.label);

/** La banque en place, un compte lu une première fois sur un geste, et la lecture à l'ouverture acceptée. */
async function accepte(): Promise<void> {
  banque.comptes[0]!.operations = [op(JOUR(), '-5.00', 'PREMIERE INVENTEE')];
  await pret();
  await lireSurUnGeste('Importer 1');
  await presser(bouton('Importer un autre fichier')!);
  await allerALaBanque();
  await geste('Lire la banque à l’ouverture', 'C’est accepté');
}
async function lireSurUnGeste(puis: string): Promise<void> {
  const lire = () => tous<HTMLButtonElement>('main button').find((b) => t(b) === 'Lire la banque' && !b.disabled);
  await attendre(() => !!lire(), 'le geste « Lire la banque »');
  await presser(lire()!);
  await attendre(() => ici().includes('Ce que la banque a donné'), 'l’aperçu');
  await geste(puis, 'Import terminé');
}

beforeEach(async () => {
  decalage = 0;
  cachee = false;
  vi.spyOn(Date, 'now').mockImplementation(() => vraie() + decalage);
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => cachee });
  await ouvrir();
  await app.changerLeDelai(0); // l'heure avance ici de plusieurs heures : seul le test du verrou le ferme
});
afterEach(() => vi.restoreAllMocks());

describe('[niveau 4] #1011 · l’APK lit la banque à son ouverture', () => {
  it('1, 5, 6, 13. acceptée, elle lit au retour au premier plan et au lancement, huit heures après, sans changer d’écran, et le dit à l’accueil jusqu’à ce qu’on le ferme', async () => {
    banque.comptes[0]!.operations = [op(JOUR(), '-5.00', 'PREMIERE INVENTEE')];
    await pret();
    await attendre(() => ici().includes('sans vous en montrer l’aperçu'), 'la proposition');
    await lireSurUnGeste('Importer 1');
    avancer(9);
    await revenir();
    await rouvrirLApplication();
    await pause(60);
    expect(lus()).toBe(1);
    await allerALaBanque();
    await geste('Lire la banque à l’ouverture', 'C’est accepté');
    banque.comptes[0]!.operations.push(op(JOUR(), '-9.00', 'ARRIVEE INVENTEE'));
    await allerA('Opérations');
    await revenir();
    await attendre(() => libelles().includes('ARRIVEE INVENTEE'), 'l’opération');
    await finie();
    expect(app.view).toBe('operations');
    await revenir();
    await pause(60);
    expect(lus()).toBe(2);
    await rouvrirLApplication();
    expect(app.view).toBe('accueil');
    expect(ici()).toContain('Une opération nouvelle de la banque');
    avancer(8);
    banque.comptes[0]!.operations.push(op(JOUR(), '-3.00', 'SUIVANTE INVENTEE'));
    await rouvrirLApplication();
    await attendre(() => ici().includes('2 opérations nouvelles de la banque'), 'le message qui s’ajoute');
    await presser(tous<HTMLButtonElement>('[data-accueil="banque-arrivee"] button').find((b) => t(b) === 'Fermer')!);
    await attendre(() => !ici().includes('nouvelles de la banque'), 'le message fermé');
    await rouvrirLApplication();
    expect(ici()).not.toContain('nouvelles de la banque');
  });

  it('5, 12. le verrou l’arrête sans rien écrire ; elle repart au déverrouillage, une heure après', async () => {
    await accepte();
    avancer(8);
    banque.comptes[0]!.operations.push(op(JOUR(), '-9.00', 'ARRIVEE INVENTEE'));
    const lacher = retenue();
    await revenir();
    await attendre(() => lus() === 2, 'la requête');
    app.verrouillerPartout();
    lacher();
    await pause(60);
    expect(libelles()).not.toContain('ARRIVEE INVENTEE');
    await donnerLeCode(codeDeSecours);
    await attendre(() => !app.verrouillee, 'l’ouverture');
    await pause(60);
    expect(lus()).toBe(2);
    app.verrouillerPartout();
    avancer(1);
    await revenir();
    await pause(60);
    expect(lus()).toBe(2);
    await donnerLeCode(codeDeSecours);
    await attendre(() => libelles().includes('ARRIVEE INVENTEE'), 'l’opération');
  });

  it('2, 7, 16. l’écran la montre et l’arrête ; la couper, un geste, l’arrière-plan ou un aperçu l’arrêtent aussi, sans rien écrire', async () => {
    await accepte();
    const essais: Array<[string, () => Promise<unknown>]> = [
      ['arrêter', async () => presser(bouton('Arrêter cette lecture')!)],
      ['l’arrière-plan', async () => ((cachee = true), document.dispatchEvent(new Event('visibilitychange')))],
      ['un aperçu', async () => app.banque.suivreLApercu(true)],
      ['un lien', async () => tous<HTMLSelectElement>('main .compte select')[0]!.dispatchEvent(new Event('change', { bubbles: true }))],
      ['un geste', async () => app.banque.lister('FR')],
      ['couper', async () => presser(bouton('Ne plus lire à l’ouverture')!)],
    ];
    avancer(8);
    banque.comptes[0]!.operations.push(op(JOUR(), '-9.00', 'ARRIVEE INVENTEE'));
    const avant = JSON.stringify(projet());
    for (const [nom, arreter] of essais) {
      cachee = false;
      app.banque.suivreLApercu(false);
      const n = lus();
      const lacher = retenue();
      await revenir();
      await attendre(() => lus() === n + 1, `la lecture, avant ${nom}`);
      expect(ici()).toContain('Tirelire lit la banque en ce moment');
      const fait = arreter();
      await rendu();
      expect(app.banque.litALOuverture, nom).toBe(false);
      lacher();
      await fait;
      await pause(40);
      expect(JSON.stringify(projet()), nom).toBe(avant);
      avancer(1);
    }
    expect(app.banque.vue!.on).toBe(false);
    cachee = false;
    const n = lus();
    avancer(24);
    await rouvrirLApplication();
    await pause(60);
    expect(lus()).toBe(n);
  });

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

  it('19. dans la webapp, rien ne se propose ni ne part', async () => {
    await accepte();
    await ouvrir(false);
    avancer(24);
    await revenir();
    await app.banque.lireALOuverture();
    expect(natifs).toEqual([]);
    expect(app.banque.vue).toBeUndefined();
  });
});
