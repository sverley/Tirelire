// @vitest-environment jsdom
/**
 * Harnais d'audit de #734 (2/2) — le raccord avec l'écran du rapport (point 12), l'application montée sans navigateur,
 * sur des données inventées (D84). Le reste : `packages/core/test/rapport-patrons-734-harnais.test.ts`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { REPORT_PATTERNS, formatCents, readReport } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { operation, part } from '../../../packages/core/test/rapport-628-foyer.js';
import { JOUR, patron, tousLesBlocs } from './rapport-629-donnees';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const euros = (c: number) => net(formatCents(c));
const bloc = () => tous('main [data-bloc="goalProgress"]')[0]!;

/** Les données des treize blocs, avec une dépense déjà payée par la tirelire d'un objectif. */
function paye() {
  const l = tousLesBlocs();
  l.operations.push(operation('acompte', '2031-05-02', -5000));
  l.subOperations.push(part('acompte', 0, { categoryId: 'maison', tirelireId: 'voyage' }));
  return l;
}

async function offrirEtOuvrir(countSpent?: boolean) {
  await app.replaceWith(paye());
  app.asOf = JOUR;
  if (countSpent !== undefined) {
    const { patrons } = await import('../src/lib/rapport/patrons.svelte');
    patrons.miens = [patron('travaux-a-moi', [{ block: 'goalProgress', options: { countSpent } }])];
    localStorage.setItem('tirelire.dernierPatron', 'travaux-a-moi');
  }
  await rendu();
  await allerA('Bilan');
  await presser(tous('main [data-entree-rapport] button')[0]!);
}
const lus = () => {
  const b = readReport(app.ledger, { ...REPORT_PATTERNS[0]!, blocks: [{ block: 'goalProgress' }] }, JOUR).blocks[0]!;
  if (b.block !== 'goalProgress' || b.status !== 'read') throw new Error(b.status);
  return b;
};

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 2] #734 · le raccord avec l’écran (point 12)', () => {
  it('par besoin : nom, tirelire, retenu sur le montant, dépensé, reste, période et dotation, ou pourquoi pas ; une barre ; aucun geste', async () => {
    await offrirEtOuvrir();
    const b = lus();
    const texte = t(bloc());
    for (const g of b.values.goals) {
      for (const x of [g.name, g.tirelireName, `retenu : ${euros(g.held)}`, euros(g.target!), `déjà dépensé : ${euros(g.spent)}`, `reste à réunir : ${euros(g.remaining!)}`]) expect(texte).toContain(x);
      if (g.reachedOn) for (const x of [g.reachedOn.label, `${euros(g.perPeriod)} par période`]) expect(texte).toContain(x);
    }
    for (const m of b.missing) expect(texte).toContain(net(m.message));
    expect(b.values.goals.some((g) => g.reachedOn)).toBe(true);
    expect(texte).toContain(b.values.note);
    expect(tous('[data-graphique]', bloc())).toHaveLength(b.values.goals.length);
    expect(tous('button, a, input, select', bloc())).toEqual([]);
  });
  it('le dépensé, quand il compte, est hachuré dans la barre ; sinon il n’y est pas', async () => {
    await offrirEtOuvrir(true);
    const b = lus();
    const depenses = b.values.goals.filter((g) => g.spent > 0).length;
    expect(depenses).toBeGreaterThan(0);
    expect(tous('[data-graphique] .hachure', bloc())).toHaveLength(depenses);
    await offrirEtOuvrir(false);
    expect(tous('[data-graphique] .hachure', bloc())).toHaveLength(0);
  });
  it('la liste de l’écran offre aussi les patrons qui demandent un périmètre (#631)', async () => {
    const { patrons } = await import('../src/lib/rapport/patrons.svelte');
    expect(patrons.livres.map((p) => p.id)).toEqual(['general', 'works', 'rental', 'children']);
  });
});
