// @vitest-environment jsdom
/**
 * Harnais d'audit de #990 — les opérations non traitées semblables, réunies à l'écran Opérations : l'application montée
 * sous jsdom, sur l'exemple et son groupe « PHARMACIE » ; des données inventées pour ce que l'exemple ne montre pas (D108).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  alive,
  classifySimilarGroup,
  durationPeriods,
  emptyLedger,
  formatCents,
  readSimilarGroups,
  validateGroupClassification,
  type Ledger,
  type Operation,
} from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, t, tous, panneauDeSelection } from './ecran';

async function ouvrirLesOperations(): Promise<void> {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
  await allerA('Opérations');
}

const ligne = () => tous<HTMLButtonElement>('main .ligne-groupe').find((x) => t(x).includes('PHARMACIE'));
const panneau = () => document.querySelector<HTMLFormElement>('main .panneau-groupe');
const primaire = () => panneau()!.querySelector<HTMLButtonElement>('button[type="submit"]')!;
const lignesSeules = (libelle: string) => tous('main [data-operation]').filter((r) => t(r.querySelector('button.label strong')) === libelle);
const pharmacie = () => alive(projet().operations).filter((o) => o.label === 'CARTE PHARMACIE' && o.date >= '2026-09-01');
const catSante = () => alive(projet().categories).find((c) => c.name === 'Santé')!.id;

async function choisirCategorie(id: string): Promise<void> {
  const s = panneau()!.querySelector('select')!;
  s.value = id;
  s.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}
const caseAutomatisme = () => [...panneau()!.querySelectorAll('label.check')].find((l) => t(l).includes('prochaines'))!.querySelector('input')!;
const membres = () => tous('main .panneau-groupe .membre');
const fichier = () => JSON.stringify([projet().operations, projet().subOperations, projet().automations]);

/** Ce que le même geste du cœur (`classer-semblables`) laisse sur une copie du fichier d'avant. */
async function parLeCoeur(avant: Ledger, choix: { excluded?: string[]; withAutomation: boolean }): Promise<Ledger> {
  const copie = await LedgerStore.create({ sqlJs: await initSqlJs() });
  for (const key of LEDGER_KEYS) for (const row of avant[key]) copie.upsert(key, row as never);
  for (const [key, v] of Object.entries(avant.settings)) if (key !== 'siteId') copie.setSetting(key as never, v as never);
  const groupe = readSimilarGroups(copie.load()).find((e) => e.kind === 'group') as { key: string };
  const demande = { key: groupe.key, categoryId: catSante(), ...choix };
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

/** La liste, dans son ordre : la clé d'un groupe ou l'identifiant d'une ligne. */
const ordre = () => tous('main .card > .ligne-groupe, main .card > [data-operation]').map((x) => x.getAttribute('data-groupe') ?? x.getAttribute('data-operation'));
const boutonPrincipal = (texte: string) => tous<HTMLButtonElement>('main button').find((b) => t(b).startsWith(texte))!;

describe('#990 — les semblables réunies à l’écran Opérations', () => {
  it('[niveau 2] point 1 — un groupe se lit en une ligne avec son compte, son nombre et son total ; les deux « CARTE PHARMACIE » n’ont plus leur ligne', async () => {
    await ouvrirLesOperations();
    expect(t(ligne())).toContain('Compte courant · 2 opérations semblables');
    expect(t(ligne()!.querySelector('.num'))).toMatch(/36,20/);
    expect(ligne()!.querySelector('input, .btn')).toBeNull();
    expect(lignesSeules('CARTE PHARMACIE')).toHaveLength(0);
    expect(t(ligne()!.querySelector('.num'))).toBe(t({ textContent: formatCents(-3620) } as Element));
    // Dans l'ordre de la lecture du cœur : le groupe à la place de sa première opération, puis les trois seules.
    const lecture = readSimilarGroups(projet()).map((e) => (e.kind === 'group' ? e.key : (e.operation as unknown as { operationId: string }).operationId));
    expect(lecture).toHaveLength(4);
    expect(ordre()).toEqual(lecture);
  });

  it('[niveau 2] point 1 — la restriction du Bilan rend la liste opération par opération, même sur « Non traitées »', async () => {
    await ouvrirLApplication();
    expect(await cliquer('Charger l\'exemple')).toBe(true);
    await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
    await allerA('Opérations');
    expect(ligne()).toBeDefined();
    // La restriction posée sous le filtre « Non traitées », que l'écran porte à l'ouverture.
    app.nonClassees = { sign: -1, periods: durationPeriods(app.ledger, app.asOf, { all: true }) };
    await rendu();
    expect(ligne()).toBeUndefined();
    expect(lignesSeules('CARTE PHARMACIE')).toHaveLength(2);
    await presser(boutonPrincipal('Ôter cette restriction'));
    expect(ligne()).toBeDefined();
  });

  it('[niveau 2] point 8 — les compteurs de la recherche portent sur les mêmes opérations, groupées ou non', async () => {
    await ouvrirLesOperations();
    expect(t(boutonPrincipal('Actions sur'))).toBe('Actions sur la recherche (5)');
    expect(t(boutonPrincipal('Tout cocher'))).toBe('Tout cocher (5)');
    expect(t(document.querySelector('main'))).not.toContain('de plus');
  });

  it('[niveau 2] point 1 — un critère de recherche, la période ou un autre affichage rendent la liste opération par opération', async () => {
    await ouvrirLesOperations();
    const champ = tous<HTMLInputElement>('main input[placeholder="SUPERMARCHE"]')[0]!;
    champ.value = 'PHARMACIE';
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    await rendu();
    expect(ligne()).toBeUndefined();
    expect(lignesSeules('CARTE PHARMACIE')).toHaveLength(2);
    champ.value = '';
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    await rendu();
    expect(ligne()).toBeDefined();
    const filtre = tous<HTMLSelectElement>('main select').find((s) => [...s.options].some((o) => t(o) === 'Non traitées'))!;
    filtre.value = 'all';
    filtre.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(ligne()).toBeUndefined();
    filtre.value = 'untreated';
    filtre.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    await presser(tous<HTMLInputElement>('main label.btn input[type="checkbox"]')[0]!);
    expect(ligne()).toBeUndefined();
  });

  it('[niveau 0] points 2 et 3 — ouvrir, choisir, retirer, cocher, refermer : rien n’est écrit', async () => {
    await ouvrirLesOperations();
    const avant = fichier();
    await presser(ligne()!);
    await choisirCategorie(catSante());
    await presser(membres()[0]!.querySelector<HTMLInputElement>('input')!);
    await presser(caseAutomatisme());
    expect(fichier()).toBe(avant);
    await presser(boutonPrincipal('Fermer'));
    expect(panneau()).toBeNull();
    expect(fichier()).toBe(avant);
    await presser(ligne()!);
    await presser(ligne()!);
    expect(panneau()).toBeNull();
    expect(fichier()).toBe(avant);
  });

  it('[niveau 2] points 2 et 3 — le panneau : titre, opérations retirables, case en clair, avant et après, les autres', async () => {
    await ouvrirLesOperations();
    await presser(ligne()!);
    expect(t(panneau()!.querySelector('.titre-panneau'))).toBe('Classer « PHARMACIE » — 2 opérations semblables');
    expect(membres()).toHaveLength(2);
    for (const m of membres()) expect(m.querySelector<HTMLInputElement>('input')!.checked).toBe(true);
    expect(t(membres()[0])).toContain('CARTE PHARMACIE');
    expect(t(panneau()!.querySelector('select option'))).toBe('—');
    expect(caseAutomatisme().checked).toBe(false);
    expect(t(panneau())).toContain('Le libellé contient « CARTE PHARMACIE » · compte « Compte courant » · dépense');
    expect(t(primaire())).toBe('Classer les 2 opérations');
    // Sans catégorie choisie, le geste ne se frappe pas.
    await choisirCategorie('');
    expect(t(primaire())).toBe('Classer les 2 opérations');
    expect(primaire().disabled).toBe(true);
    await choisirCategorie(catSante());
    expect(primaire().disabled).toBe(false);
    // Catégorie, tirelire du même nom sur l'exemple, puis l'état, sur la ligne de chaque opération classée.
    for (const m of membres()) expect(t(m.querySelector('.avant-apres'))).toBe('sans catégorie · non traitée → Santé / Santé · verrouillée');
    const retirer = () => membres()[0]!.querySelector<HTMLInputElement>('input')!;
    await presser(retirer());
    expect(t(primaire())).toBe('Classer l’opération');
    expect(membres()[0]!.querySelector('.avant-apres')).toBeNull();
    await presser(retirer());
    expect(t(primaire())).toBe('Classer les 2 opérations');
    await presser(retirer());
    expect(panneau()!.querySelector('.autres-classees')).toBeNull();
    await presser(caseAutomatisme());
    expect(t(panneau()!.querySelector('.autres-classees h3'))).toBe('L’automatisme classe aussi, sans les verrouiller');
    expect(t(panneau()!.querySelector('.autres-classees'))).toMatch(/CARTE PHARMACIE.*→ Santé.*classée automatiquement/);
    expect(t(panneau()!.querySelector('.titre-panneau'))).toBe('Classer « PHARMACIE » — 2 opérations semblables');
  });

  it('[niveau 2] point 2 — un seul panneau à la fois, celui d’un groupe ou celui d’une opération', async () => {
    await ouvrirLesOperations();
    const seule = () => tous('main .card > [data-operation]')[0]!;
    await presser(seule().querySelector<HTMLButtonElement>('button.label')!);
    expect(panneauDeSelection()).not.toBeNull();
    await presser(ligne()!);
    expect(panneau()).not.toBeNull();
    expect(panneauDeSelection()).toBeNull();
    await presser(seule().querySelector<HTMLButtonElement>('button.label')!);
    expect(panneau()).toBeNull();
    expect(panneauDeSelection()).not.toBeNull();
  });

  it('[niveau 0] point 4 — valider écrit ce que la commande écrirait, ferme le panneau et le dit', async () => {
    await ouvrirLesOperations();
    const avant = structuredClone(projet()) as Ledger;
    await presser(ligne()!);
    await choisirCategorie(catSante());
    await presser(caseAutomatisme());
    await presser(primaire());
    expect(panneau()).toBeNull();
    expect(ligne()).toBeUndefined();
    expect(pharmacie().map((o) => o.state)).toEqual(['locked', 'locked']);
    expect(alive(projet().automations).length).toBe(alive(avant.automations).length + 1);
    expect(t(document.querySelector('main'))).toContain('2 opérations classées dans « Santé ». Automatisme enregistré : Le libellé contient « CARTE PHARMACIE » · compte « Compte courant » · dépense.');
    expect(ecrit(projet(), avant)).toEqual(ecrit(await parLeCoeur(avant, { withAutomation: true }), avant));
  });

  it('[niveau 0] point 4 — une opération retirée, sans automatisme, reste non traitée et reprend sa ligne', async () => {
    await ouvrirLesOperations();
    const avant = structuredClone(projet()) as Ledger;
    await presser(ligne()!);
    await choisirCategorie(catSante());
    const groupeAvant = readSimilarGroups(avant).find((e) => e.kind === 'group') as { operations: { operationId: string }[] };
    await presser(membres()[0]!.querySelector<HTMLInputElement>('input')!);
    await presser(primaire());
    expect(pharmacie().map((o) => o.state).sort()).toEqual(['locked', 'untreated']);
    expect(ligne()).toBeUndefined();
    expect(lignesSeules('CARTE PHARMACIE')).toHaveLength(1);
    const exclue = pharmacie().find((o) => o.state === 'untreated')!.id;
    expect(groupeAvant.operations[0]!.operationId).toBe(exclue);
    expect(ecrit(projet(), avant)).toEqual(ecrit(await parLeCoeur(avant, { excluded: [exclue], withAutomation: false }), avant));
  });

  it('[niveau 2] point 4 — le message dit aussi combien d’autres opérations l’automatisme a classées', async () => {
    await ouvrirLesOperations();
    await presser(ligne()!);
    await choisirCategorie(catSante());
    await presser(membres()[0]!.querySelector<HTMLInputElement>('input')!);
    await presser(caseAutomatisme());
    const autres = panneau()!.querySelectorAll('.autres-classees .row').length;
    expect(autres).toBeGreaterThan(0);
    await presser(primaire());
    expect(t(document.querySelector('main'))).toContain('1 opération classée dans « Santé ». Automatisme enregistré :');
    expect(t(document.querySelector('main'))).toContain(autres > 1 ? `Il a classé ${autres} autres opérations.` : 'Il a classé 1 autre opération.');
  });

  it('[niveau 1] point 5 (I6) — tout le groupe en 3 gestes, avec l’automatisme en 4 ; la sous-catégorie est dans la même liste', async () => {
    for (const avecAutomatisme of [false, true]) {
      await ouvrirLesOperations();
      const automatismes = alive(projet().automations).length;
      await presser(ligne()!); // 1
      const sous = alive(projet().categories).find((c) => c.parentId && c.nature === 'expense')!;
      expect([...panneau()!.querySelectorAll('select option')].map((o) => (o as HTMLOptionElement).value)).toContain(sous.id);
      await choisirCategorie(sous.id); // 2
      if (avecAutomatisme) await presser(caseAutomatisme()); // en plus
      await presser(primaire()); // 3
      expect(pharmacie().map((o) => o.state)).toEqual(['locked', 'locked']);
      expect(alive(projet().automations).length).toBe(automatismes + (avecAutomatisme ? 1 : 0));
    }
  });

  it('[niveau 1] points 2 et 5 (I6) — une opération du groupe ouvre son panneau, le même que depuis sa ligne, et le groupe se referme', async () => {
    await ouvrirLesOperations();
    await presser(ligne()!);
    await presser(membres()[0]!.querySelector<HTMLButtonElement>('.ouvrir-operation')!);
    expect(panneau()).toBeNull();
    const rangee = lignesSeules('CARTE PHARMACIE');
    expect(rangee).toHaveLength(1);
    // Sa ligne est sous celle du groupe, seule sélectionnée ; son panneau porte « Rapprocher d’une opération prévue » (#1024, points 1 et 4).
    expect(ligne()!.nextElementSibling).toBe(rangee[0]);
    expect(rangee[0]!.querySelector<HTMLInputElement>('label.cocher input')!.checked).toBe(true);
    expect(tous('h3', panneauDeSelection()!).map(t)).toContain('Rapprocher d’une opération prévue');
    const select = panneauDeSelection()!.querySelector<HTMLSelectElement>('form.edit select')!;
    select.value = catSante();
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(pharmacie().filter((o) => o.state === 'locked')).toHaveLength(1);
    expect(pharmacie().filter((o) => o.state === 'untreated')).toHaveLength(1);
  });

  it('[niveau 0] point 4 — des données changées depuis la proposition : rien n’est écrit, le message du cœur est montré', async () => {
    await ouvrirLesOperations();
    await presser(ligne()!);
    await choisirCategorie(catSante());
    // Une autre écriture, que l'écran n'a pas relue.
    const autre = pharmacie()[0]!;
    app.store.upsert('operations', { ...autre, state: 'locked' } satisfies Operation);
    await presser(primaire());
    expect(pharmacie().filter((o) => o.state === 'locked')).toHaveLength(1);
    expect(t(document.querySelector('main'))).toContain('Les données ont changé depuis la proposition');
  });

  it('[niveau 2] points 2 et 3 — un groupe sans automatisme ne montre ni case ni phrase ; sans catégorie proposée, la liste s’ouvre sur « — » ; tout retiré, le cœur refuse et le bouton ne se frappe pas', async () => {
    await ouvrirLApplication();
    const base = emptyLedger();
    app.store.upsert('accounts', { ...base.accounts[0], id: 'cc', name: 'Courant', kind: 'courant' } as Ledger['accounts'][number]);
    app.store.upsert('categories', { id: 'cat', name: 'Divers', nature: 'expense' } as Ledger['categories'][number]);
    for (const [id, label, date] of [['a', 'ACHAT ALPHA', '2026-09-01'], ['b', 'REGLEMENT OMEGA', '2026-09-02']] as const)
      app.store.upsert('operations', { id, accountId: 'cc', date, label, details: 'DE: DUPONT', amount: -1000, state: 'untreated', origin: 'imported' } as Operation);
    (app as unknown as { reload(): void }).reload();
    await allerA('Opérations');
    const g = readSimilarGroups(projet()).find((e) => e.kind === 'group');
    expect(g && g.kind === 'group' && g.automation).toBeNull();
    await presser(tous<HTMLButtonElement>('main .ligne-groupe')[0]!);
    expect(t(panneau())).not.toContain('prochaines opérations');
    expect(panneau()!.querySelector('select')!.value).toBe('');
    expect(t(primaire())).toBe('Classer les 2 opérations');
    expect(primaire().disabled).toBe(true);
    await choisirCategorie('cat');
    for (const m of membres()) await presser(m.querySelector<HTMLInputElement>('input')!);
    expect(t(panneau()!.querySelector('.err'))).toBe('Il ne reste aucune opération à classer.');
    expect(primaire().disabled).toBe(true);
  });

  it('[niveau 2] point 1 — une non traitée qui porte une question garde sa ligne sous celle de son groupe, ouvert ou fermé, et reste comptée', async () => {
    await ouvrirLApplication();
    expect(await cliquer('Charger l\'exemple')).toBe(true);
    await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
    for (const [id, date, label] of [['op-a', '2026-09-02', 'CARTE EPICERIE TEMOIN'], ['op-b', '2026-09-04', 'CB EPICERIE TEMOIN']] as const)
      app.store.upsert('operations', { id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: label, details: 'DE: EPICERIE TEMOIN', amount: -5420, state: 'untreated' } as Operation);
    (app as unknown as { reload(): void }).reload();
    await allerA('Opérations');
    const groupe = () => tous<HTMLButtonElement>('main .ligne-groupe').find((x) => t(x).includes('EPICERIE TEMOIN'))!;
    const sousLeGroupe = () => {
      const liste = [...groupe().parentElement!.children];
      const suite = liste.slice(liste.indexOf(groupe()) + 1).filter((x) => !x.classList.contains('panneau-groupe'));
      return suite.slice(0, 2).map((x) => x.getAttribute('data-operation')).sort();
    };
    expect(t(groupe())).toContain('2 opérations semblables');
    expect(sousLeGroupe()).toEqual(['op-a', 'op-b']);
    expect(tous('main .proposition-meme')).toHaveLength(2);
    await presser(groupe());
    expect(membres()).toHaveLength(2);
    expect(sousLeGroupe()).toEqual(['op-a', 'op-b']);
  });
});
