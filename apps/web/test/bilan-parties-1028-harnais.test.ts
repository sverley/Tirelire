// @vitest-environment jsdom
/**
 * Harnais d'audit de #1028 (1/2) — au registre sous I12 et I10 : les parties et les deux nombres que l'écran du rapport montre sont
 * ceux de la commande `rapport`, et lire un rapport n'écrit rien. Le reste : `bilan-parties-1028-ecran-harnais.test.ts`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { exampleLedger, JOUR_DE_L_EXEMPLE, REPORT_PARTS, type Report, type ReportTemplate } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

/** Des modèles personnels sur l'exemple : des points des deux natures, un de chaque, des points à ajuster seulement. */
const MODELES: ReportTemplate[] = [
  { id: 'mele', name: 'Mêlé', blocks: [{ block: 'adjustments' }, { block: 'durationTotals' }, { block: 'standingTransfers' }, { block: 'oneOffTransfers' }] },
  { id: 'un', name: 'Un de chaque', blocks: [{ block: 'standingTransfers' }, { block: 'adjustments' }], scope: { accounts: ['acc-enfants'] } },
  { id: 'aj', name: 'Ajuster', blocks: [{ block: 'incomeSplit' }, { block: 'adjustments' }] },
];

/** Ce que rend la commande `rapport`, lancée à part, telle qu'on la lance, sur la copie du projet ouvert. */
function commande(patron: string): Report {
  const dossier = mkdtempSync(join(tmpdir(), 'rapport-1028-'));
  try {
    writeFileSync(join(dossier, 'f.sqlite'), app.store.export());
    const coeur = resolve(process.cwd(), '../../packages/core');
    const args = ['--experimental-transform-types', '--no-warnings', '--import', join(coeur, 'bin/resolution-ts.mjs'), join(coeur, 'bin/tirelire.ts')];
    return JSON.parse(execFileSync(process.execPath, [...args, 'rapport', join(dossier, 'f.sqlite'), '--date', app.asOf, '--patron', patron], { encoding: 'utf8', maxBuffer: 1 << 26 })) as Report;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

async function ouvrir(patron: string): Promise<void> {
  await allerA('Bilan');
  await presser(tous('[data-bilan-affiche]')[0]!);
  await presser(tous(`[data-patron="${patron}"]`)[0]!);
}

const titre = () => t(document.querySelector('main h1'));
const listes = () => tous('main [data-points]').map((ul) => [t(document.getElementById(ul.getAttribute('aria-labelledby')!)), tous('button', ul).map(t)]);
const corps = () => tous('main h2, main [data-bloc]').map((x) => (x.tagName === 'H2' ? t(x) : x.dataset['bloc']));

const points = (n: number) => `${n} point${n > 1 ? 's' : ''}`;

/** L'écran montre les nombres, les listes et les parties que rend la commande ; rien n'est constaté et à faire à la fois. */
function memeRapport(r: Report): void {
  const { toDo, toAdjust, blocks } = r.headline;
  expect(r.blocks.filter((b) => b.part === 'observed' && b.actions)).toEqual([]);
  expect(toDo).toBe(blocks.filter((b) => b.part === 'toDo').reduce((s, b) => s + b.actions, 0));
  expect(toAdjust).toBe(blocks.filter((b) => b.part === 'toAdjust').reduce((s, b) => s + b.actions, 0));
  expect(toDo + toAdjust).toBe(r.actions);
  expect(titre()).toBe(!toAdjust ? `${points(toDo)} à faire` : toDo ? `${points(toDo)} à faire, ${toAdjust} à ajuster` : `${points(toAdjust)} à ajuster`);
  expect(listes()).toEqual(
    (['toDo', 'toAdjust'] as const).flatMap((partie) => {
      const b = blocks.filter((x) => x.part === partie);
      return b.length ? [[REPORT_PARTS[partie], b.map((x) => `${x.name} ${x.actions}`)]] : [];
    }),
  );
  expect(corps()).toEqual(r.blocks.flatMap((b, i) => [...(b.part !== r.blocks[i - 1]?.part ? [REPORT_PARTS[b.part]] : []), b.block]));
}

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
  await app.replaceWith({ ...exampleLedger(), reportTemplates: MODELES });
  app.asOf = JOUR_DE_L_EXEMPLE;
  await rendu();
});

describe('[niveau 1] I12 · #1028 · les parties et les deux nombres de l’écran sont ceux de la commande `rapport`', () => {
  it('le modèle général et des modèles personnels : mêmes nombres, mêmes parties, comptés à part', async () => {
    const titres: string[] = [];
    for (const patron of ['general', ...MODELES.map((m) => m.id)]) {
      await ouvrir(patron);
      memeRapport(commande(patron));
      titres.push(titre());
    }
    expect(titres[2]).toBe('1 point à faire, 1 à ajuster');
    expect(titres[3]).toMatch(/^\d+ points à ajuster$/);
  }, 120_000);

  it.fails('témoin rouge · une commande qui ne compte pas les mêmes points à ajuster', async () => {
    await ouvrir('mele');
    const r = commande('mele');
    r.headline.toAdjust += 1;
    r.actions += 1;
    memeRapport(r);
  }, 120_000);
});

describe('[niveau 1] I10 · #1028 · lire un rapport n’écrit rien, et un modèle personnel garde sa composition', () => {
  /** Rien n'est écrit depuis `avant` : le projet, ses modèles compris. */
  async function lire(): Promise<string> {
    const avant = JSON.stringify(app.store.load());
    await ouvrir('mele');
    for (const b of tous('main [data-points] button')) await presser(b);
    expect(tous('main [data-bloc]').map((x) => x.dataset['bloc'])).toEqual(MODELES[0]!.blocks!.map((b) => b.block));
    return avant;
  }
  it('ouvrir, suivre les boutons de l’en-tête, lire par la commande : rien ne change', async () => {
    const avant = await lire();
    commande('mele');
    expect(JSON.stringify(app.store.load())).toBe(avant);
    expect(app.store.load().reportTemplates.find((x) => x.id === 'mele')!.blocks).toEqual(MODELES[0]!.blocks);
  }, 120_000);

  it.fails('témoin rouge · un modèle personnel réordonné à la lecture', async () => {
    const avant = await lire();
    app.store.upsert('reportTemplates', { ...MODELES[0]!, blocks: [...MODELES[0]!.blocks!].reverse() });
    expect(JSON.stringify(app.store.load())).toBe(avant);
  }, 120_000);
});
