// @vitest-environment jsdom
/**
 * Harnais d'audit de #1018 : le filtre que proposent les opérations sélectionnées, sur l'exemple (D108).
 * Tests du codeur, repris et complétés par l'auditeur ; la mise en page (point 10) est dans le fichier navigateur.
 */
import { expect, it } from 'vitest';
import { applyToOperations, readGatheringAutomation, readLabelSearch } from '@tirelire/core';
import { money, shortDate } from '../src/lib/format';
import { allerA, app, ouvrirLApplication, rendu, attendre, cliquer, panneauDeSelection, presser, projet, saisir, t, tous, toutesLesOperations } from './ecran';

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
/** Les lignes dont le libellé commence ainsi : la trousse de vacances en est. */
const pharmaciesDe = (etat?: string) =>
  tous('main [data-operation]').filter((l) => t(l.querySelector('button.label strong')).startsWith('CARTE PHARMACIE') && (!etat || t(l.querySelector('.pill')) === etat));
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

it('[niveau 1] #1018 · 1, 2, 8. I10 : la case et la phrase se montrent dès deux opérations, avec les autres retenues, et suivent la sélection', async () => {
  await ouvrir();
  const avant = projet();
  await lesDeux();
  expect(laCase()!.checked).toBe(false);
  expect(phrase()).toBe(PHRASE);
  expect(tous('[data-retenue]', panneau())).toHaveLength(0);
  await presser(laCase()!);
  expect(t(panneau().querySelector('.nombre-retenues'))).toBe('Il retient 4 opérations déjà présentes');
  const retenues = tous('[data-retenue]', panneau()).map(t);
  expect(retenues).toHaveLength(4);
  const lue = readGatheringAutomation(projet(), idsChoisis());
  if (!lue.ok || !lue.automation) throw new Error('aucun automatisme');
  expect(tous('[data-retenue]', panneau()).map((r) => r.dataset['retenue'])).toEqual(lue.retained.map((o) => o.operationId));
  for (const [i, o] of lue.retained.entries()) {
    expect(retenues[i]!.startsWith(o.label)).toBe(true);
    expect(retenues[i]).toContain(`${shortDate(o.date)} · ${o.state === 'locked' ? 'verrouillée' : 'non traitée'}`);
    expect(retenues[i]).toContain(t({ textContent: money(o.amount) } as Element));
  }
  await presser(laCase()!);
  expect(tous('[data-retenue]', panneau())).toHaveLength(0);
  await presser(laCase()!);
  await cocher(lignes('CARTE EPICERIE DU QUARTIER')[0]!);
  await cocher(lignes('CARTE EPICERIE DU QUARTIER')[0]!);
  expect(laCase()!.checked).toBe(false);
  expect(projet()).toEqual(avant);
});

it('[niveau 2] #1018 · 1. aucun automatisme ne les réunit : ni case, ni phrase, ni bouton, et la raison (#1073)', async () => {
  await ouvrir();
  const modele = projet().operations.find((o) => o.label === 'CARTE PHARMACIE')!;
  app.upsert('operations', { ...modele, id: 'carte-seule', label: 'CARTE 1234', normalizedLabel: 'CARTE 1234', state: 'untreated' });
  await rendu();
  await cocher(lignes('CARTE 1234')[0]!);
  await cocher(lignes('CARTE EPICERIE DU QUARTIER')[0]!);
  const lue = readGatheringAutomation(projet(), ['carte-seule', lignes('CARTE EPICERIE DU QUARTIER')[0]!.dataset['operation']!]);
  expect(t(panneau().querySelector('.sans-automatisme'))).toBe(lue.ok && !lue.automation && lue.message);
  expect(laCase()).toBeUndefined();
  expect(panneau().querySelector('.phrase-automatisme')).toBeNull();
  expect(bouton('Chercher ces opérations')).toBeUndefined();
});

