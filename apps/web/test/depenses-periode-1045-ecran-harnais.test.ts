// @vitest-environment jsdom
/**
 * Harnais d'audit de #1045 (2/4), sur l'application montée sans navigateur : la section, ses phrases, son chiffre, son geste
 * et les cas où elle ne paraît pas. Les valeurs face à la commande : `depenses-periode-1045-harnais.test.ts`.
 */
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

describe('[niveau 2] #1045 · la section à l’écran', () => {
  it('1, 3, 4, 6, 7, 11 — sa place, ses phrases, ses barres, son chiffre et son geste', async () => {
    const main = await ouvrirSur(enCours1045());
    const h = titres(main);
    const place = h.indexOf('Dépenses de la période en cours');
    expect(place).toBe(1);
    expect(h[0]).toContain('Soldes prévus');
    const section = main.querySelector<HTMLElement>('[data-depenses-en-cours]')!;
    expect(main.textContent).toContain('Du 1 sept. 2026 au 20 sept. 2026, quelle que soit la période choisie.');
    expect(t(section.querySelector('[data-chiffre]'))).toBe('10 tirelires · 1 645,50 € dépensés sur 2 474,56 €, dont 1 sans montant');
    // Point 7 : la section ne porte aucun autre geste que son bouton, sous elle.
    expect(section.querySelectorAll('button, input, select, a')).toHaveLength(0);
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

  it('6 — sous le titre, le chiffre d’abord (D110) : la phrase de la date de lecture le suit, comme aux échéances', async () => {
    const main = await ouvrirSur(enCours1045());
    const titre = tous('h2', main).find((h) => t(h) === 'Dépenses de la période en cours')!;
    const chiffre = main.querySelector('[data-depenses-en-cours] [data-chiffre]')!;
    const suite: string[] = [];
    for (let e = titre.nextElementSibling; e && !e.contains(chiffre); e = e.nextElementSibling) suite.push(t(e));
    expect(suite, 'ce qui précède le chiffre, sous le titre').toEqual([]);
    expect(main.querySelector('[data-depenses-en-cours]')!.firstElementChild).toBe(chiffre);
  });

  it('3 et 5 — au pluriel, et sans aucune dépense connue', async () => {
    const l = enCours1045({ aClasser: true });
    for (const [date, categorie] of [['2026-09-13', undefined], ['2026-09-14', 'c-loisirs']] as const) {
      const id = `op-${l.operations.length}`;
      l.operations.push({ ...l.operations[0]!, id, date, label: id, normalizedLabel: id, amount: -700 });
      if (categorie) l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'variable' }, categoryId: categorie });
    }
    let main = await ouvrirSur(l);
    expect(t(main.querySelector('[data-a-classer]'))).toBe('2 dépenses de cette période, pour 40,00 €, restent à classer : ce qui reste d’un budget ne se dit pas avant.');
    expect(t(ligne(main, 'loisirs'))).toContain('2 dépenses de cette période, pour 32,00 €, ne sont pas rattachées à cette tirelire');

    const sansK = enCours1045();
    sansK.categories.push({ id: 'c-rien', name: 'Divers', nature: 'expense', tirelireId: 'rien' });
    for (const o of sansK.operations) o.accountId = 'vieux';
    main = await ouvrirSur(sansK);
    expect(t(ligne(main, 'rien'))).toContain('30,00 € par période · aucune dépense connue.');
    expect(ligne(main, 'rien').querySelector('[role="img"]')).toBeNull();
  });

  it('5 — une dépense à classer : la phrase, une fois, et aucun « il reste »', async () => {
    const main = await ouvrirSur(enCours1045({ aClasser: true }));
    const section = main.querySelector<HTMLElement>('[data-depenses-en-cours]')!;
    expect(tous('[data-a-classer]', section).map(t)).toEqual(['1 dépense de cette période, pour 33,00 €, reste à classer : ce qui reste d’un budget ne se dit pas avant.']);
    expect(section.textContent).not.toContain('il reste');
    expect(section.textContent).toContain('budget dépassé');
  });

});

describe('[niveau 1] U1 · U5 · #1045 · 13 — sans budget ou sans opération, rien', () => {
  it('sans budget, ni section, ni barre, ni phrase de montant par période', async () => {
    const l = enCours1045();
    const main = await ouvrirSur({ ...l, needs: [] });
    expect(titres(main)).not.toContain('Dépenses de la période en cours');
    expect(main.querySelector('[data-depenses-en-cours]')).toBeNull();
    expect(main.textContent).not.toContain('par période');
  });

  it('sans opération, la section ne paraît pas', async () => {
    const l = enCours1045();
    const main = await ouvrirSur({ ...l, operations: [], subOperations: [] });
    expect(titres(main)).not.toContain('Dépenses de la période en cours');
    expect(main.querySelector('[data-depenses-en-cours]')).toBeNull();
  });
});
