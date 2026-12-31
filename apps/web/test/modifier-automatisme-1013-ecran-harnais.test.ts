// @vitest-environment jsdom
/*
 * Harnais d'audit de #1013 : modifier un automatisme, en créer un, et l'atteindre depuis une opération (points 2 à 6), sur
 * l'exemple (D108) ; un automatisme en parts, daté et qui nomme est inventé (D84).
 */
import { expect, it, vi } from 'vitest';
import { alive, editAutomation, readAutomations, type Automation } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ecran, fermerLePanneau, ouvrirLApplication, panneauDeSelection, presser, projet, rendu, saisir, t, tous } from './ecran';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte)!;
const bloc = () => document.querySelector<HTMLElement>('main form.modification')!;
const champ = (libelle: string, dans: ParentNode = document.querySelector('main')!) => tous('label', dans).find((l) => t(l).startsWith(libelle))?.querySelector<HTMLInputElement & HTMLSelectElement>('input, select');
const ligne = (id: string) => document.querySelector<HTMLElement>(`main [data-automatisme="${id}"]`)!;
const affichage = () => champs('main .affichage select')[0]!.value;
const champs = (s: string) => tous<HTMLSelectElement>(s);
const nue = (l = projet()) => JSON.stringify([l.operations, l.subOperations, l.automations]);

async function lExemple() {
  await ouvrirLApplication();
  await cliquer('Charger l\'exemple');
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
  await ecran('Automatismes');
  return readAutomations(projet()).find((r) => r.classified.length > 2 && r.automation.action.categoryId !== 'cat-abos')!;
}

it('[niveau 1] I10 · #1013 · 2, 6. « Modifier » ouvre la recherche remplie, l’aperçu est celui du cœur, « Enregistrer les modifications » l’écrit', async () => {
  const { automation: a, title, classified } = await lExemple();
  const avant = nue();
  const modifier = bouton('Modifier', ligne(a.id));
  expect(modifier.getAttribute('aria-label')).toBe(`Modifier l’automatisme « ${title} »`);
  await presser(modifier);
  expect(app.view).toBe('operations');
  expect(t(bloc().querySelector('h3'))).toBe(`Modifier l’automatisme « ${title} »`);
  expect([champ('Libellé contient')!.value, champ('Compte')!.value, champ('à')!.value, affichage()]).toEqual([a.selection.labelPattern, a.selection.accountId, '-0,01', 'all']);
  expect([champ('Catégorie', bloc())!.value, champ('État', bloc())!.value, champ('Nom', bloc())!.value]).toEqual([a.action.categoryId, a.action.state, a.name]);
  expect(panneauDeSelection()).toBeNull();
  for (const absent of ['Appliquer maintenant', 'Enregistrer l’automatisme', 'En faire un flux prévu']) expect(bouton(absent)).toBeUndefined();
  expect(t(bloc())).toContain('Aucune opération ne changera.');
  // Rien ne diffère : le geste le dit.
  await presser(bouton('Enregistrer les modifications'));
  expect(t(bloc().querySelector('[role="alert"]'))).toBe('Rien ne diffère de l’automatisme enregistré. Rien n’a été écrit.');

  await saisir(champ('Catégorie', bloc())!, 'cat-abos');
  const vu = editAutomation(projet(), { automationId: a.id, selection: a.selection, action: { ...a.action, categoryId: 'cat-abos' }, name: a.name! });
  if (!vu.ok) throw new Error(vu.message);
  expect(vu.changes).toHaveLength(classified.length);
  expect(t(bloc())).toContain(`${vu.changes.length} opérations changeront`);
  expect(tous('.card .row', bloc())).toHaveLength(Math.min(50, vu.changes.length));
  // Une sélection masque le bloc sans l'abandonner.
  await presser(document.querySelector<HTMLElement>('main [data-operation] button.label')!);
  expect(bloc()).toBeNull();
  await fermerLePanneau();
  expect(champ('Catégorie', bloc())!.value).toBe('cat-abos');
  // Un refus du cœur se lit à la place de l'aperçu.
  await presser(bouton('Effacer'));
  expect(t(bloc().querySelector('[role="alert"]'))).toContain('Renseignez au moins un critère');
  expect(bouton('Enregistrer les modifications').disabled).toBe(true);
  expect(nue()).toBe(avant);
  await presser(bouton('Annuler', bloc()));
  expect([app.view, nue()]).toEqual(['automations', avant]);
  expect(document.activeElement).toBe(ligne(a.id));

  await presser(bouton('Modifier', ligne(a.id)));
  await saisir(champ('Catégorie', bloc())!, 'cat-abos');
  // Le magasin refuse : rien n'en reste, et l'écran le dit.
  const espion = vi.spyOn(app.store, 'remove').mockImplementation(() => { throw new Error('refus inventé'); });
  const upsert = vi.spyOn(app.store, 'upsert').mockImplementation(() => { throw new Error('refus inventé'); });
  await presser(bouton('Enregistrer les modifications'));
  espion.mockRestore();
  upsert.mockRestore();
  expect(t(bloc().querySelector('[role="alert"]'))).toContain('refus inventé');
  expect(nue()).toBe(avant);
  await presser(bouton('Enregistrer les modifications'));
  expect(bloc()).toBeNull();
  expect(t(document.querySelector('main .card.ok'))).toBe(`Automatisme modifié : ${vu.selection}. ${vu.changes.length} opérations ont changé.`);
  expect(champ('Libellé contient')!.value).toBe(a.selection.labelPattern);
  expect(projet().automations.find((x) => x.id === a.id)).toEqual(vu.automation);
  for (const o of vu.ecriture.operations) expect(projet().operations.find((x) => x.id === o.id)).toEqual(o);
});

