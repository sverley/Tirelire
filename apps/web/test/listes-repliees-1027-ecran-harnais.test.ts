// @vitest-environment jsdom
/**
 * Harnais d'audit de #1027 (2/2) — le chiffre d'abord, le repli d'une liste longue, les groupes de virements et l'arrivée dans
 * Opérations : l'application montée sans navigateur, et la règle du total au cœur. Au registre : `listes-repliees-1027-harnais.test.ts`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { exampleLedger, readReport, REPORT_PATTERNS, type Ledger, type ReportBlock } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { fourni, lireLeRapport as poser } from './listes-repliees-1027-donnees';
import { chiffreEnMots, poignee } from '../src/lib/rapport/chiffre';
import { JOUR } from './rapport-629-donnees';
import { figureOfAmounts, signedTotals } from '../../../packages/core/src/chiffre-de-liste.js';
import { transferGroups } from '../../../packages/core/src/virements-a-confirmer.js';
import { foyer } from '../../../packages/core/test/rapport-628-foyer.js';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const bloc = (id: string) => tous(`main [data-bloc="${id}"]`)[0]!;
const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const bouton = (texte: string, dans: ParentNode) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).includes(texte))!;
/** Ce qui suit le titre d'un bloc, sans les repères vides de Svelte. */
const premier = (b: HTMLElement) => b.querySelector('h3')!.nextElementSibling as HTMLElement;

const lu = <I extends ReportBlock['block']>(id: I) => readReport(app.ledger, REPORT_PATTERNS[0]!, app.asOf).blocks.find((b) => b.block === id) as Extract<ReportBlock, { block: I; status: 'read' }>;

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 2] #1027 · la règle du total (point 3)', () => {
  it('une ligne sans montant se compte à part ; sans aucun montant, le nombre seul ; longue au-delà de cinq', () => {
    expect(figureOfAmounts([100, null, 250, null])).toEqual({ count: 4, lines: 4, long: false, totals: [{ amount: 350 }], withoutAmount: 2 });
    expect(figureOfAmounts([null, null])).toEqual({ count: 2, lines: 2, long: false, totals: [] });
    expect([5, 6].map((n) => figureOfAmounts(Array(n).fill(1)).long)).toEqual([false, true]);
  });
  it('deux sens : deux totaux nommés, jamais leur différence', () => {
    expect(signedTotals([500, -200, -50], 'income', 'expense')).toEqual([{ of: 'income', amount: 500 }, { of: 'expense', amount: 250 }]);
    expect(signedTotals([-200], 'income', 'expense')).toEqual([{ of: 'expense', amount: 200 }]);
  });
});

describe('[niveau 3] #1027 · le chiffre d’abord (points 1 à 3)', () => {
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

describe('[niveau 3] #1027 · le repli (points 5 à 7, 14)', () => {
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
  });
});

