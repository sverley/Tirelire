// @vitest-environment jsdom
/**
 * Tests du codeur de #81 : le panneau d'une opération écrit au clic ; les panneaux de composition gardent
 * « Enregistrer ». L'application est montée sous jsdom (`ecran.ts`) sur l'exemple (D84) ; la base écrite se
 * relit dans le dépôt, et se compare à ce que le cœur écrit par « Enregistrer » (`saveDivision`).
 */
import { describe, expect, it } from 'vitest';
import { alive, liveSubOperations, saveDivision, suggestPattern, type Ledger, type SubOperation, type SubOperationDraft } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ecran, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

async function ouvrirLExemple(): Promise<void> {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.accounts).some((a) => a.name === 'Livret A'), 'l’exemple');
  await rendu();
}

const panneau = () => document.querySelector('form.edit') as HTMLFormElement | null;
const texte = () => t(panneau());
const grilles = () => tous('form.edit .grid');
const lignes = () => tous('main .card .row').filter((x) => x.querySelector(':scope > label.cocher'));
const ligne = (libelle: string) => lignes().find((x) => t(x.querySelector(':scope > button.label strong')) === libelle);
const resume = (libelle: string) => t(ligne(libelle)?.querySelector(':scope > button.label .sub'));

async function filtre(nom: 'Toutes' | 'Non traitées'): Promise<void> {
  const s = tous<HTMLSelectElement>('main select').find((x) => [...x.options].some((o) => t(o) === 'Non traitées'))!;
  await saisir(s, [...s.options].find((o) => t(o) === nom)!.value);
}

/** Ouvre la première dépense non traitée et rend son libellé. */
async function ouvrirUneDepense(): Promise<string> {
  await allerA('Opérations');
  await filtre('Toutes');
  const r = lignes().find((x) => !x.querySelector(':scope > .num.pos'))!;
  const libelle = t(r.querySelector(':scope > button.label strong'));
  const ouvrir = () => presser(ligne(libelle)!.querySelector<HTMLButtonElement>(':scope > button.label')!);
  await ouvrir();
  if (t(panneau()).includes('Tout remettre à zéro')) {
    await bouton('Tout remettre à zéro');
    await ouvrir();
  }
  return libelle;
}

const liste = (i: number, debut: string) => tous('label', grilles()[i]!).find((x) => t(x).startsWith(debut))?.querySelector('select') as HTMLSelectElement;

async function choisir(i: number, debut: string, choix: string | number): Promise<string> {
  const s = liste(i, debut);
  const o = typeof choix === 'number' ? s.options[choix]! : [...s.options].find((x) => t(x) === choix)!;
  await saisir(s, o.value);
  return o.value;
}

async function bouton(nom: string, n = 0): Promise<void> {
  const b = tous<HTMLButtonElement>('form.edit button').filter((x) => t(x) === nom)[n];
  if (!b) throw new Error(`bouton « ${nom} » introuvable : ${texte()}`);
  await presser(b);
}

async function cocher(debut: string): Promise<void> {
  await presser(tous('form.edit label').find((x) => t(x).startsWith(debut))!.querySelector('input')!);
}

const etat = (libelle: string) => {
  const p = projet();
  const op = alive(p.operations).find((o) => o.label === libelle)!;
  return { op, subs: liveSubOperations(p.subOperations).filter((s) => s.operationId === op.id), automatismes: alive(p.automations) };
};
const forme = (s: SubOperation) => [s.parentId, s.categoryId, s.tirelireId, s.share, s.replenishment, s.date];

/** Les sous-opérations que « Enregistrer » écrit sur ce projet-ci, pour ces parts. */
function parEnregistrer(avant: Ledger, operationId: string, drafts: SubOperationDraft[], oneOff: boolean, level?: string) {
  const r = saveDivision(avant, operationId, drafts, { oneOff, ...(level ? { level } : {}) });
  if (!r.ok) throw new Error(r.message);
  return r.ecriture.subOperations.map(forme);
}

