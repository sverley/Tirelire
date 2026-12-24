// @vitest-environment jsdom
/**
 * Harnais d'audit de #733 (1/2) — composer un patron depuis le rapport : l'application montée sans navigateur, sur
 * des données inventées (D84). Le point 15 : `navigateur/rapport-733-harnais.test.ts`. Composé des tests du
 * codeur, retenus et complétés.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { REPORT_OFFER, type Ledger } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { JOUR, tousLesBlocs } from './rapport-629-donnees';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;
window.confirm = () => true;

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).includes(texte) || b.getAttribute('aria-label') === texte)!;
const h1 = () => t(document.querySelector('main h1'));
const blocs = () => tous('main [data-bloc]').map((x) => x.dataset['bloc']);
const composes = () => tous('[data-bloc-compose]').map((x) => x.dataset['blocCompose']);
const lignes = () => app.store.load().reportTemplates.filter((x) => !x.deletedAt);
const sorte = () => t(tous('[data-sorte-brouillon]')[0]);
const erreur = () => t(tous('form.panneau .err')[0]);
async function taper(champ: HTMLInputElement | HTMLSelectElement, valeur: string) {
  champ.value = valeur;
  champ.dispatchEvent(new Event(champ instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  await rendu();
}
async function poser(l: Ledger) {
  await app.replaceWith(l);
  app.asOf = JOUR;
  await rendu();
}
async function ouvrir() {
  await allerA('Bilan');
  await presser(tous('main [data-entree-rapport] button')[0]!);
}
async function choisirPatron(id: string) {
  await presser(tous('[data-patron-lu]')[0]!);
  await presser(tous(`[data-patron="${id}"]`)[0]!);
}

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 2] #733 · composer à l’écran', () => {
  it('[niveau 0] I10 · modifier un fourni : le rapport suit le brouillon, la sorte se dit, « Annuler » rend tout, rien ne s’écrit avant', async () => {
    await poser(tousLesBlocs());
    await ouvrir();
    const avant = blocs();
    await presser(bouton('Modifier ce patron'));
    expect(h1()).toBe('Modifier « Rapport général »');
    await taper(tous<HTMLInputElement>('form.panneau input')[0]!, 'Autre nom');
    expect(h1()).toBe('Modifier « Rapport général »');
    expect(lignes()).toEqual([]);
    expect(sorte()).toContain('Patron lié à « Rapport général »');
    await presser(bouton('Retirer le bloc « Virements permanents »'));
    expect(blocs()).not.toContain('standingTransfers');
    expect(sorte()).toContain('Patron personnel : il ne suivra pas');
    expect(tous('form.panneau input').length).toBeGreaterThan(1);
    expect(lignes()).toEqual([]);
    await presser(bouton('Annuler'));
    expect(blocs()).toEqual(avant);
    expect(lignes()).toEqual([]);
    await presser(bouton('Modifier ce patron'));
    await presser(bouton('Retirer le bloc « Virements permanents »'));
    await presser(bouton('Enregistrer'));
    expect(lignes()).toHaveLength(1);
    expect(lignes()[0]!.follows).toBeUndefined();
    expect(lignes()[0]!.blocks!.map((b) => b.block)).not.toContain('standingTransfers');
    await choisirPatron('general');
    expect(blocs()).toEqual(avant);
  });

  it('[niveau 0] partir de rien : sans bloc, refusé en le disant ; ajouter deux fois le même, déplacer, enregistrer', async () => {
    await poser(tousLesBlocs());
    await ouvrir();
    await presser(tous('[data-patron-lu]')[0]!);
    await presser(bouton('Nouveau patron vide'));
    expect(composes()).toEqual([]);
    await presser(bouton('Enregistrer'));
    expect(erreur()).toContain('nom');
    await taper(tous<HTMLInputElement>('form.panneau input')[0]!, 'Le mien');
    await presser(bouton('Enregistrer'));
    expect(erreur()).toContain('au moins un bloc');
    const catalogue = tous<HTMLSelectElement>('[data-catalogue]')[0]!;
    await taper(catalogue, 'durationTotals');
    await presser(bouton('Ajouter ce bloc'));
    await presser(bouton('Ajouter ce bloc'));
    await taper(catalogue, 'upcomingDueDates');
    await presser(bouton('Ajouter ce bloc'));
    expect(composes()).toEqual(['durationTotals', 'durationTotals', 'upcomingDueDates']);
    await presser(tous('[data-bloc-compose="upcomingDueDates"] button')[0]!);
    expect(composes()).toEqual(['durationTotals', 'upcomingDueDates', 'durationTotals']);
    expect((document.activeElement as HTMLElement).getAttribute('aria-label')).toBe('Monter « Prochaines échéances »');
    await taper(tous<HTMLSelectElement>('[data-bloc-compose] select')[0]!, 'all');
    await presser(bouton('Enregistrer'));
    expect(lignes()).toMatchObject([{ name: 'Le mien', blocks: [{ block: 'durationTotals', options: { periods: 'all' } }, { block: 'upcomingDueDates' }, { block: 'durationTotals', options: { periods: 6 } }] }]);
    expect(blocs()).toEqual(['durationTotals', 'upcomingDueDates', 'durationTotals']);
    await presser(bouton('Dupliquer'));
    expect(t(tous('[data-patron-lu]')[0])).toContain('Le mien (copie)');
    await presser(tous('[data-patron-lu]')[0]!);
    expect(t(tous('[data-patron="general"] [data-sorte]')[0])).toBe('Fourni');
    expect(t(tous(`[data-patron="${lignes()[0]!.id}"] [data-sorte]`)[0])).toBe('Personnel');
  });

  it('[niveau 0] un patron lié aux blocs remis comme ils étaient reste lié ; le geste à part, seul, le rend personnel (point 7)', async () => {
    const l = tousLesBlocs();
    l.reportTemplates = [{ id: 'x', name: 'Le mien', follows: 'general' }];
    await poser(l);
    await ouvrir();
    await choisirPatron('x');
    const avant = blocs();
    await presser(bouton('Modifier ce patron'));
    const premier = composes()[0]!;
    const descendre = () => presser(tous(`[data-bloc-compose="${premier}"] [data-deplacer^="bas-"]`)[0]!);
    const monter = () => presser(tous(`[data-bloc-compose="${premier}"] [data-deplacer^="haut-"]`)[0]!);
    await descendre();
    expect(sorte()).toContain('il ne suivra plus');
    expect(lignes()[0]!.follows).toBe('general');
    await monter();
    expect(sorte()).toContain('Patron lié');
    await presser(bouton('Enregistrer'));
    expect(lignes()[0]!.follows).toBe('general');
    expect(lignes()[0]!.blocks).toBeUndefined();
    await presser(bouton('Modifier ce patron'));
    await presser(bouton('Le rendre personnel'));
    expect(sorte()).toContain('il ne suivra plus');
    expect(blocs()).toEqual(avant);
    expect(lignes()[0]!.follows).toBe('general');
    await presser(bouton('Enregistrer'));
    expect(lignes()[0]!.follows).toBeUndefined();
    expect(blocs()).toEqual(avant);
  });

  it('[niveau 0] d’un fourni, le nom seul changé : un patron lié ; le fourni reste tel quel (point 6)', async () => {
    await poser(tousLesBlocs());
    await ouvrir();
    const avant = blocs();
    await presser(bouton('Modifier ce patron'));
    await taper(tous<HTMLInputElement>('form.panneau input')[0]!, 'Ma vue');
    await presser(bouton('Enregistrer'));
    expect(lignes()).toMatchObject([{ name: 'Ma vue', follows: 'general' }]);
    expect(lignes()[0]!.blocks).toBeUndefined();
    await choisirPatron('general');
    expect(blocs()).toEqual(avant);
  });

  it('[niveau 0] un bloc que le catalogue ne connaît pas se montre par son identifiant, se déplace et reste tel quel (point 3)', async () => {
    const l = tousLesBlocs();
    const inconnu = { block: 'venuDemain', options: { reglage: 3 } };
    l.reportTemplates = [{ id: 'x', name: 'Le mien', blocks: [inconnu, { block: 'durationTotals' }] }];
    await poser(l);
    await ouvrir();
    await choisirPatron('x');
    await presser(bouton('Modifier ce patron'));
    expect(t(tous('[data-bloc-compose="venuDemain"]')[0])).toContain('venuDemain');
    await presser(tous('[data-bloc-compose="venuDemain"] [data-deplacer^="bas-"]')[0]!);
    await presser(bouton('Enregistrer'));
    expect(lignes()[0]!.blocks?.[1]).toEqual(inconnu);
    await presser(bouton('Modifier ce patron'));
    await presser(bouton('Retirer le bloc « venuDemain »'));
    await presser(bouton('Enregistrer'));
    expect(lignes()[0]!.blocks?.map((b) => b.block)).toEqual(['durationTotals']);
  });

  it('un bloc sans rien à dire est au panneau, avec la mention et la condition où il paraît (point 4)', async () => {
    const l = tousLesBlocs();
    l.operations = [];
    l.reportTemplates = [{ id: 'x', name: 'Le mien', blocks: [{ block: 'durationTotals' }] }];
    await poser(l);
    await ouvrir();
    await choisirPatron('x');
    expect(blocs()).toEqual([]);
    await presser(bouton('Modifier ce patron'));
    const condition = REPORT_OFFER.blocks.find((b) => b.id === 'durationTotals')!.shownWhen;
    expect(t(tous('[data-bloc-compose="durationTotals"] [data-muet]')[0])).toContain('Ne paraît pas');
    expect(t(tous('[data-bloc-compose="durationTotals"] [data-muet]')[0])).toContain(condition);
  });

  it('[niveau 1] I4 · un patron dédié de la liste ouvre le même panneau, blocs repliés ; sans rien retenir, un lié ne s’enregistre pas (points 1 et 5)', async () => {
    await poser(tousLesBlocs());
    await ouvrir();
    await choisirPatron('rental');
    expect(h1()).toBe('Nouveau rapport : Gestion immobilière');
    expect(tous<HTMLDetailsElement>('[data-blocs-du-patron]')[0]!.open).toBe(false);
    await presser(bouton('Enregistrer'));
    expect(erreur()).not.toBe('');
    expect(lignes()).toEqual([]);
    await presser(bouton('Annuler'));
    await presser(bouton('Modifier ce patron'));
    expect(t(tous('[data-retenus]')[0])).toContain('Le rapport lit tout le projet');
  });

  it('la liste dit le patron suivi ; la suppression revient au patron désigné, et un désigné disparu au dernier affiché (points 9 à 11)', async () => {
    const l = tousLesBlocs();
    l.reportTemplates = [
      { id: 'x', name: 'Le mien', follows: 'general' },
      { id: 'y', name: 'Autre', follows: 'general' },
    ];
    await poser(l);
    await ouvrir();
    await presser(tous('[data-patron-lu]')[0]!);
    expect(t(tous('[data-patron="x"]')[0])).toContain('Rapport général');
    expect(t(tous('[data-patron="x"]')[0]).toLowerCase()).toContain('suit');
    await presser(tous('[data-patron="x"]')[0]!);
    await presser(tous('[data-ouvrir-d-office]')[0]!);
    await choisirPatron('y');
    await presser(bouton('Supprimer'));
    expect(t(tous('[data-patron-lu]')[0])).toContain('Le mien');
    localStorage.setItem('tirelire.patronDOuverture', 'disparu');
    await choisirPatron('general');
    await ouvrir();
    expect(t(tous('[data-patron-lu]')[0])).toContain('Rapport général');
  });

  it('[niveau 1] I3 · un patron lié à un patron inconnu : ni blocs ni geste à part, et pourquoi', async () => {
    const l = tousLesBlocs();
    l.reportTemplates = [{ id: 'x', name: 'Venu d’ailleurs', follows: 'futur' }];
    await poser(l);
    await ouvrir();
    await choisirPatron('x');
    await presser(bouton('Modifier ce patron'));
    expect(composes()).toEqual([]);
    expect(t(tous('[data-blocs-inconnus]')[0])).toContain('futur');
    expect(bouton('Le rendre personnel')).toBeUndefined();
    await taper(tous<HTMLInputElement>('form.panneau input')[0]!, 'Renommé');
    await presser(bouton('Enregistrer'));
    expect(lignes()).toMatchObject([{ name: 'Renommé', follows: 'futur' }]);
  });

  it('le patron désigné s’ouvre d’office, sans toucher au fichier', async () => {
    const l = tousLesBlocs();
    l.reportTemplates = [{ id: 'x', name: 'Le mien', follows: 'general' }];
    await poser(l);
    await ouvrir();
    await choisirPatron('x');
    const avant = JSON.stringify(app.store.load());
    await presser(tous('[data-ouvrir-d-office]')[0]!);
    expect(JSON.stringify(app.store.load())).toBe(avant);
    await choisirPatron('general');
    await ouvrir();
    expect(t(tous('[data-patron-lu]')[0])).toContain('Le mien');
    await presser(tous('[data-ouvrir-d-office]')[0]!);
    await choisirPatron('general');
    await ouvrir();
    expect(t(tous('[data-patron-lu]')[0])).toContain('Rapport général');
  });

  it('après une mise à jour : dit une fois, avec le geste qui le garde personnel', async () => {
    const l = tousLesBlocs();
    l.reportTemplates = [{ id: 'x', name: 'Le mien', follows: 'general' }];
    await poser(l);
    await ouvrir();
    await choisirPatron('x');
    expect(tous('[data-mise-a-jour]')).toHaveLength(0);
    localStorage.setItem('tirelire.blocsVus.x', JSON.stringify([{ block: 'durationTotals', options: { periods: 2 } }]));
    await choisirPatron('general');
    await choisirPatron('x');
    expect(t(tous('[data-mise-a-jour]')[0])).toContain('Blocs ajoutés');
    await choisirPatron('general');
    await choisirPatron('x');
    expect(tous('[data-mise-a-jour]')).toHaveLength(0);
    localStorage.setItem('tirelire.blocsVus.x', '[]');
    await choisirPatron('general');
    await choisirPatron('x');
    await presser(bouton('Le garder ainsi'));
    expect(lignes()[0]!.follows).toBeUndefined();
    expect(tous('[data-mise-a-jour]')).toHaveLength(0);
  });
});

describe('[niveau 2] #733 · le conflit sur un patron (point 14)', () => {
  it('« Patron de rapport », son nom, et les écarts en mots, sans JSON', async () => {
    await poser(tousLesBlocs());
    const ligne = (blocks: string, scope: string) => ({ v: { name: 'Le mien', follows: null, blocks, scope, deleted_at: null } });
    app.conflicts = [
      {
        id: 'c1',
        table: 'report_templates',
        rowId: 'x',
        kept: ligne('[{"block":"durationTotals","options":{"periods":12}}]', '{"categories":["maison"]}'),
        discarded: ligne('[{"block":"upcomingDueDates"}]', ''),
      },
    ] as unknown as typeof app.conflicts;
    app.go('sync');
    await rendu();
    const dit = t(tous('.conflit')[0]);
    expect(dit).toContain('Patron de rapport « Le mien »');
    expect(dit).toContain('Entré, dépensé, mis de côté (12 périodes)');
    expect(dit).toContain('Catégorie « Maison »');
    expect(dit).toContain('tout le projet');
    expect(dit).not.toContain('{');
  });
});
