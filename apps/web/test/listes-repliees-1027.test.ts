// @vitest-environment jsdom
/** Le chiffre d'abord, la liste longue repliée, les virements à confirmer par groupes et leur geste (#1027, D110), sur des données inventées. */
import { beforeEach, describe, expect, it } from 'vitest';
import { exampleLedger, readReport, REPORT_BLOCKS, REPORT_PATTERNS, type Ledger, type ReportBlock } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { chiffreEnMots, poignee } from '../src/lib/rapport/chiffre';
import { JOUR, tousLesBlocs } from './rapport-629-donnees';
import { operation } from '../../../packages/core/test/rapport-628-foyer.js';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const bloc = (id: string) => tous(`main [data-bloc="${id}"]`)[0]!;
const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const bouton = (texte: string, dans: ParentNode) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).includes(texte))!;
/** Ce qui suit le titre d'un bloc, sans les repères vides de Svelte. */
const premier = (b: HTMLElement) => b.querySelector('h3')!.nextElementSibling as HTMLElement;

/** Le foyer du rapport, plus `n` virements vers la réserve et six échéances. */
function fourni(n = 6): Ledger {
  const l = tousLesBlocs();
  for (let i = 1; i <= n; i++)
    l.operations.push(
      operation(`vd-${i}`, '2031-05-08', -(5100 + i), { state: 'untreated', label: 'VIREMENT' }),
      operation(`vc-${i}`, '2031-05-09', 5100 + i, { accountId: i === 1 ? 'livret' : 'reserve', state: 'untreated', label: 'VIREMENT' }),
    );
  for (let i = 1; i <= 6; i++) l.needs.push({ id: `ech-${i}`, tirelireId: 'voiture', kind: 'dueDate', name: `Échéance ${i}`, amount: 1000 * i, periodicity: { interval: 12, unit: 'month', anchorDate: `2031-1${i % 3}-1${i}` }, priority: 50 + i });
  return l;
}
async function poser(l: Ledger, jour = JOUR) {
  await app.replaceWith(l);
  app.asOf = jour;
  await rendu();
  await allerA('Bilan');
}
const lu = <I extends ReportBlock['block']>(id: I) => readReport(app.ledger, REPORT_PATTERNS[0]!, app.asOf).blocks.find((b) => b.block === id) as Extract<ReportBlock, { block: I; status: 'read' }>;

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 4] #1027 · le chiffre d’abord (points 1 à 3)', () => {
  it.each([['données inventées', () => fourni(), JOUR], ['l’exemple', () => exampleLedger(), '2026-09-06']] as const)('%s : sous le titre de chaque bloc lu, son chiffre, ou sa ligne quand elle est seule', async (_n, faire, jour) => {
    await poser(faire(), jour);
    for (const b of tous('main [data-bloc][data-statut="read"]')) {
      const id = b.dataset['bloc'] as ReportBlock['block'];
      const f = lu(id).figure;
      const tete = premier(b);
      if (id === 'durationTotals') expect(t(tete.querySelector('[data-ligne]'))).toContain('Entrées');
      else if (id === 'incomeSplit' || id === 'standingTransfers' || f!.lines > 1) expect(tete.hasAttribute('data-chiffre'), id).toBe(true);
      else {
        expect(b.querySelector('[data-chiffre]'), id).toBeNull();
        expect(tete.matches('details, [data-duree-lue], [role="img"]'), id).toBe(false);
      }
    }
  });
  it('le chiffre dit le nombre et le total du cœur', async () => {
    await poser(fourni());
    const f = lu('upcomingDueDates').figure!;
    expect(f.long).toBe(true);
    expect(t(bloc('upcomingDueDates').querySelector('[data-chiffre]'))).toBe(net(chiffreEnMots(f, ['échéance', 'échéances'])));
  });
  it('en mots : deux sens, les lignes sans montant, celles à surveiller', () => {
    expect(net(chiffreEnMots({ count: 3, lines: 3, long: false, totals: [{ amount: 340000 }], withoutAmount: 2 }, ['objectif', 'objectifs']))).toBe('3 objectifs · 3 400,00 €, dont 2 sans montant');
    expect(net(chiffreEnMots({ count: 2, lines: 2, long: false, totals: [{ of: 'income', amount: 500 }, { of: 'expense', amount: 200 }] }, ['attendu', 'attendus']))).toBe('2 attendus · entrées 5,00 € · sorties 2,00 €');
    expect(net(chiffreEnMots({ count: 0, lines: 2, long: false, totals: [], watch: 2 }, ['virement à faire', 'virements à faire']))).toBe('Aucun virement à faire · 2 seulement à surveiller');
    expect(poignee(12, ['échéance', 'échéances'])).toBe('Voir les 12 échéances');
  });
});

