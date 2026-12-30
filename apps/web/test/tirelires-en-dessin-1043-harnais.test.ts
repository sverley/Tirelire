// @vitest-environment jsdom
/**
 * Harnais d'audit de #1043 (1/3) — au registre sous I12 : ce que les barres des tirelires montrent est ce que rendent les
 * commandes `rapport` et `situation`. Le reste : `tirelires-en-dessin-1043-ecran-harnais.test.ts`, et le téléphone dans le navigateur.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exampleLedger, formatCents, JOUR_DE_L_EXEMPLE, shortDate, type Ledger } from '@tirelire/core';
import { enDessin } from '../../../packages/core/test/tirelires-en-dessin-1043-donnees';
import { allerA, allerAuBilan, app, fixerLeJour, ouvrirLaListeDesBilans, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

window.scrollTo = (() => {}) as typeof window.scrollTo;
fixerLeJour(JOUR_DE_L_EXEMPLE);

interface Echeance { needId: string; name: string; tirelireId: string; tirelireName: string; dueDate: string; amount: number; held: number; shortfall: number }
interface Objectif { needId: string; name: string; tirelireId: string; target: number | null; held: number }
interface Figure { count: number; lines: number; long: boolean; totals: { amount: number }[] }
interface Situation { figures: { dueDates: Figure }; dueDates: Echeance[]; goals: { values: { goals: Objectif[] } } | null; forecast: { tirelires: { id: string; name: string; start: number; shortfall?: { amount: number; date: string } }[] } }
interface Bloc { block: string; part: string; actions: number; figure: Figure; values: { dueDates: Echeance[] } }

const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const euros = (c: number) => net(formatCents(c));
const jour = (d: string) => net(shortDate(d));

/** Une commande lancée à part, telle qu'on la lance, sur la copie du projet ouvert. */
function commande<T>(nom: string, ...plus: string[]): T {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelires-1043-'));
  try {
    writeFileSync(join(dossier, 'f.sqlite'), app.store.export());
    const coeur = resolve(process.cwd(), '../../packages/core');
    const args = ['--experimental-transform-types', '--no-warnings', '--import', join(coeur, 'bin/resolution-ts.mjs'), join(coeur, 'bin/tirelire.ts')];
    return JSON.parse(execFileSync(process.execPath, [...args, nom, join(dossier, 'f.sqlite'), '--date', app.asOf, ...plus], { encoding: 'utf8', maxBuffer: 1 << 26 })) as T;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

/** Le nom de la barre d'un besoin, et sa partie pleine : ce que le dessin affirme. */
const barre = (dans: Element) =>
  tous('[data-graphique]', dans).map((e) => [net(e.getAttribute('aria-label')!), Math.round(parseFloat(e.querySelector<HTMLElement>('.plein')?.style.width ?? '0') * 100), !!e.querySelector('.creux')]);
const dite = (x: { name: string; held: number; amount: number; dueDate?: string; shortfall: number }) => [
  `${x.name} : ${euros(x.held)} retenus sur ${euros(x.amount)}${x.dueDate ? `, le ${jour(x.dueDate)}` : ''}${x.shortfall > 0 ? `, il manquera ${euros(x.shortfall)}` : ''}`,
  Math.round(Math.min(1, Math.max(0, x.held) / x.amount) * 10_000),
  x.shortfall > 0 && x.held < x.amount,
];

function memesEcheances(carte: Element, lues: Echeance[], figure: Figure): void {
  expect(tous('[data-echeance]', carte).map((e) => [e.dataset['echeance'], barre(e)])).toEqual(lues.map((d) => [d.needId, d.amount > 0 ? [dite(d)] : []]));
  expect(t(carte.querySelector('[data-chiffre]'))).toBe(`${lues.length} échéances · ${euros(lues.reduce((s, d) => s + d.amount, 0))}`);
  expect([figure.count, figure.totals.map((x) => x.amount), figure.long]).toEqual([lues.length, [lues.reduce((s, d) => s + d.amount, 0)], !!carte.querySelector('details[data-repli]')]);
}

type Montre = Pick<Echeance, 'name' | 'held' | 'amount' | 'shortfall'> & { dueDate?: string };

/** Point 7, relu ici : les échéances en manque, les autres, puis les objectifs, qui viennent dans leur ordre. */
function choisi(s: Situation, tirelireId: string) {
  const dues = s.dueDates.filter((d) => d.tirelireId === tirelireId);
  const objectifs = (s.goals?.values.goals ?? []).filter((g) => g.tirelireId === tirelireId && !dues.some((d) => d.needId === g.needId));
  const rangs: Montre[] = [...dues.filter((d) => d.shortfall > 0), ...dues.filter((d) => d.shortfall === 0), ...objectifs.map((g) => ({ name: g.name, held: g.held, amount: g.target ?? 0, shortfall: 0 }))];
  const montre = rangs.find((x) => x.amount > 0);
  return montre && { ...montre, autres: rangs.length - 1 };
}

function memeAccueil(s: Situation): void {
  expect(tous('[data-tirelire]').map((e) => e.dataset['tirelire']).sort()).toEqual(s.forecast.tirelires.map((x) => x.id).sort());
  for (const x of s.forecast.tirelires) {
    const ligne = document.querySelector(`[data-tirelire="${x.id}"]`)!;
    const g = choisi(s, x.id);
    const manque = x.shortfall ? `Manque : ${euros(x.shortfall.amount)} le ${jour(x.shortfall.date)}` : '';
    const date = g?.dueDate;
    const deja = !!g && x.shortfall?.date === date && x.shortfall?.amount === -g.shortfall;
    const texte = !g ? '' : `${g.name === x.name ? '' : `${g.name} : `}${euros(g.held)} sur ${euros(g.amount)}${date ? ` · ${jour(date)}` : ''}${g.shortfall > 0 && !deja ? ` · il manquera ${euros(g.shortfall)}` : ''}${g.autres ? ` · et ${g.autres} autre${g.autres > 1 ? 's' : ''}` : ''}`;
    // Toute la ligne : le nom, le solde et le manque d'avant, puis la barre et son texte ; rien d'autre (points 8 à 10).
    expect([...ligne.children].map((e) => t(e)), x.name).toEqual([net(x.name), euros(x.start), ...(manque ? [manque] : []), ...(texte ? [texte] : [])]);
    expect(barre(ligne), x.name).toEqual(g ? [dite(g)] : []);
  }
}

async function ouvrir(l: Ledger, date: string) {
  localStorage.clear();
  await ouvrirLApplication();
  await app.replaceWith(l);
  app.asOf = date;
  await rendu();
}
async function rapport(): Promise<Element> {
  await allerA('Bilan');
  await ouvrirLaListeDesBilans();
  await presser(tous('[data-patron="general"]')[0]!);
  return document.querySelector('[data-echeance]')!.closest('.card')!;
}

describe('[niveau 1] I12 · #1043 · ce que chaque tirelire a réuni est ce que rendent les commandes rapport et situation', () => {
  for (const [nom, faire, date] of [['l’exemple', exampleLedger, JOUR_DE_L_EXEMPLE], ['le fichier inventé', enDessin, JOUR_DE_L_EXEMPLE], ['le fichier inventé, plus tard', enDessin, '2026-11-18']] as const) {
    it(`${nom} : le rapport, « Où j’en suis » et l’accueil, au centime, sans rien écrire`, async () => {
      await ouvrir(faire(), date);
      const avant = structuredClone(projet());
      const s = commande<Situation>('situation');
      const r = commande<{ blocks: Bloc[] }>('rapport', '--patron', 'general').blocks.find((b) => b.block === 'upcomingDueDates')!;
      expect(r.values.dueDates).toEqual(s.dueDates);
      expect(r).toMatchObject({ part: 'observed', actions: 0, figure: s.figures.dueDates });
      if (faire === enDessin) expect(s.dueDates.filter((d) => d.shortfall > 0).length).toBeGreaterThan(2);
      memesEcheances(await rapport(), r.values.dueDates, r.figure);
      await allerAuBilan('Où j’en suis');
      memesEcheances(document.querySelector('[data-echeances]')!, s.dueDates, s.figures.dueDates);
      await presser(document.querySelector<HTMLButtonElement>('.topbar .accueil-entree')!);
      memeAccueil(s);
      expect(projet()).toEqual(avant);
    }, 120_000);
  }

  it.fails('témoin rouge · une commande dont une échéance retient un centime de plus que l’écran', async () => {
    await ouvrir(enDessin(), JOUR_DE_L_EXEMPLE);
    const s = commande<Situation>('situation');
    s.dueDates[0]!.held += 1;
    await allerAuBilan('Où j’en suis');
    memesEcheances(document.querySelector('[data-echeances]')!, s.dueDates, s.figures.dueDates);
  }, 120_000);
});
