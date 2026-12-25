// @vitest-environment jsdom
/**
 * Harnais d'audit de #821 (C8, C4, D30), du registre : les formats publiés, dans l'application. Ce que la dernière version publiée tenait dans le navigateur
 * s'ouvre directement, avec les mêmes chiffres ; un fichier ou un paquet d'un format plus récent est refusé, et rien ne
 * change dans le navigateur. Les références sont celles de `packages/core/test/formats-publies`, inventées (D84).
 */
import { FORMAT_VERSION, PREVIOUS_VERSION_ORIGIN, sealMessage, exportBundle, LedgerStore } from '@tirelire/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executer } from '../../../packages/core/bin/commandes';
import { ECARTS, inscrit } from '../../../packages/core/test/formats-publies/ecarts';
import { differences, lire, type Lectures } from '../../../packages/core/test/formats-publies/lectures';
import { PUBLIES } from '../../../packages/core/test/formats-publies/publies';
import { fichierDe, jsonDe, lignesDe, surLeDisque } from '../../../packages/core/test/formats-publies/verifier';
import { app, attendre, ecran, fixerLeJour, ouvrirLApplication, pause, projet, rendu, rouvrirLApplication } from './ecran';
import { champ, donner, garde, magasin, page, retenu } from './jeuxDEssai';
import { sqlJs } from './salonDEssai';

// La ligne de commande lit ici le disque, comme hors d'une page.
vi.mock('../../../packages/core/bin/machine-page', async () => ({
  ...(await import('node:fs/promises')),
  ...(await import('node:path')),
  DEPOT: process.cwd(),
  dossierDAppel: () => process.cwd(),
}));

const PUBLIE = PUBLIES.versions.at(-1)!;
const reference = (nom: string) => `fichier-${PUBLIE.fichier}/${nom}`;
const plusRecent = () => fichierDe(sqlJs, FORMAT_VERSION, (db) => void db.run(`UPDATE meta SET value = '${FORMAT_VERSION + 1}' WHERE key IN ('format_version', 'format_min')`));

/** Les questions que l'application a posées. */
const demandes: string[] = [];
beforeEach(() => {
  fixerLeJour(jsonDe<Lectures>(surLeDisque, reference('lectures.json')).luLe);
  demandes.length = 0;
  window.confirm = (m) => (demandes.push(String(m)), true);
});

/** Le navigateur garde ces octets, et l'instance de la version publiée ; l'application se rouvre dessus. */
async function rouvrirSur(octets: Uint8Array) {
  await ouvrirLApplication();
  await retenu();
  await app.ecrireMaintenant();
  await pause();
  const m = await magasin('readwrite');
  m.put(octets, 'ledger.sqlite');
  m.put(JSON.stringify(jsonDe(surLeDisque, reference('instance.json'))), 'instance.json');
  await pause();
  localStorage.clear();
  sessionStorage.clear();
  const avant = await garde();
  await rouvrirLApplication();
  return avant;
}

describe('[niveau 0] #821 · 6. Ce que la dernière version publiée tenait dans le navigateur', () => {
  it('s’ouvre directement, sans écran de reprise ni question, avec les mêmes soldes, plan et opérations', async () => {
    const octets = fichierDe(sqlJs, PUBLIE.fichier);
    await rouvrirSur(octets);
    expect(app.ready).toBe(true);
    expect(app.refused).toBeUndefined();
    expect(page()).not.toContain(PREVIOUS_VERSION_ORIGIN);
    expect(demandes).toEqual([]);
    expect(app.store.siteId).toBe(jsonDe<{ siteId: string }>(surLeDisque, reference('instance.json')).siteId);
    expect(projet().operations.length).toBeGreaterThan(30);
    const tenus = app.store.export();
    // Un écart voulu s'inscrit une fois, pour ce fichier où qu'il s'ouvre.
    const ecarts = (lecture: string, ...cotes: [unknown, unknown]) =>
      differences(...cotes, { exact: lecture === 'lignes' }).filter((d) => !inscrit(ECARTS, `fichier-${PUBLIE.fichier}`, lecture, d));
    expect(ecarts('lignes', lignesDe(sqlJs, octets), lignesDe(sqlJs, tenus))).toEqual([]);
    const { luLe, lectures } = jsonDe<Lectures>(surLeDisque, reference('lectures.json'));
    const voulues = ['soldes', 'plan', 'operations'];
    const lu = await lire(tenus, executer, luLe, Object.fromEntries(voulues.map((n) => [n, lectures[n]!.commande])));
    for (const n of voulues) expect(ecarts(n, lectures[n]!.rendu, lu.lectures[n]!.rendu), n).toEqual([]);
  });
});

describe('[niveau 0] #821 · 10. Un format plus récent', () => {
  it('tenu par le navigateur, il est refusé en disant de mettre à jour, et rien n’y change', async () => {
    const avant = await rouvrirSur(plusRecent());
    expect(app.ready).toBe(false);
    expect(page()).toMatch(/mettez l’application à jour/);
    await pause(50);
    expect(await garde()).toEqual(avant);
  });

  it('donné en fichier ou en paquet dans Réglages, il est refusé, et le projet ouvert reste tel quel', async () => {
    await rouvrirSur(fichierDe(sqlJs, FORMAT_VERSION));
    await app.ecrireMaintenant();
    await pause();
    const [tenus, avant] = [lignesDe(sqlJs, app.store.export()), await garde()];
    const inchange = async () => {
      await pause(50);
      expect(lignesDe(sqlJs, app.store.export())).toEqual(tenus);
      expect(await garde()).toEqual(avant);
    };
    await ecran('Réglages');
    await donner('Importer un fichier', plusRecent());
    await attendre(() => /mettez l’application à jour/.test(page()), 'le refus du fichier');
    await inchange();

    const cle = new TextDecoder().decode(surLeDisque(reference('cle.txt'))).trim();
    const autre = await LedgerStore.create({ sqlJs, bytes: fichierDe(sqlJs, FORMAT_VERSION) });
    autre.setLocal('dataset_key', cle);
    const texte = JSON.stringify(await sealMessage(autre, { ...exportBundle(autre), version: FORMAT_VERSION + 1, min: FORMAT_VERSION + 1 }));
    const i = champ('Importer un paquet')!;
    Object.defineProperty(i, 'files', { configurable: true, value: [{ text: async () => texte }] });
    i.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    await attendre(() => /mettez à jour Tirelire sur cet appareil/.test(page()), 'le refus du paquet');
    await inchange();
  });
});