describe('[niveau 4] #1027 · le repli (points 5 à 7, 14)', () => {
  it('au-delà de cinq lignes, repliées sous le chiffre et entières ; jusqu’à cinq, sans poignée ; refermées au retour', async () => {
    await poser(fourni());
    const repli = () => bloc('upcomingDueDates').querySelector<HTMLDetailsElement>('details[data-repli]')!;
    const n = lu('upcomingDueDates').values.dueDates.length;
    expect(repli().open).toBe(false);
    expect(t(repli().querySelector('summary'))).toBe(`Voir les ${n} échéances`);
    expect(repli().querySelectorAll('.row')).toHaveLength(n);
    repli().open = true;
    await allerA('Plan');
    await allerA('Bilan');
    expect(repli().open).toBe(false);
    for (const b of tous('main [data-bloc][data-statut="read"]')) {
      const id = b.dataset['bloc'] as ReportBlock['block'];
      if (id === 'categorySpending') expect(b.querySelector('[data-repli]')).toBeNull();
      else expect(!!b.querySelector('[data-repli]'), id).toBe(!!lu(id).figure?.long);
    }
  });
  it('l’explication se déplie sous le chiffre ; la durée lue reste visible', async () => {
    await poser(fourni());
    const e = bloc('tirelireTransfers').querySelector<HTMLDetailsElement>('[data-explication]')!;
    expect(e.open).toBe(false);
    expect(t(e.querySelector('summary'))).toBe('Comment lire ce chiffre');
    expect(t(e)).toContain('pas un compte vide');
    expect(t(bloc('goalProgress').querySelector('[data-explication]'))).toContain(net(lu('goalProgress').values.note));
    expect(bloc('tirelireTransfers').querySelector('[data-duree-lue]')!.closest('details')).toBeNull();
    expect(REPORT_BLOCKS.length).toBe(tous('main [data-bloc]').length);
  });
});

describe('[niveau 4] #1027 · les virements à confirmer (points 8 à 13)', () => {
  const groupe = (i: number) => tous('[data-groupe-virements]', bloc('transfersToConfirm'))[i]!;
  it('au-delà de cinq, chaque groupe dit ses comptes, son nombre et son total, et se déplie sur ses virements', async () => {
    await poser(fourni());
    const b = lu('transfersToConfirm');
    expect(tous('[data-groupe-virements]').map((x) => x.dataset['groupeVirements'])).toEqual(['Compte des essais → Livret de réserve', 'Compte des essais → Livret des essais']);
    expect(t(groupe(0).querySelector('.row'))).toBe(`Compte des essais → Livret de réserve${b.values.groups[0]!.count} virements ${net((b.values.groups[0]!.total / 100).toFixed(2).replace('.', ','))} €`);
    expect(groupe(0).querySelector('details')!.open).toBe(false);
    expect(groupe(0).querySelectorAll('[data-proposition-virement]')).toHaveLength(b.values.groups[0]!.count);
  });
  it('jusqu’à cinq, les virements sous la ligne de leur groupe', async () => {
    await poser(fourni(3));
    expect(bloc('transfersToConfirm').querySelector('details')).toBeNull();
    expect(tous('[data-proposition-virement]')).toHaveLength(4);
  });
  it('« Confirmer dans Opérations » ouvre les seules opérations du groupe, sans rien cocher ni écrire ; la restriction s’ôte ; « Retour » ramène au bloc', async () => {
    const l = fourni();
    await poser(l);
    const avant = JSON.stringify(app.store.load());
    const ids = [...lu('transfersToConfirm').values.groups[0]!.operationIds].sort();
    await presser(bouton('Confirmer dans Opérations', groupe(0)));
    expect(app.view).toBe('operations');
    expect(tous('main [data-operation]').map((x) => x.dataset['operation']!).sort()).toEqual(ids);
    expect(t(tous('[data-restriction]')[0])).toContain('Compte des essais → Livret de réserve');
    expect(tous<HTMLInputElement>('main [data-operation] input[type="checkbox"]').some((x) => x.checked)).toBe(false);
    expect(JSON.stringify(app.store.load())).toBe(avant);
    await presser(tous('.topbar .back')[0]!);
    expect((document.activeElement as HTMLElement).dataset['bloc']).toBe('transfersToConfirm');
    expect(app.operationsDuGroupe).toBeUndefined();
    await presser(bouton('Confirmer dans Opérations', groupe(1)));
    await presser(bouton('Ôter cette restriction', document));
    expect(tous('[data-restriction]')).toEqual([]);
    expect(tous('main [data-operation]').length).toBeGreaterThan(2);
  });
});
