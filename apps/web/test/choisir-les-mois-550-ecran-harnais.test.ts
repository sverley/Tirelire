// @vitest-environment jsdom
/**
 * Harnais d'audit de #550, côté écran — composé des tests du codeur, complétés (« ajouté par
 * l'auditeur ») : le champ « Mois » des panneaux de l'écran Flux prévus et du panneau d'un flux proposé.
 * Sans navigateur, l'application montée sous jsdom (`ecran.ts`), lue au 22 décembre 2026.
 *
 * Niveaux (D83) : 0, une opération n'est pas rattachée à un autre mois ni réécrite (point 5) ; 1, le champ
 * est replié (I4) et rien ne s'écrit avant le bouton (I10) ; 2, où le champ se montre, et ce qu'il suit.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, type Ledger, type Periodicity, type PlannedFlow } from '@tirelire/core';
import { allerAuBilan, app, cliquer, cliquerExactement, ecran, fixerLeJour, jusquAuResume, lire, ouvrirLApplication, presser, projet, rendu, rouvrirAuxComptes, avancer, saisir, saisirQuiCommence, t, tous } from './ecran';

const CC = 'acc-principal';
const MOIS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const SANS_LISTE: Periodicity = { interval: 1, unit: 'month', anchorDate: '2026-12-05' };
const flux = (x: Partial<PlannedFlow> = {}): PlannedFlow => ({ id: 'scolarite', name: 'Scolarité', kind: 'fixedCharge', amount: euros(-440), accountId: CC, periodicity: { ...SANS_LISTE, months: MOIS }, dateWindowDays: 5, ...x });

function livre(...flows: PlannedFlow[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(9000), openingDate: '2020-01-01' });
  l.accounts.push({ id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' });
  l.plannedFlows.push(...flows);
  return l;
}
async function ouvrir(l: Ledger) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
}
const champMois = () => document.querySelector<HTMLDetailsElement>('main details.champ-mois');
const dit = () => t(champMois()?.querySelector('summary'));
const cases = () => tous<HTMLLabelElement>('.champ-mois label').map((x) => ({ nom: t(x), el: x.querySelector('input')! }));
const coches = () => cases().flatMap((c, i) => (c.el.checked ? [i + 1] : []));
const basculer = async (...noms: string[]) => {
  for (const n of noms) await presser(cases().find((c) => c.nom === n)!.el);
};
const modifier = async (nom: string) => {
  const ligne = tous<HTMLElement>('.ligne-flux, .row').find((x) => (x.querySelector<HTMLInputElement>('.nom')?.value ?? t(x.querySelector('strong'))) === nom)!;
  await presser(tous<HTMLButtonElement>('button', ligne).find((b) => t(b) === 'Modifier')!);
};
const rythmeDe = (nom: string) => projet().plannedFlows.find((f) => f.name === nom && !f.deletedAt)?.periodicity;

beforeEach(() => fixerLeJour('2026-12-22'));

describe('[niveau 2] #550 · 1 à 3. l’écran Flux prévus', () => {
  it('[niveau 1] le formulaire d’ajout : replié, « tous les mois » ; août et septembre décochés, la liste s’écrit à « Ajouter »', async () => {
    await ouvrir(livre());
    await ecran('Flux prévus');
    await cliquerExactement('Ajouter une charge fixe');
    expect(champMois()!.open).toBe(false);
    expect(dit()).toBe('Mois : tous les mois');
    expect(cases().map((c) => c.nom)).toEqual(NOMS);
    expect(coches()).toHaveLength(12);
    await basculer('août', 'septembre');
    expect(dit()).toBe('Mois : tous les mois sauf août et septembre');
    await saisirQuiCommence('Quoi', 'Scolarité');
    await saisirQuiCommence('Combien', '440');
    await saisirQuiCommence('Vers le', '5');
    // La fin de validité de la ligne d’aide (« Loyer », close au 5 décembre) rangerait le flux hors de l’écran.
    await saisirQuiCommence('Actif jusqu', '');
    // Un autre rythme ne montre pas le champ ; le retrouver retrouve les cases.
    await saisirQuiCommence('Tous les', '2');
    expect(champMois()).toBeNull();
    await saisirQuiCommence('Tous les', '1');
    expect(coches()).toEqual(MOIS);
    expect(rythmeDe('Scolarité')).toBeUndefined();
    await cliquerExactement('Ajouter');
    expect(rythmeDe('Scolarité')).toEqual({ ...SANS_LISTE, months: MOIS });
    const ligne = tous<HTMLElement>('.ligne-flux').find((x) => x.querySelector<HTMLInputElement>('.nom')?.value === 'Scolarité')!;
    expect(t(ligne)).toContain('Tous les mois sauf août et septembre · prochaine : 5 janv. 2027');
  });
  it('[niveau 1] « Modifier » : la liste cochée ; annuler n’écrit rien ; aucun mois refusé ; juillet en moins ; tous', async () => {
    await ouvrir(livre(flux()));
    await ecran('Flux prévus');
    await modifier('Scolarité');
    expect([champMois()!.open, dit(), coches()]).toEqual([false, 'Mois : tous les mois sauf août et septembre', MOIS]);
    await basculer('juillet');
    await cliquerExactement('Annuler');
    expect(rythmeDe('Scolarité')).toEqual(flux().periodicity);
    await modifier('Scolarité');
    await basculer(...MOIS.map((m) => NOMS[m - 1]!));
    await cliquerExactement('Enregistrer');
    expect(t(document.querySelector('form.edit .err'))).toBe('Cochez au moins un mois.');
    expect(rythmeDe('Scolarité')).toEqual(flux().periodicity);
    await basculer('janvier', 'avril', 'octobre');
    expect(dit()).toBe('Mois : tous les mois, seulement en janvier, avril et octobre');
    await cliquerExactement('Enregistrer');
    expect(rythmeDe('Scolarité')!.months).toEqual([1, 4, 10]);
    await modifier('Scolarité');
    await cliquerExactement('Tous les mois');
    await cliquerExactement('Enregistrer');
    expect(rythmeDe('Scolarité')).toEqual(SANS_LISTE);
  });
  it('« Modifier » : le rythme est celui de la ligne, et le champ le suit', async () => {
    await ouvrir(livre(flux()));
    await ecran('Flux prévus');
    await modifier('Scolarité');
    const tousLes = () => document.querySelector<HTMLInputElement>('.ligne-flux input[aria-label="Tous les"]')!;
    await saisir(tousLes(), '3');
    expect(champMois()).toBeNull();
    await cliquerExactement('Enregistrer');
    expect(rythmeDe('Scolarité')).toEqual({ ...SANS_LISTE, interval: 3 });
  });
  it('un virement : sa liste se change et se retire dans son panneau, à l’ajout le champ est là aussi', async () => {
    await ouvrir(livre(flux({ name: 'Vers le livret', kind: 'transfer', counterpartAccountId: 'livret' })));
    await ecran('Flux prévus');
    await cliquerExactement('Ajouter une échéance ou un virement');
    expect(coches()).toHaveLength(12);
    await cliquerExactement('Annuler');
    await modifier('Vers le livret');
    expect(coches()).toEqual(MOIS);
    await basculer('juillet');
    await cliquerExactement('Enregistrer');
    expect(rythmeDe('Vers le livret')!.months).toEqual(MOIS.filter((m) => m !== 7));
    await modifier('Vers le livret');
    await cliquerExactement('Tous les mois');
    await cliquerExactement('Enregistrer');
    expect(rythmeDe('Vers le livret')).toEqual(SANS_LISTE);
  });
  it('l’assistant ne montre pas le champ', async () => {
    await ouvrir(livre(flux()));
    await rouvrirAuxComptes();
    for (let i = 0; i < 12 && !lire().primaires.includes('Valider mon budget'); i++) {
      expect(champMois(), lire().h2).toBeNull();
      await avancer();
    }
    expect(await jusquAuResume()).toBe(true);
  });
});

describe('[niveau 0] #550 · 5. le panneau d’un flux proposé', () => {
  const LIBELLE = 'PRLV SEPA ECOLE SCOLARITE';
  it('août et septembre décochés : refusé en le disant ; les deux opérations décochées, juin et juillet repris', async () => {
    const l = livre();
    for (const m of ['06', '07', '08', '09']) l.operations.push({ id: `op${m}`, accountId: CC, origin: 'imported', date: `2026-${m}-05`, label: LIBELLE, normalizedLabel: normalizeLabel(LIBELLE), amount: euros(-440), state: 'untreated' });
    await ouvrir(l);
    await allerAuBilan('À ajuster');
    await presser(document.querySelector<HTMLButtonElement>('.series-reperees .ouvrir-series')!);
    await presser(tous<HTMLButtonElement>('.series-reperees .serie button').find((b) => t(b).startsWith('Garder'))!);
    expect(champMois()).toBeNull();
    await cliquer('Modifier avant d’enregistrer');
    expect(champMois()!.open).toBe(false);
    await basculer('août', 'septembre');
    const occ = () => tous<HTMLElement>('.panneau-flux .occurrence');
    const bouton = () => document.querySelector<HTMLButtonElement>('.panneau-flux button[type=submit]')!;
    expect(occ().map((o) => /n’est pas coché/.test(t(o)))).toEqual([true, true, false, false]);
    expect(t(occ()[1])).toContain('août n’est pas coché');
    const err = () => t(document.querySelector('.panneau-flux .err'));
    expect(err()).toContain(`« ${LIBELLE} » du 5 août 2026 (août)`);
    expect(bouton().disabled).toBe(true);
    for (const i of [0, 1]) await presser(occ()[i]!.querySelector('input')!);
    expect(err()).toBe('');
    await presser(bouton());
    const f = projet().plannedFlows[0]!;
    expect(f.periodicity).toEqual({ interval: 1, unit: 'month', anchorDate: '2026-06-05', months: MOIS });
    expect(projet().operations.map((o) => o.plannedDate ?? null)).toEqual(['2026-06-05', '2026-07-05', null, null]);
  });
  it('[niveau 2] point 1 : un rythme inconnu au départ montre le champ dès que « tous les 1 mois » est choisi (ajouté par l’auditeur)', async () => {
    const l = livre();
    l.operations.push({ id: 'seule', accountId: CC, origin: 'imported', date: '2026-10-05', label: LIBELLE, normalizedLabel: normalizeLabel(LIBELLE), amount: euros(-440), state: 'untreated' });
    await ouvrir(l);
    await ecran('Opérations');
    await presser(tous<HTMLButtonElement>('button.label').find((b) => t(b).includes(LIBELLE))!);
    await cliquer('En faire un flux prévu');
    expect(champMois()).toBeNull();
    const unite = tous<HTMLLabelElement>('.panneau-flux label').find((x) => t(x).startsWith('Unité'))!.querySelector('select')!;
    await saisirQuiCommence('Tous les', '1');
    await saisir(unite, 'month');
    expect([champMois()!.open, dit()]).toEqual([false, 'Mois : tous les mois']);
    await basculer('août', 'septembre');
    await presser(document.querySelector<HTMLButtonElement>('.panneau-flux button[type=submit]')!);
    expect(projet().plannedFlows[0]!.periodicity).toEqual({ interval: 1, unit: 'month', anchorDate: '2026-10-05', months: MOIS });
  });
});
