// @vitest-environment jsdom
/**
 * Harnais d'audit de #991 — classer une opération propose de classer ses semblables, et l'automatisme en clair : l'application montée
 * sous jsdom, sur l'exemple ; des données inventées pour ce que l'exemple ne montre pas (D108).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  alive,
  classifySimilarGroup,
  liveSubOperations,
  readSimilarTo,
  saveDivision,
  validateGroupClassification,
  writeEcriture,
  type Ledger,
  type Operation,
} from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, saisir, sortirDuGroupe, t, tous, toutesLesOperations, panneauDeSelection } from './ecran';

async function ouvrirLesOperations(): Promise<void> {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
  await allerA('Opérations');
}
const ouvrirUnePharmacie = async () => {
  await ouvrirLesOperations();
  await sortirDuGroupe('CARTE PHARMACIE');
};
const nonTraitee = (libelle: string) => alive(projet().operations).find((o) => o.label === libelle && o.state === 'untreated')!;
const ouvrirLaLigne = (id: string) => presser(tous(`main [data-operation="${id}"] > button.label`)[0]!);
const ouvrirLeRestaurant = async () => {
  await ouvrirLesOperations();
  await ouvrirLaLigne(nonTraitee('CARTE RESTAURANT EN FAMILLE').id);
};

const panneau = () => panneauDeSelection();
/** L'opération du panneau : la seule dont la case est cochée. */
const ouverte = () => tous<HTMLInputElement>('main [data-operation] > label.cocher input').find((c) => c.checked)?.closest('[data-operation]')?.getAttribute('data-operation');
const proposition = () => document.querySelector<HTMLElement>('main .semblables');
const membres = () => tous('main .semblables .membre');
const bouton = () => tous<HTMLButtonElement>('main .semblables > button').at(-1)!;
const caseAutomatisme = () => tous('main .semblables label.check')[0]?.querySelector('input');
const dansLePanneau = (nom: string) => presser(tous<HTMLButtonElement>('button', panneau()!).find((b) => t(b) === nom)!);
const categorie = (nom: string) => alive(projet().categories).find((c) => c.name === nom)!.id;
const choisir = (id: string) => saisir([...panneau()!.querySelectorAll('label.f')].find((l) => t(l).startsWith('Catégorie'))!.querySelector('select')!, id);
const cocher = () => presser(caseAutomatisme()!);
const retirer = () => presser(membres()[0]!.querySelector<HTMLInputElement>('input')!);
const message = () => t(document.querySelector('main .card.ok'));
const fichier = () => JSON.stringify(LEDGER_KEYS.map((k) => projet()[k]));
const pharmacies = () => alive(projet().operations).filter((o) => o.label === 'CARTE PHARMACIE' && o.date >= '2026-09-01');
const PHRASE_PHARMACIE = 'Le libellé contient « CARTE PHARMACIE » · compte « Compte courant » · dépense';
const PHRASE_RESTAURANT = 'Le libellé contient « CARTE RESTAURANT EN FAMILLE » · compte « Compte courant » · dépense';
const GARDER = 'Classer de même les prochaines opérations semblables';

/** La division de l'opération, puis `classer-semblables`, validée, sur une copie du fichier d'avant (I12). */
async function parLeCoeur(avant: Ledger, operationId: string, categoryId: string, excluded: string[], withAutomation: boolean): Promise<Ledger> {
  const copie = await LedgerStore.create({ sqlJs: await initSqlJs() });
  for (const key of LEDGER_KEYS) for (const row of avant[key]) copie.upsert(key, row as never);
  for (const [key, v] of Object.entries(avant.settings)) if (key !== 'siteId') copie.setSetting(key as never, v as never);
  const tirelireId = alive(avant.categories).find((c) => c.id === categoryId)!.tirelireId;
  const division = saveDivision(copie.load(), operationId, [{ categoryId, ...(tirelireId ? { tirelireId } : {}), share: { kind: 'variable' } }], { oneOff: false });
  if (!division.ok) throw new Error(division.message);
  writeEcriture(copie, division.ecriture);
  const lue = readSimilarTo(copie.load(), operationId);
  if (!lue.ok) throw new Error(lue.message);
  const demande = { key: lue.group!.key, categoryId, excluded, withAutomation };
  const vu = classifySimilarGroup(copie.load(), demande);
  if (!vu.ok) throw new Error(vu.message);
  expect(validateGroupClassification(copie, demande, vu)).toMatchObject({ ok: true });
  return copie.load();
}
/** Opérations, sous-opérations et automatismes, aux identifiants neufs et aux horloges près. */
function ecrit(l: Ledger, avant: Ledger) {
  const anciens = new Set([...avant.subOperations, ...avant.automations].map((x) => x.id));
  const sans = (rows: readonly object[]) =>
    rows
      .map((row) => {
        const { id, updatedAt, createdAt, deletedAt, ...reste } = row as Record<string, unknown>;
        return JSON.stringify([anciens.has(id as string) ? id : 'neuf', !!deletedAt, Object.entries(reste).filter(([, v]) => v !== undefined && v !== null).sort()]);
      })
      .sort();
  return { operations: sans(l.operations), subOperations: sans(l.subOperations), automations: sans(l.automations) };
}

