// @vitest-environment jsdom
// Tests du codeur de #1096, tour 2 : les retours 1 et 3 de l'audit, à l'écran Import. Fichiers inventés (D84).
import { describe, expect, it } from 'vitest';
import { alive } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, projet, rendu, saisir, t, tous } from './ecran';

const main = () => t(document.querySelector('main'));
async function choisir(contenu: string) {
  await allerA('Import');
  const champ = document.querySelector('main input[type="file"]') as HTMLInputElement;
  const octets = new TextEncoder().encode(contenu);
  Object.defineProperty(champ, 'files', { configurable: true, value: [{ name: 'r.csv', arrayBuffer: async () => octets.slice().buffer }] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => document.querySelector('main form') !== null, 'la lecture');
}
const RELEVE = 'Date;Libellé;Montant;Compte\n21/09/2026;UN;-1,00;Courant A\n22/09/2026;DEUX;-2,00;Joint B\n';
const primaire = () => document.querySelector('main button.primary') as HTMLButtonElement;

describe('#1096 · les retours de l’audit, à l’écran Import', () => {
  it('[niveau 4] 1 : « Créer » fait revivre un compte supprimé, même quand ses opérations sont déjà connues, et le bouton le dit', async () => {
    await ouvrirLApplication();
    await choisir(RELEVE);
    (document.querySelector('[data-question-principal] input') as HTMLInputElement).click();
    await rendu();
    await cliquer('Vérifier les doublons');
    await cliquer('Importer 2 opérations');
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    await cliquer('Ouvrir les comptes');
    const joint = alive(projet().accounts).find((a) => a.name === 'Joint B')!;
    app.store.remove('accounts', joint.id);
    app.reload();
    await choisir(RELEVE);
    await cliquer('Vérifier les doublons');
    expect([t(primaire()), primaire().disabled]).toEqual(['Importer 0 opérations', true]);
    await cliquer('Retour');
    await saisir(tous<HTMLSelectElement>('[data-comptes-du-fichier] select')[1]!, 'create');
    await cliquer('Vérifier les doublons');
    expect([t(primaire()), primaire().disabled]).toEqual(['Créer 1 compte', false]);
    await cliquer('Créer 1 compte');
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    expect(t(document.querySelector('[data-compte-cree]'))).toContain('Joint B');
    expect(alive(projet().accounts).some((a) => a.id === joint.id)).toBe(true);
  });

  it('[niveau 4] 11 : sans libellé reconnu, les colonnes non importées se nomment aussi', async () => {
    await ouvrirLApplication();
    await choisir('Date;Objet;Montant\n21/09/2026;ACHAT;-1,00\n');
    expect(t(document.querySelector('[data-colonnes-non-lues]'))).toBe('Colonnes non importées : Objet');
  });
});