describe('[niveau 4] #81 · le panneau d’une opération écrit au clic', () => {
  it('[niveau 4] points 1 et 2 — chaque choix fermé écrit la division montrée, comme « Enregistrer », à un et deux niveaux ; le panneau reste ouvert', async () => {
    await ouvrirLExemple();
    const libelle = await ouvrirUneDepense();
    const avant = projet();
    const { op } = etat(libelle);
    const categorie = await choisir(0, 'Catégorie', 1);
    let lu = etat(libelle);
    expect(lu.op.state).toBe('locked');
    const tirelire = lu.subs[0]!.tirelireId;
    expect(lu.subs.map(forme)).toEqual(parEnregistrer(avant, op.id, [{ categoryId: categorie, ...(tirelire ? { tirelireId: tirelire } : {}), share: { kind: 'variable' } }], false));
    expect(panneau()).not.toBeNull();
    expect(resume(libelle)).toContain('verrouillée');
    expect(texte()).toContain('Diviser');
    // Le même choix refait garde les mêmes lignes ; « — » réécrit.
    const id = lu.subs[0]!.id;
    await choisir(0, 'Catégorie', '—');
    lu = etat(libelle);
    expect(lu.subs.map((s) => [s.id, s.categoryId])).toEqual([[id, undefined]]);
    // Tirelire, renflouement, case « Dépense ponctuelle ».
    const e = await choisir(0, 'Tirelire', 2);
    expect(etat(libelle).subs[0]!.tirelireId).toBe(e);
    await choisir(0, 'Renflouement', 'Repris ailleurs chez nous');
    expect(etat(libelle).subs[0]!.replenishment).toBe('internal');
    await cocher('Dépense ponctuelle');
    expect(etat(libelle).op.oneOff).toBe(true);
    await cocher('Dépense ponctuelle');
    expect(etat(libelle).op.oneOff).toBeUndefined();
    // Un niveau plus bas : un choix, puis « Ajouter une ligne » et son premier choix, puis « Retirer ».
    await bouton('Diviser');
    await choisir(0, 'Catégorie', 1);
    expect(etat(libelle).subs.filter((s) => s.parentId === id)).toHaveLength(1);
    await bouton('Ajouter une ligne');
    expect(etat(libelle).subs.filter((s) => s.parentId === id)).toHaveLength(1);
    await choisir(1, 'Catégorie', 2);
    expect(etat(libelle).subs.filter((s) => s.parentId === id).map((s) => s.share.kind)).toEqual(['variable', 'fixed']);
    expect(tous('form.edit button').filter((b) => t(b) === 'Diviser')).toHaveLength(2);
    await bouton('Retirer', 1);
    expect(etat(libelle).subs.filter((s) => s.parentId === id)).toHaveLength(1);
    expect(texte()).toContain('Vous divisez cette part');
    await bouton('Remonter d’un niveau');
    await bouton('Tout remettre à zéro');
    lu = etat(libelle);
    expect([lu.op.state, lu.subs]).toEqual(['untreated', []]);
  });

  it('[niveau 4] points 3, 4 et 6 — forme à valeur, ajout de ligne et champs libres n’écrivent pas ; un clic refusé n’écrit rien ; « Fermer » non plus', async () => {
    await ouvrirLExemple();
    const libelle = await ouvrirUneDepense();
    const vierge = JSON.stringify(etat(libelle));
    await choisir(0, 'Part', 'Montant fixe');
    await choisir(0, 'Part', 'Pourcentage');
    await saisir(grilles()[0]!.querySelector('input')!, '50');
    await bouton('Ajouter une ligne');
    const libre = tous('form.edit label').find((x) => t(x).startsWith('Nouvelle catégorie'))!.querySelector('input')!;
    await saisir(libre, 'Inventée');
    expect(JSON.stringify(etat(libelle))).toBe(vierge);
    await bouton('Fermer');
    expect(JSON.stringify(etat(libelle))).toBe(vierge);

    // Un montant tapé s'écrit au choix suivant ; une seconde part « Le reste » est refusée.
    await ouvrirUneDepense();
    await choisir(0, 'Catégorie', 1);
    await bouton('Ajouter une ligne');
    await saisir(grilles()[1]!.querySelector('input')!, '-1,00');
    await choisir(1, 'Catégorie', 2);
    expect(etat(libelle).subs[1]!.share).toEqual({ kind: 'fixed', amount: -100 });
    const ecrit = JSON.stringify(etat(libelle));
    await choisir(1, 'Part', 'Le reste');
    expect(texte()).toContain('Une seule part variable par division.');
    expect(JSON.stringify(etat(libelle))).toBe(ecrit);
    await bouton('Diviser');
    expect(texte()).toContain('Enregistrez d’abord');
  });

  it('[niveau 4] point 5 — la case crée l’automatisme, qui suit la première ligne et son motif, et disparaît décochée', async () => {
    await ouvrirLExemple();
    const libelle = await ouvrirUneDepense();
    const n = etat(libelle).automatismes.length;
    const nouveaux = () => etat(libelle).automatismes.filter((a) => !connus.has(a.id));
    const connus = new Set(etat(libelle).automatismes.map((a) => a.id));
    expect(texte()).not.toContain('Créer un automatisme');
    const premiere = await choisir(0, 'Catégorie', 1);
    await cocher('Créer un automatisme');
    expect(nouveaux()).toHaveLength(1);
    const regle = nouveaux()[0]!;
    expect(regle.selection).toEqual({ labelPattern: suggestPattern(etat(libelle).op) });
    expect(regle.action).toMatchObject({ state: 'reconcile', categoryId: premiere });
    expect(etat(libelle).automatismes.every((a) => a.id === regle.id || a.rank < regle.rank)).toBe(true);
    const seconde = await choisir(0, 'Catégorie', 2);
    expect(nouveaux().map((a) => [a.id, a.action.categoryId])).toEqual([[regle.id, seconde]]);
    const motif = tous('form.edit label').find((x) => t(x).startsWith('Motif'))!.querySelector('input')!;
    await saisir(motif, 'corrige');
    expect(nouveaux()[0]!.selection.labelPattern).not.toBe('corrige');
    await bouton('Enregistrer');
    expect(panneau()).toBeNull();
    expect(nouveaux().map((a) => [a.id, a.selection.labelPattern])).toEqual([[regle.id, 'corrige']]);
    expect(etat(libelle).automatismes).toHaveLength(n + 1);

    await filtre('Toutes');
    await presser(ligne(libelle)!.querySelector<HTMLButtonElement>(':scope > button.label')!);
    await cocher('Créer un automatisme');
    expect(etat(libelle).automatismes).toHaveLength(n + 2);
    await cocher('Créer un automatisme');
    expect(etat(libelle).automatismes).toHaveLength(n + 1);
  });
});

