// @vitest-environment jsdom
/**
 * Harnais d'audit de #1044 (1/4) — au registre sous I12 : la courbe que dessine le détail d'un compte et d'une tirelire
 * est celle que rend la commande `situation`. Le reste : le cœur, `…-ecran-harnais.test.ts`, et le téléphone dans le navigateur.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addDays, bilanPeriods, exampleLedger, formatCents, JOUR_DE_L_EXEMPLE, shortDate, type BalanceCurve, type BalancePoint, type Ledger } from '@tirelire/core';
import { LECTURE, dansLeTemps } from '../../../packages/core/test/soldes-1044-donnees';
import { allerAuBilan, app, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

window.scrollTo = (() => {}) as typeof window.scrollTo;

const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const euros = (c: number) => net(formatCents(c));
const le = (d: string) => net(shortDate(d as never));
const jours = (de: string, a: string) => (Date.parse(a) - Date.parse(de)) / 86_400_000;

/** La commande lancée à part, telle qu'on la lance, sur la copie du projet ouvert, qu'elle laisse identique. */
function situation(periode: string): BalanceCurve[] {
  const dossier = mkdtempSync(join(tmpdir(), 'soldes-1044-'));
  try {
    const fichier = join(dossier, 'f.sqlite');
    writeFileSync(fichier, app.store.export());
    const avant = readFileSync(fichier);
    const coeur = resolve(process.cwd(), '../../packages/core');
    const args = ['--experimental-transform-types', '--no-warnings', '--import', join(coeur, 'bin/resolution-ts.mjs'), join(coeur, 'bin/tirelire.ts')];
    const sortie = execFileSync(process.execPath, [...args, 'situation', fichier, '--date', app.asOf, '--periode', periode], { encoding: 'utf8', maxBuffer: 1 << 26 });
    expect(readFileSync(fichier).equals(avant), 'la commande a écrit').toBe(true);
    return (JSON.parse(sortie) as { curves: BalanceCurve[] }).curves;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

interface Lue { id: string; texte: string; traces: { prevu: boolean; d: string }[] }
const lireLEcran = (): Lue[] =>
  tous('[data-solde-prevu]').map((e) => ({
    id: e.dataset['soldePrevu']!,
    texte: t(e),
    traces: tous('.dessin path', e).map((p) => ({ prevu: p.classList.contains('prevu'), d: p.getAttribute('d')! })),
  }));

/** Les marches d'un tracé en escalier, rapportées aux jours et aux montants par l'étendue et l'échelle de la courbe. */
function marches(d: string, c: BalanceCurve, min: number, max: number): BalancePoint[] {
  return [...d.matchAll(/H([\d.]+)V([\d.]+)/g)].map(([, x, y]) => ({
    date: addDays(c.from, Math.round((Number(x) / 1000) * jours(c.from, c.to))),
    amount: max === min ? max : Math.round(max - ((Number(y) - 4) / 92) * (max - min)),
  }));
}

/** Ce que l'écran montre et ce que la commande rend : les courbes, leurs chiffres en texte et les points dessinés. */
function confronter(lues: Lue[], curves: BalanceCurve[], lecture: string): void {
  expect(lues.map((l) => l.id)).toEqual(curves.map((c) => c.id));
  curves.forEach((c, i) => {
    const l = lues[i]!;
    const montants = [...c.real, ...c.planned].map((p) => p.amount);
    const [min, max] = [Math.min(...montants), Math.max(...montants)];
    expect(l.texte).toContain(`Au plus bas du ${le(c.searched.from)} au ${le(c.searched.to)} : ${euros(c.lowest.amount)} le ${le(c.lowest.date)}`);
    expect(l.texte).toContain(`Échelle : de ${euros(min)} à ${euros(max)}`);
    if (c.real.length) expect(l.texte).toContain(`Au ${le(c.from)} : ${euros(c.real[0]!.amount)}`);
    expect(l.texte).toContain(c.real.length ? `réel jusqu’au ${le(lecture)},` : `prévu à partir du ${le(lecture)}`);
    expect(l.traces.map((x) => x.prevu)).toEqual(c.real.length ? [false, true] : [true]);
    if (c.real.length) expect(marches(l.traces[0]!.d, c, min, max), `${c.id}, réel`).toEqual(c.real);
    expect(marches(l.traces.at(-1)!.d, c, min, max), `${c.id}, prévu`).toEqual(c.planned);
  });
}

async function poser(l: Ledger, jour: string) {
  localStorage.clear();
  await ouvrirLApplication();
  await app.replaceWith(l);
  app.asOf = jour as never;
  await rendu();
  await allerAuBilan('Où j’en suis');
}

/** Ouvre les deux listes et chaque détail. */
async function deplier() {
  for (const d of tous<HTMLDetailsElement>('main details')) d.open = true;
  await rendu();
  for (const b of tous<HTMLButtonElement>('main button[aria-expanded="false"]').filter((x) => t(x).startsWith('Détail'))) await presser(b);
}

describe('[niveau 1] I12 · #1044 · la courbe d’un solde est celle de la commande situation', () => {
  it.each([
    ['l’exemple', exampleLedger, JOUR_DE_L_EXEMPLE],
    ['le fichier inventé', dansLeTemps, LECTURE],
  ] as const)('%s : les mêmes courbes, les mêmes chiffres, les mêmes points, à chaque période, sans rien écrire (I10)', async (_, faire, jour) => {
    await poser(faire(), jour);
    const avant = JSON.stringify(projet());
    for (const p of bilanPeriods(app.ledger, jour as never)) {
      await presser(tous<HTMLButtonElement>('main .actions button').find((b) => t(b).startsWith(p.label))!);
      await deplier();
      const curves = situation(p.start > jour ? p.start : jour);
      expect(curves.length).toBeGreaterThan(2);
      confronter(lireLEcran(), curves, jour);
    }
    expect(JSON.stringify(projet())).toBe(avant);
  }, 120_000);

  it('témoin rouge · une commande dont un point prévu a un centime de plus que la courbe', async () => {
    await poser(dansLeTemps(), LECTURE);
    await deplier();
    const curves = situation(LECTURE);
    confronter(lireLEcran(), curves, LECTURE);
    const fausses = structuredClone(curves);
    // Un point intérieur à l'échelle : ni les chiffres en texte ni l'échelle n'en bougent, seul le dessin le dit.
    const [c, p] = fausses
      .flatMap((c) => {
        const montants = [...c.real, ...c.planned].map((x) => x.amount);
        return c.planned.slice(1).filter((x) => x.amount > Math.min(...montants) && x.amount < Math.max(...montants) - 1 && x.amount !== c.lowest.amount).map((p) => [c, p] as const);
      })[0]!;
    p.amount += 1;
    expect(() => confronter(lireLEcran(), fausses, LECTURE)).toThrow(`${c.id}, prévu`);
  }, 120_000);
});
