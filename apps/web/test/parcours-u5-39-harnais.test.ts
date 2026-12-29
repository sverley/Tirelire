// @vitest-environment jsdom
/**
 * Harnais d'audit de #39, cité par le registre sous I3 (U5) : le parcours de U5 · import seul, **par les
 * écrans** (point 8), sans navigateur : d'une base vide, deux relevés inventés importés, classés et analysés
 * par catégorie, sans jamais ouvrir Tirelires, Flux prévus ni l'assistant. Le même usage est
 * gardé au cœur par `packages/core/test/parcours-u5.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { addDays, alive, liveSubOperations, type ISODate } from '@tirelire/core';
import { JOUR, allerA, app, attendre, cliquerExactement, ouvrirLApplication, presser, projet, rendu, rouvrirLApplication, saisir, saisirQuiCommence, t, tous, toutesLesOperations } from './ecran';

const jma = (d: ISODate) => d.split('-').reverse().join('/');
const releve = (...lignes: Array<[ISODate, string, string]>) => ['Date;Libellé;Montant', ...lignes.map(([d, l, m]) => `${jma(d)};${l};${m}`)].join('\r\n');
const PREMIER = releve(
  [addDays(JOUR, -9), 'VIR SALAIRE EMPLOYEUR FICTIF', '3400,00'],
  [addDays(JOUR, -8), 'CARTE EPICERIE DU COIN', '-85,40'],
  [addDays(JOUR, -5), 'CARTE EPICERIE DU COIN', '-85,40'],
  [addDays(JOUR, -4), 'PRLV EAU DU VILLAGE', '-76,00'],
);
const SECOND = releve([addDays(JOUR, -1), 'CARTE EPICERIE DU COIN', '-40,00']);
const texte = () => t(document.querySelector('main'));

/** Les étapes de l'import, par ses boutons primaires : le fichier, le profil et son compte, les doublons, l'import. */
async function importer(contenu: string, nombre: number) {
  expect(app.view).toBe('import');
  const champ = document.querySelector<HTMLInputElement>('main input[type="file"]')!;
  const fichier = new File([], 'releve.csv');
  Object.defineProperty(fichier, 'arrayBuffer', { value: async () => new TextEncoder().encode(contenu).buffer });
  Object.defineProperty(champ, 'files', { configurable: true, value: [fichier] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => document.querySelector('main form') !== null, 'le profil');
  const compte = tous('main label').find((l) => t(l).startsWith('Compte cible'))!.querySelector('select')!;
  if (!compte.value) await saisir(compte, [...compte.options].find((o) => o.value && t(o) !== '—')!.value);
  expect(await cliquerExactement('Vérifier les doublons')).toBe(true);
  expect(await cliquerExactement(`Importer ${nombre} opérations`)).toBe(true);
  expect(texte()).toContain('Import terminé');
  expect(texte()).not.toMatch(/tirelire|flux/i);
}
const rangee = (nom: string) => tous('main .card .row').find((r) => t(r.querySelector('.label')) === nom);
const ouvrirLOperation = async (id: string) => {
  await toutesLesOperations();
  await presser(tous(`main [data-operation="${id}"] button.label`)[0]!);
};
const operations = () => alive(projet().operations);
const classees = (nom: string) => {
  const c = alive(projet().categories).find((x) => x.name === nom)!;
  return liveSubOperations(projet().subOperations).filter((s) => s.categoryId === c.id).length;
};

/** Au Plan, « Voir ce qui a été dépensé », puis le Bilan au centime, revenus compris. */
async function leBilanSeLit() {
  await allerA('Plan');
  expect(await cliquerExactement('Voir ce qui a été dépensé')).toBe(true);
  const sorties = t(document.querySelector('main [data-synthese] [data-ligne="non-classe-sorties"]'));
  expect(sorties).toContain('1 opération');
  expect(sorties).toContain('76,00 €');
  await presser(tous('main label').find((l) => t(l) === 'revenus')!.querySelector('input')!);
  const total = async (nom: string) => {
    const ligne = tous('main .ligne-bilan').find((l) => t(l.querySelector('strong')) === nom)!;
    await presser(ligne.querySelector('button')!);
    const depense = tous('tbody tr', ligne).reduce((s, r) => s + Math.round(parseFloat(t(r.querySelectorAll('td')[1]!).replace(/[^\d,-]/g, '').replace(',', '.')) * 100), 0);
    await presser(ligne.querySelector('button')!);
    return depense;
  };
  expect(await total('Épicerie')).toBe(21080);
  expect(Math.abs(await total('Salaire'))).toBe(340000);
}

/** De la base vide aux deux relevés importés et classés, par les seuls boutons de l'application. */
async function importerEtClasser() {
  await ouvrirLApplication();

  expect(await cliquerExactement('Importer un relevé')).toBe(true);
  await importer(PREMIER, 4);
  expect(await cliquerExactement('Trier les opérations')).toBe(true);

  // Le salaire, dans une catégorie créée sur place.
  await ouvrirLOperation(operations().find((o) => o.amount === 340000)!.id);
  await saisirQuiCommence('Nouvelle catégorie', 'Salaire');
  expect(await cliquerExactement('Enregistrer')).toBe(true);
  expect(alive(projet().categories).find((c) => c.name === 'Salaire')!.nature).toBe('income');

  // Un achat, dans une catégorie créée sur place, avec un automatisme né de la case du panneau.
  await ouvrirLOperation(operations().find((o) => o.amount === -8540)!.id);
  await saisirQuiCommence('Nouvelle catégorie', 'Épicerie');
  expect(await cliquerExactement('Enregistrer')).toBe(true);
  // Classée, elle a quitté « Non traitées » : « Toutes » la rend, et son panneau offre la case.
  await saisir(tous<HTMLSelectElement>('main select').find((x) => [...x.options].some((o) => o.value === 'all'))!, 'all');
  await ouvrirLOperation(operations().find((o) => o.amount === -8540 && o.state !== 'untreated')!.id);
  await presser(tous('main form.edit label.check').find((l) => t(l).startsWith('Créer un automatisme'))!.querySelector('input')!);
  await rendu();
  expect(alive(projet().automations)).toHaveLength(1);

  // Le second relevé : l'automatisme classe son achat, et celui du premier relevé qui ne l'était pas : la case
  // vaut « pour les prochaines opérations semblables », et s'applique à tout ce qui n'est pas traité à l'import.
  await allerA('Import');
  await importer(SECOND, 1);
  expect(t(rangee('Classées par un automatisme')?.querySelector('.num'))).toBe('2');
  expect(classees('Épicerie')).toBe(3);
}

/** Cinq opérations, et rien d'un budget. */
function rienDUnBudget() {
  const l = projet();
  expect([alive(l.tirelires), alive(l.needs), alive(l.plannedFlows)]).toEqual([[], [], []]);
  expect(operations()).toHaveLength(5);
}

describe('#39 [niveau 1] parcours U5 · par les écrans, de la base vide au bilan par catégorie, sans tirelire ni budget', () => {
  it('[niveau 1] deux relevés importés, classés et lus au Bilan, puis relus après un redémarrage', async () => {
    await importerEtClasser();
    await leBilanSeLit();
    rienDUnBudget();
    await rouvrirLApplication();
    await leBilanSeLit();
    rienDUnBudget();
  });

  it.fails('[niveau 1] témoin rouge · un classement qui n’est retenu que s’il désigne une tirelire', async () => {
    await importerEtClasser();
    const l = projet();
    await app.replaceWith({ ...l, subOperations: l.subOperations.filter((s) => s.tirelireId) });
    await rendu();
    await leBilanSeLit();
  });
});
