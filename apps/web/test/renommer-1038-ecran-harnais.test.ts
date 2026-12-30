// @vitest-environment jsdom
/**
 * Harnais d'audit de #1038 — renommer depuis le panneau, et le libellé montré, sur l'application montée sans
 * navigateur : points 1 à 5, 7 et 8, des tests du codeur retenus et complétés. Sur l'exemple (D108) ; la saisie, les
 * données changées et la série de sept mois sont inventées. La mise en page (point 9) est dans
 * `navigateur/renommer-1038-harnais.test.ts`.
 */
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import initSqlJs from 'sql.js';
import { JOUR_DE_L_EXEMPLE, LedgerStore, emptyLedger, exampleLedger, normalizeLabel, type Ledger } from '@tirelire/core';
import { executer } from '../../../packages/core/bin/commandes.js';
import { money, shortDate } from '../src/lib/format';
import { allerA, allerAuBilan, app, fermerLePanneau, fixerLeJour, nomDuPanneau, ouvrirLApplication, panneauDeSelection, presser, projet, rendu, saisir, t, tous, toutesLesOperations } from './ecran';

/** La ligne de commande, ici, tourne sur la machine, et non dans la page. */
vi.mock('../../../packages/core/bin/machine-page', async () => {
  const fs = await import('node:fs/promises');
  const readFile = async (chemin: string, code?: BufferEncoding) => (code ? fs.readFile(chemin, code) : new Uint8Array(await fs.readFile(chemin)));
  return { ...fs, readFile, ...(await import('node:path')), DEPOT: resolve(process.cwd(), '../..') };
});

const EPICERIE = 'CARTE EPICERIE DU QUARTIER';
const RESTO = 'CARTE RESTAURANT EN FAMILLE';

const ligne = (libelle: string) => tous('main [data-operation]').find((r) => t(r.querySelector('button.label strong')) === libelle)!;
const frapper = (libelle: string) => presser(ligne(libelle).querySelector<HTMLElement>('button.label')!);
const cocher = (libelle: string) => presser(ligne(libelle).querySelector<HTMLElement>('label.cocher input')!);
const panneau = () => panneauDeSelection()!;
const bouton = (nom: string) => tous<HTMLButtonElement>('button', panneau()).find((b) => t(b) === nom);
const champ = () => tous('label.f', panneau()).find((l) => t(l).startsWith('Libellé'))?.querySelector('input') ?? undefined;
const banque = () => t(panneau().querySelector('.libelle-banque'));
const fichier = () => JSON.stringify(projet());
const operation = (id: string) => projet().operations.find((o) => o.id === id)!;
const idDe = (libelle: string) => ligne(libelle).getAttribute('data-operation')!;

async function ouvrir(l: Ledger = exampleLedger(), jour: string = JOUR_DE_L_EXEMPLE): Promise<void> {
  fixerLeJour(jour);
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
}

