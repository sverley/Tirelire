// @vitest-environment jsdom
/**
 * Harnais d'audit de #565, sans navigateur, composé des tests du codeur : l'écran Catégories (point 1, hors du retrait mesuré), chacune
 * des listes où l'on choisit une catégorie (point 3) et le choix d'une catégorie de quatrième niveau en un
 * seul choix (point 5). L'application est montée sous jsdom sur l'exemple, plus deux chaînes de quatre
 * niveaux et une boucle (`categories-niveaux-565.ts`).
 *
 * Niveaux (D83) : 2 pour les points 1 et 3 (une catégorie qui ne paraît pas, une liste qui n'offre pas les
 * bonnes) ; 1 pour le point 5 (I6). L'ordre et le niveau attendus sont fixés au harnais du cœur.
 */
import { describe, expect, it } from 'vitest';
import { categoryRows, liveSubOperations, possibleParents, type Category, type CategoryRow } from '@tirelire/core';
import { BOUCLE, CHAINE, CHAINE_REVENUS, SERIE, projetANiveaux } from './categories-niveaux-565';
import { allerA, allerAuBilan, app, champ, cliquer, cliquerExactement, ecran, ouvrirLApplication, presser, projet, rendu, saisir, t, tous, toutesLesOperations } from './ecran';

const CRAN = '\u00A0'.repeat(3);
const libelle = ({ c, level }: CategoryRow) => CRAN.repeat(level - 1) + c.name;
/** Les libellés d'une liste, retraits compris. */
const libelles = (s: HTMLSelectElement) => [...s.options].map((o) => o.textContent);
const attendus = () => categoryRows(app.ledger).map(libelle);

async function ouvrir(): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(projetANiveaux());
  await rendu();
}
async function aLEcran(nom: string): Promise<void> {
  await allerA('Plus');
  expect(await ecran(nom), nom).toBe(true);
}
/** Les listes « Catégorie » montrées dans `dans`. */
const listes = (dans: string) =>
  tous('label.f', document.querySelector(dans)!)
    .filter((l) => /^Catégorie(?! parente)/.test(t(l)))
    .map((l) => l.querySelector('select')!)
    .filter(Boolean);

/** La liste offre ses choix de tête, sans retrait, puis toutes les catégories dans l'ordre et au retrait du rangement. */
function verifier(s: HTMLSelectElement | undefined, tete: string | RegExp = '—'): void {
  expect(s, 'liste « Catégorie » absente').toBeTruthy();
  const [premier, ...reste] = libelles(s!);
  if (typeof tete === 'string') expect(premier).toBe(tete);
  else expect(premier).toMatch(tete);
  expect(reste).toEqual(attendus());
}

/** Ouvre la première des opérations que `projetANiveaux` ajoute. */
const ouvrirLaPremiereDuSport = async () => {
  await toutesLesOperations();
  await presser(tous<HTMLButtonElement>('button.label').find((b) => t(b).includes(SERIE))!);
};

const ligneDe = (nom: string) => tous('.ligne-categorie').find((x) => x.querySelector<HTMLInputElement>('.nom')!.value === nom)!;
const parente = () => champ('Catégorie parente').el as HTMLSelectElement;

describe('[niveau 2] #565 · 1. l’écran Catégories', () => {
  it('chaque catégorie vivante une fois, dans l’ordre du rangement ; une boucle paraît, avec « Modifier », et se défait', async () => {
    await ouvrir();
    await aLEcran('Catégories');
    const noms = tous<HTMLInputElement>('.ligne-categorie .nom').map((x) => x.value);
    const l = app.ledger;
    expect(noms).toEqual([...categoryRows(l, 'expense'), ...categoryRows(l, 'income')].map((x) => x.c.name));
    const crans = (n: string[]) => n.map((x) => ligneDe(x).style.getPropertyValue('--crans'));
    expect([crans(CHAINE), crans(CHAINE_REVENUS), crans(BOUCLE)]).toEqual([['0', '1', '2', '3'], ['0', '1', '2', '3'], ['0', '0']]);

    await presser(tous<HTMLButtonElement>('button', ligneDe('Boucle un')).find((b) => t(b) === 'Modifier')!);
    await saisir(parente(), '');
    expect(await cliquerExactement('Enregistrer')).toBe(true);
    expect(projet().categories.find((c) => c.id === 'boucle-a')!.parentId).toBeUndefined();
    expect(crans(BOUCLE)).toEqual(['1', '0']);
  });
});

