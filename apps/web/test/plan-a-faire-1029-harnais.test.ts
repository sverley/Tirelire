// @vitest-environment jsdom
/**
 * Harnais d'audit de #1029 (1/2) — au registre sous I4, I10 et I12 : ce qui est à faire sur le Plan n'est jamais derrière un
 * repli, replier et déplier n'écrivent rien, et l'écran montre ce que rend la commande `plan`. Le reste : `plan-a-faire-1029-ecran-harnais.test.ts`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { exampleLedger, formatCents, periodsAround, type Ledger } from '@tirelire/core';
import { enPlace, livrets } from './plan-a-faire-1029-donnees';
import { allerA, app, cliquerExactement, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

const LECTURE = '2026-06-10';
fixerLeJour(LECTURE);

const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const euros = (c: number) => net(formatCents(c));
const carte = (id: string) => document.querySelector<HTMLElement>(`[data-compte-plan="${id}"]`)!;
const derriereUnRepli = (e: Element) => !!e.closest('details:not([open])');
const boutonDe = (id: string, texte: string) => tous<HTMLButtonElement>('button', carte(id)).find((b) => t(b) === texte);
const lignes = () => tous<HTMLButtonElement>('main .ligne-compte');

async function poser(l: Ledger) {
  await app.replaceWith(l);
  await rendu();
  await allerA('Plan');
}
const contenu = () => JSON.stringify(app.store.load());

/** Ce que rend la commande, lancée à part, sur la copie du projet ouvert. */
function commande(...options: string[]): any {
  const dossier = mkdtempSync(join(tmpdir(), 'plan-1029-'));
  try {
    writeFileSync(join(dossier, 'f.sqlite'), app.store.export());
    const coeur = resolve(process.cwd(), '../../packages/core');
    const args = ['--experimental-transform-types', '--no-warnings', '--import', join(coeur, 'bin/resolution-ts.mjs'), join(coeur, 'bin/tirelire.ts')];
    return JSON.parse(execFileSync(process.execPath, [...args, 'plan', join(dossier, 'f.sqlite'), '--date', app.asOf, ...options], { encoding: 'utf8', maxBuffer: 1 << 26 }));
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

/** L'ordre à poser d'un compte : sa carte entière, sans ligne ni repli, et son geste primaire. */
function ordreAPoser(id: string): void {
  expect(carte(id).querySelector('.ligne-compte'), id).toBeNull();
  expect(derriereUnRepli(carte(id)), id).toBe(false);
  const geste = boutonDe(id, 'Enregistrer mon ordre permanent');
  expect(geste, id).toBeTruthy();
  expect(geste!.classList.contains('primary')).toBe(true);
  expect(derriereUnRepli(geste!)).toBe(false);
}

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 1] I4 · #1029 · l’ordre à poser se lit et se pose sans rien déplier', () => {
  const neufs = Array.from({ length: 7 }, (_, i) => ({ id: `n${i + 1}`, demande: 10000 + i * 500 }));

  it('sur une base neuve, sept ordres à créer : sept cartes entières, à côté de sept comptes en place repliés (points 3 et 6)', async () => {
    await poser(livrets([...neufs, ...enPlace(7)]));
    for (const { id, demande } of neufs) {
      ordreAPoser(id);
      expect(t(carte(id))).toContain(euros(demande));
      expect(t(carte(id))).toContain('Ordre permanent proposé');
    }
  });

  it('une tirelire ajoutée à la base vide : l’ordre proposé est là, et le poser le laisse sous les yeux (points 3 et 8)', async () => {
    await poser(livrets([{ id: 'n1', demande: 10000 }]));
    ordreAPoser('n1');
    await presser(boutonDe('n1', 'Enregistrer mon ordre permanent')!);
    expect(carte('n1').querySelector('.ligne-compte')).toBeNull();
    expect(derriereUnRepli(carte('n1'))).toBe(false);
    expect(t(carte('n1'))).toContain('au montant du budget');
  });

  it.fails('témoin rouge · un ordre à poser derrière le repli des comptes en place', async () => {
    await poser(livrets([...neufs, ...enPlace(7)]));
    document.querySelector('main details[data-repli]')!.append(carte('n1'));
    ordreAPoser('n1');
  });
});