/** Change chaque liste du panneau ouvert, puis le ferme par ce bouton : rien ne doit s'être écrit. */
async function changerEtRenoncer(quoi: string, fermer: string): Promise<void> {
  const formulaire = () => tous<HTMLFormElement>('form.edit').filter((f) => tous('button', f).some((b) => t(b) === fermer)).at(-1);
  expect(formulaire(), `${quoi} : pas de panneau`).toBeDefined();
  const avant = JSON.stringify(projet());
  let changees = 0;
  for (let i = 0; i < tous('select', formulaire()!).length; i++) {
    const s = tous<HTMLSelectElement>('select', formulaire()!)[i]!;
    const autre = [...s.options].find((o) => o.value !== s.value);
    if (!autre) continue;
    await saisir(s, autre.value);
    changees++;
  }
  expect(changees, `${quoi} : aucune liste changée`).toBeGreaterThan(0);
  const b = tous<HTMLButtonElement>('button', formulaire()!).find((x) => t(x) === fermer);
  expect(b, `${quoi} : pas de « ${fermer} »`).toBeDefined();
  await presser(b!);
  expect(JSON.stringify(projet()), `${quoi} : quelque chose s’est écrit`).toBe(avant);
}

const premierBouton = async (nom: string | RegExp) => {
  const b = tous<HTMLButtonElement>('main button').find((x) => (typeof nom === 'string' ? t(x) === nom : nom.test(t(x))));
  if (!b) throw new Error(`bouton ${String(nom)} introuvable`);
  await presser(b);
};

