// @vitest-environment jsdom
/**
 * Harnais d'audit de #1027 (1/2) — au registre sous I12 et I10 : les chiffres et les groupes que l'écran du rapport montre sont ceux
 * de la commande `rapport`, et le geste d'un groupe n'écrit ni ne coche rien. Le reste : `listes-repliees-1027-ecran-harnais.test.ts`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { exampleLedger, formatCents, type ReportBlock } from '@tirelire/core';
import { app, ouvrirLApplication, presser, t, tous } from './ecran';
import { fourni, lireLeRapport } from './listes-repliees-1027-donnees';
import { JOUR } from './rapport-629-donnees';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const euros = (c: number) => net(formatCents(c));
const bloc = (id: string) => tous(`main [data-bloc="${id}"]`)[0]!;

/** Les blocs que rend la commande, lancée à part, telle qu'on la lance, sur la copie du projet ouvert. */
function commande(): ReportBlock[] {
  const dossier = mkdtempSync(join(tmpdir(), 'rapport-1027-'));
  try {
    writeFileSync(join(dossier, 'f.sqlite'), app.store.export());
    const coeur = resolve(process.cwd(), '../../packages/core');
    const args = ['--experimental-transform-types', '--no-warnings', '--import', join(coeur, 'bin/resolution-ts.mjs'), join(coeur, 'bin/tirelire.ts')];
    const sortie = execFileSync(process.execPath, [...args, 'rapport', join(dossier, 'f.sqlite'), '--date', app.asOf], { encoding: 'utf8', maxBuffer: 1 << 26 });
    return (JSON.parse(sortie) as { blocks: ReportBlock[] }).blocks;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

/** Les lignes que chaque bloc montre, repliées ou non. */
const LIGNES: Partial<Record<ReportBlock['block'], string>> = {
  standingTransfers: '[data-ordre]',
  oneOffTransfers: '[data-virement]',
  upcomingDueDates: '.row',
  goalProgress: '[data-objectif]',
  tirelireTransfers: '[data-evolution]',
  regularTransfers: '[data-destination]',
  categorySpending: '[data-categorie][data-niveau="1"]',
  budgetComparison: '[data-comparaison]',
  missingFlows: '.row',
  adjustments: '[data-ajustement]',
};
/** La ligne d'un virement proposé, au-dessus de son geste. */
const virements = (dans: HTMLElement) => tous('[data-proposition-virement]', dans).map((x) => x.previousElementSibling as HTMLElement);
const centimes = (texte: string) => {
  const m = /([−+]?)([\d ]+),(\d\d) €/.exec(net(texte));
  if (!m) throw new Error(`aucun montant dans « ${texte} »`);
  return (m[1] === '−' ? -1 : 1) * (Number(m[2]!.replace(/ /g, '')) * 100 + Number(m[3]));
};
const somme = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Les totaux que donnent les montants montrés, ligne par ligne, selon la règle du point 3. */
function totauxMontres(b: ReportBlock & { status: 'read' }, lignes: HTMLElement[]): number[] {
  if (b.block === 'standingTransfers' || b.block === 'adjustments') return [];
  if (b.block === 'tirelireTransfers') return [/mis de côté [\d\s\u00a0\u202f]+,\d\d €/, /repris [\d\s\u00a0\u202f]+,\d\d €/].map((r) => somme(lignes.map((l) => centimes(r.exec(net(t(l)))![0])))).filter((x, i) => x || !i);
  const comptees = b.block === 'oneOffTransfers' ? lignes.filter((_, i) => b.values.transfers[i]!.status === 'todo') : lignes;
  const montants = comptees.map((l) => centimes(t(l.querySelector('.num'))));
  if (b.block !== 'missingFlows' && b.block !== 'budgetComparison') return montants.length ? [somme(montants)] : [];
  return [somme(montants.filter((x) => x > 0)), -somme(montants.filter((x) => x < 0))].filter((x) => x);
}

/** L'écran montre, pour chaque bloc lu, le nombre et le ou les totaux que rend la commande, et ce sont ceux de ses lignes. */
function memesChiffres(blocs: ReportBlock[]): void {
  expect(tous('main [data-bloc]').map((x) => x.dataset['bloc'])).toEqual(blocs.map((b) => b.block));
  for (const b of blocs) {
    if (b.status !== 'read') continue;
    const e = bloc(b.block);
    if (b.block === 'incomeSplit') {
      expect(t(e.querySelector('[data-chiffre]'))).toContain(euros(b.values.incomes));
      continue;
    }
    if (b.block === 'durationTotals') {
      for (const x of [b.values.total.income, b.values.total.expense, b.values.total.setAside]) expect(t(e)).toContain(euros(x));
      continue;
    }
    const f = b.figure!;
    const lignes = b.block === 'transfersToConfirm' ? virements(e) : tous(LIGNES[b.block]!, e);
    const dit = t(e.querySelector('[data-chiffre]'));
    expect(f.count + (f.watch ?? 0), b.block).toBe(lignes.length);
    expect(f.totals.map((x) => x.amount), b.block).toEqual(totauxMontres(b, lignes));
    if (b.block === 'standingTransfers') {
      const n = b.values.counts;
      for (const x of [n.toUpdate && `${n.toUpdate} à mettre à jour`, `${n.inPlace} en place`]) expect(dit).toContain(x || '');
    } else if (f.lines > 1) {
      expect(dit, b.block).toMatch(f.count ? new RegExp(`^${f.count} `) : /^Aucun /);
      for (const x of f.totals) expect(dit, b.block).toContain(euros(x.amount));
    } else expect(e.querySelector('[data-chiffre]'), b.block).toBeNull();
  }
}
const cote = (c: { accountId: string; name: string } | { toChoose: unknown[] }) => ('accountId' in c ? c.name : 'un compte à choisir');

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 1] I12 · #1027 · les chiffres et les groupes du rapport sont ceux de la commande', () => {
  it('l’exemple : chaque bloc, au centime (points 1 à 4)', async () => {
    await lireLeRapport(exampleLedger(), '2026-09-06');
    memesChiffres(commande());
  }, 120_000);

  it('des listes longues, des sens opposés et des virements à confirmer : chaque bloc, et chaque groupe, au centime (points 3, 4, 8 à 10, 12)', async () => {
    await lireLeRapport(fourni());
    const blocs = commande();
    memesChiffres(blocs);
    const b = blocs.find((x) => x.block === 'transfersToConfirm') as Extract<ReportBlock, { block: 'transfersToConfirm'; status: 'read' }>;
    const groupes = tous('[data-groupe-virements]');
    expect(groupes).toHaveLength(3);
    expect(b.values.groups.map((g) => [`${cote(g.from)} → ${cote(g.to)}`, g.count, euros(g.total)])).toEqual(
      groupes.map((g) => [t(g.querySelector('.row strong')), virements(g).length, euros(somme(virements(g).map((x) => Math.abs(centimes(t(x.querySelector('.num')))))))]),
    );
    for (const [i, g] of b.values.groups.entries()) expect(t(groupes[i]!.querySelector('.row'))).toMatch(new RegExp(`${g.count} virements? ?${euros(g.total)}$`));
    expect(b.values.groups.flatMap((g) => g.operationIds).sort()).toEqual(b.values.pairs.flatMap((p) => [p.debitId, p.creditId]).sort());
    expect(b.actions).toBe(b.figure!.count);
  }, 120_000);

  it.fails('témoin rouge · une commande dont un total n’est pas celui de l’écran', async () => {
    await lireLeRapport(exampleLedger(), '2026-09-06');
    const blocs = commande();
    blocs.find((b) => b.figure?.totals.length)!.figure!.totals[0]!.amount += 1;
    memesChiffres(blocs);
  }, 120_000);
});

