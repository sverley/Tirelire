// @vitest-environment jsdom
/**
 * Harnais d'audit de #1014, deuxième fichier, hors registre : l'export sans chiffrement, le fichier qui ne se remet pas, et la reprise par
 * l'écran — tests du codeur, repris par l'auditeur. Ce qui garde I7 et I12 est dans `exporter-automatismes-1014-harnais.test.ts`. Sur l'exemple
 * (D108) ; appareil protégé inventé (D84).
 */
import { describe, expect, it } from 'vitest';
import { alive, automationsByRank, automationsFileName, readAutomations, todayISO } from '@tirelire/core';
import { app, attendre, ecran, ouvrirLApplication, projet, rendu, t, tous } from './ecran';
import { dit, etat, EXPORTER, lesAutomatismes } from './exporterAutomatismesDEssai';
import { avecPasskey, remisApres, texte } from './fichiersChiffresDEssai';
import { bouton, donner, page, presser } from './jeuxDEssai';
import { chaqueTestSurUnAppareilNeuf, remis } from './protectionDEssai';
import { choisirSans } from './sansChiffrementDEssai';

chaqueTestSurUnAppareilNeuf();

const lien = () => tous<HTMLAnchorElement>('main a').find((a) => t(a) === 'Importer des automatismes')!;

describe('[niveau 2] #1014 · exporter les automatismes et les reprendre, à l’écran', () => {
  it('3 · sans chiffrement : remis aussitôt, en clair ; un fichier qui ne peut pas être remis se dit', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    await lesAutomatismes();
    const clair = texte(await remisApres(() => presser(EXPORTER)));
    expect(remis.map((r) => r.nom)).toEqual([automationsFileName(todayISO())]);
    expect(Object.keys(JSON.parse(clair))).toEqual(['format', 'version', 'automations']);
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
