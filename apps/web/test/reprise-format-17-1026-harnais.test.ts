// @vitest-environment jsdom
/**
 * Harnais d'audit de #1026, composé parmi les tests du codeur : ce que l'application tenait au format 17 se reprend par « Ouvrir mes données », entier, et l'appareil reste
 * dans son groupe. La référence du format, et ce groupe, sont inventés (D84, D108).
 */
import { FORMAT_VERSION, LedgerStore, makeBundleFile, memberList, receiveBundleFile } from '@tirelire/core';
import { describe, expect, it } from 'vitest';
import { auFormat17 } from '../../../packages/core/test/format-17-essai';
import { fichierDe } from '../../../packages/core/test/formats-publies/verifier';
import { ouvrirLeFichierRemis } from './fichierDEssai';
import { app, attendre, codeDeSecours, ecran, ouvrirLApplication, ouvrirLesSignaux, pause, rouvrirLApplication, t } from './ecran';
import { bouton, donner, page, presser } from './jeuxDEssai';
import { dansSonJeu, rejoint } from './jeuDEssai';
import { apresLaV04, base64, demanderLOuverture, demandes, formatGarde, remis, toutCeQuiEstGarde } from './reprise-818-scene';
import { ecrire, lignes, sqlJs } from './salonDEssai';

const DIX_SEPT = 'au format 17, celui de Tirelire v0.5 et v0.6';
const REFERENCE = fichierDe(sqlJs, 17);
/** Un appareil et son groupe, tels qu'ils étaient au format 17. */
async function auGroupe() {
  const ici = dansSonJeu(await LedgerStore.create({ sqlJs, bytes: REFERENCE, verifier: true }));
  const autre = rejoint(ici, await LedgerStore.create({ sqlJs }));
  return { ici, autre, octets: auFormat17(sqlJs, ici), instance: ici.instanceState() };
}

describe('[niveau 0] #1026 · 2. « Ouvrir mes données », au format 17', () => {
  it('l’écran nomme le format 17 et ses versions ; sans le geste, rien ne change ; la copie est celle d’avant', async () => {
    const { octets, instance } = await auGroupe();
    const avant = await apresLaV04({ octets, instance });
    for (let i = 0; i < 2; i++) {
      expect(page()).toContain(`Vos données sont ${DIX_SEPT}`);
      expect(page()).not.toMatch(/format 11|v0\.4/);
      expect([...document.querySelectorAll('main button')].map(t)).toEqual(['Enregistrer une copie', 'Ouvrir mes données']);
      await pause(50);
      expect(await toutCeQuiEstGarde()).toEqual(avant);
      await rouvrirLApplication();
    }
    await presser('Enregistrer une copie');
    await attendre(() => remis.length > 0, 'la copie');
    expect(remis[0]!.nom).not.toContain('v0.4');
    expect(base64(await ouvrirLeFichierRemis(await remis[0]!.octets, codeDeSecours))).toBe(base64(octets));
    expect(await toutCeQuiEstGarde()).toEqual(avant);
  });

  it('repris entier : l’appareil, son groupe et ce qu’il sait restent ; aucun avis ; il se synchronise sans invitation', async () => {
    const { ici, autre, octets, instance } = await auGroupe();
    await apresLaV04({ octets, instance });
    await demanderLOuverture();
    expect(await formatGarde()).toBe(String(FORMAT_VERSION));
    expect(app.store.siteId).toBe(ici.siteId);
    expect(app.store.datasetId).toBe(ici.datasetId);
    expect(memberList(app.store)).toEqual(memberList(ici));
    expect(app.store.getKnowledge()).toEqual(ici.getKnowledge());
    expect(lignes(app.store)).toEqual(lignes(ici));
    expect(app.reprise).toBeUndefined();
    await ouvrirLesSignaux();
    expect(page()).not.toMatch(/Vos données sont reprises|format 11|v0\.4/);
    expect(demandes).toEqual([]);

    ecrire(autre, 'la-bas');
    ecrire(app.store, 'ici');
    await receiveBundleFile(app.store, (await makeBundleFile(autre)).text);
    await receiveBundleFile(autre, (await makeBundleFile(app.store)).text);
    expect(lignes(autre)).toEqual(lignes(app.store));
    await rouvrirLApplication();
    expect(app.ready).toBe(true);
  });

  it('[niveau 3] « Importer un fichier… » : la question nomme le format 17, sans avis ensuite', async () => {
    await ouvrirLApplication();
    await ecran('Réglages');
    await donner('Importer un fichier', REFERENCE);
    await attendre(() => app.ledger.operations.length > 20 || !!bouton('Remplacer les données ouvertes'), 'la question');
    const dit = [...demandes, page()].join(' ');
    expect(dit).toContain(`Il est ${DIX_SEPT}`);
    expect(dit).not.toMatch(/format 11|v0\.4/);
    if (bouton('Remplacer les données ouvertes')) await presser('Remplacer les données ouvertes');
    await attendre(() => app.ledger.operations.length > 20, 'les données');
    expect(app.reprise).toBeUndefined();
  });
});