describe('[niveau 2] #1038 · points 1 à 8', () => {
it('[niveau 1] #1038 · points 1, 2, 5 et 7 — une opération : le champ attend « Enregistrer », la ligne et le nom suivent, reprendre écrit au clic', async () => {
  await ouvrir();
  const id = idDe(EPICERIE);
  const depart = fichier();
  const etat = operation(id).state;
  await frapper(EPICERIE);
  expect(champ(), 'fermé avant « Renommer »').toBeUndefined();
  await presser(bouton('Renommer')!);
  expect(champ()!.value).toBe(EPICERIE);
  const enregistrer = () => tous<HTMLButtonElement>('form.renommage button', panneau()).find((b) => t(b) === 'Enregistrer')!;
  for (const texte of ['   ', `  ${EPICERIE} `]) {
    await saisir(champ()!, texte);
    expect(enregistrer().disabled, JSON.stringify(texte)).toBe(true);
  }
  await saisir(champ()!, ' Épicerie ');
  expect(enregistrer().disabled).toBe(false);
  expect(fichier()).toBe(depart);
  await presser(tous<HTMLButtonElement>('form.renommage button', panneau()).find((b) => t(b) === 'Annuler')!);
  expect([champ(), fichier() === depart]).toEqual([undefined, true]);

  // « Fermer » et une autre opération n'écrivent rien, et rouvrent sur le champ fermé.
  await presser(bouton('Renommer')!);
  await saisir(champ()!, 'Perdu');
  await frapper(RESTO);
  expect([champ(), fichier() === depart]).toEqual([undefined, true]);
  await presser(bouton('Renommer')!);
  await saisir(champ()!, 'Perdu');
  await fermerLePanneau();
  expect(fichier()).toBe(depart);

  await frapper(EPICERIE);
  await presser(bouton('Renommer')!);
  await saisir(champ()!, ' Épicerie ');
  await presser(enregistrer());
  expect(champ()).toBeUndefined();
  expect([operation(id).userLabel, operation(id).label, operation(id).state]).toEqual(['Épicerie', EPICERIE, etat]);
  expect([nomDuPanneau(), banque()]).toEqual(['Épicerie', `Libellé de la banque : ${EPICERIE}`]);
  expect(ligne('Épicerie').querySelector('label.cocher')!.getAttribute('aria-label')).toBe('Sélectionner l’opération Épicerie');
  expect(t(ligne('Épicerie'))).not.toContain(EPICERIE);
  expect(tous('main [data-operation].selectionnee')).toHaveLength(1);

  await presser(bouton('Reprendre le libellé de la banque')!);
  expect([operation(id).userLabel, operation(id).state, nomDuPanneau(), banque()]).toEqual([undefined, etat, EPICERIE, '']);
  expect(bouton('Reprendre le libellé de la banque')).toBeUndefined();

  // Taper le libellé de la banque puis « Enregistrer » fait de même ; la recherche lit ce libellé (point 5).
  await presser(bouton('Renommer')!);
  await saisir(champ()!, 'Épicerie');
  await presser(enregistrer());
  await fermerLePanneau();
  await saisir(tous('main label').find((x) => t(x).startsWith('Libellé contient'))!.querySelector('input')!, 'EPICERIE DU QUARTIER');
  await toutesLesOperations();
  await frapper('Épicerie');
  await presser(bouton('Renommer')!);
  await saisir(champ()!, EPICERIE);
  await presser(enregistrer());
  expect(operation(id).userLabel).toBeUndefined();
});

it('[niveau 1] #1038 · points 3, 7 et 8 (I10, I12) — plusieurs : l’avant et l’après puis le bouton, comme libeller ; rien au clic', async () => {
  await ouvrir();
  const ids = [idDe(EPICERIE), idDe(RESTO)];
  const depart = fichier();
  const dossier = mkdtempSync(join(tmpdir(), 'renommer-'));
  const copie = join(dossier, 'copie.sqlite');
  writeFileSync(copie, app.store.export());
  await cocher(EPICERIE);
  await cocher(RESTO);
  await presser(bouton('Renommer')!);
  expect(champ()!.value).toBe('');
  expect(tous('.apercu-libelles', panneau())).toHaveLength(0);
  await saisir(champ()!, 'Repas');
  expect(tous('.apercu-libelles [data-change]', panneau()).map((c) => c.getAttribute('data-change')).sort()).toEqual([...ids].sort());
  const apercu = t(panneau().querySelector('.apercu-libelles'));
  for (const attendu of [`${EPICERIE} → Repas`, `${RESTO} → Repas`, `Libellé de la banque : ${RESTO}`]) expect(apercu).toContain(attendu);
  for (const c of tous('.apercu-libelles [data-change]', panneau())) {
    const o = operation(c.getAttribute('data-change')!);
    for (const attendu of [shortDate(o.date), money(o.amount)]) expect(t(c)).toContain(t({ textContent: attendu } as Element));
  }
  expect(fichier()).toBe(depart);
  const etats = ids.map((id) => operation(id).state);

  const commande = async (...a: string[]) => {
    let proposition = '';
    const jouer = (...plus: string[]) => executer(['libeller', copie, '--operations', ids.join(','), ...a, ...plus], { cwd: dossier, sortie: (x) => void (proposition = JSON.parse(x).proposal ?? ''), erreur: () => {} });
    expect(await jouer()).toBe(0);
    return jouer('--valider', proposition);
  };
  expect(await commande('--libelle', 'Repas')).toBe(0);
  await presser(bouton('Renommer 2 opérations')!);
  const relu = async () => {
    const s = await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: new Uint8Array(readFileSync(copie)) });
    const o = s.load().operations;
    s.close();
    return ids.map((id) => o.find((x) => x.id === id)!.userLabel);
  };
  expect(ids.map((id) => operation(id).userLabel)).toEqual(await relu());
  expect(ids.map((id) => operation(id).state)).toEqual(etats);

  const renomme = fichier();
  await presser(bouton('Reprendre le libellé de la banque')!);
  expect(tous('.apercu-libelles [data-change]', panneau())).toHaveLength(2);
  expect(fichier()).toBe(renomme);
  expect(await commande('--retirer')).toBe(0);
  await presser(bouton('Reprendre pour 2 opérations')!);
  expect(ids.map((id) => operation(id).userLabel)).toEqual(await relu());
  expect(ids.map((id) => operation(id).userLabel)).toEqual([undefined, undefined]);
  rmSync(dossier, { recursive: true, force: true });
});

