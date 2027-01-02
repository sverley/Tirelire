// @vitest-environment jsdom
/**
 * Harnais d'audit de #1054 — depuis le panneau d'une opération ou de plusieurs, l'automatisme garde ce que le geste a
 * modifié : l'application montée sous jsdom, sur l'exemple ; des données inventées pour ce qu'il ne montre pas (D108).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  alive,
  applyToOperations,
  liveSubOperations,
  validateOperationsAction,
  type AutomationAction,
  type Ledger,
  type Operation,
} from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, saisir, sortirDuGroupe, t, tous, toutesLesOperations, panneauDeSelection } from './ecran';

async function ouvrirLesOperations(): Promise<void> {
  await ouvrirLApplication();
  expect(await cliquer("Charger l'exemple")).toBe(true);
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
  await allerA('Opérations');
}
const ouvrirUnePharmacie = async () => {
  await ouvrirLesOperations();
  await sortirDuGroupe('CARTE PHARMACIE');
  return ouverte()!;
};
const panneau = () => panneauDeSelection();
const ouverte = () => tous<HTMLInputElement>('main [data-operation] > label.cocher input').find((c) => c.checked)?.closest('[data-operation]')?.getAttribute('data-operation');
const proposition = () => document.querySelector<HTMLElement>('main .semblables');
const membres = () => tous('main .semblables .membre');
const bouton = () => tous<HTMLButtonElement>('main .semblables > button').at(-1)!;
const caseAutomatisme = () => document.querySelector<HTMLInputElement>('main .semblables label.check input');
const effet = () => t(document.querySelector('main .effet-automatisme'));
const fichier = () => JSON.stringify(LEDGER_KEYS.map((k) => projet()[k]));
const message = () => t(document.querySelector('main .card.ok'));
const champ = (libelle: string) => [...panneau()!.querySelectorAll('label.f')].find((l) => t(l).startsWith(libelle))!.querySelector<HTMLInputElement | HTMLSelectElement>('input, select')!;
const dansLePanneau = (nom: string) => presser(tous<HTMLButtonElement>('button', panneau()!).find((b) => t(b) === nom)!);
const categorie = (nom: string) => alive(projet().categories).find((c) => c.name === nom)!.id;
const uneAutreTirelire = (categoryId: string) => alive(projet().tirelires).find((x) => x.id !== alive(projet().categories).find((c) => c.id === categoryId)!.tirelireId)!.id;
const operation = (id: string) => projet().operations.find((o) => o.id === id)!;
const partsDe = (id: string) => liveSubOperations(projet().subOperations).filter((s) => s.operationId === id);
const autrePharmacie = (id: string) => alive(projet().operations).find((o) => o.label === 'CARTE PHARMACIE' && o.state === 'untreated' && o.id !== id)!.id;
const automatisme = () => alive(projet().automations).at(-1)!;
const nouveaux = (avant: Ledger) => alive(projet().automations).filter((a) => !avant.automations.some((b) => b.id === a.id));
const renommer = async (libelle: string) => {
  await dansLePanneau('Renommer');
  await saisir(champ('Libellé') as HTMLInputElement, libelle);
  await dansLePanneau('Enregistrer');
};
const ponctuelle = () => presser([...panneau()!.querySelectorAll('label.check')].find((l) => t(l).startsWith('Dépense ponctuelle'))!.querySelector('input')!);

/** `appliquer-choix` sur une copie du fichier (I12). */
async function parLeCoeur(avant: Ledger, operationIds: string[], action: AutomationAction, withAutomation: boolean): Promise<Ledger> {
  const copie = await LedgerStore.create({ sqlJs: await initSqlJs() });
  for (const key of LEDGER_KEYS) for (const row of avant[key]) copie.upsert(key, row as never);
  for (const [key, v] of Object.entries(avant.settings)) if (key !== 'siteId') copie.setSetting(key as never, v as never);
  const demande = { operationIds, action, withAutomation };
  const vu = applyToOperations(copie.load(), demande);
  if (!vu.ok) throw new Error(vu.message);
  expect(validateOperationsAction(copie, demande, vu)).toMatchObject({ ok: true });
  return copie.load();
}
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

