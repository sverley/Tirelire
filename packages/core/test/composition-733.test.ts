/** #733 — ce que le cœur dit d'une composition, sur des données inventées (D84). */
import { describe, expect, it } from 'vitest';
import {
  blockInWords,
  changesComposition,
  compositionDifferences,
  createFromProvided,
  newBlock,
  reportComposition,
  REPORT_PATTERNS,
  silentBlocks,
} from '@tirelire/core';
import { foyer, JOUR } from './rapport-628-foyer.js';

const travaux = { ...REPORT_PATTERNS.find((p) => p.id === 'works')!, origin: { kind: 'provided' as const } };
const compo = () => reportComposition(travaux)!;

describe('[niveau 4] #733 · composer', () => {
  it('redire les blocs ne change rien ; un ordre, une option ou un bloc de plus, si', () => {
    expect(changesComposition(travaux, compo())).toBe(false);
    const c = compo();
    expect(changesComposition(travaux, { ...c, blocks: [...c.blocks].reverse() })).toBe(true);
    expect(changesComposition(travaux, { ...c, blocks: [...c.blocks, newBlock('missingFlows')] })).toBe(true);
    expect(changesComposition(travaux, { ...c, description: 'Autre' })).toBe(true);
  });

  it('du fourni : nom et périmètre seuls, un patron lié ; une autre composition, un patron personnel', () => {
    const l = foyer();
    const scope = { categories: [l.categories[0]!.id] };
    const lie = createFromProvided(l, 'works', { name: 'Toit', scope, composition: compo() });
    expect(lie).toMatchObject({ ok: true, template: { follows: 'works', name: 'Toit' } });
    const perso = createFromProvided(l, 'works', { name: 'Toit', composition: { blocks: compo().blocks.slice(1) } });
    expect(perso.ok && perso.template.follows).toBe(undefined);
    expect(perso.ok && perso.template.blocks?.length).toBe(compo().blocks.length - 1);
    expect(createFromProvided(l, 'works', { name: 'Toit', composition: { blocks: [] } }).ok).toBe(false);
  });

  it('les blocs muets se disent un à un, le même bloc deux fois compris', () => {
    const l = foyer();
    l.operations = [];
    const muets = silentBlocks(l, { id: 'x', name: 'x', description: 'x', blocks: [{ block: 'durationTotals' }, { block: 'incomeSplit' }, { block: 'inconnu' }] }, JOUR);
    expect(muets).toEqual([true, false, false]);
  });

  it('ce qu’une mise à jour a changé : ajouté, retiré, déplacé, options', () => {
    const avant = [{ block: 'durationTotals', options: { periods: 6 } }, { block: 'upcomingDueDates' }, { block: 'adjustments' }];
    const apres = [{ block: 'upcomingDueDates' }, { block: 'durationTotals', options: { periods: 12 } }, { block: 'missingFlows' }];
    expect(compositionDifferences(avant, apres)).toEqual({
      added: ['Attendu, pas reconnu'],
      removed: ['Montants du budget à revoir'],
      moved: [expect.any(String)],
      options: [{ name: 'Entré, dépensé, mis de côté', before: '6 périodes', after: '12 périodes' }],
    });
    expect(compositionDifferences(avant, avant)).toBeUndefined();
    expect(blockInWords(avant[0]!)).toBe('Entré, dépensé, mis de côté (6 périodes)');
  });
});
