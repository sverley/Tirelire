// @vitest-environment jsdom
/**
 * Tests du codeur de #474, sans navigateur : le Plan montre le budget d'une période, sans solde
 * (points 1 à 5), et les mots du budget se disent de même dans l'assistant et les réglages (point 6).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computePlan, euros, exampleLedger, periodReadingDate, periodsAround, readBudgetAhead, type Ledger } from '@tirelire/core';
import { allerA, app, cliquerExactement, ecran, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { money, shortDate, STATUS_LABELS } from '../src/lib/format';

const LECTURE = '2026-09-06';
fixerLeJour(LECTURE);
const fmt = (c: number) => money(c).replace(/[\s  ]+/g, ' ');

async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Plan');
}
/** L'exemple, avec un versement au budget, placé sur une tirelire à lui. */
function avecVersement(): Ledger {
  const l = exampleLedger();
  l.needs.push({ id: 'need-versant', tirelireId: 'env-vac', name: 'Prime', kind: 'payout', amount: euros(1200), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-08-28' }, priority: 50 });
  return l;
}
const main = () => t(document.querySelector('main'));
const tuiles = () => tous('main .stats .stat').map((s) => [t(s.querySelector('.k')), t(s.querySelector('.v'))]);
const liste = () => tous(':scope > .row:not(.total)', tous('main h2').find((h) => t(h) === 'Tirelires')!.nextElementSibling!);

describe('[niveau 4] #474 · 1 à 4 — le Plan d’une période, en cours ou à venir', () => {
  it('[niveau 4] le texte de la période, les montants, les cartes et les lignes des tirelires, sur quatre périodes', async () => {
    const l = avecVersement();
    await ouvrirSur(l);
    for (const p of periodsAround(l, LECTURE, 0, 3)) {
      expect(await cliquerExactement(p.label)).toBe(true);
      const plan = computePlan(l, periodReadingDate(p, LECTURE), LECTURE);
      expect(main()).toContain(`Période du ${shortDate(p.start)} au ${shortDate(p.end)} : ce que votre budget prévoit pour elle.`);
      expect(main()).not.toMatch(/soldes? au|solde prévu|en avance|croisière|coussin|non affecté|· demandé/i);
      const x = plan.totals;
      expect(tuiles()).toEqual([
        ['Revenus prévus', fmt(x.incomes)], ['Charges fixes', fmt(x.fixedCharges)], ['Dotations', fmt(x.requested)],
        ['Couvert par les revenus', fmt(x.funded)], [`Marge (minimum ${fmt(x.cushion)})`, fmt(x.margin)],
      ]);
      expect(tous('main h2').map(t)).toContain('Virements permanents depuis le compte principal');
      for (const v of plan.transfers.filter((y) => y.permanent > 0)) {
        const carte = tous('main .card').find((c) => t(c.querySelector(':scope > .row strong')) === v.accountName)!;
        expect(t(tous(':scope > .row', carte)[0]!.lastElementChild)).toBe(fmt(v.permanent));
        expect(t(carte)).toContain('somme des montants par période des tirelires placées là et des charges fixes payées de ce compte, moins les revenus qui y arrivent, recalculée');
      }
      const lignes = liste();
      expect(lignes).toHaveLength(plan.lines.length);
      for (const y of plan.lines) {
        const r = lignes.find((q) => t(q.querySelector('.label strong')) === y.name)!;
        expect(t(r.querySelector('.pill'))).toBe({ ok: 'normal', catchUp: 'rattrapage', reduced: 'réduit', unfunded: 'non financé' }[y.status]);
        const attendu = y.kind === 'payout'
          ? `verse au budget ${fmt(-y.requested)}`
          : `${fmt(y.cruise)} par période${y.requested !== y.cruise ? ` · dotation ${fmt(y.requested)}` : ''}${y.smoothing ? ` · dont lissage décidé ${fmt(y.smoothing)}` : ''}`;
        expect(t(r.querySelector('.sub.num'))).toBe(attendu);
        expect(t(r.querySelector(':scope > .num'))).toBe(fmt(y.funded));
      }
    }
  });

  it('[niveau 4] sans marge minimum réglée, « Marge » seul ; aucun statut n’est « en avance »', async () => {
    const l = exampleLedger();
    l.settings.principalCushion = 0;
    await ouvrirSur(l);
    expect(tuiles().at(-1)![0]).toBe('Marge');
    expect(Object.keys(STATUS_LABELS).sort()).toEqual(['catchUp', 'ok', 'reduced', 'unfunded']);
  });
});

describe('[niveau 4] #474 · 5 — « Le budget, période par période »', () => {
  it('[niveau 4] son texte, les montants du Plan, le détail d’un besoin ; son choix ne change pas la période regardée', async () => {
    const l = avecVersement();
    await ouvrirSur(l);
    expect(main()).toContain('La période en cours et les suivantes : les dotations de chacune, ce que les revenus prévus en couvrent et la marge. Des montants du budget, pas des moyennes.');
    const avant = tuiles();
    expect(await cliquerExactement('3 périodes')).toBe(true);
    expect(tuiles()).toEqual(avant);
    const cartes = tous('main [data-periode]');
    const lu = readBudgetAhead(l, LECTURE, 3)!.periods;
    expect(cartes).toHaveLength(3);
    for (const [i, p] of lu.entries()) {
      await presser(tous<HTMLButtonElement>('button', cartes[i]!).find((b) => t(b).startsWith('Détail'))!);
      const texte = t(cartes[i]);
      const x = p.totals;
      expect(texte).toContain(`${fmt(x.margin)} Marge`);
      for (const [k, v] of [['Revenus prévus', x.incomes], ['Charges fixes', x.fixedCharges], ['Dotations', x.requested], ['Couvert par les revenus', x.funded]] as const) expect(texte).toContain(`${k}${fmt(v)}`);
      for (const n of p.needs) expect(texte).toContain(n.kind === 'payout' ? `verse au budget ${fmt(-n.requested)}` : `dotation ${fmt(n.requested)} · couvert ${fmt(n.funded)}`);
      expect(texte).not.toMatch(/demandé/i);
    }
  });
});

describe('[niveau 4] #474 · 6 — les mots du budget', () => {
  it('[niveau 4] les réglages et la section Comptes disent « Marge minimum »', async () => {
    await ouvrirSur(exampleLedger());
    const texte = 'Le montant sous lequel la marge d’une période ne devrait pas descendre : le Plan vous avertit quand elle passe en dessous.';
    await allerA('Plus');
    expect(main()).toContain('Année budgétaire, marge minimum, sauvegarde');
    await ecran('Réglages');
    expect(tous('main h2').map(t)).toContain('Marge minimum');
    expect(main()).toContain(texte);
    const champ = tous('main label.f').find((x) => t(x).startsWith('Marge minimum'))!;
    await presser(tous<HTMLButtonElement>('button', champ.parentElement!).at(-1)!);
    expect(main()).toContain('Marge minimum enregistrée.');
    await ecran('Comptes');
    expect(main()).toContain(texte);
    expect(document.querySelector('main input[aria-label="Marge minimum"]')).toBeTruthy();
  });

  it('[niveau 4] aucun texte des écrans ne dit plus « croisière », « coussin » ni « Reste à vivre » ; « par mois » ne reste qu’à l’ouverture de l’assistant', () => {
    const src = join(import.meta.dirname, '..', 'src');
    const parMois: string[] = [];
    for (const d of ['views', 'lib'])
      for (const f of readdirSync(join(src, d))) {
        const brut = readFileSync(join(src, d, f), 'utf8');
        // Sans les commentaires ; un identifiant du code (« editCoussin », « get coussin() », « s.coussin ») n'est pas un texte.
        const lu = brut.replace(/<!--[^]*?-->/g, '').replace(/\/\*[^]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        expect(lu.match(/croisière|Reste à vivre|(?<!\w)Coussin|(?<=[\s(’])coussin(?=[ ,.)])/g) ?? [], `${d}/${f}`).toEqual([]);
        if (/par mois/.test(lu)) parMois.push(f);
      }
    expect(parMois).toEqual(['Wizard.svelte']);
  });
});
