// @vitest-environment jsdom
/**
 * #631 — choisir un patron dédié, dire son périmètre, le garder : l'application montée sans navigateur, sur des
 * données inventées (D84). La mise en page du point 16 : `navigateur/rapport-631.test.ts`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Ledger } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { JOUR, tousLesBlocs } from './rapport-629-donnees';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).includes(texte) || b.getAttribute('aria-label') === texte)!;
const h1 = () => t(document.querySelector('main h1'));
const blocs = () => tous('main [data-bloc]').map((x) => x.dataset['bloc']);
const element = (id: string) => tous<HTMLButtonElement>(`[data-element="${id}"]`)[0]!;
const lignes = () => app.store.load().reportTemplates.filter((x) => !x.deletedAt);
const nom = () => tous<HTMLInputElement>('form.panneau input:not([type="search"])')[0]!;
async function taper(champ: HTMLInputElement, valeur: string) {
  champ.value = valeur;
  champ.dispatchEvent(new Event('input', { bubbles: true }));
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

describe('[niveau 4] #631 · l’écran', () => {
  it('la liste offre les dédiés ; en toucher un ouvre le panneau, sans rien écrire ni changer le dernier patron', async () => {
    await poser(tousLesBlocs());
    await ouvrir();
    await presser(tous('[data-patron-lu]')[0]!);
    expect(tous('[data-patron]').map((x) => x.dataset['patron'])).toEqual(['general', 'works', 'rental', 'children']);
    expect(t(tous('[data-patron="rental"] [data-precisions]')[0])).toBe('Demande ce qu’il doit lire');
    await presser(tous('[data-patron="rental"]')[0]!);
    expect(h1()).toBe('Nouveau rapport : Gestion immobilière');
    expect(nom().value).toBe('Gestion immobilière');
    expect(blocs()).toEqual([]);
    expect(tous('.card.warn')).toHaveLength(0);
    await taper(nom(), 'Le studio');
    expect(h1()).toBe('Nouveau rapport : Gestion immobilière');
    await presser(bouton('Annuler'));
    expect(h1()).not.toContain('Nouveau rapport');
    expect(lignes()).toEqual([]);
    expect(localStorage.getItem('tirelire.dernierPatron')).toBe('general');
  });

  it('retenir, suivre le brouillon, enregistrer, modifier, supprimer', async () => {
    await poser(tousLesBlocs());
    await ouvrir();
    await choisirPatron('rental');
    await presser(bouton('Enregistrer'));
    expect(t(tous('form.panneau .err')[0])).toContain('demande un périmètre');
    await presser(element('maison'));
    expect(t(tous('[data-retenus]')[0])).toContain('avec sa sous-catégorie');
    expect(element('loyer').textContent).toContain('comprise avec « Maison »');
    expect(t(tous('[role="status"].annonce')[0])).toContain('« Maison » retenu');
    expect(blocs().length).toBeGreaterThan(0);
    await presser(element('marche'));
    expect(t(tous('[data-propositions]')[0])).toContain('Courses');
    await presser(bouton('Ajouter « Courses »'));
    expect(tous('[data-retenu="courses"]')).toHaveLength(1);
    await presser(bouton('Retirer « Courses »'));
    await taper(nom(), ' ');
    await presser(bouton('Enregistrer'));
    expect(t(tous('form.panneau .err')[0])).toContain('nom');
    await taper(nom(), 'Le studio');
    await presser(bouton('Enregistrer'));
    expect(lignes()).toMatchObject([{ name: 'Le studio', follows: 'rental', scope: { categories: ['maison', 'marche'] } }]);
    expect(t(tous('[data-patron-lu]')[0])).toContain('Le studio');
    expect(localStorage.getItem('tirelire.dernierPatron')).toBe(lignes()[0]!.id);
    await presser(tous('[data-patron-lu]')[0]!);
    expect(t(tous(`[data-patron="${lignes()[0]!.id}"] [data-precisions]`)[0])).toBe('Suit « Gestion immobilière » · Maison, Marché');
    await presser(tous('[data-patron-lu]')[0]!);
    await presser(bouton('Modifier'));
    expect(h1()).toBe('Modifier « Le studio »');
    await presser(bouton('Retirer « Marché »'));
    await presser(bouton('Enregistrer'));
    expect(lignes()).toMatchObject([{ follows: 'rental', scope: { categories: ['maison'] } }]);
    await presser(bouton('Supprimer'));
    expect(lignes()).toEqual([]);
    expect(t(tous('[data-patron-lu]')[0])).toContain('Rapport général');
  });

  it('un projet sans rien à retenir le dit, avec les deux voies ; un patron inconnu se lit comme tel', async () => {
    await ouvrir();
    await choisirPatron('works');
    const vide = tous('[data-rien-a-retenir]')[0]!;
    expect(tous('button.primary', vide).map(t)).toEqual(['Construire mon budget', 'Importer un relevé']);
    await presser(bouton('Annuler'));
    const l = tousLesBlocs();
    l.reportTemplates = [{ id: 'x', name: 'Venu d’ailleurs', follows: 'futur' }, { id: 'y', name: 'Sans rien', follows: 'works' }];
    await poser(l);
    await choisirPatron('x');
    expect(t(tous('[data-patron-inconnu]')[0])).toContain('n’est pas perdu');
    expect(bouton('Supprimer')).toBeTruthy();
    await choisirPatron('y');
    await presser(bouton('Choisir ce qu’il doit lire'));
    expect(h1()).toBe('Modifier « Sans rien »');
  });

  it('le panneau montre ce que rend la commande sur les mêmes données', async () => {
    await poser(tousLesBlocs());
    await ouvrir();
    await choisirPatron('rental');
    await presser(element('marche'));
    const dossier = mkdtempSync(join(tmpdir(), 'ecran-631-'));
    writeFileSync(join(dossier, 'f.sqlite'), app.store.export());
    // La commande est jouée à part, telle qu'on la lance : jsdom ne charge pas ses modules.
    const coeur = resolve(process.cwd(), '../../packages/core');
    const args = ['--experimental-transform-types', '--no-warnings', '--import', join(coeur, 'bin/resolution-ts.mjs'), join(coeur, 'bin/tirelire.ts')];
    const sortie = execFileSync(process.execPath, [...args, 'perimetre-rapport', join(dossier, 'f.sqlite'), '--date', JOUR, '--categories', 'marche'], { encoding: 'utf8' });
    const c = JSON.parse(sortie) as { choices: Array<{ id: string }>; proposals: Array<{ id: string }>; retained: Array<{ name: string }> };
    expect(tous('[data-element]').map((x) => x.dataset['element'])).toEqual(c.choices.map((x) => x.id));
    expect(tous('[data-proposition]').map((x) => x.dataset['proposition'])).toEqual(c.proposals.map((x) => x.id));
    expect(tous('[data-retenu] .nom').map(t)).toEqual(c.retained.map((x) => x.name));
  });
});