describe('#1054 — le geste d’une opération', () => {
  it('[niveau 2] points 1, 3, 5 — la catégorie seule : l’automatisme ne porte qu’elle, et son effet se lit case cochée', async () => {
    const id = await ouvrirUnePharmacie();
    const autre = autrePharmacie(id);
    await saisir(champ('Catégorie'), categorie('Courses'));
    const fige = fichier();
    expect(effet()).toBe('');
    await presser(caseAutomatisme()!);
    expect(effet()).toContain('Courses');
    expect(fichier(), 'rien ne s’écrit sans le bouton').toBe(fige);
    await presser(bouton());
    expect(operation(autre).state).toBe('locked');
    expect(automatisme().action).toEqual({ categoryId: categorie('Courses'), state: 'reconcile' });
    expect(message()).toContain('1 opération classée dans « Courses ».');
  });

  it('[niveau 1] I12 · points 1, 3, 5 — catégorie, tirelire, « Ponctuelle » et libellé, comme appliquer-choix', async () => {
    const id = await ouvrirUnePharmacie();
    const autre = autrePharmacie(id);
    await saisir(champ('Catégorie'), categorie('Courses'));
    const tirelire = uneAutreTirelire(categorie('Courses'));
    await saisir(champ('Tirelire'), tirelire);
    await ponctuelle();
    await renommer('Pharmacie du coin');
    expect(t(membres()[0]!.querySelector('.avant-apres'))).toContain('Pharmacie du coin');
    await presser(caseAutomatisme()!);
    for (const mot of ['Courses', 'dépense ponctuelle', 'libellé « Pharmacie du coin »', 'Classer']) expect(effet()).toContain(mot);
    const avant = structuredClone(projet());
    const ouvert = JSON.stringify(operation(id));
    await presser(bouton());
    const action = { categoryId: categorie('Courses'), tirelireId: tirelire, oneOff: true, userLabel: 'Pharmacie du coin' };
    expect(ecrit(projet(), avant)).toEqual(ecrit(await parLeCoeur(avant, [autre], { ...action, state: 'lock' }, true), avant));
    expect(automatisme().action).toEqual({ ...action, state: 'reconcile' });
    expect(operation(autre).userLabel).toBe('Pharmacie du coin');
    expect(JSON.stringify(operation(id)), 'l’opération ouverte n’est pas changée').toBe(ouvert);
  });

  it('[niveau 2] points 1, 3 — renommée avant l’ouverture : le libellé ne se donne pas', async () => {
    const id = await ouvrirUnePharmacie();
    const autre = autrePharmacie(id);
    await renommer('Pharmacie du coin');
    await dansLePanneau('Fermer');
    await toutesLesOperations();
    await presser(tous(`main [data-operation="${id}"] > button.label`)[0]!);
    expect(proposition()).toBeNull();
    await saisir(champ('Catégorie'), categorie('Courses'));
    await presser(caseAutomatisme()!);
    await presser(bouton());
    expect(operation(autre).userLabel).toBeUndefined();
    expect(automatisme().action).not.toHaveProperty('userLabel');
  });

  it('[niveau 2] points 3, 6 — seulement renommée : « Nommer », la semblable reste non traitée', async () => {
    const id = await ouvrirUnePharmacie();
    const autre = autrePharmacie(id);
    await renommer('Pharmacie du coin');
    expect(t(proposition()!.querySelector('h3'))).toBe('Nommer de même 1 opération semblable');
    expect(t(proposition()!.querySelector('label.check'))).toBe('Nommer de même les prochaines opérations semblables');
    expect(t(bouton())).toBe('Nommer l’opération');
    await presser(caseAutomatisme()!);
    expect(t(bouton())).toBe('Nommer l’opération et enregistrer l’automatisme');
    const avant = structuredClone(projet());
    await presser(bouton());
    expect(operation(autre)).toMatchObject({ userLabel: 'Pharmacie du coin', state: 'untreated' });
    expect(partsDe(autre)).toHaveLength(0);
    expect(automatisme().action).toEqual({ userLabel: 'Pharmacie du coin', state: 'none' });
    expect(ecrit(projet(), avant)).toEqual(ecrit(await parLeCoeur(avant, [autre], { userLabel: 'Pharmacie du coin', state: 'none' }, true), avant));
    expect(message()).toContain('1 opération nommée.');
  });

  it('[niveau 2] point 3 — ventilée en deux parts : la semblable reçoit la même ventilation', async () => {
    const id = await ouvrirUnePharmacie();
    const autre = autrePharmacie(id);
    await saisir(champ('Catégorie'), categorie('Santé'));
    await dansLePanneau('Ajouter une ligne');
    const selects = (debut: string) => [...panneau()!.querySelectorAll('label.f')].filter((l) => t(l).startsWith(debut)).map((l) => l.querySelector<HTMLSelectElement | HTMLInputElement>('select, input')!);
    await saisir(selects('Catégorie')[1]!, categorie('Courses'));
    await saisir(selects('Part')[1]!, 'percent');
    await saisir(selects('%')[0]!, '50');
    await dansLePanneau('Enregistrer');
    expect(partsDe(id)).toHaveLength(2);
    await presser(caseAutomatisme()!);
    await presser(bouton());
    expect(partsDe(autre).map((s) => [s.categoryId, s.share.kind])).toEqual(partsDe(id).map((s) => [s.categoryId, s.share.kind]));
    expect(automatisme().action.allocation).toHaveLength(2);
  });

  it('[niveau 2] points 3, 8 — une part fixe qui ne tient pas dans une semblable : refus du cœur, puis retirée', async () => {
    await ouvrirLApplication();
    app.store.upsert('accounts', { id: 'cc', name: 'Courant', kind: 'courant' } as Ledger['accounts'][number]);
    app.store.upsert('categories', { id: 'cat', name: 'Divers', nature: 'expense' } as Ledger['categories'][number]);
    for (const [id, date, amount] of [['a', '2026-09-01', -3000], ['b', '2026-09-08', -3000], ['c', '2026-09-15', -500]] as const)
      app.store.upsert('operations', { id, accountId: 'cc', date, label: 'CARTE LIBRAIRIE', amount, state: 'untreated', origin: 'imported' } as Operation);
    (app as unknown as { reload(): void }).reload();
    await allerA('Opérations');
    await toutesLesOperations();
    await presser(tous('main [data-operation="a"] > button.label')[0]!);
    await dansLePanneau('Ajouter une ligne');
    const selects = (debut: string) => [...panneau()!.querySelectorAll('label.f')].filter((l) => t(l).startsWith(debut)).map((l) => l.querySelector<HTMLSelectElement | HTMLInputElement>('select, input')!);
    await saisir(selects('Catégorie')[0]!, 'cat');
    await saisir(selects('Part')[1]!, 'fixed');
    await saisir(selects('Montant')[0]!, '-10,00');
    await dansLePanneau('Enregistrer');
    expect(t(proposition()!.querySelector('.err'))).not.toBe('');
    expect(bouton().disabled).toBe(true);
    const fige = fichier();
    const petite = membres().find((m) => m.getAttribute('data-membre') === 'c')!.querySelector<HTMLInputElement>('input')!;
    await presser(petite);
    expect(bouton().disabled).toBe(false);
    expect(fichier()).toBe(fige);
    // Toutes retirées, case décochée : le bouton n'écrit rien à l'opération ouverte.
    await presser(membres().find((m) => m.getAttribute('data-membre') === 'b')!.querySelector<HTMLInputElement>('input')!);
    expect(bouton().disabled).toBe(true);
  });

  it('[niveau 2] point 1 — une part avec renflouement : le geste ne donne rien', async () => {
    await ouvrirUnePharmacie();
    await saisir(champ('Catégorie'), categorie('Santé'));
    await saisir(champ('Tirelire'), alive(projet().tirelires)[0]!.id);
    expect(proposition()).not.toBeNull();
    await saisir(champ('Renflouement'), 'external');
    expect(proposition()).toBeNull();
  });
});

