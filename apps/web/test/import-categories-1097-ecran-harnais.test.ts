// @vitest-environment jsdom
// Harnais d'audit de #1097, hors registre : la case « Créer les catégories du fichier » et « non validée », à l'écran.
// Tests du codeur retenus ; les numéros sont ceux du « Fait quand ». Fichiers inventés (D84).
import { describe, expect, it } from 'vitest';
import { alive, liveSubOperations } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

const main = () => t(document.querySelector('main'));
async function choisir(contenu: string) {
  const champ = document.querySelector('main input[type="file"]') as HTMLInputElement;
  const octets = new TextEncoder().encode(contenu);
  Object.defineProperty(champ, 'files', { configurable: true, value: [{ name: 'r.csv', arrayBuffer: async () => octets.slice().buffer }] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => document.querySelector('main form') !== null, 'la lecture');
  await rendu();
  const cible = tous('main label').find((l) => t(l).startsWith('Compte cible'))?.querySelector('select') as HTMLSelectElement;
  await saisir(cible, alive(app.ledger.accounts)[0]!.id);
  await cliquer('Vérifier les doublons');
}
const bloc = () => document.querySelector('[data-creer-categories]');
const caseCreer = () => bloc()!.querySelector('input') as HTMLInputElement;
const nombre = (libelle: string) => t(tous('main .card .row').find((r) => t(r.querySelector('.label')) === libelle)?.querySelector('.num'));
const RELEVE = 'Date;Libellé;Montant;Catégorie;Sous-Catégorie\n21/12/2026;CINE INVENTE;-10,00;Loisirs;Sorties\n22/12/2026;MEDECIN INVENTE;-20,00;Santé;\n';

describe('#1097 · les catégories du fichier, à l’écran', () => {
  it('[niveau 1] 2, 4, 5, 6, 7, 8 : cochée sur une instance vierge ; rien n’est validé ; la ligne le dit, et la proposition se prend d’un geste', async () => {
    await ouvrirLApplication();
    await allerA('Import');
    await choisir(RELEVE);
    expect(caseCreer().checked).toBe(true);
    expect(t(bloc())).toContain('2 catégories et 1 sous-catégorie');
    expect(tous('[data-categorie-a-creer]').map(t)).toEqual(['Loisirsdépense', 'Santédépense', 'SortiesSous « Loisirs » · dépense']);
    expect(t(bloc())).toContain('Créer les catégories ne valide aucune opération ; classer d’après le fichier les valide.');
    expect((document.querySelector('[data-classer-fichier] input') as HTMLInputElement).checked).toBe(false);
    expect(alive(projet().categories)).toEqual([]);
    await cliquer('Importer 2 opérations');
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    expect(['Catégories créées', 'Sous-catégories créées', 'Opérations dont la catégorie reste à valider'].map(nombre)).toEqual(['2', '1', '2']);
    await allerA('Opérations');
    const ligne = () => tous('[data-operation]').find((l) => t(l).includes('CINE INVENTE'))!;
    expect(t(ligne())).toContain('Loisirs / Sorties, non validée');
    expect(main()).not.toContain('banque :');
    await presser(ligne().querySelector<HTMLButtonElement>(':scope > button.label')!);
    await cliquer('Classer dans « Sorties »');
    expect(t(ligne())).not.toContain('non validée');
    expect(t(ligne())).toContain('Sorties');
    const o = alive(projet().operations).find((x) => x.label === 'CINE INVENTE')!;
    expect([o.state, liveSubOperations(projet().subOperations).filter((s) => s.operationId === o.id).length]).toEqual(['locked', 1]);
  });

  it('[niveau 2] 2 : décochée quand il y a des catégories, le choix tient au retour ; repliée au-delà de cinq ; sans rien à créer, pas de case', async () => {
    await ouvrirLApplication();
    app.store.upsert('categories', { id: 'c-sante', name: 'Santé', nature: 'expense' });
    app.reload();
    await allerA('Import');
    await choisir(`${RELEVE}23/12/2026;A;-1,00;Un;\n23/12/2026;B;-1,00;Deux;\n23/12/2026;C;-1,00;Trois;\n23/12/2026;D;-1,00;Quatre;\n`);
    expect(caseCreer().checked).toBe(false);
    expect(t(bloc()!.querySelector('details summary'))).toBe('5 catégories et 1 sous-catégorie');
    expect(bloc()!.querySelector('details')!.open).toBe(false);
    await presser(caseCreer());
    await cliquer('Retour');
    await cliquer('Vérifier les doublons');
    expect(caseCreer().checked).toBe(true);
    await presser(caseCreer());
    await cliquer('Importer 6 opérations');
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    expect(nombre('Catégories créées')).toBe('');
    expect(alive(projet().categories).map((c) => c.id)).toEqual(['c-sante']);
    await cliquer('Importer un autre fichier');
    await choisir('Date;Libellé;Montant;Catégorie\n24/12/2026;E;-1,00;Santé\n');
    expect(bloc()).toBeNull();
  });
});
