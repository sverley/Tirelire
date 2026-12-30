// @vitest-environment jsdom
/**
 * Tests du codeur de #1030 : « Où j'en suis » montre chaque liste par son chiffre, et replie les listes longues.
 * Sans navigateur, à l'écran, sur l'exemple embarqué (D108), puis sur des attendus inventés (D84) pour les replis.
 */
import { describe, expect, it } from 'vitest';
import { bilanPeriods, emptyLedger, euros, exampleLedger, readBuffers, readGoalProgress, readSituation, reviewSeasons, situationFigures, type Ledger, type PlannedFlow } from '@tirelire/core';
import { allerA, allerAuBilan, app, cliquerExactement, fixerLeJour, ouvrirLApplication, pause, presser, rendu, t, tous } from './ecran';

fixerLeJour('2026-12-28');

async function ouvrir(l: Ledger) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerAuBilan('Où j’en suis');
}
/** La carte qui suit un titre de la lecture. */
const section = (titre: string) => tous('main h2, main h3').find((h) => t(h).startsWith(titre))!.nextElementSibling as HTMLElement;
const chiffre = (s: HTMLElement) => t(s.querySelector('[data-chiffre]'));
const repli = (s: HTMLElement) => s.querySelector<HTMLDetailsElement>('details[data-repli]');
const chiffres = () => {
  const s = readSituation(app.ledger, bilanPeriods(app.ledger, app.asOf)[0]!, app.asOf);
  const g = readGoalProgress(app.ledger, app.asOf);
  return situationFigures(s, g?.status === 'read' ? g.values.goals : null, reviewSeasons(app.ledger, app.asOf));
};

describe('[niveau 4] #1030 · le chiffre d’abord', () => {
  it('[niveau 4] points 2, 3, 6 et 9 — sur l’exemple : les comptes se montrent, les tirelires se replient, l’explication est repliée', async () => {
    await ouvrir(exampleLedger(app?.asOf ?? '2026-12-28'));
    const f = chiffres();
    const comptes = section('Comptes');
    expect(comptes.firstElementChild!.matches('[data-chiffre]')).toBe(true);
    expect(chiffre(comptes)).toContain(`${f.accounts.count} comptes · `);
    expect(chiffre(comptes).endsWith(`${f.accounts.short} en manque`)).toBe(f.accounts.short > 0);
    expect(repli(comptes)).toBeNull();
    expect(t(comptes.querySelector('[data-explication] summary'))).toBe('Comment lire ce chiffre');
    expect(comptes.querySelector<HTMLDetailsElement>('[data-explication]')!.open).toBe(false);
    const tirelires = section('Tirelires');
    expect(t(repli(tirelires)!.querySelector('summary'))).toBe(`Voir les ${f.tirelires.count} tirelires`);
    expect(repli(tirelires)!.open).toBe(false);
  });

  it('[niveau 4] points 3 et 9 — une liste d’une ligne n’a pas de chiffre : la ligne, puis la phrase, puis l’explication', async () => {
    await ouvrir(exampleLedger('2026-12-28'));
    expect(readBuffers(app.ledger, app.asOf).figure.count).toBe(1);
    const matelas = section('Matelas');
    expect(matelas.querySelector('[data-chiffre]')).toBeNull();
    expect(matelas.firstElementChild!.matches('[data-matelas-de]')).toBe(true);
    expect(t(matelas.querySelector('[data-explication]'))).toContain('Ce que chaque matelas retient');
    expect(document.querySelector('[data-tous-les-matelas]')).toBeNull();
    const objectifs = section('Objectifs');
    expect(t(objectifs)).toContain('quelle que soit la période choisie.');
    expect(objectifs.firstElementChild!.matches('[data-objectif]')).toBe(true);
  });
});

/** Six charges mensuelles attendues le 15 et jamais payées, sur un compte dont le relevé va au 28. */
function sixAttendus(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-10-31' });
  for (let i = 1; i <= 6; i++) {
    const f: PlannedFlow = { id: `f${i}`, name: `Charge ${i}`, kind: 'fixedCharge', amount: -euros(10 * i), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-12-15' }, dateWindowDays: 2, activeFrom: '2026-12-01' };
    l.plannedFlows.push(f);
  }
  l.operations.push({ id: 'courses', accountId: 'acc-principal', origin: 'imported', date: '2026-12-28', label: 'COURSES', normalizedLabel: 'COURSES', amount: -euros(1), state: 'untreated' });
  return l;
}

describe('[niveau 4] #1030 · le repli', () => {
  it('[niveau 4] points 3, 6 et 7 — un attendu répondu reste à sa place sans compter, et le repli ouvert le reste', async () => {
    await ouvrir(sixAttendus());
    const bloc = () => section('Attendus, non reçus');
    expect(chiffre(bloc())).toBe('6 attendus non reçus · sorties 210,00 €');
    expect(repli(bloc())!.open).toBe(false);
    repli(bloc())!.querySelector('summary')!.click();
    expect(repli(bloc())!.open).toBe(true);
    // L'évènement « toggle », qui dit à l'écran que le repli s'est ouvert, suit le geste.
    await pause();
    // Répondre : il en reste cinq, la liste n'est plus longue, ses six lignes restent ; revenir : elle le redevient, ouverte.
    await presser(tous<HTMLButtonElement>('button', bloc()).find((b) => t(b) === 'N’aura pas lieu')!);
    expect(chiffre(bloc())).toContain('5 attendus non reçus');
    expect(repli(bloc())).toBeNull();
    expect(tous('[data-attendu]', bloc())).toHaveLength(6);
    await presser(tous<HTMLButtonElement>('button', bloc()).find((b) => t(b) === 'Rétablir l’opération prévue')!);
    expect(repli(bloc())!.open).toBe(true);
    // Une autre période ne le referme pas ; revenir sur la lecture, si.
    const suivante = bilanPeriods(app.ledger, app.asOf)[1]!.label;
    expect(await cliquerExactement(suivante)).toBe(true);
    expect(await cliquerExactement(`${bilanPeriods(app.ledger, app.asOf)[0]!.label} · en cours`)).toBe(true);
    expect(repli(bloc())!.open).toBe(true);
    await allerA('Plan');
    await allerAuBilan('Où j’en suis');
    expect(repli(bloc())!.open).toBe(false);
  });
});