describe('[niveau 4] #81 · les panneaux de composition sont inchangés', () => {
  it('[niveau 4] point 8 — compte, tirelire, besoin, catégorie, flux prévu et Saisie : changer une liste puis renoncer n’écrit rien', async () => {
    await ouvrirLExemple();
    await allerA('Plus');
    expect(await cliquer('Comptes')).toBe(true);
    for (let i = 0; ; i++) {
      await presser(tous<HTMLButtonElement>('main button').filter((x) => t(x) === 'Modifier')[i]!);
      if (tous('form.edit.attached select').length) break;
    }
    await changerEtRenoncer('modifier un compte', 'Annuler');
    await ecran('Tirelires');
    await premierBouton('Ajouter une tirelire');
    await changerEtRenoncer('ajouter une tirelire', 'Annuler');
    await premierBouton('Modifier');
    await changerEtRenoncer('modifier un besoin ou une tirelire', 'Annuler');
    await premierBouton('Ajouter un besoin d\'un autre type');
    await changerEtRenoncer('ajouter un besoin', 'Annuler');
    await ecran('Catégories');
    await premierBouton(/^Ajouter une catégorie de/);
    await changerEtRenoncer('ajouter une catégorie', 'Annuler');
    await premierBouton('Modifier');
    await changerEtRenoncer('modifier une catégorie', 'Annuler');
    await ecran('Flux prévus');
    await premierBouton('Ajouter une échéance ou un virement');
    await changerEtRenoncer('ajouter un flux prévu', 'Annuler');
    await premierBouton('Modifier');
    await changerEtRenoncer('modifier un flux prévu', 'Annuler');
    await ecran('Saisie manuelle');
    await premierBouton('Saisir une opération');
    await changerEtRenoncer('la saisie', 'Annuler');
    await premierBouton('Modifier');
    await changerEtRenoncer('modifier une saisie', 'Annuler');
  });

  it('[niveau 4] point 8 — ajouter un compte, et le flux ouvert depuis une opération : changer une liste puis renoncer n’écrit rien', async () => {
    await ouvrirLExemple();
    await allerA('Plus');
    expect(await cliquer('Comptes')).toBe(true);
    const avant = JSON.stringify(projet());
    const ajout = tous<HTMLFormElement>('form.edit').find((f) => tous('button', f).some((x) => t(x) === 'Ajouter un compte'))!;
    const type = tous<HTMLSelectElement>('select', ajout)[0]!;
    await saisir(type, [...type.options].find((o) => o.value !== type.value)!.value);
    await allerA('Plan');
    expect(JSON.stringify(projet())).toBe(avant);
    // Mise en place : une opération sans flux ni ventilation, qui offre « En faire un flux prévu ».
    // Une opération importée inventée (D84), sans flux : elle offre « En faire un flux prévu ».
    app.upsert('operations', { ...alive(projet().operations).find((o) => o.amount < 0)!, id: 'op-inventee-81', origin: 'imported', state: 'untreated', label: 'PRELEVEMENT CLUB INVENTE', normalizedLabel: 'prelevement club invente', date: app.asOf });
    await allerA('Opérations');
    await presser(ligne('PRELEVEMENT CLUB INVENTE')!.querySelector<HTMLButtonElement>(':scope > button.label')!);
    await presser(document.querySelector<HTMLButtonElement>('form.edit button.en-faire-un-flux')!);
    const flux = tous<HTMLFormElement>('form.panneau-flux');
    expect(flux.length).toBeGreaterThan(0);
    const avantFlux = JSON.stringify(projet());
    for (const s of tous<HTMLSelectElement>('select', flux[0]!)) {
      const autre = [...s.options].find((o) => o.value !== s.value);
      if (autre) await saisir(s, autre.value);
    }
    const fermer = tous<HTMLButtonElement>('button', flux[0]!).find((x) => t(x) === 'Fermer' || t(x) === 'Annuler')!;
    await presser(fermer);
    expect(JSON.stringify(projet())).toBe(avantFlux);
  });
});
