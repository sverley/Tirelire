// @vitest-environment jsdom
/** Tests du codeur de #1018 : le filtre que proposent les opérations sélectionnées, sur l'exemple (D108). */
import { expect, it } from 'vitest';
import { applyToOperations, readGatheringAutomation } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, attendre, cliquer, panneauDeSelection, presser, projet, saisir, t, tous, toutesLesOperations } from './ecran';

const CASE = 'Classer de même les prochaines opérations semblables';
const PHRASE = 'Le libellé contient « CARTE PHARMACIE » · compte « Compte courant » · dépense';

async function ouvrir() {
  await ouvrirLApplication();
  await cliquer('Charger l\'exemple');
  await attendre(() => app.ledger.accounts.some((a) => a.name === 'Livret A'), 'l’exemple');
  await allerA('Opérations');
  await toutesLesOperations();
}
const lignes = (nom: string, etat?: string) =>
  tous('main [data-operation]').filter((l) => t(l.querySelector('button.label strong')) === nom && (!etat || t(l.querySelector('.pill')) === etat));
const cocher = (ligne: HTMLElement) => presser(ligne.querySelector<HTMLInputElement>('label.cocher input')!);
const lesDeux = async () => {
  for (const l of lignes('CARTE PHARMACIE', 'non traitée')) await cocher(l);
};
const idsChoisis = () => projet().operations.filter((o) => o.label === 'CARTE PHARMACIE' && o.state === 'untreated' && !o.deletedAt).map((o) => o.id);
const panneau = () => panneauDeSelection()!;
const bouton = (debut: string) => tous<HTMLButtonElement>('button', panneau()).find((b) => t(b).startsWith(debut));
const laCase = () => tous('label.check', panneau()).find((l) => t(l) === CASE)?.querySelector<HTMLInputElement>('input');
const phrase = () => t(panneau().querySelector('.phrase-automatisme'));
const categorie = () => tous('label', panneau()).find((l) => t(l).startsWith('Catégorie'))!.querySelector<HTMLSelectElement>('select')!;
const choisirUneCategorie = () => saisir(categorie(), [...categorie().options].find((o) => o.value)!.value);

it('[niveau 4] #1018 · 1, 2. la case et la phrase se montrent dès deux opérations, avec les autres retenues, et suivent la sélection', async () => {
  await ouvrir();
  const avant = projet();
  await lesDeux();
  expect(laCase()!.checked).toBe(false);
  expect(phrase()).toBe(PHRASE);
  expect(t(bouton('Il retient aussi'))).toBe('Il retient aussi 2 autres opérations');
  await presser(bouton('Il retient aussi')!);
  const retenues = tous('[data-retenue]', panneau()).map(t);
  expect(retenues).toHaveLength(2);
  for (const r of retenues) expect(r).toMatch(/^CARTE PHARMACIE.* · verrouillée.*€$/);
  await presser(bouton('Il retient aussi')!);
  expect(tous('[data-retenue]', panneau())).toHaveLength(0);
  await presser(laCase()!);
  await cocher(lignes('CARTE EPICERIE DU QUARTIER')[0]!);
  await cocher(lignes('CARTE EPICERIE DU QUARTIER')[0]!);
  expect(laCase()!.checked).toBe(false);
  expect(bouton('Deviner')).toBeUndefined();
  expect(projet()).toEqual(avant);
});

it('[niveau 4] #1018 · 1. aucun automatisme ne les réunit : ni case, ni phrase, ni bouton', async () => {
  await ouvrir();
  await cocher(lignes('CARTE RESTAURANT EN FAMILLE')[0]!);
  await cocher(lignes('CARTE EPICERIE DU QUARTIER')[0]!);
  expect(laCase()).toBeUndefined();
  expect(panneau().querySelector('.phrase-automatisme')).toBeNull();
  expect(bouton('Chercher ces opérations')).toBeUndefined();
});

it('[niveau 4] #1018 · 3, 7, 8. case cochée, « Appliquer » écrit l’action et l’automatisme, et le dit ; sans action qui classe, le cœur refuse', async () => {
  await ouvrir();
  const ids = idsChoisis();
  const avant = projet();
  await lesDeux();
  await presser(laCase()!);
  expect(t(panneau().querySelector('.apercu-refuse'))).toBe('Cette action ne classe rien : elle ne se garde pas en automatisme.');
  expect(bouton('Appliquer à')!.disabled).toBe(true);
  await choisirUneCategorie();
  expect(projet()).toEqual(avant);
  const attendu = applyToOperations(projet(), { operationIds: ids, action: { categoryId: categorie().value, state: 'lock' }, withAutomation: true });
  if (!attendu.ok) throw new Error(attendu.message);
  await presser(bouton('Appliquer à 2 opérations')!);
  const apres = projet();
  const neuves = apres.automations.filter((a) => !avant.automations.some((x) => x.id === a.id));
  expect(neuves.map((a) => [a.selection, a.action])).toEqual([[attendu.automation!.rule.selection, attendu.automation!.rule.action]]);
  expect(panneauDeSelection()).toBeNull();
  expect(t(document.querySelector('main'))).toContain(`2 opération(s) modifiée(s). Automatisme enregistré : ${PHRASE}.`);
});

it('[niveau 4] #1018 · 3. case non cochée, aucun automatisme ne s’enregistre', async () => {
  await ouvrir();
  const avant = projet();
  await lesDeux();
  await choisirUneCategorie();
  await presser(bouton('Appliquer à 2 opérations')!);
  expect(projet().automations).toEqual(avant.automations);
});

it('[niveau 4] #1018 · 3. un flux choisi : ni case, ni phrase, ni boutons', async () => {
  await ouvrir();
  await lesDeux();
  const flux = tous('label', panneau()).find((x) => t(x).startsWith('Rapprocher d’une opération prévue'))!.querySelector<HTMLSelectElement>('select')!;
  await presser(laCase()!);
  await saisir(flux, [...flux.options].find((o) => o.value)!.value);
  expect(laCase()).toBeUndefined();
  expect(panneau().querySelector('.phrase-automatisme')).toBeNull();
  expect(bouton('Il retient aussi')).toBeUndefined();
  expect(bouton('Chercher ces opérations')).toBeUndefined();
});

it('[niveau 4] #1018 · 4, 9. « Chercher ces opérations » porte la sélection de l’automatisme dans la recherche, sans rien écrire', async () => {
  await ouvrir();
  const lue = readGatheringAutomation(projet(), idsChoisis());
  if (!lue.ok || !lue.automation) throw new Error('aucun automatisme');
  const avant = projet();
  await lesDeux();
  await presser(bouton('Chercher ces opérations')!);
  const critere = (debut: string) => tous('main label.f').find((l) => t(l).startsWith(debut) || t(l) === debut.trim())!.querySelector<HTMLInputElement>('input, select')!.value;
  expect(critere('Libellé contient')).toBe(lue.automation.selection.labelPattern);
  expect(critere('Compte')).toBe(lue.automation.selection.accountId);
  expect(critere('Montant de')).toBe('');
  expect(critere('à ')).toBe('-0,01');
  const montrees = tous('main [data-operation]').map((l) => t(l.querySelector('button.label strong')));
  expect(montrees).toHaveLength(4);
  for (const nom of montrees) expect(nom).toMatch(/^CARTE PHARMACIE/);
  expect(t(panneau().querySelector('.libelle-entier'))).toContain('2');
  expect(projet()).toEqual(avant);
});
