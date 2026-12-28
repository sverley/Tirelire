// @vitest-environment jsdom
/**
 * Harnais d'audit de #81 : le panneau d'une opération écrit au clic ; les panneaux de composition gardent
 * « Enregistrer ». Composé par l'auditeur des tests du codeur, retenus et complétés. L'application est montée
 * sous jsdom (`ecran.ts`) sur l'exemple (D84) ; la base écrite se relit dans le dépôt, et se compare à ce
 * que le cœur écrit par « Enregistrer » (`saveDivision`). Niveau 0 : ce qu'un clic écrit ou n'écrit pas ;
 * niveau 1 : ce qui se voit après un clic (principe 4, I10). Le point 7 est au harnais d'I6 ; le point 9
 * tient par le harnais de #527 (`ventiler` écrit par `saveDivision`) joint aux comparaisons d'ici.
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

/** Ouvre la première dépense dont aucune autre opération ne porte le libellé, sans classement, et rend ce libellé. */
async function ouvrirUneDepense(): Promise<string> {
  await allerA('Opérations');
  await filtre('Toutes');
  const compte = new Map<string, number>();
  for (const o of alive(projet().operations)) compte.set(o.label, (compte.get(o.label) ?? 0) + 1);
  const seule = (x: Element) => compte.get(t(x.querySelector(':scope > button.label strong'))) === 1;
  const r = lignes().find((x) => !x.querySelector(':scope > .num.pos') && seule(x))!;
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

/**
 * Fait le geste, puis constate que la base porte, au niveau ouvert, les lignes qu'« Enregistrer » écrirait
 * de ces parts sur la base d'avant le geste.
 */
async function commeEnregistrer(libelle: string, geste: () => Promise<unknown>, parts: () => SubOperationDraft[], level?: string, oneOff = false): Promise<void> {
  const avant = projet();
  await geste();
  const { op, subs } = etat(libelle);
  const attendu = parEnregistrer(avant, op.id, parts(), oneOff, level);
  // Les identifiants des lignes neuves diffèrent d'une composition à l'autre : la forme se compare.
  expect(subs.map(forme).sort()).toEqual(attendu.sort());
  expect(op.state).toBe('locked');
  expect(!!op.oneOff).toBe(oneOff);
}

/** Les parts que la base porte à ce niveau, telles qu'un envoi les redit. */
const partsEcrites = (libelle: string, level?: string): SubOperationDraft[] =>
  etat(libelle).subs.filter((s) => s.parentId === level).map((s) => ({
    id: s.id,
    ...(s.categoryId ? { categoryId: s.categoryId } : {}),
    ...(s.tirelireId ? { tirelireId: s.tirelireId } : {}),
    ...(s.replenishment ? { replenishment: s.replenishment } : {}),
    ...(s.date ? { date: s.date } : {}),
    share: s.share,
  }));

/** Les lignes de l'opération telles que la base les porterait après « Enregistrer » de ces parts sur ce projet-ci. */
function parEnregistrer(avant: Ledger, operationId: string, drafts: SubOperationDraft[], oneOff: boolean, level?: string) {
  const r = saveDivision(avant, operationId, drafts, { oneOff, ...(level ? { level } : {}) });
  if (!r.ok) throw new Error(r.message);
  const lignesBase = new Map(liveSubOperations(avant.subOperations).filter((s) => s.operationId === operationId).map((s) => [s.id, s]));
  for (const s of r.ecriture.subOperations) lignesBase.set(s.id, s);
  for (const id of r.ecriture.removedSubOperations ?? []) lignesBase.delete(id);
  return [...lignesBase.values()].map(forme);
}

const valeur = (i: number, debut: string, choix: string | number): string => {
  const s = liste(i, debut);
  return (typeof choix === 'number' ? s.options[choix]! : [...s.options].find((x) => t(x) === choix)!).value;
};
const champLibre = (debut: string) => tous('form.edit label').find((x) => t(x).startsWith(debut))!.querySelector('input')!;
const rouvrir = async (libelle: string) => {
  await filtre('Toutes');
  await presser(ligne(libelle)!.querySelector<HTMLButtonElement>(':scope > button.label')!);
};

describe('[niveau 0] #81 · le panneau d’une opération écrit au clic', () => {
  it('point 1 — chaque choix fermé écrit la division montrée, ligne pour ligne comme « Enregistrer », à un et deux niveaux', async () => {
    await ouvrirLExemple();
    const libelle = await ouvrirUneDepense();
    const tirelireDe = () => etat(libelle).subs.find((s) => !s.parentId)?.tirelireId;
    const c1 = valeur(0, 'Catégorie', 1);
    await commeEnregistrer(libelle, () => choisir(0, 'Catégorie', 1), () => [{ categoryId: c1, ...(tirelireDe() ? { tirelireId: tirelireDe()! } : {}), share: { kind: 'variable' } }]);
    const id = etat(libelle).subs[0]!.id;
    const haut = () => partsEcrites(libelle)[0]!;
    const e = valeur(0, 'Tirelire', 2);
    const avecTirelire = { ...haut(), tirelireId: e };
    await commeEnregistrer(libelle, () => choisir(0, 'Tirelire', 2), () => [avecTirelire]);
    const avecRenflouement = { ...haut(), replenishment: 'internal' as const };
    await commeEnregistrer(libelle, () => choisir(0, 'Renflouement', 'De l’argent déjà à vous'), () => [avecRenflouement]);
    await commeEnregistrer(libelle, () => cocher('Dépense ponctuelle'), () => partsEcrites(libelle), undefined, true);
    await commeEnregistrer(libelle, () => cocher('Dépense ponctuelle'), () => partsEcrites(libelle));
    const sansCategorie = { ...haut() };
    delete sansCategorie.categoryId;
    await commeEnregistrer(libelle, () => choisir(0, 'Catégorie', '—'), () => [sansCategorie]);

    // Deuxième niveau.
    await bouton('Diviser');
    await choisir(0, 'Catégorie', 1);
    expect(etat(libelle).subs.filter((s) => s.parentId === id)).toHaveLength(1);
    await bouton('Ajouter une ligne');
    const c2 = valeur(1, 'Catégorie', 2);
    const premiere = partsEcrites(libelle, id)[0]!;
    const montant = () => grilles()[1]!.querySelector('input')!.value;
    const centimes = Math.round(Number(montant().replace(',', '.').replace(/\s/g, '')) * 100);
    await commeEnregistrer(libelle, () => choisir(1, 'Catégorie', 2), () => {
      const t2 = partsEcrites(libelle, id)[1]?.tirelireId;
      return [premiere, { categoryId: c2, ...(t2 ? { tirelireId: t2 } : {}), share: { kind: 'fixed', amount: centimes } }];
    }, id);
    const [une, deux] = partsEcrites(libelle, id);
    await commeEnregistrer(libelle, () => choisir(1, 'Part', 'Montant fixe').then(() => choisir(0, 'Catégorie', 3)), () => {
      const c3 = valeur(0, 'Catégorie', 3);
      return [{ ...une!, categoryId: c3, tirelireId: partsEcrites(libelle, id)[0]!.tirelireId! }, deux!].map((p) => {
        if (!p.tirelireId) delete p.tirelireId;
        return p;
      });
    }, id);
    const reste = partsEcrites(libelle, id)[0]!;
    await commeEnregistrer(libelle, () => bouton('Retirer', 1), () => [reste], id);
    await bouton('Remonter d’un niveau');
    await bouton('Tout remettre à zéro');
    expect([etat(libelle).op.state, etat(libelle).subs]).toEqual(['untreated', []]);
  });

  it('[niveau 1] point 2 — le panneau reste ouvert au même niveau et la ligne montre l’écrit, sous le filtre « Non traitées » aussi', async () => {
    await ouvrirLExemple();
    const libelle = await ouvrirUneDepense();
    await bouton('Fermer');
    await filtre('Non traitées');
    await presser(ligne(libelle)!.querySelector<HTMLButtonElement>(':scope > button.label')!);
    const c = await choisir(0, 'Catégorie', 1);
    const nom = alive(projet().categories).find((x) => x.id === c)!.name;
    expect(panneau()).not.toBeNull();
    expect(liste(0, 'Catégorie').value).toBe(c);
    expect(resume(libelle)).toContain(nom);
    expect(resume(libelle)).toContain('verrouillée');
    await bouton('Diviser');
    await choisir(0, 'Catégorie', 2);
    expect(texte()).toContain('Vous divisez cette part');
    await bouton('Remonter d’un niveau');
    await bouton('Fermer');
    expect(ligne(libelle), 'classée, la ligne quitte « Non traitées » une fois le panneau fermé').toBeUndefined();
  });

  it('point 3 — forme à valeur, ajout de ligne et champs libres n’écrivent pas ; « Enregistrer » les écrit et referme', async () => {
    await ouvrirLExemple();
    const libelle = await ouvrirUneDepense();
    const vierge = JSON.stringify(etat(libelle));
    await choisir(0, 'Part', 'Montant fixe');
    await choisir(0, 'Part', 'Pourcentage');
    await saisir(grilles()[0]!.querySelector('input')!, '50');
    await bouton('Ajouter une ligne');
    await saisir(champLibre('Nouvelle catégorie'), 'Inventée');
    expect(JSON.stringify(etat(libelle))).toBe(vierge);
    await bouton('Enregistrer');
    expect(panneau()).toBeNull();
    const creee = alive(projet().categories).find((c) => c.name === 'Inventée')!;
    expect(etat(libelle).subs.map((s) => [s.share.kind, s.categoryId]).sort()).toEqual([['percent', creee.id], ['variable', creee.id]]);

    // Date d'une part de lissage, sur une part qui en porte une ; puis les refus de « Diviser » et « Remonter ».
    app.upsert('subOperations', { ...etat(libelle).subs[0]!, date: '2027-01-15' });
    await rouvrir(libelle);
    const avant = JSON.stringify(etat(libelle));
    await saisir(tous('form.edit label').find((x) => t(x).startsWith('Compte dans la tirelire le'))!.querySelector('input')!, '2027-02-20');
    expect(JSON.stringify(etat(libelle))).toBe(avant);
    await bouton('Enregistrer');
    expect(etat(libelle).subs.map((s) => s.date)).toContain('2027-02-20');
    await rouvrir(libelle);
    await bouton('Ajouter une ligne');
    await bouton('Diviser');
    expect(texte()).toContain('Enregistrez d’abord cette division, puis');
    await bouton('Fermer');
    await rouvrir(libelle);
    await bouton('Diviser');
    await choisir(0, 'Catégorie', 1);
    await bouton('Ajouter une ligne');
    await bouton('Remonter d’un niveau');
    expect(texte()).toContain('Enregistrez d’abord cette division avant de remonter');
    expect(texte()).toContain('Vous divisez cette part');
  });

  it('point 4 — des parts qui dépassent le montant : le clic n’écrit rien et dit le message d’« Enregistrer »', async () => {
    await ouvrirLExemple();
    const libelle = await ouvrirUneDepense();
    await choisir(0, 'Part', 'Montant fixe');
    await saisir(grilles()[0]!.querySelector('input')!, '-999999,00');
    const avant = projet();
    const vierge = JSON.stringify(etat(libelle));
    const c = valeur(0, 'Catégorie', 1);
    await choisir(0, 'Catégorie', 1);
    const t1 = liste(0, 'Tirelire').value;
    const refus = saveDivision(avant, etat(libelle).op.id, [{ categoryId: c, ...(t1 ? { tirelireId: t1 } : {}), share: { kind: 'fixed', amount: -99999900 } }], { oneOff: false });
    expect(refus.ok).toBe(false);
    expect(t(document.querySelector('form.edit .err'))).toBe(refus.ok ? '' : refus.message);
    expect(JSON.stringify(etat(libelle))).toBe(vierge);
  });

  it('point 5 — la case crée l’automatisme, qui suit la première ligne et son motif, et disparaît décochée', async () => {
    await ouvrirLExemple();
    const libelle = await ouvrirUneDepense();
    const n = etat(libelle).automatismes.length;
    const connus = new Set(etat(libelle).automatismes.map((a) => a.id));
    const nouveaux = () => etat(libelle).automatismes.filter((a) => !connus.has(a.id));
    expect(texte()).not.toContain('Créer un automatisme');
    await choisir(0, 'Catégorie', 1);
    const premiere = partsEcrites(libelle);
    const commeMain = saveDivision(projet(), etat(libelle).op.id, premiere, { oneOff: false, automationPattern: suggestPattern(etat(libelle).op) });
    await cocher('Créer un automatisme');
    expect(nouveaux()).toHaveLength(1);
    const regle = nouveaux()[0]!;
    const attendue = commeMain.ok ? commeMain.ecriture.automations![0]! : undefined;
    expect([regle.selection, regle.action, regle.rank]).toEqual([attendue!.selection, attendue!.action, attendue!.rank]);
    const seconde = await choisir(0, 'Catégorie', 2);
    expect(nouveaux().map((a) => [a.id, a.action.categoryId])).toEqual([[regle.id, seconde]]);
    const tirelire = await choisir(0, 'Tirelire', 2);
    expect(nouveaux().map((a) => [a.id, a.action.tirelireId])).toEqual([[regle.id, tirelire]]);
    await saisir(champLibre('Motif'), 'corrige');
    expect(nouveaux()[0]!.selection.labelPattern).not.toBe('corrige');
    await bouton('Diviser');
    expect(texte()).not.toContain('Créer un automatisme');
    await bouton('Remonter d’un niveau');
    await bouton('Enregistrer');
    expect(panneau()).toBeNull();
    expect(nouveaux().map((a) => [a.id, a.selection.labelPattern])).toEqual([[regle.id, 'corrige']]);
    expect(etat(libelle).automatismes).toHaveLength(n + 1);

    await rouvrir(libelle);
    await cocher('Créer un automatisme');
    expect(etat(libelle).automatismes).toHaveLength(n + 2);
    await cocher('Créer un automatisme');
    expect(etat(libelle).automatismes).toHaveLength(n + 1);
    expect(nouveaux().map((a) => a.id)).toEqual([regle.id]);
  });

  it('point 6 — « Fermer » n’écrit rien de ce qu’un champ libre portait', async () => {
    await ouvrirLExemple();
    const libelle = await ouvrirUneDepense();
    await choisir(0, 'Catégorie', 1);
    await choisir(0, 'Part', 'Montant fixe');
    const avant = JSON.stringify(projet());
    await saisir(grilles()[0]!.querySelector('input')!, '-1,00');
    await saisir(champLibre('Nouvelle catégorie'), 'Inventée');
    await bouton('Fermer');
    expect(panneau()).toBeNull();
    expect(JSON.stringify(projet())).toBe(avant);
    expect(etat(libelle).subs).toHaveLength(1);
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

describe('[niveau 0] #81 · les panneaux de composition sont inchangés', () => {
  it('point 8 — compte, tirelire, besoin, catégorie, flux prévu et Saisie : changer une liste puis renoncer n’écrit rien', async () => {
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
    const modifier = (tirelire: boolean) =>
      presser(tous<HTMLButtonElement>('main button').find((x) => t(x) === 'Modifier' && tous('button', x.parentElement!).some((y) => t(y).startsWith('Ajouter un besoin')) === tirelire)!);
    await modifier(true);
    expect(tous('form.edit').map(t).join()).toContain('Modifier la tirelire');
    await changerEtRenoncer('modifier une tirelire', 'Annuler');
    await modifier(false);
    expect(tous('form.edit').map(t).join()).toContain('Modifier le besoin');
    await changerEtRenoncer('modifier un besoin', 'Annuler');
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

  it('point 8 — ajouter un compte, et le flux ouvert depuis une opération : changer une liste puis renoncer n’écrit rien', async () => {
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
