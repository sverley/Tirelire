// @vitest-environment jsdom
/**
 * #990 — les opérations non traitées semblables, réunies à l'écran Opérations : l'application montée sous jsdom, sur
 * l'exemple et son groupe « PHARMACIE » ; des données inventées pour ce que l'exemple ne montre pas (D108).
 */
import { describe, expect, it } from 'vitest';
import { alive, classifySimilarGroup, readSimilarGroups, emptyLedger, type Ledger, type Operation } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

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

describe('#990 — les semblables réunies à l’écran Opérations', () => {
  it('[niveau 4] point 1 — un groupe se lit en une ligne avec son compte, son nombre et son total ; les deux « CARTE PHARMACIE » n’ont plus leur ligne', async () => {
    await ouvrirLesOperations();
    expect(t(ligne())).toContain('Compte courant · 2 opérations semblables');
    expect(t(ligne()!.querySelector('.num'))).toMatch(/36,20/);
    expect(ligne()!.querySelector('input, .btn')).toBeNull();
    expect(lignesSeules('CARTE PHARMACIE')).toHaveLength(0);
    expect(tous('main [data-operation]').length).toBeGreaterThanOrEqual(3);
  });

  it('[niveau 4] point 1 — un critère de recherche, la période ou un autre affichage rendent la liste opération par opération', async () => {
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

  it('[niveau 4] points 2 et 3 — le panneau s’ouvre et se referme ; l’avant et l’après se montrent, et rien ne s’écrit', async () => {
    await ouvrirLesOperations();
    const avant = fichier();
    await presser(ligne()!);
    expect(t(panneau()!.querySelector('.titre-panneau'))).toBe('Classer « PHARMACIE » — 2 opérations semblables');
    expect(membres()).toHaveLength(2);
    expect(panneau()!.querySelector('select')!.value).toBe('');
    expect(caseAutomatisme().checked).toBe(false);
    expect(t(panneau())).toContain('Le libellé contient « CARTE PHARMACIE » · compte « Compte courant » · dépense');
    expect(primaire().disabled).toBe(true);
    await choisirCategorie(catSante());
    expect(primaire().disabled).toBe(false);
    expect(t(primaire())).toBe('Classer les 2 opérations');
    expect(t(membres()[0]!.querySelector('.avant-apres'))).toBe('sans catégorie · non traitée → Santé / Santé · verrouillée');
    await presser(membres()[0]!.querySelector<HTMLInputElement>('input')!);
    expect(t(primaire())).toBe('Classer l’opération');
    expect(membres()[0]!.querySelector('.avant-apres')).toBeNull();
    await presser(caseAutomatisme());
    expect(t(panneau()!.querySelector('.autres-classees'))).toMatch(/CARTE PHARMACIE.*→ Santé.*classée automatiquement/);
    expect(fichier()).toBe(avant);
    await presser(ligne()!);
    expect(panneau()).toBeNull();
    expect(fichier()).toBe(avant);
  });

  it('[niveau 4] point 4 — valider écrit ce que la commande écrirait, ferme le panneau et le dit', async () => {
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
    const groupe = readSimilarGroups(avant).find((e) => e.kind === 'group')!;
    const attendu = classifySimilarGroup(avant, { key: (groupe as { key: string }).key, categoryId: catSante(), withAutomation: true });
    expect(attendu.ok && attendu.classified.map((c) => c.operationId).sort()).toEqual(pharmacie().map((o) => o.id).sort());
  });

  it('[niveau 4] point 4 — une opération retirée, sans automatisme, reste non traitée et reprend sa ligne', async () => {
    await ouvrirLesOperations();
    await presser(ligne()!);
    await choisirCategorie(catSante());
    await presser(membres()[0]!.querySelector<HTMLInputElement>('input')!);
    await presser(primaire());
    expect(pharmacie().map((o) => o.state).sort()).toEqual(['locked', 'untreated']);
    expect(ligne()).toBeUndefined();
    expect(lignesSeules('CARTE PHARMACIE')).toHaveLength(1);
  });

  it('[niveau 4] points 2 et 5 — une opération du groupe ouvre son panneau, le même que depuis sa ligne, et le groupe se referme', async () => {
    await ouvrirLesOperations();
    await presser(ligne()!);
    await presser(membres()[0]!.querySelector<HTMLButtonElement>('.ouvrir-operation')!);
    expect(panneau()).toBeNull();
    const rangee = lignesSeules('CARTE PHARMACIE');
    expect(rangee).toHaveLength(1);
    const select = rangee[0]!.querySelector<HTMLSelectElement>('form.edit select')!;
    select.value = catSante();
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(pharmacie().filter((o) => o.state === 'locked')).toHaveLength(1);
    await presser(ligne() ?? rangee[0]!.querySelector<HTMLButtonElement>('button.label')!);
  });

  it('[niveau 4] point 4 — des données changées depuis la proposition : rien n’est écrit, le message du cœur est montré', async () => {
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

  it('[niveau 4] points 2 et 3 — un groupe sans automatisme ne montre ni case ni phrase ; tout retiré, le cœur refuse et le bouton ne se frappe pas', async () => {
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
    await choisirCategorie('cat');
    for (const m of membres()) await presser(m.querySelector<HTMLInputElement>('input')!);
    expect(t(panneau()!.querySelector('.err'))).toBe('Il ne reste aucune opération à classer.');
    expect(primaire().disabled).toBe(true);
  });

  it('[niveau 4] point 1 — une non traitée qui porte une question garde sa ligne sous celle de son groupe, ouvert ou fermé, et reste comptée', async () => {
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