describe('[niveau 1] I10 · #1029 · un écart signalé n’est jamais réduit à une ligne, et replier n’écrit rien', () => {
  const ECARTS = [
    { id: 'plus', demande: 20000, vire: 10000 },
    { id: 'moins', demande: 10000, vire: 20000 },
  ];

  /** La carte d'un ordre à corriger : entière, avec l'ancien montant, le nouveau, et son geste. */
  function ecartSignale(id: string, ancien: number, nouveau: number): void {
    expect(carte(id).querySelector('.ligne-compte'), id).toBeNull();
    expect(derriereUnRepli(carte(id)), id).toBe(false);
    for (const x of [ancien, nouveau]) expect(t(carte(id)), id).toContain(euros(x));
    expect(boutonDe(id, 'Confirmer mon nouvel ordre'), id).toBeTruthy();
  }

  it('au-dessus comme au-dessous de ce que le budget demande, et pour un ordre que le budget ne demande plus (points 1 et 3)', async () => {
    const l = livrets([...ECARTS, { id: 'plus-demande', demande: 10000, vire: 10000 }, ...enPlace(7)]);
    l.needs = l.needs.filter((n) => n.id !== 'b-plus-demande');
    await poser(l);
    ecartSignale('plus', 10000, 20000);
    ecartSignale('moins', 20000, 10000);
    expect(carte('plus-demande').querySelector('.ligne-compte')).toBeNull();
    expect(derriereUnRepli(carte('plus-demande'))).toBe(false);
    expect(boutonDe('plus-demande', 'Supprimer l’ordre enregistré')).toBeTruthy();
  });

  it('déplier la liste, déplier et replier une carte, changer de période : rien n’est écrit (point 19)', async () => {
    const l = livrets([...ECARTS, ...enPlace(7)]);
    await poser(l);
    const avant = contenu();
    for (const d of tous<HTMLDetailsElement>('main details')) await presser(d.querySelector<HTMLElement>(':scope > summary')!);
    for (const ligne of lignes()) await presser(ligne);
    for (const ligne of lignes()) await presser(ligne);
    for (const p of periodsAround(l, LECTURE, 2, 3)) expect(await cliquerExactement(p.label)).toBe(true);
    expect(contenu()).toBe(avant);
  });

  it.fails('témoin rouge · un écart signalé réduit à une ligne', async () => {
    await poser(livrets([...ECARTS, ...enPlace(1)]));
    carte('plus').querySelector('.row')!.classList.add('ligne-compte');
    ecartSignale('plus', 10000, 20000);
  });
});

/** L'écran montre la phrase, le côté de chaque carte et le chiffre de chaque section que rend la commande. */
function memeChose(lu: any): void {
  const f = lu.figures;
  const { toUpdate, inPlace, kept } = f.transfers;
  const gardes = kept ? `, ${kept} gardé${kept > 1 ? 's' : ''} tel${kept > 1 ? 's' : ''} quel${kept > 1 ? 's' : ''}` : '';
  expect(t(document.querySelector('[data-virements]'))).toBe(`${toUpdate ? `${toUpdate} à mettre à jour` : 'Aucun à mettre à jour'}, ${inPlace} en place${gardes}.`);

  const cartes = lu.cards.filter((c: any) => c.toDo !== undefined);
  expect(tous('main [data-compte-plan]').map((e) => e.dataset['comptePlan']).sort()).toEqual(cartes.map((c: any) => c.accountId).sort());
  for (const c of cartes) expect(!!carte(c.accountId).querySelector('.ligne-compte'), c.accountId).toBe(!c.toDo);
  expect(cartes.filter((c: any) => !c.toDo)).toHaveLength(f.accountsInPlace.count);

  const sous = (titre: string) => tous('main h2').find((h) => t(h) === titre)!.nextElementSibling!;
  const chiffre = (titre: string, debut: string, total: number) => {
    const e = sous(titre);
    expect(e.hasAttribute('data-chiffre'), titre).toBe(true);
    expect(t(e).startsWith(debut), `${titre} : ${t(e)}`).toBe(true);
    expect(t(e).endsWith(euros(total)), `${titre} : ${t(e)}`).toBe(true);
  };
  if (f.tirelires.lines > 1) chiffre('Tirelires', `${f.tirelires.count} objectif`, f.tirelires.totals[0].amount);
  if (f.incomes.lines > 1) chiffre('Revenus', `${f.incomes.count} revenus`, f.incomes.totals[0].amount);
  if (f.fixedCharges.lines > 1) chiffre('Charges fixes de la période', `${f.fixedCharges.count} charges fixes`, f.fixedCharges.totals[0].amount);
  const b = f.budgetByPeriod;
  expect(t(sous('Le budget, période par période'))).toBe(`${b.count} périodes${b.uncovered ? `, dont ${b.uncovered} où un objectif n’est pas couvert` : ''}`);
}

describe('[niveau 1] I12 · #1029 · ce que le Plan montre est ce que rend la commande `plan`', () => {
  /** Des ordres à créer, à corriger et en place, et des revenus qui ne couvrent pas tout. */
  function melange(): Ledger {
    const l = livrets([{ id: 'n1', demande: 500000 }, { id: 'plus', demande: 450000, vire: 10000 }, ...enPlace(6)]);
    return l;
  }

  it('la période en cours, puis une période à venir (points 1, 2, 11, 14 et 17)', async () => {
    const l = melange();
    await poser(l);
    const lu = commande();
    expect(lu.figures.transfers).toEqual({ toUpdate: 2, inPlace: 6, kept: 0 });
    expect(lu.figures.budgetByPeriod.uncovered).toBeGreaterThan(0);
    memeChose(lu);
    const suivante = periodsAround(l, LECTURE, 0, 1)[1]!;
    expect(await cliquerExactement(suivante.label)).toBe(true);
    memeChose(commande('--periode', suivante.start));
  }, 120_000);

  it('l’exemple, à douze périodes', async () => {
    await poser(exampleLedger());
    expect(await cliquerExactement('12 périodes')).toBe(true);
    memeChose(commande('--periodes', '12'));
  }, 120_000);

  it.fails('témoin rouge · une commande dont un compte à faire est dit en place', async () => {
    await poser(melange());
    const lu = commande();
    lu.cards.find((c: any) => c.accountId === 'n1').toDo = false;
    memeChose(lu);
  }, 120_000);
});
