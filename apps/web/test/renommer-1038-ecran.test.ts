// @vitest-environment jsdom
/**
 * Tests du codeur de #1038 — renommer depuis le panneau, et le libellé montré, sur l'application montée sans navigateur.
 * Sur l'exemple (D108) ; la saisie, le libellé de 80 caractères et les données changées sont inventés (point 11).
 */
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import initSqlJs from 'sql.js';
import { JOUR_DE_L_EXEMPLE, LedgerStore, exampleLedger, normalizeLabel, type Ledger } from '@tirelire/core';
import { executer } from '../../../packages/core/bin/commandes.js';
import { allerA, app, fermerLePanneau, fixerLeJour, nomDuPanneau, ouvrirLApplication, panneauDeSelection, presser, projet, rendu, saisir, t, tous, toutesLesOperations } from './ecran';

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

async function ouvrir(l: Ledger = exampleLedger()): Promise<void> {
  fixerLeJour(JOUR_DE_L_EXEMPLE);
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
}

it('[niveau 4] #1038 · points 1, 2, 5 et 7 — une opération : le champ attend « Enregistrer », la ligne et le nom suivent, reprendre écrit au clic', async () => {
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

it('[niveau 4] #1038 · points 3, 7 et 8 — plusieurs : l’avant et l’après puis le bouton, comme libeller ; rien au clic', async () => {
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
  expect(fichier()).toBe(depart);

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

it('[niveau 4] #1038 · points 2 et 3 — une saisie : ni « Renommer » seule, sa phrase parmi d’autres ; des données changées, rien ne s’écrit', async () => {
  const l = exampleLedger();
  l.operations.push({ id: 'saisie-inventee', accountId: 'acc-principal', origin: 'manual', date: '2026-09-02', label: 'Marché', normalizedLabel: normalizeLabel('Marché'), amount: -1500, state: 'locked' });
  await ouvrir(l);
  await toutesLesOperations();
  await frapper('Marché');
  expect([bouton('Renommer'), panneau().querySelector('.renommage-refuse')]).toEqual([undefined, null]);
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

it('[niveau 4] #1038 · points 1 et 4 — toutes les opérations importées renommées : aucun écran ne les nomme par leur libellé de la banque', async () => {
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