/** Des opérations inventées sur un compte, sans l'exemple. */
async function ouvrirInventees(lignes: Array<[id: string, date: string, label: string, details: string, amount?: number]>): Promise<void> {
  await ouvrirLApplication();
  app.store.upsert('accounts', { id: 'cc', name: 'Courant', kind: 'courant' } as Ledger['accounts'][number]);
  app.store.upsert('categories', { id: 'cat', name: 'Divers', nature: 'expense' } as Ledger['categories'][number]);
  for (const [id, date, label, details, amount = -1000] of lignes) app.store.upsert('operations', { id, accountId: 'cc', date, label, details, amount, state: 'untreated', origin: 'imported' } as Operation);
  (app as unknown as { reload(): void }).reload();
  await allerA('Opérations');
  await toutesLesOperations();
}

describe('#991 — classer une opération propose ses semblables', () => {
  it('[niveau 2] point 1 — la proposition paraît après une écriture, suit la catégorie, et disparaît quand une condition manque', async () => {
    await ouvrirUnePharmacie();
    expect(proposition()).toBeNull();
    await choisir(categorie('Santé'));
    expect(t(membres()[0]!.querySelector('.avant-apres'))).toContain('→ Santé');
    await choisir(categorie('Sorties'));
    expect(t(membres()[0]!.querySelector('.avant-apres'))).toContain('→ Sorties');
    // Sans catégorie ni tirelire, le geste ne donne rien ; la tirelire restée seule serait encore à donner (#1054).
    await choisir('');
    await saisir([...panneau()!.querySelectorAll('label.f')].find((l) => t(l).startsWith('Tirelire'))!.querySelector('select')!, '');
    expect(proposition()).toBeNull();
    await choisir(categorie('Santé'));
    expect(proposition()).not.toBeNull();
    // Un autre niveau que le premier, puis deux lignes, puis une opération déverrouillée.
    await dansLePanneau('Diviser');
    expect(proposition()).toBeNull();
    await dansLePanneau('Remonter d’un niveau');
    expect(proposition()).not.toBeNull();
    await dansLePanneau('Déverrouiller');
    expect(proposition()).toBeNull();
    await choisir(categorie('Santé'));
    await dansLePanneau('Ajouter une ligne');
    await dansLePanneau('Enregistrer');
    expect(panneau(), 'deux lignes : la ventilation se propose aux semblables, et « Enregistrer » laisse le panneau ouvert (#1054)').not.toBeNull();
    expect(proposition()).not.toBeNull();
  });

  it('[niveau 2] point 1 — déjà classée, l’opération ne propose rien à l’ouverture ; « Enregistrer » propose et laisse le panneau ouvert', async () => {
    await ouvrirUnePharmacie();
    const id = ouverte()!;
    await choisir(categorie('Santé'));
    await dansLePanneau('Fermer');
    await toutesLesOperations();
    await ouvrirLaLigne(id);
    expect(proposition()).toBeNull();
    await dansLePanneau('Enregistrer');
    expect(ouverte()).toBe(id);
    expect(membres()).toHaveLength(1);
  });

  it('[niveau 2] point 1 — sous « Non traitées », une catégorie nouvelle par « Enregistrer » garde la ligne et son panneau', async () => {
    await ouvrirUnePharmacie();
    const id = ouverte()!;
    await saisir([...panneau()!.querySelectorAll('label.f')].find((l) => t(l).startsWith('Nouvelle catégorie'))!.querySelector('input')!, 'Parapharmacie');
    await dansLePanneau('Enregistrer');
    expect(ouverte()).toBe(id);
    expect(t(membres()[0]!.querySelector('.avant-apres'))).toContain('→ Parapharmacie');
  });

  it('[niveau 2] point 1 — la catégorie proposée, acceptée, fait paraître la proposition', async () => {
    await ouvrirUnePharmacie();
    await presser(panneau()!.querySelector<HTMLButtonElement>('[data-categorie-proposee] button')!);
    expect(t(membres()[0]!.querySelector('.avant-apres'))).toContain('→ Santé');
  });

  it('[niveau 2] points 2 et 6 — le titre, l’autre « CARTE PHARMACIE », la case en clair et le bouton ; ni ancienne case ni motif', async () => {
    await ouvrirUnePharmacie();
    const autre = pharmacies().find((o) => o.id !== ouverte())!;
    await choisir(categorie('Santé'));
    expect(t(proposition()!.querySelector('h3'))).toBe('Classer de même 1 opération semblable');
    expect(t(proposition()!.querySelector('.row .num'))).toBe(t(membres()[0]!.querySelector('.num')));
    expect(membres().map((m) => m.getAttribute('data-membre'))).toEqual([autre.id]);
    expect(membres()[0]!.querySelector('input')!.checked).toBe(true);
    expect(t(membres()[0]!.querySelector('.avant-apres'))).toBe('sans catégorie · non traitée → Santé / Santé · verrouillée');
    expect(caseAutomatisme()!.checked).toBe(false);
    expect(t(tous('main .semblables label.check')[0])).toBe(GARDER);
    expect(t(proposition()!.querySelector('.phrase-automatisme'))).toBe(PHRASE_PHARMACIE);
    expect(t(bouton())).toBe('Classer l’opération');
    expect(t(panneau())).not.toMatch(/Créer un automatisme|Motif de libellé|expression régulière/);
    // Tout retiré, sans la case : le cœur refuse, le bouton ne se frappe pas.
    await retirer();
    expect(t(proposition()!.querySelector('.err'))).toBe('Il ne reste aucune opération à classer.');
    expect(bouton().disabled).toBe(true);
    // Avec la case, la retirée est de celles que l'automatisme classe.
    await cocher();
    expect(bouton().disabled).toBe(false);
    expect(t(proposition()!.querySelector('.autres-classees'))).toMatch(/L’automatisme classe aussi, sans les verrouiller.*CARTE PHARMACIE.*→ Santé.*classée automatiquement/);
  });

  it('[niveau 2] point 2 — le libellé d’une semblable ouvre son panneau, même hors de ce que la recherche montre', async () => {
    await ouvrirUnePharmacie();
    const autre = pharmacies().find((o) => o.id !== ouverte())!;
    await choisir(categorie('Santé'));
    // La recherche ne retient que l'opération ouverte.
    const ici = pharmacies().find((o) => o.id === ouverte())!;
    await saisir(tous<HTMLInputElement>('main #autres-criteres input[type="date"]')[0]!, ici.date);
    await saisir(tous<HTMLInputElement>('main #autres-criteres input[type="date"]')[1]!, ici.date);
    expect(tous(`main [data-operation="${autre.id}"]`)).toHaveLength(0);
    await presser(membres()[0]!.querySelector<HTMLButtonElement>('.ouvrir-operation')!);
    expect(ouverte()).toBe(autre.id);
    expect(proposition()).toBeNull();
    await dansLePanneau('Fermer');
    expect(tous(`main [data-operation="${autre.id}"]`)).toHaveLength(0);
  });

  it('[niveau 0] point 4 — la proposition, le retrait et la case n’écrivent rien', async () => {
    await ouvrirUnePharmacie();
    await choisir(categorie('Santé'));
    expect(pharmacies().filter((o) => o.state === 'locked')).toHaveLength(1);
    const avant = fichier();
    await retirer();
    await cocher();
    await retirer();
    await cocher();
    expect(fichier()).toBe(avant);
    await dansLePanneau('Fermer');
    expect(fichier()).toBe(avant);
  });

  it('[niveau 0] point 5 — le bouton écrit ce que les commandes écrivent, sans puis avec l’automatisme, et une retirée', async () => {
    for (const [retiree, automatisme] of [[false, false], [false, true], [true, true]] as const) {
      await ouvrirLesOperations();
      const avant = structuredClone(projet()) as Ledger;
      await sortirDuGroupe('CARTE PHARMACIE');
      const id = ouverte()!;
      const autre = pharmacies().find((o) => o.id !== id)!.id;
      await choisir(categorie('Santé'));
      if (retiree) await retirer();
      if (automatisme) await cocher();
      await presser(bouton());
      expect(panneau()).toBeNull();
      expect(ecrit(projet(), avant)).toEqual(ecrit(await parLeCoeur(avant, id, categorie('Santé'), retiree ? [autre] : [], automatisme), avant));
      // Aucune semblable présente ne reste sans sa catégorie (#985, « Constaté »).
      expect(pharmacies().find((o) => o.id === autre)!.state).toBe(retiree ? 'reconciled' : 'locked');
      expect(liveSubOperations(projet().subOperations).filter((s) => s.operationId === autre).map((s) => s.categoryId)).toEqual([categorie('Santé')]);
      if (!retiree) expect(message()).toBe(`1 opération classée dans « Santé ».${automatisme ? ` Automatisme enregistré : ${PHRASE_PHARMACIE}.` : ''}`);
      else expect(message()).toContain(`Automatisme enregistré : ${PHRASE_PHARMACIE}. Il a classé 1 autre opération.`);
    }
  });

  it('[niveau 2] point 3 — sans semblable : la phrase, un bouton sans case, et un message qui ne dit que l’automatisme', async () => {
    await ouvrirLesOperations();
    const avant = structuredClone(projet()) as Ledger;
    const id = nonTraitee('CARTE RESTAURANT EN FAMILLE').id;
    await ouvrirLaLigne(id);
    await choisir(categorie('Sorties'));
    expect(membres()).toHaveLength(0);
    expect(caseAutomatisme()).toBeUndefined();
    expect(t(proposition()!.querySelector('.phrase-automatisme'))).toBe(PHRASE_RESTAURANT);
    expect(t(bouton())).toBe('Enregistrer l’automatisme');
    const ecritAvant = fichier();
    await rendu();
    expect(fichier()).toBe(ecritAvant);
    await presser(bouton());
    expect(panneau()).toBeNull();
    expect(message()).toBe(`Automatisme enregistré : ${PHRASE_RESTAURANT}.`);
    expect(alive(projet().automations).length).toBe(alive(avant.automations).length + 1);
    expect(ecrit(projet(), avant)).toEqual(ecrit(await parLeCoeur(avant, id, categorie('Sorties'), [], true), avant));
  });

  it('[niveau 2] point 3 — sans semblable non traitée, les autres opérations que l’automatisme ferait changer se lisent, puis changent', async () => {
    await ouvrirInventees([['a', '2026-09-01', 'CARTE LIBRAIRIE INVENTEE', ''], ['b', '2026-09-02', 'CARTE LIBRAIRIE INVENTEE', '']]);
    // Classée par un automatisme retiré depuis, sans catégorie : le nouveau la reclasse.
    app.upsert('operations', { ...alive(projet().operations).find((o) => o.id === 'b')!, state: 'reconciled' });
    await rendu();
    await ouvrirLaLigne('a');
    await choisir('cat');
    expect(membres()).toHaveLength(0);
    expect(t(proposition()!.querySelector('.autres-classees'))).toMatch(/L’automatisme classe aussi, sans les verrouiller.*CARTE LIBRAIRIE INVENTEE.*→ Divers · classée automatiquement/);
    await presser(bouton());
    expect(message()).toMatch(/^Automatisme enregistré : .* Il a classé 1 autre opération\.$/);
    expect(liveSubOperations(projet().subOperations).filter((s) => s.operationId === 'b').map((s) => s.categoryId)).toEqual(['cat']);
  });

  it('[niveau 2] points 1 et 2 — sans groupe, rien ; un groupe sans automatisme, ni case ni phrase', async () => {
    await ouvrirInventees([['seule', '2026-09-03', '123456', ''], ['a', '2026-09-01', 'ACHAT ALPHA', 'DE: DUPONT'], ['b', '2026-09-02', 'REGLEMENT OMEGA', 'DE: DUPONT']]);
    const lue = readSimilarTo(projet(), 'seule');
    expect(lue.ok && lue.group).toBeNull();
    await ouvrirLaLigne('seule');
    await choisir('cat');
    expect(proposition()).toBeNull();
    await dansLePanneau('Enregistrer');
    expect(panneau()).toBeNull();
    await ouvrirLaLigne('a');
    await choisir('cat');
    expect(membres()).toHaveLength(1);
    expect(caseAutomatisme()).toBeUndefined();
    expect(proposition()!.querySelector('.phrase-automatisme')).toBeNull();
    // La semblable classée, il ne reste ni opération ni automatisme : rien ne se propose.
    await presser(bouton());
    await ouvrirLaLigne('b');
    await dansLePanneau('Enregistrer');
    expect(panneau()).toBeNull();
  });

  it('[niveau 0] points 2 et 5 — plusieurs semblables : leur nombre et leur total ; la retirée, sans la case, reste non traitée', async () => {
    const libelle = 'CARTE LIBRAIRIE INVENTEE';
    await ouvrirInventees([['a', '2026-09-01', libelle, ''], ['b', '2026-09-02', libelle, '', -2000], ['c', '2026-09-03', libelle, '', -3000], ['d', '2026-09-04', libelle, '', -4000]]);
    const avant = structuredClone(projet()) as Ledger;
    await ouvrirLaLigne('a');
    await choisir('cat');
    const lue = readSimilarTo(projet(), 'a');
    expect(t(proposition()!.querySelector('h3'))).toBe('Classer de même les 3 opérations semblables');
    expect(t(proposition()!.querySelector('.row .num'))).toMatch(/^[−-]90,00 €$/);
    expect(membres().map((m) => m.getAttribute('data-membre'))).toEqual(lue.ok && lue.operations.map((o) => o.operationId));
    expect(t(bouton())).toBe('Classer les 3 opérations');
    const retiree = membres()[0]!.getAttribute('data-membre')!;
    await retirer();
    expect(membres()[0]!.querySelector('.avant-apres')).toBeNull();
    expect(t(bouton())).toBe('Classer les 2 opérations');
    await presser(bouton());
    expect(message()).toBe('2 opérations classées dans « Divers ».');
    expect(alive(projet().operations).filter((o) => o.state !== 'locked').map((o) => [o.id, o.state])).toEqual([[retiree, 'untreated']]);
    expect(alive(projet().automations)).toHaveLength(0);
    expect(ecrit(projet(), avant)).toEqual(ecrit(await parLeCoeur(avant, 'a', 'cat', [retiree], false), avant));
  });

  it('[niveau 0] point 5 — des données changées depuis la proposition : rien n’est écrit, le message du cœur est montré', async () => {
    // Une autre écriture, que l'écran n'a pas relue : la semblable a changé de montant, puis elle est déjà classée.
    for (const [change, dit] of [[{ amount: -1 }, 'Les données ont changé depuis la proposition'], [{ state: 'locked' }, 'Les données ont changé depuis la proposition']] as const) {
      await ouvrirUnePharmacie();
      await choisir(categorie('Santé'));
      const autre = pharmacies().find((o) => o.id !== ouverte())!;
      app.store.upsert('operations', { ...autre, ...change });
      const avant = fichier();
      await presser(bouton());
      expect(fichier()).toBe(avant);
      expect(t(document.querySelector('main'))).toContain(dit);
      expect(message()).toBe('');
    }
  });

  it('[niveau 2] point 5 — le message du cœur est montré même quand plus rien ne se propose', async () => {
    await ouvrirInventees([['a', '2026-09-01', 'ACHAT ALPHA', 'DE: DUPONT'], ['b', '2026-09-02', 'REGLEMENT OMEGA', 'DE: DUPONT']]);
    await ouvrirLaLigne('a');
    await choisir('cat');
    app.store.upsert('operations', { ...alive(projet().operations).find((o) => o.id === 'b')!, state: 'locked' });
    await presser(bouton());
    // Le geste d'opérations désignées (#1054) : son refus est celui des données changées (#1023).
    expect(t(document.querySelector('main'))).toContain('Les données ont changé depuis la proposition');
  });

  it('[niveau 1] point 7 — 3 gestes pour garder l’automatisme sans semblable, 4 avec, les présentes classées du même geste', async () => {
    await ouvrirLeRestaurant(); // 1
    await choisir(categorie('Sorties')); // 2
    const n = alive(projet().automations).length;
    await presser(bouton()); // 3
    expect(alive(projet().automations)).toHaveLength(n + 1);
    await ouvrirUnePharmacie(); // 1, l'opération sous les yeux
    await choisir(categorie('Santé')); // 2
    await cocher(); // 3
    await presser(bouton()); // 4
    expect(pharmacies().map((o) => o.state)).toEqual(['locked', 'locked']);
    expect(alive(projet().automations)).toHaveLength(n + 1);
  });
});