describe('#1054 — ce qui se montre et ce qui ne s’écrit pas', () => {
  it('[niveau 2] points 2, 6 — sans semblable : l’automatisme et son bouton seuls, l’opération ne change pas', async () => {
    await ouvrirLesOperations();
    const id = alive(projet().operations).find((o) => o.label === 'CARTE RESTAURANT EN FAMILLE' && o.state === 'untreated')!.id;
    await presser(tous(`main [data-operation="${id}"] > button.label`)[0]!);
    expect(proposition()).toBeNull();
    await renommer('Restaurant du coin');
    expect(membres()).toHaveLength(0);
    expect(caseAutomatisme()).toBeNull();
    expect(effet()).toContain('libellé « Restaurant du coin »');
    expect(t(bouton())).toBe('Enregistrer l’automatisme');
    const avant = structuredClone(projet());
    const ouvert = JSON.stringify(operation(id));
    await presser(bouton());
    expect(nouveaux(avant).map((a) => a.action)).toEqual([{ userLabel: 'Restaurant du coin', state: 'none' }]);
    expect(JSON.stringify(operation(id))).toBe(ouvert);
  });

  it('[niveau 2] point 5 — une semblable retirée, case cochée : l’automatisme la change, avant et après, libellé compris', async () => {
    await ouvrirUnePharmacie();
    await renommer('Pharmacie du coin');
    await presser(membres()[0]!.querySelector('input')!);
    expect(t(proposition()!.querySelector('.autres-classees'))).toBe('');
    await presser(caseAutomatisme()!);
    const autres = t(proposition()!.querySelector('.autres-classees'));
    expect(autres).toContain('L’automatisme nomme aussi');
    expect(autres).toContain('Pharmacie du coin');
    await presser(caseAutomatisme()!);
    expect(effet()).toBe('');
    expect(t(proposition()!.querySelector('.autres-classees'))).toBe('');
  });

  it('[niveau 0] I10 · point 8 — semblable décochée, case cochée, champ « Libellé » rempli, aperçu lu : rien ne s’écrit', async () => {
    const id = await ouvrirUnePharmacie();
    await saisir(champ('Catégorie'), categorie('Courses'));
    let fige = fichier();
    const semblable = () => membres()[0]!.querySelector('input')!;
    for (const geste of [semblable, semblable, () => caseAutomatisme()!]) {
      await presser(geste());
      expect(fichier()).toBe(fige);
    }
    await dansLePanneau('Fermer');
    await toutesLesOperations();
    await presser(tous(`main [data-operation="${id}"] > label.cocher input`)[0] ?? tous(`main [data-operation="${id}"] > button.label`)[0]!);
    await presser(tous(`main [data-operation="${autrePharmacie(id)}"] > label.cocher input`)[0]!);
    fige = fichier();
    await dansLePanneau('Renommer');
    await saisir(champ('Libellé') as HTMLInputElement, 'Pharmacie du coin');
    await presser(panneau()!.querySelector<HTMLInputElement>('.reunion label.check input')!);
    expect(fichier()).toBe(fige);
    expect(t(panneau()!.querySelector('.apercu-classement'))).toContain('Pharmacie du coin');
  });
});

