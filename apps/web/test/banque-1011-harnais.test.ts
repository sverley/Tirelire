// @vitest-environment jsdom
// Harnais d'audit de #1011 : niveau 0, cité en entier par le registre (I7, docs/gardes.md) ; hors registre, au niveau 2 : `banque-1011-regles-harnais.test.ts`.
// Tests du codeur retenus et complétés par l'auditeur. Les numéros sont ceux du « Fait quand ». Android et la banque sont simulés, tout y est inventé (D84).
import { describe, expect, it } from 'vitest';
import { app, allerA, attendre, codeDeSecours, donnerLeCode, pause, presser, projet, rendu, t, tous } from './ecran';
import { accepte, androidDit, applicationNeuve, arrive, avancer, finie, JOUR, libelles, lireSurUnGeste, lus, montrer, revenir } from './banque-1011-essai';
import { allerALaBanque, APP, banque, bouton, CODE, geste, ici, natifs, op, ouvrir, parLaPage, pret, retenue, rouvrirLApplication } from './banque-1004';

/** Sans l'accord à part, rien ne part à l'ouverture ; `accord` : le témoin rouge. */
async function sansLAccord(accord = false) {
  await accepte(!accord);
  arrive();
  const n = natifs.length;
  await revenir();
  await rouvrirLApplication();
  await app.banque.lireALOuverture();
  await pause(60);
  expect(natifs).toHaveLength(n);
  expect(libelles()).not.toContain('ARRIVEE INVENTEE');
}