it('[niveau 1] #1038 · points 2, 3 et 11 — une saisie : ni « Renommer » seule, sa phrase parmi d’autres ; des données changées, rien ne s’écrit', async () => {
  const l = exampleLedger();
  l.operations.push({ id: 'saisie-inventee', accountId: 'acc-principal', origin: 'manual', date: '2026-09-02', label: 'Marché', normalizedLabel: normalizeLabel('Marché'), amount: -1500, state: 'locked' });
  l.operations.push({ ...l.operations.at(-1)!, id: 'saisie-inventee-2', label: 'Marché 2', normalizedLabel: normalizeLabel('Marché 2'), date: '2026-09-03' });
  await ouvrir(l);
  await toutesLesOperations();
  await frapper('Marché');
  expect([bouton('Renommer'), panneau().querySelector('.renommage-refuse')]).toEqual([undefined, null]);
  await cocher('Marché 2');
  expect([bouton('Renommer'), panneau().querySelector('.renommage-refuse')], 'toutes des saisies : le choix se tait').toEqual([undefined, null]);
  await cocher('Marché 2');
  await cocher(EPICERIE);
  expect(bouton('Renommer')).toBeUndefined();
  expect(t(panneau().querySelector('.renommage-refuse'))).toContain('Saisie manuelle');
  await cocher('Marché');
  await cocher(RESTO);
  await presser(bouton('Renommer')!);
  await saisir(champ()!, 'Repas');
  const id = idDe(RESTO);
  app.store.upsert('operations', { ...operation(id), userLabel: 'Ailleurs' });
  await presser(bouton('Renommer 2 opérations')!);
  expect(operation(id).userLabel).toBe('Ailleurs');
  expect(operation(idDe(EPICERIE)).userLabel).toBeUndefined();
  expect(t(panneau())).toContain('Les données ont changé');
});