describe('#1054 — plusieurs opérations', () => {
  const lesDeux = async () => {
    await ouvrirLesOperations();
    await presser(tous<HTMLButtonElement>('main .ligne-groupe').find((g) => t(g).includes('PHARMACIE'))!);
    return alive(projet().operations).filter((o) => o.label === 'CARTE PHARMACIE' && o.state === 'untreated').map((o) => o.id);
  };
  const appliquer = () => tous<HTMLButtonElement>('button', panneau()!).find((b) => t(b).startsWith('Appliquer à'))!;
  const garder = () => panneau()!.querySelector<HTMLInputElement>('.reunion label.check input')!;

  it('[niveau 1] I12 · points 4, 5 — le champ rempli est dans le geste ; fermé ou vide, l’automatisme n’en porte pas', async () => {
    const ids = await lesDeux();
    await saisir(champ('Catégorie'), categorie('Courses'));
    await dansLePanneau('Renommer');
    await saisir(champ('Libellé') as HTMLInputElement, '   ');
    await presser(garder());
    expect(effet()).not.toContain('libellé');
    const fige = fichier();
    await saisir(champ('Libellé') as HTMLInputElement, 'Pharmacie du coin');
    expect(t(panneau()!.querySelector('.apercu-classement .avant-apres'))).toContain('Pharmacie du coin');
    expect(effet()).toContain('libellé « Pharmacie du coin »');
    expect(fichier()).toBe(fige);
    const avant = structuredClone(projet());
    await presser(appliquer());
    const action = { categoryId: categorie('Courses'), userLabel: 'Pharmacie du coin', state: 'lock' as const };
    expect(ecrit(projet(), avant)).toEqual(ecrit(await parLeCoeur(avant, ids, action, true), avant));
    expect(nouveaux(avant)[0]!.action.userLabel).toBe('Pharmacie du coin');
  });

  it('[niveau 2] points 4, 6 — un libellé seul : « Nommer » ; « Renommer N » reste le geste qui ne verrouille pas', async () => {
    const ids = await lesDeux();
    await saisir(champ('Catégorie'), '');
    await dansLePanneau('Renommer');
    await saisir(champ('Libellé') as HTMLInputElement, 'Pharmacie du coin');
    expect(t(panneau()!.querySelector('.reunion label.check'))).toBe('Nommer de même les prochaines opérations semblables');
    await dansLePanneau(`Renommer ${ids.length} opérations`);
    expect(ids.map((id) => [operation(id).userLabel, operation(id).state])).toEqual(ids.map(() => ['Pharmacie du coin', 'untreated']));
    expect(t(panneau()!.querySelector('.reunion label.check'))).toBe('Classer de même les prochaines opérations semblables');
  });

  it('[niveau 2] point 4 — un geste qui ne changerait rien : le refus du cœur à la place de l’aperçu, bouton inactif', async () => {
    const ids = await lesDeux();
    await saisir(champ('Catégorie'), '');
    await dansLePanneau('Renommer');
    await saisir(champ('Libellé') as HTMLInputElement, 'Pharmacie du coin');
    await dansLePanneau(`Renommer ${ids.length} opérations`);
    await saisir(champ('État') as HTMLSelectElement, 'none');
    await dansLePanneau('Renommer');
    await saisir(champ('Libellé') as HTMLInputElement, 'Pharmacie du coin');
    expect(t(panneau()!.querySelector('form.plusieurs .apercu-refuse'))).toBe('Cette action ne changerait rien.');
    expect(panneau()!.querySelector('.apercu-classement')).toBeNull();
    expect(appliquer().disabled).toBe(true);
  });
});
