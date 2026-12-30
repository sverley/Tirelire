// @vitest-environment jsdom
/** Tests du codeur de #1045 : la section « Dépenses de la période en cours » à l'écran, sur le fichier inventé du point 14. */
import { describe, expect, it } from 'vitest';
import type { Ledger } from '@tirelire/core';
import { enCours1045 } from '../../../packages/core/test/depenses-periode-1045-donnees';
import { allerA, app, choisirLecture, cliquer, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

async function ouvrirSur(l: Ledger): Promise<HTMLElement> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Bilan');
  await choisirLecture('Où j’en suis');
  return document.querySelector('main')!;
}
const titres = (main: HTMLElement) => tous('h2', main).map(t);
const ligne = (main: HTMLElement, id: string) => main.querySelector<HTMLElement>(`[data-depense="${id}"]`)!;

describe('[niveau 4] #1045 · la section à l’écran', () => {
  it('1, 3, 4, 6, 7, 11 — sa place, ses phrases, ses barres, son chiffre et son geste', async () => {
    const main = await ouvrirSur(enCours1045());
    const h = titres(main);
    const place = h.indexOf('Dépenses de la période en cours');
    expect(place).toBe(1);
    expect(h[0]).toContain('Soldes prévus');
    const section = main.querySelector<HTMLElement>('[data-depenses-en-cours]')!;
    expect(t(section.previousElementSibling)).toBe('Du 1 sept. 2026 au 20 sept. 2026, quelle que soit la période choisie.');
    expect(t(section.querySelector('[data-chiffre]'))).toBe('10 tirelires · 1 645,50 € dépensés sur 2 474,56 €, dont 1 sans montant');
    expect(section.querySelector<HTMLDetailsElement>('details[data-repli]')!.open).toBe(false);

    expect(t(ligne(main, 'courses'))).toContain('150,00 € dépensés sur 400,00 €, connus jusqu’au 18 sept. 2026 · il reste 250,00 € jusqu’au 30 sept. 2026');
    expect(t(ligne(main, 'sorties'))).toContain('180,00 € dépensés sur 100,00 €, connus jusqu’au 18 sept. 2026 · budget dépassé de 80,00 €');
    expect(t(ligne(main, 'maison'))).toContain('hors 300,00 € de dépenses ponctuelles');
    expect(t(ligne(main, 'loisirs'))).toContain('1 dépense de cette période, pour 25,00 €, n’est pas rattachée à cette tirelire');
    expect(t(ligne(main, 'loisirs'))).not.toContain('il reste');
    expect(t(ligne(main, 'jardin'))).toContain('60,00 € par période · dépenses connues jusqu’au 20 août 2026 : rien ne se lit encore de cette période.');
    expect(ligne(main, 'jardin').querySelector('[role="img"]')).toBeNull();

    const barre = (id: string) => ligne(main, id).querySelector<HTMLElement>('[role="img"]')!;
    expect(barre('courses').getAttribute('aria-label')!.replace(/\s+/g, ' ')).toBe('Courses : 150,00 € dépensés sur 400,00 € par période, connus jusqu’au 18 sept. 2026, il reste 250,00 € jusqu’au 30 sept. 2026');
    expect(barre('habits').querySelector('.plein')).toBeNull();
    expect(barre('habits').querySelector('.repere')).not.toBeNull();
    expect(section.textContent).toContain('La barre est ce qui a été dépensé depuis le');

    // La période choisie ne change pas la section.
    const avant = t(section);
    await presser(tous<HTMLButtonElement>('button[aria-pressed="false"]', main)[0]!);
    expect(t(main.querySelector('[data-depenses-en-cours]'))).toBe(avant);

    await cliquer('Ouvrir « Ce qui a été dépensé »');
    await rendu();
    expect(app.lecture).toBe('depense');
  });

  it('5 — une dépense à classer : la phrase, une fois, et aucun « il reste »', async () => {
    const main = await ouvrirSur(enCours1045({ aClasser: true }));
    const section = main.querySelector<HTMLElement>('[data-depenses-en-cours]')!;
    expect(tous('[data-a-classer]', section).map(t)).toEqual(['1 dépense de cette période, pour 33,00 €, reste à classer : ce qui reste d’un budget ne se dit pas avant.']);
    expect(section.textContent).not.toContain('il reste');
    expect(section.textContent).toContain('budget dépassé');
  });

  it('13 — sans budget, ni section ni phrase', async () => {
    const l = enCours1045();
    const main = await ouvrirSur({ ...l, needs: [] });
    expect(titres(main)).not.toContain('Dépenses de la période en cours');
    expect(main.textContent).not.toContain('par période');
  });
});