describe('[niveau 1] I10 · #1027 · le geste d’un groupe mène à ses opérations, sans rien cocher ni écrire', () => {
  /** Rien n'est écrit depuis `avant`, et rien n'est coché dans la liste. */
  const rienDeFait = (avant: string) => {
    expect(JSON.stringify(app.store.load())).toBe(avant);
    expect(tous<HTMLInputElement>('main [data-operation] input[type="checkbox"]').filter((x) => x.checked)).toEqual([]);
  };
  async function parLeGroupe() {
    await lireLeRapport(fourni(), JOUR);
    const avant = JSON.stringify(app.store.load());
    await presser(tous<HTMLButtonElement>('[data-groupe-virements] > .actions button')[0]!);
    expect(app.view).toBe('operations');
    expect(tous('main [data-operation]').length).toBeGreaterThan(2);
    return avant;
  }
  it('à l’arrivée, et au retour au rapport (point 11)', async () => {
    const avant = await parLeGroupe();
    rienDeFait(avant);
    await presser(tous('.topbar .back')[0]!);
    rienDeFait(avant);
  });
  it.fails('témoin rouge · un virement confirmé à l’arrivée', async () => {
    const avant = await parLeGroupe();
    app.store.upsert('operations', { ...app.ledger.operations.find((o) => o.id === 'a-debit')!, transferAccountId: 'reserve' });
    rienDeFait(avant);
  });
});