it('#1038 · points 1 et 4 — toutes les opérations importées renommées : aucun écran ne les nomme par leur libellé de la banque', async () => {
  const l = exampleLedger();
  const renommees = l.operations.filter((o) => o.origin === 'imported');
  for (const [i, o] of renommees.entries()) o.userLabel = `Nom ${i}`;
  const saisies = new Set(l.operations.filter((o) => o.origin !== 'imported').map((o) => o.label));
  await ouvrir(l);
  for (const onglet of ['Plan', 'Opérations', 'Import', 'Bilan', 'Plus']) {
    await allerA(onglet);
    if (onglet === 'Opérations') await toutesLesOperations();
    const lu = t(document.querySelector('main'));
    expect(renommees.map((o) => o.label).filter((b) => !saisies.has(b) && lu.includes(b)), onglet).toEqual([]);
  }
});

/** L'exemple, chaque opération importée renommée : ce qu'une liste nomme se reconnaît à « Nom n ». */
function toutRenomme(): Ledger {
  const l = exampleLedger();
  l.operations.filter((o) => o.origin === 'imported').forEach((o, i) => (o.userLabel = `Nom ${i}`));
  return l;
}
const noms = (selecteur: string) => tous(selecteur).map((e) => t(e.firstChild as Element));

it('#1038 · point 4 — l’aperçu « Rapprocher d’une opération prévue » de plusieurs opérations les nomme par leur libellé montré', async () => {
  const l = toutRenomme();
  const nom = (libelle: string) => l.operations.find((o) => o.label === libelle)!.userLabel!;
  await ouvrir(l);
  await toutesLesOperations();
  await cocher(nom(EPICERIE));
  await cocher(nom(RESTO));
  const flux = tous('label.f', panneau()).find((x) => t(x).startsWith('Rapprocher d’une opération prévue'))!.querySelector('select')!;
  await saisir(flux, flux.options[1]!.value);
  expect(noms('.apercu-reprises .row > .label').sort()).toEqual([nom(EPICERIE), nom(RESTO)].sort());
});

it('#1038 · point 4 — les opérations offertes à un attendu non reçu se nomment par leur libellé montré', async () => {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: 100000, openingDate: '2026-10-31' });
  l.plannedFlows.push({ id: 'f-salaire', name: 'Salaire', kind: 'income', accountId: 'acc-principal', amount: 250000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-12-25' }, activeFrom: '2026-12-01', dateWindowDays: 2, labelPattern: 'VIR EMPLOYEUR' });
  l.operations.push(
    { id: 'paie', accountId: 'acc-principal', origin: 'imported', date: '2026-12-19', label: 'PAIE INVENTEE', normalizedLabel: normalizeLabel('PAIE INVENTEE'), userLabel: 'Ma paie', amount: 248000, state: 'untreated' },
    { id: 'courses', accountId: 'acc-principal', origin: 'imported', date: '2026-12-28', label: 'COURSES', normalizedLabel: normalizeLabel('COURSES'), amount: -3000, state: 'untreated' },
  );
  await ouvrir(l, '2026-12-28');
  await allerAuBilan('Où j’en suis');
  await presser(tous<HTMLButtonElement>('main button').find((b) => t(b) === 'Rapprocher une opération')!);
  expect(noms('.operation-offerte .label')).toEqual(['Ma paie']);
});

it('#1038 · point 4 — les opérations d’une série repérée se nomment par leur libellé montré', async () => {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: 300000, openingDate: '2020-01-01' });
  for (let m = 3; m <= 9; m++)
    l.operations.push({ id: `loyer-${m}`, accountId: 'acc-principal', origin: 'imported', date: `2026-0${m}-05`, label: 'PRLV LOYER INVENTE', normalizedLabel: normalizeLabel('PRLV LOYER INVENTE'), userLabel: 'Mon loyer', amount: -70000, state: 'untreated' });
  await ouvrir(l);
  await allerAuBilan('À ajuster');
  await presser(document.querySelector<HTMLButtonElement>('.series-reperees .ouvrir-series')!);
  await presser(tous<HTMLButtonElement>('.series-reperees button').find((b) => t(b).startsWith('Ses opérations'))!);
  expect([...new Set(noms('.operation-serie > .label'))]).toEqual(['Mon loyer']);
});
});