describe('[niveau 0] I7 · #1011 · à l’ouverture, rien ne part vers la banque sans l’accord à part, ni hors de ce qu’il couvre', () => {
  applicationNeuve();

  it('1. l’accord de l’avertissement ne suffit pas : sans l’accord à part, rien ne part à l’ouverture', () => sansLAccord());
  it.fails('témoin rouge · une lecture à l’ouverture qui part', () => sansLAccord(true));

  it('4. un compte rattaché, jamais lu sur un geste, ne se lit pas, et l’écran le dit', async () => {
    await pret();
    await geste('Lire la banque à l’ouverture', 'C’est accepté');
    expect(ici()).toContain('À lire d’abord par « Lire la banque »');
    const n = natifs.length;
    avancer(24);
    await revenir();
    await rouvrirLApplication();
    await pause(60);
    expect(natifs).toHaveLength(n);
  });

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
      ['l’arrière-plan', async () => montrer(false)],
      ['un aperçu', async () => app.banque.suivreLApercu(true)],
      ['un lien', async () => tous<HTMLSelectElement>('main .compte select')[0]!.dispatchEvent(new Event('change', { bubbles: true }))],
      ['un geste', async () => app.banque.lister('FR')],
      ['couper', async () => presser(bouton('Ne plus lire à l’ouverture')!)],
    ];
    avancer(8);
    banque.comptes[0]!.operations.push(op(JOUR(), '-9.00', 'ARRIVEE INVENTEE'));
    const avant = JSON.stringify(projet());
    for (const [nom, arreter] of essais) {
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
    const n = lus();
    avancer(24);
    await rouvrirLApplication();
    await pause(60);
    expect(lus()).toBe(n);
  });

  it('5, 12. un autre jeu de données : ce qui se lisait s’arrête sans rien écrire dans aucun des deux, et l’autre, sans accord, ne lit rien', async () => {
    await accepte();
    arrive();
    const premier = app.jeux[0]!.id;
    const lacher = retenue();
    await revenir();
    await attendre(() => lus() === 2, 'la requête');
    await app.creerJeu({ nom: 'Second', nomDuSeul: 'Premier' });
    expect(app.banque.litALOuverture).toBe(false);
    lacher();
    await pause(60);
    avancer(24);
    await revenir();
    await pause(60);
    expect(projet().operations).toEqual([]);
    expect(app.banque.vue).toBeUndefined();
    expect(lus()).toBe(2);
    await app.ouvrirJeu(premier);
    await attendre(() => libelles().includes('ARRIVEE INVENTEE'), 'la lecture, de retour dans le premier');
    expect(libelles().filter((l) => l === 'ARRIVEE INVENTEE')).toHaveLength(1);
  });

  it('2, 12. « Tout retirer » et « Tout effacer » pendant une lecture : rien ne s’écrit, rien n’en revient, et plus rien ne part', async () => {
    for (const retirer of [() => geste('Tout retirer', 'C’est effacé de cet appareil'), () => app.eraseAll()]) {
      await ouvrir();
      await app.changerLeDelai(0);
      await accepte();
      arrive();
      const lacher = retenue();
      await revenir();
      await attendre(() => app.banque.litALOuverture && natifs.at(-1)!['url'] !== undefined && String(natifs.at(-1)!['url']).includes('/transactions'), 'la requête');
      const fait = retirer();
      await rendu();
      expect(app.banque.litALOuverture).toBe(false);
      lacher();
      await fait;
      await pause(60);
      await app.ecrireMaintenant();
      const n = natifs.length;
      avancer(24);
      await rouvrirLApplication();
      await revenir();
      await pause(60);
      expect(natifs).toHaveLength(n);
      expect(libelles()).not.toContain('ARRIVEE INVENTEE');
      expect(app.store.getLocal('banque-ouverture')).toBeUndefined();
    }
  });

  it('5, 17, 21. ne part que la demande des opérations, par Android ; aucun secret ne paraît ni ne se garde avec ce qu’elle dit, et rien n’en est dans le fichier', async () => {
    await accepte();
    arrive();
    const n = natifs.length;
    await revenir();
    await attendre(() => libelles().includes('ARRIVEE INVENTEE'), 'l’opération');
    await finie();
    const { key, banks } = app.banque.reglage!;
    const partis = natifs.slice(n);
    expect(partis.map((a) => [a['method'], new URL(a['url'] as string).origin, /^\/accounts\/[^/]+\/transactions$/.test(new URL(a['url'] as string).pathname), [...new URL(a['url'] as string).searchParams.keys()], a['data']])).toEqual([['GET', 'https://api.enablebanking.com', true, ['date_from'], undefined]]);
    expect(parLaPage).not.toHaveBeenCalled();
    // Un refus qui cite le jeton et la session.
    avancer(8);
    const { sessionId } = banks[0]!;
    banque.interception = (a) => new Response(JSON.stringify({ error: sessionId, message: `${a.jeton} ${sessionId}` }), { status: 400 });
    await revenir();
    await finie();
    expect(ici()).toContain('pas lu.');
    const secrets = [key, sessionId, CODE, APP, ...banque.appels.map((a) => a.jeton)];
    const garde = app.store.getLocal('banque-ouverture')!;
    await presser(tous<HTMLButtonElement>('.accueil-entree')[0]!);
    for (const s of secrets) for (const ou of [garde, document.documentElement.outerHTML]) expect(ou.includes(s)).toBe(false);
    const octets = Buffer.from(await app.exportBytes()).toString('latin1');
    for (const s of [...secrets, 'banque-ouverture']) expect(octets.includes(s)).toBe(false);
  });

  it('5. Android dit que l’application passe à l’arrière-plan, la page se croyant encore visible : rien ne part, et ce qui se lisait s’arrête', async () => {
    await accepte();
    arrive();
    await androidDit(false);
    await pause(60);
    expect(lus()).toBe(1);
    const lacher = retenue();
    await androidDit(true);
    await attendre(() => lus() === 2, 'la requête, au retour');
    await androidDit(false);
    expect(app.banque.litALOuverture).toBe(false);
    lacher();
    await pause(60);
    expect(libelles()).not.toContain('ARRIVEE INVENTEE');
  });

  it('19. dans la webapp, rien ne se propose ni ne part, l’accord s’y trouvât-il', async () => {
    await accepte();
    const cles = ['banque', 'banque-ouverture'].map((c) => [c, app.store.getLocal(c)!] as const);
    await ouvrir(false);
    await app.changerLeDelai(0);
    // Même si l'accord s'y trouvait.
    for (const [c, v] of cles) app.store.setLocal(c, v);
    app.banque.relire();
    avancer(24);
    await revenir();
    await app.banque.lireALOuverture();
    expect(app.montree).toBe(true);
    expect(app.store.getLocal('banque-ouverture')).toBe(cles[1]![1]); // ni requête, ni essai
    expect(natifs).toEqual([]);
    expect(app.banque.vue).toBeUndefined();
  });
});
