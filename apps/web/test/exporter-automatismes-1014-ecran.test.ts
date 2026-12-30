// @vitest-environment jsdom
/** #1014, tests du codeur : « Exporter les automatismes » à l'écran, protégé ou non, et la reprise du fichier. Sur l'exemple (D108) ; appareil protégé inventé (D84). */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, describe, vi } from 'vitest';
import { alive, automationsByRank, automationsFileName, readAutomations, todayISO } from '@tirelire/core';
import { executer } from '../../../packages/core/bin/commandes';
import { app, attendre, cliquer, ecran, ouvrirLApplication, pause, projet, rendu, t, tous } from './ecran';
import { avecPasskey, dernier, remisApres, sansRequete, texte, verifierQuIlEstChiffre } from './fichiersChiffresDEssai';
import { bouton, donner, page, presser } from './jeuxDEssai';
import { chaqueTestSurUnAppareilNeuf, remis } from './protectionDEssai';
import { choisirSans } from './sansChiffrementDEssai';

vi.mock('../../../packages/core/bin/machine-page', async () => ({
  ...(await import('node:fs/promises')),
  ...(await import('node:path')),
  DEPOT: process.cwd(),
  dossierDAppel: () => process.cwd(),
}));

chaqueTestSurUnAppareilNeuf();

const EXPORTER = 'Exporter les automatismes';
const lien = () => tous<HTMLAnchorElement>('main a').find((a) => t(a) === 'Importer des automatismes')!;
const etat = () => JSON.stringify(projet());
async function lesAutomatismes(): Promise<void> {
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
  await ecran('Automatismes');
}
/** Ce que la commande rend du même fichier. */
async function parLaCommande(): Promise<string> {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-1014-'));
  writeFileSync(join(dossier, 'jeu.sqlite'), app.store.export());
  let sortie = '';
  expect(await executer(['exporter-automatismes', 'jeu.sqlite'], { cwd: dossier, sortie: (x) => (sortie += x), erreur: () => undefined })).toBe(0);
  return JSON.stringify(JSON.parse(sortie).budget, null, 2) + '\n';
}
const dit = () => `Automatismes enregistrés sur cet appareil : ${automationsFileName(todayISO())}. Il n’est pas chiffré.`;

describe('[niveau 4] #1014 · exporter les automatismes', () => {
  it('3, 5 · protégé : l’avertissement à chaque fois ; « Annuler » ne remet rien ; en clair après confirmation ; le reste sort chiffré', async () => {
    await avecPasskey();
    await lesAutomatismes();
    const avant = etat();
    const appels = sansRequete();
    for (let i = 0; i < 2; i++) {
      remis.length = 0;
      await presser(EXPORTER);
      await pause();
      expect(page()).toContain('Ce fichier ne sera pas chiffré. Qui l’ouvre y lit vos automatismes');
      expect(page()).toContain('Il ne porte ni opération, ni solde.');
      expect(remis.length).toBe(0);
      await presser('Annuler');
      await pause();
      expect([remis.length, page().includes('Ce fichier ne sera pas chiffré'), page().includes('Automatismes enregistrés')]).toEqual([0, false, false]);
      await presser(EXPORTER);
      const clair = texte(await remisApres(() => presser('Enregistrer en clair')));
      expect(remis.map((r) => r.nom)).toEqual([automationsFileName(todayISO())]);
      expect(Object.keys(JSON.parse(clair))).toEqual(['format', 'version', 'automations']);
      expect(clair).toBe(await parLaCommande());
      await attendre(() => page().includes(dit()), 'le message');
      expect(bouton('Enregistrer en clair')).toBeUndefined();
    }
    expect(etat()).toBe(avant);
    expect(appels).not.toHaveBeenCalled();
    await ecran('Réglages');
    await remisApres(() => presser('Enregistrer une copie'));
    verifierQuIlEstChiffre(await dernier(), ['code', 'passkey'], /automations|labelPattern/);
  });

  it('3 · sans l’avertissement confirmé, le chemin de l’export refuse de lui-même', async () => {
    await avecPasskey();
    const { enregistrerLesAutomatismes } = await import('../src/lib/fichierChiffre');
    await expect(enregistrerLesAutomatismes(projet(), todayISO(), false)).rejects.toThrow('protégé');
    expect(remis.length).toBe(0);
  });

  it('3, 5 · sans chiffrement : remis aussitôt, le même fichier que la commande ; un fichier qui ne peut pas être remis se dit', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    await lesAutomatismes();
    const clair = texte(await remisApres(() => presser(EXPORTER)));
    expect(remis.map((r) => r.nom)).toEqual([automationsFileName(todayISO())]);
    expect(clair).toBe(await parLaCommande());
    await attendre(() => page().includes(dit()), 'le message');
    expect(page()).not.toContain('Ce fichier ne sera pas chiffré');
    URL.createObjectURL = () => { throw new Error('refus inventé'); };
    await presser(EXPORTER);
    await attendre(() => page().includes('n’a pas pu être enregistré sur cet appareil'), 'le refus');
    expect(page()).not.toContain('Automatismes enregistrés');
  });

  it('2, 4 · repris par « Importer des automatismes », rien ne change d’abord ; après une suppression, les mêmes automatismes reviennent ; sans automatisme, le lien seul', async () => {
    await avecPasskey();
    await lesAutomatismes();
    await presser(EXPORTER);
    const fichier = await remisApres(() => presser('Enregistrer en clair'));
    const lus = () => readAutomations(projet()).map(({ automation: { rank: _cle, ...a }, rank, effect, classified }) => ({ a, rank, effect, classified }));
    const voulus = lus();
    const reprendre = async () => {
      const avant = etat();
      // `click()` d'un lien est pris par l'appareil d'essai, qui y lit les téléchargements.
      lien().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await rendu();
      expect([app.view, etat()]).toEqual(['importBudget', avant]);
      await donner('Un fichier de votre appareil', fichier);
      await attendre(() => app.view === 'wizard' && !!app.assistant, 'l’assistant');
      expect(etat()).toBe(avant);
    };
    await reprendre();
    expect(page()).toContain('Aucun changement : votre budget est déjà celui que l’assistant montre.');
    app.abandonnerAssistant();
    app.applyEcriture({ operations: [], subOperations: [], removedAutomations: automationsByRank(projet()).map((a) => a.id) });
    app.switchTab('plan');
    await ecran('Automatismes');
    expect([bouton(EXPORTER), !!lien(), page().includes('il remplace tous les automatismes')]).toEqual([undefined, true, true]);
    await reprendre();
    await presser('Valider mon budget');
    await attendre(() => alive(projet().automations).length > 0, 'les automatismes');
    expect(lus()).toEqual(voulus);
  });
});
