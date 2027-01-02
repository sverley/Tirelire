// @vitest-environment jsdom
/** Harnais d'audit de #1073 — points 7 à 12 : l'automatisme se voit et se valide, aux deux panneaux ; l'application montée sous jsdom, sur l'exemple (D108). */
import { describe, expect, it } from 'vitest';
import { alive, LEDGER_KEYS, readGatheringAutomation } from '@tirelire/core';
import { money, shortDate } from '../src/lib/format';
import { allerA, app, attendre, cliquer, ouvrirLApplication, panneauDeSelection, presser, projet, rendu, saisir, t, tous, toutesLesOperations } from './ecran';

const RESTAURANT = 'CARTE RESTAURANT EN FAMILLE';
const EPICERIE = 'CARTE EPICERIE DU QUARTIER';
const PHARMACIE = 'CARTE PHARMACIE';
const TITRE = 'Automatisme à enregistrer';

async function ouvrir() {
  await ouvrirLApplication();
  await cliquer("Charger l'exemple");
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
  await allerA('Opérations');
  await toutesLesOperations();
}
const nonTraitee = (label: string) => alive(projet().operations).find((o) => o.label === label && o.state === 'untreated')!.id;
const cocher = (id: string) => presser(tous<HTMLInputElement>(`main [data-operation="${id}"] > label.cocher input`)[0]!);
const ouvrirLaLigne = (id: string) => presser(tous(`main [data-operation="${id}"] > button.label`)[0]!);
const panneau = () => panneauDeSelection()!;
const bouton = (debut: string) => tous<HTMLButtonElement>('button', panneau()).find((b) => t(b).startsWith(debut));
const laCase = () => tous<HTMLInputElement>('.reunion label.check input, .semblables label.check input', panneau())[0];
const titres = () => tous('h3', panneau()).map(t);
const montrees = () => tous('[data-retenue]', panneau());
const categorie = () => tous('label.f', panneau()).find((l) => t(l).startsWith('Catégorie'))!.querySelector('select')!;
const choisir = () => saisir(categorie(), alive(projet().categories).find((c) => c.name === 'Sorties')!.id);
const fichier = () => JSON.stringify(LEDGER_KEYS.map((k) => projet()[k]));
/** Les lignes montrées sont celles que le cœur rend, avec leur date, leur montant et leur état. */
function commeLeCoeur(ids: string[]) {
  const lue = readGatheringAutomation(projet(), ids);
  if (!lue.ok || !lue.automation) throw new Error('aucun automatisme');
  expect(t(panneau().querySelector('.phrase-automatisme'))).toBe(lue.automation.says);
  expect(t(panneau().querySelector('.nombre-retenues'))).toBe(`Il retient ${lue.retained.length} opérations déjà présentes`);
  expect(montrees().map((m) => m.dataset['retenue'])).toEqual(lue.retained.slice(0, 8).map((o) => o.operationId));
  for (const [i, m] of montrees().entries()) {
    const o = lue.retained[i]!;
    for (const mot of [o.label, shortDate(o.date), t({ textContent: money(o.amount) } as Element), { untreated: 'non traitée', reconciled: 'classée automatiquement', locked: 'verrouillée' }[o.state]]) expect(t(m)).toContain(mot);
  }
  return lue;
}