it('[niveau 2] #1018 · 3, 7, 9. case cochée, « Appliquer » écrit l’action et l’automatisme, et le dit ; sans action qui classe, le cœur refuse', async () => {
  await ouvrir();
  const ids = idsChoisis();
  const avant = projet();
  await lesDeux();
  await presser(laCase()!);
  // Non traitées d'un même groupe, elles s'ouvrent sur la catégorie proposée (#1025) : on la retire.
  await saisir(categorie(), '');
  expect(t(panneau().querySelector('.apercu-refuse'))).toBe('Cette action ne classe rien : elle ne se garde pas en automatisme.');
  expect(bouton('Appliquer à')!.disabled).toBe(true);
  await choisirUneCategorie();
  expect(projet()).toEqual(avant);
  const attendu = applyToOperations(projet(), { operationIds: ids, action: { categoryId: categorie().value, state: 'lock' }, withAutomation: true });
  if (!attendu.ok) throw new Error(attendu.message);
  expect(attendu.others).toEqual([]);
  expect(panneau().querySelector('.autres-classees')).toBeNull();
  expect(t(bouton('Appliquer à'))).toBe('Appliquer à 2 opérations et enregistrer l’automatisme');
  await presser(bouton('Appliquer à 2 opérations')!);
  const apres = projet();
  const neuves = apres.automations.filter((a) => !avant.automations.some((x) => x.id === a.id));
  expect(neuves.map((a) => [a.selection, a.action])).toEqual([[attendu.automation!.rule.selection, attendu.automation!.rule.action]]);
  expect(panneauDeSelection()).toBeNull();
  expect(t(document.querySelector('main'))).toContain(`2 opération(s) modifiée(s). Automatisme enregistré : ${PHRASE}.`);
});

it('[niveau 1] #1018 · 3. I10 : case non cochée, aucun automatisme ne s’enregistre', async () => {
  await ouvrir();
  const avant = projet();
  await lesDeux();
  await choisirUneCategorie();
  await presser(bouton('Appliquer à 2 opérations')!);
  expect(projet().automations).toEqual(avant.automations);
});

it('[niveau 2] #1018 · 3. un flux choisi : ni case, ni phrase, ni boutons', async () => {
  await ouvrir();
  await lesDeux();
  const flux = tous('label', panneau()).find((x) => t(x).startsWith('Rapprocher d’une opération prévue'))!.querySelector<HTMLSelectElement>('select')!;
  await presser(laCase()!);
  await saisir(flux, [...flux.options].find((o) => o.value)!.value);
  expect(laCase()).toBeUndefined();
  expect(panneau().querySelector('.phrase-automatisme')).toBeNull();
  expect(bouton('Chercher ces opérations')).toBeUndefined();
});

it('[niveau 2] #1018 · 4, 8, 9. « Chercher ces opérations » porte la sélection de l’automatisme dans la recherche, sans rien écrire', async () => {
  await ouvrir();
  const lue = readGatheringAutomation(projet(), idsChoisis());
  if (!lue.ok || !lue.automation) throw new Error('aucun automatisme');
  const avant = projet();
  await lesDeux();
  await presser(bouton('Chercher ces opérations')!);
  const critere = (debut: string) => tous('main label.f').find((l) => t(l).startsWith(debut) || t(l) === debut.trim())!.querySelector<HTMLInputElement>('input, select')!.value;
  expect(critere('Libellé')).toBe(readLabelSearch(lue.automation.selection.labelPattern).texts.join());
  // #1075, point 6 : ce que l'application propose est flou, la case n'est pas cochée.
  expect(tous('main label.check').find((l) => t(l).startsWith('Recherche exacte'))!.querySelector<HTMLInputElement>('input')!.checked).toBe(false);
  expect(critere('Compte')).toBe(lue.automation.selection.accountId);
  expect(critere('Montant de')).toBe('');
  expect(critere('à ')).toBe('-0,01');
  const montrees = tous('main [data-operation]').map((l) => t(l.querySelector('button.label strong')));
  expect(montrees).toHaveLength(4);
  for (const nom of montrees) expect(nom).toMatch(/^CARTE PHARMACIE/);
  expect(t(panneau().querySelector('.libelle-entier'))).toContain('2');
  expect(projet()).toEqual(avant);
});