describe('[niveau 2] #1027 · les virements à confirmer (points 8 à 13)', () => {
  const groupe = (i: number) => tous('[data-groupe-virements]', bloc('transfersToConfirm'))[i]!;
  it('au-delà de cinq, chaque groupe dit ses comptes, son nombre et son total, et se déplie sur ses virements', async () => {
    await poser(fourni());
    const b = lu('transfersToConfirm');
    expect(tous('[data-groupe-virements]').map((x) => x.dataset['groupeVirements'])).toEqual(['Compte des essais → Livret de réserve', 'Compte des essais → Livret des essais', 'Livret de réserve → Compte des essais']);
    expect(t(groupe(0).querySelector('.row'))).toBe(`Compte des essais → Livret de réserve${b.values.groups[0]!.count} virements ${net((b.values.groups[0]!.total / 100).toFixed(2).replace('.', ','))} €`);
    expect(groupe(0).querySelector('details')!.open).toBe(false);
    expect(groupe(0).querySelectorAll('[data-proposition-virement]')).toHaveLength(b.values.groups[0]!.count);
  });
  it('jusqu’à cinq, les virements sous la ligne de leur groupe', async () => {
    await poser(fourni(3));
    expect(bloc('transfersToConfirm').querySelector('details')).toBeNull();
    expect(tous('[data-proposition-virement]')).toHaveLength(4);
  });
  it('« Confirmer dans Opérations » ouvre les seules opérations du groupe, quel que soit leur état ; la restriction s’ôte ; « Retour » ramène au bloc', async () => {
    await poser(fourni());
    const ids = [...lu('transfersToConfirm').values.groups[0]!.operationIds].sort();
    await presser(bouton('Confirmer dans Opérations', groupe(0)));
    expect(app.view).toBe('operations');
    expect(tous('main [data-operation]').map((x) => x.dataset['operation']!).sort()).toEqual(ids);
    expect(t(tous('[data-restriction]')[0])).toContain('Compte des essais → Livret de réserve');
    app.upsert('operations', { ...app.ledger.operations.find((o) => o.id === ids[0])!, state: 'locked' });
    await rendu();
    expect(tous('main [data-operation]').map((x) => x.dataset['operation']!).sort()).toEqual(ids);
    await presser(tous('.topbar .back')[0]!);
    expect((document.activeElement as HTMLElement).dataset['bloc']).toBe('transfersToConfirm');
    expect(app.operationsDuGroupe).toBeUndefined();
    await presser(bouton('Confirmer dans Opérations', groupe(1)));
    await presser(bouton('Ôter cette restriction', document));
    expect(tous('[data-restriction]')).toEqual([]);
    expect(tous('main [data-operation]').length).toBeGreaterThan(2);
  });
  it('une opération seule : au compte retenu ou seul proposé, dans son sens ; sinon à « un compte à choisir », qui dit les comptes proposés', () => {
    const l = foyer() as Ledger;
    const option = (accountId: string, retained = false) => ({ accountId, accountName: accountId, direction: 'vers' as const, reasons: [], retained });
    const seule = (id: string, amount: number, options: ReturnType<typeof option>[]) => ({ code: 'transferAccountProposal' as const, message: '', operationId: id, operation: { id, label: id, accountId: 'acc-principal', date: JOUR, amount }, options });
    const groupes = transferGroups(l, [], [
      seule('retenu', -100, [option('livret', true), option('reserve')]),
      seule('seul', 200, [option('livret')]),
      seule('doute', -300, [option('livret'), option('reserve')]),
      seule('doute-2', -50, [option('reserve'), option('proche')]),
      seule('doute-credit', 400, [option('livret'), option('reserve')]),
    ]);
    const cote = (c: (typeof groupes)[number]['from']) => ('accountId' in c ? c.accountId : c.toChoose.map((x) => x.accountId));
    expect(groupes.map((g) => [cote(g.from), cote(g.to), g.accounts, g.total])).toEqual([
      ['acc-principal', ['livret', 'reserve', 'proche'], ['doute', 'doute-2'], 350],
      ['acc-principal', 'livret', ['retenu'], 100],
      ['livret', 'acc-principal', ['seul'], 200],
      [['livret', 'reserve'], 'acc-principal', ['doute-credit'], 400],
    ]);
  });
  it('avec un périmètre, les groupes ne réunissent que les propositions que le bloc retient', () => {
    const l = fourni();
    const r = readReport(l, { ...REPORT_PATTERNS[0]!, scope: { accounts: ['livret'] } }, JOUR);
    const b = r.blocks.find((x) => x.block === 'transfersToConfirm') as Extract<ReportBlock, { block: 'transfersToConfirm'; status: 'read' }>;
    expect(b.values.groups.map((g) => g.pairs)).toEqual([b.values.pairs.map(({ debitId, creditId }) => ({ debitId, creditId }))]);
    expect(b.values.groups[0]!.count).toBe(1);
  });
});