describe('[niveau 2] #1073 · le panneau de plusieurs', () => {
  it('[niveau 0] I10 · points 8, 9, 11 : la case montre l’automatisme entier sans rien écrire, et le bouton nommé enregistre celui-là seul', async () => {
    await ouvrir();
    const ids = [nonTraitee(RESTAURANT), nonTraitee(EPICERIE)];
    for (const id of ids) await cocher(id);
    await choisir();
    const fige = fichier();
    expect(titres()).not.toContain(TITRE);
    expect([t(panneau().querySelector('.phrase-automatisme')) !== '', panneau().querySelector('.effet-automatisme'), montrees().length, t(bouton('Appliquer'))]).toEqual([true, null, 0, 'Appliquer à 2 opérations']);
    await presser(laCase()!);
    expect(titres()).toContain(TITRE);
    expect(t(panneau().querySelector('.effet-automatisme'))).toContain('Sorties');
    const lue = commeLeCoeur(ids);
    expect(lue.retained).toHaveLength(6);
    expect(t(bouton('Appliquer'))).toBe('Appliquer à 2 opérations et enregistrer l’automatisme');
    expect(bouton('Il retient aussi')).toBeUndefined();
    await presser(bouton('Chercher ces opérations')!);
    expect(tous('main [data-operation]')).toHaveLength(6);
    await cocher(ids[1]!);
    await cocher(ids[1]!);
    expect(laCase()!.checked).toBe(false);
    await presser(laCase()!);
    expect(fichier()).toBe(fige);
    const avant = new Set(projet().automations.map((a) => a.id));
    await choisir();
    await presser(bouton('Appliquer')!);
    expect(projet().automations.filter((a) => !avant.has(a.id)).map((a) => a.selection)).toEqual([lue.automation.selection]);
  });

  it('point 7 : la raison se lit à la place de la case, et le classement reste possible', async () => {
    await ouvrir();
    const modele = projet().operations.find((o) => o.label === PHARMACIE)!;
    app.upsert('operations', { ...modele, id: 'muette', label: 'CARTE 1234', normalizedLabel: 'CARTE 1234', state: 'untreated' });
    await rendu();
    await cocher('muette');
    await cocher(nonTraitee(EPICERIE));
    const lue = readGatheringAutomation(projet(), ['muette', nonTraitee(EPICERIE)]);
    expect(t(panneau().querySelector('.sans-automatisme'))).toBe(lue.ok && !lue.automation && lue.message);
    expect(laCase()).toBeUndefined();
    await choisir();
    const n = projet().automations.length;
    await presser(bouton('Appliquer à 2 opérations')!);
    expect([projet().operations.find((o) => o.id === 'muette')!.state, projet().automations.length]).toEqual(['locked', n]);
  });

  it('[niveau 0] I10 · points 8, 11 : huit opérations, puis « Montrer les N autres », qui n’écrit rien', async () => {
    await ouvrir();
    const modele = projet().operations.find((o) => o.label === PHARMACIE)!;
    for (let i = 0; i < 9; i++) app.upsert('operations', { ...modele, id: `librairie-${i}`, label: 'CARTE LIBRAIRIE', normalizedLabel: 'CARTE LIBRAIRIE', state: 'untreated', date: `2026-09-0${i + 1}` });
    await rendu();
    await cocher('librairie-0');
    await cocher('librairie-1');
    await presser(laCase()!);
    expect(montrees()).toHaveLength(8);
    expect(bouton('Montrer l’autre opération')).toBeDefined();
    app.upsert('operations', { ...modele, id: 'librairie-9', label: 'CARTE LIBRAIRIE', normalizedLabel: 'CARTE LIBRAIRIE', state: 'locked', date: '2026-08-01' });
    await rendu();
    const fige = fichier();
    await presser(bouton('Montrer les 2 autres')!);
    expect(montrees()).toHaveLength(10);
    expect(fichier()).toBe(fige);
  });
});

describe('[niveau 2] #1073 · le panneau d’une opération', () => {
  it('[niveau 0] I10 · points 8, 9, 11 : avec une semblable, la case montre et le bouton dit qu’il enregistre', async () => {
    await ouvrir();
    const id = nonTraitee(PHARMACIE);
    await ouvrirLaLigne(id);
    await choisir();
    const fige = fichier();
    expect([titres().includes(TITRE), montrees().length, bouton('Classer l’opération')?.textContent?.trim()]).toEqual([false, 0, 'Classer l’opération']);
    await presser(laCase()!);
    expect(titres()).toContain(TITRE);
    expect(commeLeCoeur([id]).retained).toHaveLength(4);
    expect(t(panneau().querySelector('.effet-automatisme'))).toContain('Sorties');
    expect(t(bouton('Classer l’opération'))).toBe('Classer l’opération et enregistrer l’automatisme');
    // Sa semblable retirée, il ne reste que l'automatisme.
    const semblable = tous<HTMLInputElement>('.membre input', panneau())[0]!;
    await presser(semblable);
    expect(tous('.semblables > button', panneau()).map(t)).toEqual(['Enregistrer l’automatisme']);
    await presser(semblable);
    await presser(laCase()!);
    expect([titres().includes(TITRE), fichier() === fige]).toEqual([false, true]);
    // Une deuxième semblable : le nombre se dit, et le bouton enregistre le seul automatisme montré.
    app.upsert('operations', { ...projet().operations.find((o) => o.id === id)!, id: 'pharmacie-de-plus', state: 'untreated' });
    await rendu();
    await presser(laCase()!);
    const lue = commeLeCoeur([id]);
    expect(t(bouton('Classer les 2'))).toBe('Classer les 2 opérations et enregistrer l’automatisme');
    const avant = new Set(projet().automations.map((a) => a.id));
    await presser(bouton('Classer les 2')!);
    expect(projet().automations.filter((a) => !avant.has(a.id)).map((a) => a.selection)).toEqual([lue.automation!.selection]);
  });

  it('[niveau 0] I10 · points 10, 11 et 12 : sans semblable, tout se montre et un bouton enregistre, au troisième geste', async () => {
    await ouvrir();
    const id = nonTraitee(RESTAURANT);
    const n = projet().automations.length;
    await ouvrirLaLigne(id); // 1
    await choisir(); // 2
    const fige = fichier();
    expect(titres()).toContain(TITRE);
    commeLeCoeur([id]);
    expect(t(panneau().querySelector('.effet-automatisme'))).toContain('Sorties');
    expect(laCase()).toBeUndefined();
    expect(bouton('Classer de même les prochaines')).toBeUndefined();
    await rendu();
    expect([fichier() === fige, projet().automations.length]).toEqual([true, n]);
    await presser(bouton('Enregistrer l’automatisme')!); // 3
    expect(projet().automations).toHaveLength(n + 1);
  });
});