it('[niveau 1] I10 · #1013 · 2. ventilation en parts, dates de validité et libellé : dits, gardés, et leurs champs absents', async () => {
  await lExemple();
  const a: Automation = {
    id: 'essai', rank: 'z', selection: { labelPattern: 'ESSAI', dateFrom: '2026-02-01', dateTo: '2026-11-30' }, validFrom: '2026-01-01', validTo: '2026-12-31',
    action: { allocation: [{ categoryId: 'cat-abos', share: { kind: 'variable' } }], state: 'reconcile', userLabel: 'Nommée' },
  };
  app.applyEcriture({ operations: [], subOperations: [], automations: [a] });
  await rendu();
  const lu = readAutomations(projet()).find((r) => r.automation.id === 'essai')!;
  await presser(bouton('Modifier', ligne('essai')));
  expect([champ('Date du')!.value, champ('au')!.value]).toEqual(['2026-02-01', '2026-11-30']);
  for (const dit of [lu.effect, lu.validity!, 'Il donne le libellé « Nommée »']) expect(t(bloc())).toContain(dit.replace(/\s+/g, ' '));
  expect([champ('Catégorie', bloc()), champ('Tirelire', bloc())]).toEqual([undefined, undefined]);
  await saisir(champ('Nom', bloc())!, 'En parts');
  await presser(bouton('Enregistrer les modifications'));
  expect(projet().automations.find((x) => x.id === 'essai')).toEqual({ ...a, name: 'En parts' });
});

it('[niveau 1] I10 · #1013 · 2, 3, 6. « Nouvel automatisme » ouvre la recherche vide et le bloc de création ; quitter l’écran abandonne une modification', async () => {
  const { automation: a } = await lExemple();
  const avant = nue();
  await presser(bouton('Modifier', ligne(a.id)));
  await allerA('Plus');
  await ecran('Automatismes');
  await presser(bouton('Nouvel automatisme'));
  expect(bloc()).toBeNull();
  expect([champ('Libellé contient')!.value, champ('Compte')!.value, affichage(), champ('État')!.value]).toEqual(['', '', 'all', 'lock']);
  expect(bouton('Enregistrer l’automatisme').disabled).toBe(true);
  expect(t(document.querySelector('main'))).toContain('renseignez au moins un critère de recherche');
  expect(nue()).toBe(avant);
});

it('[niveau 1] I10 · #1013 · 4, 5, 6. du panneau d’une opération à son automatisme en 1 geste, à sa modification au 2e ; une verrouillée n’en dit rien', async () => {
  const { automation: a, title, classified } = await lExemple();
  const verrouillee = alive(app.ledger.operations).find((o) => o.state === 'locked')!;
  const avant = nue();
  await allerA('Opérations');
  app.operationAMontrer = undefined;
  await saisir(champs('main .affichage select')[0]!, 'all');
  const choisir = (id: string) => presser(document.querySelector<HTMLElement>(`main [data-operation="${id}"] button.label`)!);
  await choisir(verrouillee.id);
  expect(panneauDeSelection()!.querySelector('.classee-par')).toBeNull();
  await choisir(classified[0]!.operationId);
  expect(t(panneauDeSelection()!.querySelector('.classee-par'))).toBe(`Classée par l’automatisme ${title}`);
  await presser(bouton(title, panneauDeSelection()!));
  await rendu();
  expect([app.view, document.activeElement]).toEqual(['automations', ligne(a.id)]);
  await presser(bouton('Modifier', ligne(a.id)));
  expect(bloc()).not.toBeNull();
  expect(nue()).toBe(avant);
});

it('[niveau 1] I10 · #1013 · 2. ce que l’on cherche pendant qu’une sélection masque la modification n’entre pas dans l’automatisme : elle revient dans le même état', async () => {
  const { automation: a } = await lExemple();
  await presser(bouton('Modifier', ligne(a.id)));
  const criteres = () => [champ('Libellé contient')!.value, champ('Compte')!.value, champ('Montant de')!.value, champ('à')!.value];
  const avant = criteres();
  await saisir(champ('Libellé contient')!, 'PHARMACIE');
  const modifies = criteres();
  expect(modifies).not.toEqual(avant);
  const cases = () => tous<HTMLInputElement>('main [data-operation] input[type="checkbox"]');
  expect(cases().length).toBeGreaterThan(1);
  for (const n of [0, 1]) await presser(cases()[n]!);
  await presser(bouton('Chercher ces opérations'));
  expect(criteres()).not.toEqual(modifies);
  await presser(bouton('Décocher'));
  expect(bloc()).not.toBeNull();
  expect(criteres()).toEqual(modifies);
});

it('[niveau 3] #1013 · 2, 3. la case de la période, l’affichage et la restriction du Bilan ne cachent rien de ce que l’automatisme retient', async () => {
  const { automation: a } = await lExemple();
  for (const nom of ['Modifier', 'Nouvel automatisme']) {
    app.nonClassees = { sign: -1, periods: [{ start: '2020-01-01', end: '2020-01-31', label: 'Janvier 2020', key: '2020-01' }] };
    await presser(nom === 'Modifier' ? bouton(nom, ligne(a.id)) : bouton(nom));
    expect([app.nonClassees, tous<HTMLInputElement>('main .affichage input[type="checkbox"]').map((c) => c.checked), affichage(), panneauDeSelection()]).toEqual([undefined, [false], 'all', null]);
    if (nom === 'Modifier') await presser(bouton('Annuler', bloc()));
  }
});
