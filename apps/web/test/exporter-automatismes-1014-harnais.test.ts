// @vitest-environment jsdom
/**
 * Harnais d'audit de #1014, premier fichier : I7 et I12, niveaux 0 et 1, au registre — composé des tests du codeur, complétés.
 * D'un appareil protégé, le fichier des automatismes est le seul qui sorte en clair, et seulement une fois l'avertissement confirmé
 * (D107, amendement #1014). Le reste de l'écran est dans `exporter-automatismes-1014-ecran-harnais.test.ts`, le cœur et la commande dans
 * `packages/core/test/exporter-automatismes-1014-harnais.test.ts`, la mise en page dans `navigateur/`. Sur l'exemple (D108) ; appareil protégé inventé (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import { automationsFileName, readFileKind, todayISO } from '@tirelire/core';
import { app, attendre, ecran, ouvrirLApplication, pause, projet, rendu } from './ecran';
import { dit, etat, EXPORTER, lesAutomatismes, parLaCommande } from './exporterAutomatismesDEssai';
import { avecPasskey, ouvrirAvec, parCode, remisApres, sansRequete, texte, verifierQuIlEstChiffre } from './fichiersChiffresDEssai';
import { bouton, page, presser } from './jeuxDEssai';
import { chaqueTestSurUnAppareilNeuf, remis } from './protectionDEssai';
import { choisirSans } from './sansChiffrementDEssai';

vi.mock('../../../packages/core/bin/machine-page', async () => ({
  ...(await import('node:fs/promises')),
  ...(await import('node:path')),
  DEPOT: process.cwd(),
  dossierDAppel: () => process.cwd(),
}));

chaqueTestSurUnAppareilNeuf();

const AVERTISSEMENT =
  'Ce fichier ne sera pas chiffré. Qui l’ouvre y lit vos automatismes : leurs noms, leurs motifs de libellé, qui peuvent dire où vous achetez, leurs montants et leurs dates, et les identifiants de vos comptes, catégories et tirelires. Il ne porte ni opération, ni solde.';

/** Ce texte en clair ne porte que les automatismes. Partagée avec le témoin rouge. */
function verifierQuIlNePorteQueLesAutomatismes(clair: string): void {
  const lu = JSON.parse(clair) as { automations: unknown[] };
  expect(Object.keys(lu)).toEqual(['format', 'version', 'automations']);
  expect(lu.automations.length).toBeGreaterThan(0);
}
/** Ce budget JSON, ouvert dans l'assistant, puis son brouillon enregistré : le fichier remis. */
async function leBrouillon(budget: string): Promise<Uint8Array> {
  expect(app.importerBudget(budget).ok).toBe(true);
  app.go('wizard');
  await rendu();
  return remisApres(() => presser('Enregistrer ce brouillon (JSON)'));
}

describe('[niveau 0] I7 · #1014 · d’un appareil protégé, seul le fichier des automatismes sort en clair, une fois averti', () => {
  it('3 · l’avertissement, à chaque fois : rien au bouton seul, rien après « Annuler », en clair après « Enregistrer en clair », sans requête', async () => {
    await avecPasskey();
    await lesAutomatismes();
    const avant = etat();
    const appels = sansRequete();
    for (let i = 0; i < 2; i++) {
      remis.length = 0;
      await presser(EXPORTER);
      await pause();
      expect([remis.length, page().includes(AVERTISSEMENT)]).toEqual([0, true]);
      await presser('Annuler');
      await pause();
      expect([remis.length, page().includes('Ce fichier ne sera pas chiffré'), page().includes('Automatismes enregistrés')]).toEqual([0, false, false]);
      await presser(EXPORTER);
      await pause();
      expect(remis.length).toBe(0);
      verifierQuIlNePorteQueLesAutomatismes(texte(await remisApres(() => presser('Enregistrer en clair'))));
      expect(remis.map((r) => r.nom)).toEqual([automationsFileName(todayISO())]);
      await attendre(() => page().includes(dit()), 'le message');
      expect(bouton('Enregistrer en clair')).toBeUndefined();
    }
    expect(etat()).toBe(avant);
    expect(appels).not.toHaveBeenCalled();
  });

  it('3 · quitter l’écran sous l’avertissement ne remet rien, et le bouton le redemande', async () => {
    await avecPasskey();
    await lesAutomatismes();
    await presser(EXPORTER);
    await ecran('Réglages');
    await ecran('Automatismes');
    expect(page()).not.toContain('Ce fichier ne sera pas chiffré');
    await presser(EXPORTER);
    await pause();
    expect([remis.length, page().includes(AVERTISSEMENT)]).toEqual([0, true]);
  });

  it('3 · sans l’avertissement confirmé, le chemin de l’export refuse de lui-même', async () => {
    await avecPasskey();
    const { enregistrerLesAutomatismes } = await import('../src/lib/fichierChiffre');
    await expect(enregistrerLesAutomatismes(projet(), todayISO(), false)).rejects.toThrow('protégé');
    expect(remis.length).toBe(0);
  });

  it('3, 7 · après un export en clair, la copie de Réglages et le brouillon de l’assistant, entier ou réduit aux automatismes, sortent chiffrés', async () => {
    const code = await avecPasskey();
    await lesAutomatismes();
    await presser(EXPORTER);
    const clair = texte(await remisApres(() => presser('Enregistrer en clair')));
    const chiffre = (octets: Uint8Array) => {
      expect(remis.at(-1)!.nom).toMatch(/\.tirelire$/);
      verifierQuIlEstChiffre(octets, ['code', 'passkey'], /automations|labelPattern|format_version|tirelire-budget"/);
    };
    await ecran('Réglages');
    chiffre(await remisApres(() => presser('Enregistrer une copie')));
    const entier = await leBrouillon(await parLaCommande('budget'));
    chiffre(entier);
    const lu = JSON.parse(texte(await ouvrirAvec(entier, parCode(code)))) as Record<string, unknown>;
    expect(Object.keys(lu)).toEqual(expect.arrayContaining(['accounts', 'automations']));
    app.abandonnerAssistant();
    // Le fichier des automatismes, repris dans l'assistant : son brouillon n'est pas l'export de l'écran Automatismes.
    const reduit = await leBrouillon(clair);
    chiffre(reduit);
    expect(readFileKind(await ouvrirAvec(reduit, parCode(code))).kind).toBe('budget');
    expect(remis.filter((r) => !r.nom.endsWith('.tirelire')).map((r) => r.nom)).toEqual([automationsFileName(todayISO())]);
  });

  it.fails('témoin rouge · un budget entier sorti à la place des automatismes', async () => {
    await avecPasskey();
    await lesAutomatismes();
    verifierQuIlNePorteQueLesAutomatismes(await parLaCommande('budget'));
  });
});

describe('[niveau 1] I12 · #1014 · le fichier de l’écran est celui de la commande `exporter-automatismes`', () => {
  const remisParLEcran = async (protege: boolean) => {
    if (protege) await avecPasskey();
    else {
      await ouvrirLApplication('/', 'auVerrou');
      await choisirSans();
    }
    await lesAutomatismes();
    if (protege) await presser(EXPORTER);
    return texte(await remisApres(() => presser(protege ? 'Enregistrer en clair' : EXPORTER)));
  };
  it.each([['protégé', true], ['sans chiffrement', false]] as const)('5 · d’un appareil %s, les mêmes octets', async (_dit, protege) => {
    expect(await remisParLEcran(protege)).toBe(await parLaCommande());
  });

  it.fails('témoin rouge · la commande qui rend le budget entier', async () => {
    expect(await remisParLEcran(true)).toBe(await parLaCommande('budget'));
  });
});