it('[niveau 2] #1018 · 3, 9. les autres opérations que l’automatisme change se voient avant, et le message les compte ; « Déverrouiller » ne se garde pas', async () => {
  await ouvrir();
  const verrouillees = projet().operations.filter((o) => o.label.startsWith('CARTE PHARMACIE') && o.state === 'locked' && !o.deletedAt).map((o) => o.id);
  const nonTraitees = idsChoisis();
  for (const l of pharmaciesDe('verrouillée')) await cocher(l);
  await presser(laCase()!);
  const etat = tous('label', panneau()).find((l) => t(l).startsWith('État'))!.querySelector<HTMLSelectElement>('select')!;
  await saisir(etat, 'unlock');
  expect(t(panneau().querySelector('.apercu-refuse'))).toBe('Déverrouiller ne se garde pas en automatisme.');
  expect(bouton('Appliquer à')!.disabled).toBe(true);
  await saisir(etat, 'lock');
  await choisirUneCategorie();
  const attendu = applyToOperations(projet(), { operationIds: verrouillees, action: { categoryId: categorie().value, state: 'lock' }, withAutomation: true });
  if (!attendu.ok) throw new Error(attendu.message);
  expect(attendu.others.map((c) => c.operationId).sort()).toEqual([...nonTraitees].sort());
  const autres = panneau().querySelector('.autres-classees')!;
  expect(t(autres.querySelector('h3'))).toBe('L’automatisme classe aussi, sans les verrouiller');
  const montrees = tous('[data-change]', autres);
  expect(montrees.map((r) => r.dataset['change'])).toEqual(attendu.others.map((c) => c.operationId));
  for (const r of montrees) expect(t(r.querySelector('.avant-apres'))).toMatch(/non traitée.* → .+/);
  await presser(bouton('Appliquer à')!);
  expect(t(document.querySelector('main'))).toContain(`Automatisme enregistré : ${PHRASE}. Il a classé 2 autres opérations.`);
  for (const id of nonTraitees) {
    expect(projet().operations.find((o) => o.id === id)!.state).toBe('reconciled');
    expect(projet().subOperations.filter((x) => x.operationId === id && !x.deletedAt).map((x) => x.categoryId)).toEqual([attendu.automation!.rule.action.categoryId]);
  }
});

it('[niveau 2] #1018 · 2, 6. la liste tient les opérations sélectionnées et les autres (#1073) ; une seule sélectionnée ne porte rien de neuf', async () => {
  await ouvrir();
  const pharmacies = () => pharmaciesDe();
  await cocher(pharmacies()[0]!);
  expect(bouton('Chercher ces opérations')).toBeUndefined();
  await cocher(pharmacies()[1]!);
  await cocher(pharmacies()[2]!);
  await presser(laCase()!);
  expect(tous('[data-retenue]', panneau())).toHaveLength(4);
  await cocher(pharmacies()[3]!);
  expect(laCase()!.checked).toBe(false);
  await presser(laCase()!);
  expect(tous('[data-retenue]', panneau())).toHaveLength(4);
});

it('[niveau 2] #1018 · 4, 5. « Chercher ces opérations » ôte ce qui cacherait des opérations ; la recherche ne devine plus rien', async () => {
  await ouvrir();
  await lesDeux();
  expect(t(document.querySelector('main'))).not.toContain('Deviner');
  const affichage = () => document.querySelector<HTMLSelectElement>('main .affichage select')!;
  const periode = () => document.querySelector<HTMLInputElement>('main .affichage input[type=checkbox]')!;
  const du = () => tous('main label.f').find((l) => t(l).startsWith('Date du'))!.querySelector<HTMLInputElement>('input')!;
  await saisir(du(), '2099-01-01');
  await saisir(affichage(), 'untreated');
  affichage().dispatchEvent(new Event('change', { bubbles: true }));
  await presser(periode());
  app.operationsDuGroupe = { ids: new Set(idsChoisis()), de: 'Compte courant', vers: 'Livret A' };
  await rendu();
  expect(document.querySelector('main [data-restriction]')).not.toBeNull();
  await presser(bouton('Chercher ces opérations')!);
  expect(du().value).toBe('');
  expect(affichage().value).toBe('all');
  expect(periode().checked).toBe(false);
  expect(document.querySelector('main [data-restriction]')).toBeNull();
  expect(tous('main [data-operation]')).toHaveLength(4);
});

it('[niveau 1] #1018 · 3. I10 : des données changées entre l’aperçu et le bouton, rien ne s’écrit, et l’écran le dit', async () => {
  await ouvrir();
  const modele = projet().operations.find((o) => o.id === idsChoisis()[0])!;
  await lesDeux();
  await presser(laCase()!);
  await choisirUneCategorie();
  // Une autre écriture atteint le dépôt sans que l'écran ait relu : l'automatisme classerait une opération de plus.
  app.store.upsert('operations', { ...modele, id: 'arrivee-entre-temps' });
  const avant = projet();
  await presser(bouton('Appliquer à 2 opérations')!);
  expect(projet()).toEqual(avant);
  expect(t(panneau().querySelector('[role="alert"]'))).not.toBe('');
});
