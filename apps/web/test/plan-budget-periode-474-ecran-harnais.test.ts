// @vitest-environment jsdom
/**
 * Harnais d'audit de #474, sans navigateur, composé parmi les tests du codeur : le Plan montre le budget d'une période, sans solde
 * (points 1 à 5), et les mots du budget se disent de même dans l'assistant et les réglages (point 6).
 * Au cœur : `packages/core/test/plan-budget-periode-474-harnais.test.ts`. La ligne propre à une tirelire (#666) et le
 * résumé de l'assistant confronté au Plan se vérifient dans `lissage-au-budget-666-ecran-harnais` et
 * `assistant-plan-exemple-ecran`, adaptés.
 *
 * Niveaux (D83) : 2, ce que le Plan montre du budget (D96) ; 3, les mots seuls. Hors registre.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computePlan, euros, exampleLedger, periodReadingDate, periodsAround, readBudgetAhead, type Ledger } from '@tirelire/core';
import { allerA, allerAuBilan, app, arriverAuxComptes, avancer, cliquerExactement, jusquAuResume, ecran, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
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
/** Sous le titre « Tirelires » : le chiffre de la section, puis sa carte, repliée quand la liste est longue (#1029). */
const liste = () => {
  let e = tous('main h2').find((h) => t(h) === 'Tirelires')!.nextElementSibling!;
  if (e.hasAttribute('data-chiffre')) e = e.nextElementSibling!;
  return tous(':scope > .row:not(.total)', e.hasAttribute('data-repli') ? e.querySelector(':scope > .card')! : e);
};

describe('[niveau 2] #474 · 1 à 4 — le Plan d’une période, en cours ou à venir', () => {
  it('[niveau 2] le texte de la période, les montants, les cartes et les lignes des tirelires, sur quatre périodes', async () => {
    const l = avecVersement();
    // Le décor tranche : dans la période en cours, le virement net du Livret A n'est pas son virement permanent.
    expect(computePlan(l, LECTURE).transfers.some((v) => v.permanent > 0 && v.net !== v.permanent)).toBe(true);
    await ouvrirSur(l);
    for (const p of periodsAround(l, LECTURE, 0, 3)) {
      expect(await cliquerExactement(p.label)).toBe(true);
      // Un compte en place se réduit à une ligne : déplier sa carte avant de la lire (#1029).
      for (const ligne of tous<HTMLButtonElement>('main .ligne-compte[aria-expanded="false"]')) await presser(ligne);
      const plan = computePlan(l, periodReadingDate(p, LECTURE), LECTURE);
      expect(main()).toContain(`Période du ${shortDate(p.start)} au ${shortDate(p.end)} : ce que votre budget prévoit pour elle.`);
      expect(main()).not.toMatch(/soldes? au|solde prévu|en avance|croisière|coussin|hors tirelires|· demandé/i);
      const x = plan.totals;
      expect(tuiles()).toEqual([
        ['Revenus prévus', fmt(x.incomes)], ['Charges fixes', fmt(x.fixedCharges)], ['À mettre de côté', fmt(x.requested)],
        ['Couvert par les revenus', fmt(x.funded)], [`Reste disponible (minimum ${fmt(x.cushion)})`, fmt(x.margin)],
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
          : `${fmt(y.cruise)} par période${y.requested !== y.cruise ? ` · à mettre de côté ${fmt(y.requested)}` : ''}${y.smoothing ? ` · dont lissage décidé ${fmt(y.smoothing)}` : ''}`;
        expect(t(r.querySelector('.sub.num'))).toBe(attendu);
        expect(t(r.querySelector(':scope > .num'))).toBe(fmt(y.funded));
      }
    }
  });

  it('[niveau 2] sans marge minimum réglée, « Marge » seul ; aucun statut n’est « en avance »', async () => {
    const l = exampleLedger();
    l.settings.principalCushion = 0;
    await ouvrirSur(l);
    expect(tuiles().at(-1)![0]).toBe('Reste disponible');
    expect(Object.keys(STATUS_LABELS).sort()).toEqual(['catchUp', 'ok', 'reduced', 'unfunded']);
  });
});

describe('[niveau 2] #474 · 5 — « Le budget, période par période »', () => {
  it('[niveau 2] son texte, les montants du Plan, le détail d’un besoin ; son choix ne change pas la période regardée', async () => {
    const l = avecVersement();
    await ouvrirSur(l);
    expect(main()).toContain('La période en cours et les suivantes : ce qu’il faut mettre de côté dans chacune, ce que les revenus prévus en couvrent et le reste disponible. Des montants du budget, pas des moyennes.');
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
      expect(texte).toContain(`${fmt(x.margin)} Reste disponible`);
      for (const [k, v] of [['Revenus prévus', x.incomes], ['Charges fixes', x.fixedCharges], ['À mettre de côté', x.requested], ['Couvert par les revenus', x.funded]] as const) expect(texte).toContain(`${k}${fmt(v)}`);
      for (const n of p.needs) expect(texte).toContain(n.kind === 'payout' ? `verse au budget ${fmt(-n.requested)}` : `à mettre de côté ${fmt(n.requested)} · couvert ${fmt(n.funded)}`);
      expect(texte).not.toMatch(/demandé/i);
    }
  });
});

