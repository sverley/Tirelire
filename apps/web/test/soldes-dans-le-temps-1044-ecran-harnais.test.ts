// @vitest-environment jsdom
/**
 * Harnais d'audit de #1044 (3/4) — à l'écran.
 *
 * #1044, sur l'application montée sans navigateur : la courbe du détail d'un compte et d'une tirelire d'« Où j'en suis »,
 * ses chiffres en texte et son nom (points 2, 5 à 8, 11, 13 à 16). Le fichier inventé du point 14 (D84).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { bilanPeriods, formatCents, readSituation, shortDate, type Ledger } from '@tirelire/core';
import { LECTURE, dansLeTemps } from '../../../packages/core/test/soldes-1044-donnees';
import { allerAuBilan, app, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

window.scrollTo = (() => {}) as typeof window.scrollTo;
const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const euros = (c: number) => net(formatCents(c));
const le = (d: string) => net(shortDate(d as never));
const courbeDe = (id: string) => document.querySelector(`[data-solde-prevu="${id}"]`);
const nom = (id: string) => net(courbeDe(id)!.querySelector('[data-graphique]')!.getAttribute('aria-label')!);

async function poser(l: Ledger) {
  await app.replaceWith(l);
  app.asOf = LECTURE as never;
  await rendu();
  await allerAuBilan('Où j’en suis');
}
/** Ouvre les deux listes et chaque détail. */
async function deplier() {
  for (const d of tous<HTMLDetailsElement>('main details')) d.open = true;
  await rendu();
  for (const b of tous<HTMLButtonElement>('main button[aria-expanded="false"]').filter((x) => t(x).startsWith('Détail'))) await presser(b);
}
beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 2] #1044 · « Où j’en suis »', () => {
  it('points 2, 4, 5, 7, 8, 11 : à chaque période, les tracés, les phrases et le nom sont ceux du cœur, sans rien écrire', async () => {
    await poser(dansLeTemps());
    const avant = JSON.stringify(projet());
    for (const p of bilanPeriods(app.ledger, LECTURE as never)) {
      await presser(tous<HTMLButtonElement>('main .actions button').find((b) => t(b).startsWith(p.label))!);
      await deplier();
      const { curves } = readSituation(app.ledger, p, LECTURE as never);
      expect(tous('[data-solde-prevu]').map((e) => e.dataset['soldePrevu'])).toEqual(curves.map((c) => c.id));
      for (const c of curves) {
        const e = courbeDe(c.id)!;
        const texte = t(e);
        const montants = [...c.real, ...c.planned].map((x) => x.amount);
        expect(texte).toContain(`Au plus bas du ${le(c.searched.from)} au ${le(c.searched.to)} : ${euros(c.lowest.amount)} le ${le(c.lowest.date)}`);
        expect(t(e.querySelector('[data-premier-jour]'))).toBe(`Au ${le(c.from)} : ${euros(c.real[0]!.amount)}`);
        expect(t(e.querySelector('[data-legende-solde]'))).toBe(`réel jusqu’au ${le(LECTURE)}, prévu ensuite`);
        expect(tous('[data-legende-solde] .ligne-cumul', e).map((x) => x.classList.contains('prevu'))).toEqual([false, true]);
        expect(texte).toContain(`Échelle : de ${euros(Math.min(...montants))} à ${euros(Math.max(...montants))}`);
        expect(!!e.querySelector('.ligne-zero')).toBe(Math.min(...montants) <= 0 && Math.max(...montants) >= 0);
        const [reel, prevu] = tous('.dessin path', e).map((x) => x.getAttribute('d')!);
        expect(`${reel}${prevu}`).not.toMatch(/NaN|Infinity/);
        const repere = Number(e.querySelector('.ligne-lecture')!.getAttribute('x1'));
        expect(reel!.endsWith(`H${repere}`)).toBe(true);
        expect(prevu!.startsWith(`M${repere} `)).toBe(true);
        for (const x of [c.real[0]!.amount, c.real.at(-1)!.amount, c.planned.at(-1)!.amount, c.lowest.amount]) expect(nom(c.id)).toContain(euros(x));
        expect(nom(c.id)).toContain(c.kind === 'account' ? 'du compte «' : 'de la tirelire «');
        expect(e.querySelector('[data-graphique]')!.closest('button, a')).toBeNull();
      }
    }
    expect(JSON.stringify(projet())).toBe(avant);
  });
  it('point 6 : un compte sans opération à venir a son détail ; un solde qui ne bouge pas, ou inconnu, n’a pas de courbe', async () => {
    await poser(dansLeTemps());
    await deplier();
    expect(readSituation(app.ledger, bilanPeriods(app.ledger, LECTURE as never)[0]!, LECTURE as never).forecast.accounts.find((a) => a.id === 'reel')!.movements).toEqual([]);
    expect(courbeDe('reel')).toBeTruthy();
    for (const id of ['inconnu', 'dormant', 'dort']) expect(courbeDe(id), id).toBeNull();
  });
  it('point 2 : sans partie réelle, le seul trait du prévu', async () => {
    const l = dansLeTemps();
    l.accounts.find((a) => a.id === 'juste')!.openingDate = LECTURE;
    await poser(l);
    await deplier();
    const e = courbeDe('juste')!;
    expect(tous('.dessin path', e)).toHaveLength(1);
    expect(e.querySelector('[data-premier-jour]')).toBeNull();
    expect(t(e.querySelector('[data-legende-solde]'))).toBe(`prévu à partir du ${le(LECTURE)}`);
    expect(nom('juste')).toMatch(/^Solde prévu du compte/);
  });
});
