// @vitest-environment jsdom
/**
 * Harnais d'audit de #599 à l'écran Import, sans navigateur : la ligne illisible de l'aperçu, et un
 * import qui échoue, puis réussit. Niveau 0, comme les points 4 et 6 au harnais du cœur. Composé par
 * l'auditeur du test du codeur, complété. Relevés inventés (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import { exportBundle, LedgerStore } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, projet, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';

const CONSTAT = 'Date;Libellé;Montant\n05/11/2026;ACHAT UN;-1,00\n31/02/2026;ACHAT DEUX;-2,00\n06/11/2026;ACHAT TROIS;-3,00\n';
const main = () => t(document.querySelector('main'));

/** Du choix du fichier à l'étape de la vérification des doublons. */
async function jusquAuxDoublons(releve = CONSTAT) {
  await allerA('Import');
  const champ = document.querySelector('main input[type=file]') as HTMLInputElement;
  const fichier = new File([], 'releve.csv');
  Object.defineProperty(fichier, 'arrayBuffer', { value: async () => new TextEncoder().encode(releve).slice().buffer });
  Object.defineProperty(champ, 'files', { configurable: true, value: [fichier] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => document.querySelector('main form') !== null, 'le profil');
  const cible = tous<HTMLSelectElement>('main select').find((s) => t(s.closest('label')).startsWith('Compte cible'))!;
  await saisir(cible, 'acc-principal');
  cible.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}

const etat = () => ({ projet: projet(), instance: app.store.instanceState(), paquet: exportBundle(app.store).rows });

describe('[niveau 0] l’écran Import, un import en entier ou pas du tout (#599)', () => {
  it('points 1, 2, 4, 5 et 6', async () => {
    await ouvrirLApplication();
    expect(await cliquer('Charger l\'exemple')).toBe(true);
    await attendre(() => app.ledger.accounts.some((a) => a.name === 'Livret A'), 'l’exemple');
    await jusquAuxDoublons();
    expect(main()).toContain('Aperçu (2 opérations lisibles, 1 lignes illisibles)');
    expect(main()).toContain('Ligne 3 : Date illisible : « 31/02/2026 »');
    expect(await cliquer('Vérifier les doublons')).toBe(true);
    const avant = etat();
    const affiche = app.ledger;

    // La deuxième opération se refuse, puis une relecture : la première est déjà écrite.
    for (const nom of ['upsert', 'load'] as const) {
      const vrai = app.store[nom].bind(app.store) as (...a: unknown[]) => unknown;
      let n = 0;
      const piege = vi.spyOn(app.store, nom).mockImplementation(((...a: unknown[]) => {
        if (++n === 3) throw new Error('la mémoire manque');
        return vrai(...a);
      }) as never);
      expect(await cliquer('Importer 2')).toBe(true);
      piege.mockRestore();
      expect(n, nom).toBeGreaterThanOrEqual(3);
      expect(tous('main .err').map(t)).toEqual(['L’import a échoué : la mémoire manque. Rien n’a été écrit.']);
      expect(tous('main button').map(t)).toContain('Importer 2 opérations');
      expect(main()).not.toContain('Import terminé');
      expect(app.ledger).toEqual(affiche);
      expect(etat()).toEqual(avant);
    }
    const copie = await LedgerStore.create({ bytes: await app.exportBytes() });
    expect(copie.load().operations).toEqual(avant.projet.operations);
    expect(avant.projet.operations.length).toBeGreaterThan(0);
    await rouvrirLApplication();
    expect(etat().paquet).toEqual(avant.paquet);

    await jusquAuxDoublons();
    await cliquer('Vérifier les doublons');
    expect(await cliquer('Importer 2')).toBe(true);
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    expect(main()).toContain('Opérations importées2');
    expect(projet().operations.filter((o) => o.label.startsWith('ACHAT ')).map((o) => o.label).sort()).toEqual(['ACHAT TROIS', 'ACHAT UN']);
  });

  it('points 5 et 6 : les choix restent, et le même bouton importe une fois la cause levée', async () => {
    await ouvrirLApplication();
    expect(await cliquer('Charger l\'exemple')).toBe(true);
    await attendre(() => app.ledger.accounts.some((a) => a.name === 'Livret A'), 'l’exemple');
    // Une ligne ressemble à une opération connue, la veille : la même opération, cochée d'avance (#577), que l'utilisateur décoche.
    const modele = projet().operations.find((o) => o.accountId === 'acc-principal')!;
    app.store.upsert('operations', { ...modele, id: 'connue', date: '2026-11-04', amount: -3100, label: 'ACHAT QUATRE', normalizedLabel: 'ACHAT QUATRE', origin: 'imported' });
    app.reload();
    await jusquAuxDoublons(`${CONSTAT}05/11/2026;ACHAT QUATRE;-31,00\n`);
    expect(await cliquer('Vérifier les doublons')).toBe(true);
    const cases = () => tous<HTMLInputElement>('main input[type=checkbox]');
    expect(cases().map((c) => c.checked)).toEqual([true]);
    cases()[0]!.click();
    await rendu();
    const avant = etat();

    const vrai = app.store.upsert.bind(app.store) as (...a: unknown[]) => unknown;
    let n = 0;
    const piege = vi.spyOn(app.store, 'upsert').mockImplementation(((...a: unknown[]) => {
      if (++n === 4) throw new Error('la mémoire manque');
      return vrai(...a);
    }) as never);
    expect(await cliquer('Importer 3')).toBe(true);
    piege.mockRestore();
    expect(tous('main .err')).toHaveLength(1);
    expect(etat()).toEqual(avant);
    expect(cases().map((c) => c.checked)).toEqual([false]);

    expect(await cliquer('Importer 3')).toBe(true);
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    expect(main()).toContain('Opérations importées3');
    expect(tous('main .err')).toHaveLength(0);
    expect(projet().operations.filter((o) => o.label.startsWith('ACHAT ')).map((o) => o.label).sort()).toEqual(['ACHAT QUATRE', 'ACHAT QUATRE', 'ACHAT TROIS', 'ACHAT UN']);
  });
});