describe('[niveau 3] #474 · 6 — les mots du budget', () => {
  it('[niveau 3] les réglages et la section Comptes disent « Marge minimum »', async () => {
    await ouvrirSur(exampleLedger());
    const texte = 'Le montant sous lequel le reste disponible d’une période ne devrait pas descendre : le Plan vous avertit quand il passe en dessous.';
    await allerA('Plus');
    expect(main()).toContain('Début de la période budgétaire, minimum à garder, sauvegarde');
    await ecran('Réglages');
    expect(tous('main h2').map(t)).toContain('Minimum à garder');
    expect(main()).toContain(texte);
    const champ = tous('main label.f').find((x) => t(x).startsWith('Minimum à garder'))!;
    await presser(tous<HTMLButtonElement>('button', champ.parentElement!).at(-1)!);
    expect(main()).toContain('Minimum à garder enregistré.');
    await ecran('Comptes');
    expect(main()).toContain(texte);
    expect(document.querySelector('main input[aria-label="Minimum à garder"]')).toBeTruthy();
  });

  it('[niveau 3] l’assistant, sur un projet vierge : « Marge », « Dotations (n) », « par période », et le Bilan qui propose de lisser', async () => {
    await ouvrirLApplication();
    await arriverAuxComptes();
    for (let i = 0; i < 10 && !tous('main .stats .stat .k').length; i++) await avancer();
    expect(tous('main .stats .stat .k').map(t)).toEqual(['Revenus prévus', 'Charges fixes', 'À mettre de côté', 'Reste disponible']);
    expect(await jusquAuResume()).toBe(true);
    expect(main()).toMatch(/À mettre de côté \(\d+\)/);
    expect(main()).toMatch(/Reste disponible \(minimum 600,00 €\)/);
    expect(main()).not.toMatch(/hors tirelires sur le compte principal|mises de côté demandées|par mois/i);
    expect(main()).toContain('le Bilan vous propose de lisser, une fois votre budget validé');
    expect(main()).toMatch(/Votre budget demande 655,00 € par période pour Livret A/);
  });

  it('[niveau 3] la carte d’une tirelire dit « à mettre de côté par période », le lissage « est versée à la tirelire »', async () => {
    const l = exampleLedger();
    l.shortfallAnswers = [];
    l.operations = l.operations.filter((o) => o.id !== 'op-lissage-tf');
    l.subOperations = l.subOperations.filter((s) => s.operationId !== 'op-lissage-tf');
    await ouvrirSur(l);
    await allerAuBilan('À ajuster');
    expect(await cliquerExactement('Modifier')).toBe(true);
    expect(main()).toMatch(/Chaque part est versée à la tirelire à sa date, au plus tard le 15 oct/);
    await ecran('Tirelires');
    expect(main()).toContain('à mettre de côté par période');
  });

  it('[niveau 3] aucun texte des écrans ne dit plus « croisière », « coussin » ni « Reste à vivre » ; « par mois » ne reste qu’à l’ouverture de l’assistant', () => {
    const src = join(import.meta.dirname, '..', 'src');
    const parMois: string[] = [];
    const coeur = join(import.meta.dirname, '..', '..', '..', 'packages', 'core', 'src');
    // « Heure en avance » (#604) dit l'heure d'un appareil, et « viré en avance » (#845, glossaire « Avance ») un virement : ni l'un ni l'autre un état du budget.
    const MOTS = /croisière|(?<!Heure |[Vv]iré )en avance|Reste à vivre|(?<!\w)Coussin|(?<=[\s(’])coussin(?=[ ,.)])/g;
    const sansCommentaires = (x: string) => x.replace(/<!--[^]*?-->/g, '').replace(/\/\*[^]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    for (const f of readdirSync(coeur).filter((x) => x.endsWith('.ts'))) {
      const lu = sansCommentaires(readFileSync(join(coeur, f), 'utf8'));
      expect(lu.match(MOTS) ?? [], `core/${f}`).toEqual([]);
      expect(lu, `core/${f}`).not.toMatch(/par mois|ce mois-ci/);
    }
    for (const d of ['views', 'lib'])
      for (const f of readdirSync(join(src, d), { recursive: true, encoding: 'utf8' }).filter((x) => /\.(ts|svelte)$/.test(x))) {
        // Sans les commentaires ; un identifiant du code (« editCoussin », « get coussin() », « s.coussin ») n'est pas un texte.
        const lu = sansCommentaires(readFileSync(join(src, d, f), 'utf8'));
        expect(lu.match(MOTS) ?? [], `${d}/${f}`).toEqual([]);
        if (/par mois/.test(lu)) parMois.push(f);
      }
    expect(parMois).toEqual(['Wizard.svelte']);
  });
});
