// @vitest-environment jsdom
/**
 * Harnais d'audit de #1030 (1/2) — au registre sous I12 : les chiffres qu'« Où j'en suis » montre sont ceux des
 * commandes `situation` et `matelas`. Le reste du besoin : `ou-j-en-suis-1030-ecran-harnais.test.ts`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatCents } from '@tirelire/core';
import { allerAuBilan, app, cliquerExactement, fixerLeJour, ouvrirLApplication, rendu, t, tous } from './ecran';
import { fourni, LE_20 } from './ou-j-en-suis-1030-donnees';

fixerLeJour(LE_20);

interface Chiffre { count: number; totals: { of?: string; amount: number }[]; withoutAmount?: number; short?: number; byState?: Record<string, number> }
interface Situation { figures: Record<string, Chiffre>; periods: { start: string; label: string }[] }

/** Une commande lancée à part, telle qu'on la lance, sur la copie du projet ouvert. */
function commande<T>(nom: string, ...plus: string[]): T {
  const dossier = mkdtempSync(join(tmpdir(), 'ou-j-en-suis-1030-'));
  try {
    writeFileSync(join(dossier, 'f.sqlite'), app.store.export());
    const coeur = resolve(process.cwd(), '../../packages/core');
    const args = ['--experimental-transform-types', '--no-warnings', '--import', join(coeur, 'bin/resolution-ts.mjs'), join(coeur, 'bin/tirelire.ts')];
    return JSON.parse(execFileSync(process.execPath, [...args, nom, join(dossier, 'f.sqlite'), '--date', app.asOf, ...plus], { encoding: 'utf8', maxBuffer: 1 << 26 })) as T;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ').trim();
const euros = (c: number) => net(formatCents(c));
const PAR_SENS: Record<string, string> = { income: 'entrées ', expense: 'sorties ' };
const ETATS: [string, string, string][] = [
  ['matched', 'rapprochée', 'rapprochées'],
  ['awaited', 'attendue', 'attendues'],
  ['toConfirm', 'à confirmer', 'à confirmer'],
  ['outsideWindow', 'arrivée hors de la fenêtre', 'arrivées hors de la fenêtre'],
  ['missing', 'non reçue', 'non reçues'],
];
const n = (x: number, un: string, plusieurs: string) => `${x} ${x > 1 ? plusieurs : un}`;

/** La figure de la commande que chaque liste de l'écran montre. */
const CLE: Record<string, string> = { Comptes: 'accounts', Tirelires: 'tirelires', 'Prochaines échéances': 'dueDates', 'Objectifs d’épargne': 'goals', Matelas: 'matelas', 'Revenus saisonniers': 'seasons', 'Attendus, non reçus': 'missing', 'Attendus, arrivés hors de la fenêtre': 'outsideWindow', 'Attendus, à confirmer': 'toConfirm', 'Ordres permanents': 'standingOrders' };

/** Les chiffres de la commande, en mots, comme le besoin les écrit (points 2 et 3). */
function attendus(f: Record<string, Chiffre>): Record<string, string> {
  const dit = (c: Chiffre, un: string, plusieurs: string) =>
    [n(c.count, un, plusieurs), ...c.totals.map((x) => (x.of ? PAR_SENS[x.of]! : '') + euros(x.amount))].join(' · ') + (c.withoutAmount ? `, dont ${c.withoutAmount} sans montant` : '') + (c.short ? ` · ${c.short} en manque` : '');
  return {
    Comptes: dit(f['accounts']!, 'compte', 'comptes'),
    Tirelires: dit(f['tirelires']!, 'tirelire', 'tirelires'),
    'Prochaines échéances': dit(f['dueDates']!, 'échéance', 'échéances'),
    'Objectifs d’épargne': dit(f['goals']!, 'objectif d’épargne', 'objectifs d’épargne'),
    Matelas: dit(f['matelas']!, 'matelas', 'matelas'),
    'Revenus saisonniers': `${dit(f['seasons']!, 'revenu saisonnier', 'revenus saisonniers')} reçus`,
    'Attendus, non reçus': dit(f['missing']!, 'attendu non reçu', 'attendus non reçus'),
    'Attendus, arrivés hors de la fenêtre': dit(f['outsideWindow']!, 'attendu hors de la fenêtre', 'attendus hors de la fenêtre'),
    'Attendus, à confirmer': dit(f['toConfirm']!, 'attendu à confirmer', 'attendus à confirmer'),
    'Ordres permanents': `${n(f['standingOrders']!.count, 'occurrence', 'occurrences')} · ${ETATS.filter(([e]) => f['standingOrders']!.byState![e]).map(([e, un, plusieurs]) => n(f['standingOrders']!.byState![e]!, un, plusieurs)).join(', ')}`,
  };
}

/** Le chiffre que l'écran montre sous chaque titre : le premier élément qui le porte, dans la suite du titre. */
function montres(): Record<string, string> {
  return Object.fromEntries(
    tous('main h2, main h3').flatMap((h) => {
      const suite = h.nextElementSibling!;
      const c = suite.matches('[data-chiffre]') ? suite : suite.querySelector(':scope > [data-chiffre]');
      return c ? [[t(h), t(c)]] : [];
    }),
  );
}

async function ouvrir() {
  await ouvrirLApplication();
  await app.replaceWith(fourni());
  await rendu();
  await allerAuBilan('Où j’en suis');
}

/** L'écran montre, sous chaque titre, le chiffre que donnent les figures de la commande. */
function memesChiffres(figures: Record<string, Chiffre>): void {
  const voulu = attendus(figures);
  // Une liste d'une ligne n'a pas de chiffre à part (point 2).
  const combien = Object.values(figures).map((c) => c.count);
  expect(combien).toHaveLength(10);
  expect(montres()).toEqual(Object.fromEntries(Object.entries(voulu).filter(([titre]) => figures[CLE[titre]!]!.count > 1)));
}

describe('[niveau 1] I12 · #1030 · les chiffres des listes sont ceux des commandes situation et matelas', () => {
  it('pour la période en cours et la suivante, au centime', async () => {
    await ouvrir();
    const { periods } = commande<Situation>('situation');
    const matelas = commande<{ figure: Chiffre }>('matelas').figure;
    for (const [i, p] of [periods[0]!, periods[1]!].entries()) {
      if (i) expect(await cliquerExactement(p.label)).toBe(true);
      memesChiffres({ ...commande<Situation>('situation', '--periode', p.start).figures, matelas });
      // Le jeu donne à voir toutes les listes, en cours, sauf les échéances, dont le chiffre se lit au harnais de #1043 ; sans quoi la comparaison ne prouverait rien.
      if (!i) expect(Object.keys(montres())).toHaveLength(9);
    }
  }, 120_000);

  it.fails('témoin rouge · une commande dont un total n’est pas celui de l’écran', async () => {
    await ouvrir();
    const figures: Record<string, Chiffre> = { ...commande<Situation>('situation').figures, matelas: commande<{ figure: Chiffre }>('matelas').figure };
    figures['accounts']!.totals[0]!.amount += 1;
    memesChiffres(figures);
  }, 120_000);
});