describe('[niveau 2] #565 · 3. une sous-catégorie se reconnaît sous sa parente, dans chaque liste', () => {
  it('le champ « Catégorie parente », dans « Modifier » et à l’ajout', async () => {
    await ouvrir();
    await aLEcran('Catégories');
    await presser(tous<HTMLButtonElement>('button', ligneDe(CHAINE[1]!)).find((b) => t(b) === 'Modifier')!);
    const offre = (nature: Category['nature'], sauf?: string) => ['— (catégorie principale)', ...possibleParents(app.ledger, nature, sauf).map(libelle)];
    expect(libelles(parente())).toEqual(offre('expense', 'd2'));
    for (const n of CHAINE.slice(1)) expect(t(parente())).not.toContain(n);
    expect(parente().value).toBe('d1');
    for (const [bouton, nature] of [['Ajouter une catégorie de dépenses', 'expense'], ['Ajouter une catégorie de revenus', 'income']] as const) {
      expect(await cliquer(bouton), bouton).toBe(true);
      expect(libelles(parente())).toEqual(offre(nature));
    }
  });

  it('l’écran Opérations : chaque ligne du panneau, à chaque niveau de sa division', async () => {
    await ouvrir();
    await allerA('Opérations');
    await ouvrirLaPremiereDuSport();
    verifier(listes('form.edit')[0], /^—/);
    await saisir(listes('form.edit')[0]!, 'd4');

    // Une part contenue : la catégorie héritée reste en tête, entre parenthèses, sans retrait.
    expect(await cliquer('Diviser')).toBe(true);
    const contenues = listes('form.edit');
    expect(contenues.length).toBeGreaterThan(0);
    for (const s of contenues) verifier(s, `— (${CHAINE[3]})`);
  });

  it('l’action groupée de l’écran Opérations', async () => {
    await ouvrir();
    await allerA('Opérations');
    await presser(document.querySelector<HTMLButtonElement>('main .actions button.primary')!);
    verifier(listes('form.edit')[0], '— (ne pas toucher)');
  });

  it('la Saisie', async () => {
    await ouvrir();
    app.go('entries');
    await rendu();
    expect(await cliquer('Saisir une opération')).toBe(true);
    verifier(listes('form.edit')[0]);
  });

  it('l’écran Flux prévus : les champs avancés, à la modification et à l’ajout, d’un revenu et d’une charge fixe ; le panneau d’un flux', async () => {
    await ouvrir();
    await aLEcran('Flux prévus');
    for (const genre of ['Revenus', 'Charges fixes']) {
      const i = genre === 'Revenus' ? 0 : tous('.ligne-flux').length - 1;
      await presser(tous<HTMLButtonElement>('button', tous('.ligne-flux')[i]!).find((b) => t(b) === 'Modifier')!);
      verifier(listes('form.edit')[0]);
      await saisir(listes('form.edit')[0]!, 'd4');
      expect(listes('form.edit')[0]!.value).toBe('d4');
      expect(await cliquerExactement('Annuler')).toBe(true);
    }
    for (const b of ['Ajouter un revenu', 'Ajouter une charge fixe', 'Ajouter une échéance ou un virement']) {
      expect(await cliquerExactement(b), b).toBe(true);
      verifier(listes('main form')[0]);
      expect(await cliquerExactement('Annuler')).toBe(true);
    }
  });

  it('le panneau d’un flux créé depuis une opération', async () => {
    await ouvrir();
    await allerA('Opérations');
    await ouvrirLaPremiereDuSport();
    expect(await cliquerExactement('En faire un flux prévu')).toBe(true);
    expect(await cliquerExactement('Ajouter une part')).toBe(true);
    verifier(listes('.panneau-flux')[0]);
  });

  it('le panneau d’un flux créé depuis une série repérée', async () => {
    await ouvrir();
    await allerAuBilan('À ajuster');
    await presser(document.querySelector<HTMLButtonElement>('.series-reperees .ouvrir-series')!);
    await presser(document.querySelector<HTMLButtonElement>('.serie .modifier')!);
    expect(await cliquerExactement('Ajouter une part')).toBe(true);
    verifier(listes('.panneau-flux')[0]);
  });

  it('la ventilation d’un ordre, au Plan', async () => {
    await ouvrir();
    await allerA('Plan');
    expect(await cliquer('Corriger mon ordre')).toBe(true);
    expect(await cliquerExactement('Ajouter une part')).toBe(true);
    const l = listes('form.edit');
    expect(l.length).toBeGreaterThan(0);
    for (const s of l) verifier(s);
    await saisir(l.at(-1)!, 'd4');
    expect(listes('form.edit').at(-1)!.value).toBe('d4');
  });
});

describe('[niveau 1] #565 · 5. pas un geste de plus (I6)', () => {
  it('un seul choix dans la liste classe une opération au quatrième niveau', async () => {
    await ouvrir();
    await allerA('Opérations');
    await ouvrirLaPremiereDuSport();
    await saisir(listes('form.edit')[0]!, 'd4');
    const parts = liveSubOperations(projet().subOperations).filter((s) => s.operationId.startsWith('sport-'));
    expect(parts.map((s) => s.categoryId)).toEqual(['d4']);
    expect(listes('form.edit')[0]!.value).toBe('d4');
  });
});
