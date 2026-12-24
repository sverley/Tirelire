// @vitest-environment jsdom
/**
 * Harnais d'audit de #680 à l'écran, sans navigateur, composé des tests du codeur : la question du report offre « à partir de », la carte dit ce
 * qui vaut d'ici là, le panneau liste les reports, l'assistant fait de même et sa différence dit la date. Le cœur et la
 * ligne de commande : `packages/core/test/report-date-680-harnais.test.ts`. Données inventées (D84).
 *
 * Niveaux (D83) : 1 pour le passé gardé par la réponse (principe 4) et l'assistant (I11) ; 2 pour ce qui se lit au point 9 et la différence.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, rouvrirAuxComptes, t, tous, validerTelQuel } from './ecran';
import { direDifference } from '../src/lib/differenceAssistant';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const carte = (nom: string) => tous('.card.tirelire').find((c) => c.querySelector<HTMLInputElement>('input.nom')!.value === nom)!;
const garder = (nom: string) => carte(nom).querySelector<HTMLInputElement>('.garde input')!;
const reports = (id: string) => projet().tirelires.find((x) => x.id === id)!.rollover;
const LISTE = [{ mode: 'unlimited' }, { from: '2026-07-01', mode: 'none' }];
const ANNONCE = 'Jusqu’au 30 juin 2026, ce qui n’a pas été dépensé est gardé ; à partir du 1er juillet 2026, libéré en fin de période.';

describe('[niveau 1] #680 — le report daté à l’écran', () => {
  beforeAll(async () => {
    fixerLeJour('2026-06-10');
    await ouvrirLApplication();
    for (const [id, name] of [['t', 'Sorties'], ['v', 'Loisirs']] as const) {
      app.upsert('tirelires', { id, name, placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' }] });
      app.upsert('needs', { id: `n-${id}`, tirelireId: id, kind: 'recurring', amount: 10000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
    }
    await ecran('Tirelires');
  });

  it('points 5, 7 et 9 : la carte offre la date, l’annonce, et revient sans question', async () => {
    garder('Sorties').click();
    await rendu();
    const choix = bouton('À partir du 1er juillet 2026', carte('Sorties'))!;
    expect(choix.classList.contains('primary')).toBe(true);
    expect(reports('t')).toEqual([{ mode: 'unlimited' }]);
    await presser(choix);
    expect(reports('t')).toEqual(LISTE);
    expect(garder('Sorties').checked).toBe(false);
    expect(t(carte('Sorties'))).toContain(ANNONCE);
    garder('Sorties').click();
    await rendu();
    expect(tous('.question-passe', carte('Sorties'))).toHaveLength(0);
    expect(reports('t')).toEqual([{ mode: 'unlimited' }]);
    expect(t(carte('Sorties'))).not.toContain('Jusqu’au 30 juin 2026');
  });

  it('[niveau 2] point 9 : le panneau écrit le report daté, puis liste les reports', async () => {
    const ouvrir = () => presser(bouton('Modifier', carte('Sorties').querySelector<HTMLElement>(':scope > .actions')!)!);
    await ouvrir();
    const report = () => tous<HTMLSelectElement>('form.edit select').find((s) => [...s.options].some((o) => o.value === 'capped'))!;
    expect(t(report().closest('form')!)).not.toContain('Depuis l’ouverture');
    report().value = 'none';
    report().dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    const form = report().closest('form')!;
    await presser(bouton('Enregistrer', form)!);
    await presser(bouton('À partir du 1er juillet 2026', form)!);
    expect(reports('t')).toEqual(LISTE);
    await ouvrir();
    expect(report().value).toBe('none');
    expect(t(report().closest('form')!)).toMatch(/Depuis l’ouverture : gardé.*À partir du 1er juillet 2026 : libéré en fin de période/);
  });

  it('point 10 : l’étape de l’assistant pose la même question et écrit la même chose', async () => {
    await rouvrirAuxComptes();
    expect(await etape('Budgets')).toBe(true);
    garder('Loisirs').click();
    await rendu();
    await presser(bouton('À partir du 1er juillet 2026', carte('Loisirs'))!);
    expect(t(carte('Loisirs'))).toContain(ANNONCE);
    expect(reports('v')).toEqual([{ mode: 'unlimited' }]);
    await validerTelQuel();
    expect(reports('v')).toEqual(LISTE);
  });

  it('[niveau 2] point 10 : la différence dit le report avec sa date', () => {
    const avant = { id: 't', name: 'Sorties', rollover: [{ mode: 'unlimited' }] };
    const apres = { ...avant, rollover: LISTE };
    const dite = direDifference({ tables: { tirelires: { ajouts: [], modifications: [{ avant, apres, colonnes: ['rollover'] }], retraits: [] } }, reglages: [] } as never, [], () => undefined);
    expect(dite.parties.flatMap((p) => p.modifications.map((m) => m.detail))).toEqual(['report : gardé → gardé, puis libéré en fin de période à partir du 1er juillet 2026']);
  });
});
