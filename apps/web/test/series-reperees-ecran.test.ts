// @vitest-environment jsdom
/**
 * #458 — « Séries repérées » sur l'écran Bilan, sans navigateur. Tests du codeur. L'application est montée
 * sous jsdom (`ecran.ts`), sur un projet sans budget ni tirelire (U4), posé comme l'application pose
 * l'exemple (`replaceWith`). Ce qui se lit : le DOM du Bilan, et le projet que le dépôt relit après chaque
 * geste.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, shortDate, type Ledger, type Operation } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, projet, rendu, rouvrirLApplication, t, tous } from './ecran';

const CC = 'acc-principal';
const LIVRET = 'livret';
const LOYER = 'PRLV SEPA LOYER IMMO';
const SALAIRE = 'VIR SALAIRE ACME SAS';
const EPARGNE = 'VIR EPARGNE LIVRET A';

let n = 0;
function op(date: string, label: string, amount: number, extra: Partial<Operation> = {}): Operation {
  return { id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...extra };
}
const mois = (k: number, jour: number) => `2026-${String(k).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;

/** Sept mois, de mars à septembre 2026, sans budget : un loyer, un salaire variable, un virement vers le livret ; `abonnements` séries de plus. */
function historique(abonnements = 0): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' },
  );
  const salaires = [2000, 2050, 1980, 2010, 2100, 1990, 2020];
  for (let k = 3; k <= 9; k++) {
    l.operations.push(op(mois(k, 5), LOYER, -euros(700)));
    l.operations.push(op(mois(k, 28 - (k === 9 ? 10 : 0)), SALAIRE, euros(salaires[k - 3]!)));
    l.operations.push(op(mois(k, 10), EPARGNE, -euros(100), { transferAccountId: LIVRET }));
  }
  for (let a = 0; a < abonnements; a++) for (let k = 4; k <= 9; k++) l.operations.push(op(mois(k, 12), `PRLV ABONNEMENT${a}`, -euros(10 + a)));
  return l;
}

async function bilanSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Bilan');
}

const bloc = () => document.querySelector<HTMLElement>('.series-reperees');
const series = () => tous<HTMLElement>('.series-reperees .serie');
const serie = (texte: string) => series().find((s) => t(s.querySelector('.label')).includes(texte))!;
const bouton = (dans: ParentNode, texte: string) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).startsWith(texte))!;
const panneau = () => document.querySelector<HTMLElement>('.panneau-flux');
const ecrit = () => {
  const p = projet();
  return JSON.stringify({ f: p.plannedFlows, o: p.operations, s: p.subOperations, a: p.automations });
};
async function ouvrirListe(): Promise<void> {
  await presser(document.querySelector<HTMLButtonElement>('.series-reperees .ouvrir-series')!);
}

describe('#458 · 1, 2 — le bloc, en tête du Bilan, fermé à l’arrivée', () => {
  it('[niveau 4] sans opération importée, pas de bloc ; avec, juste sous le titre, avant le choix du nombre de périodes, fermé', async () => {
    const vide = emptyLedger({ periodStartDay: 1 });
    vide.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2020-01-01' });
    vide.operations.push(op(mois(9, 1), 'Courses', -euros(30), { origin: 'manual' }));
    await bilanSur(vide);
    expect(bloc()).toBeNull();

    await bilanSur(historique());
    const b = bloc()!;
    expect(b).not.toBeNull();
    expect(t(b.querySelector('h2'))).toBe('Séries repérées');
    const h1 = document.querySelector('main h1')!;
    expect(h1.nextElementSibling).toBe(b);
    const periodes = tous<HTMLButtonElement>('main button').find((x) => t(x) === '6 périodes')!;
    expect(b.compareDocumentPosition(periodes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(t(b)).toContain('rien ne s’enregistre ni ne compte avant');
    expect(t(b)).toContain('3 séries proposées');
    expect(t(b)).toContain(`remonte au ${shortDate(mois(3, 5))}`);
    expect(t(b)).toContain('trop court pour repérer les séries annuelles.');
    expect(series()).toHaveLength(0);
  });

  it('[niveau 4] la liste s’ouvre et se referme par le bouton du bloc, et est fermée à chaque arrivée', async () => {
    await bilanSur(historique());
    await ouvrirListe();
    expect(series()).toHaveLength(3);
    await ouvrirListe();
    expect(series()).toHaveLength(0);
    await ouvrirListe();
    await allerA('Opérations');
    await allerA('Bilan');
    expect(series()).toHaveLength(0);
  });
});

describe('#458 · 4, 5, 6 — les lignes, leurs opérations, l’ordre', () => {
  it('[niveau 4] la plus lourde d’abord ; chaque ligne dit genre, compte, rythme, montant, nombre, dernière et prochaine date', async () => {
    await bilanSur(historique());
    await ouvrirListe();
    expect(series().map((s) => t(s.querySelector('.label')))).toEqual([expect.stringContaining('SALAIRE'), expect.stringContaining('LOYER'), expect.stringContaining('Virement Livret A')]);
    const loyer = t(serie('LOYER'));
    expect(loyer).toContain('Charge fixe · sur « Compte principal »');
    expect(loyer).toContain('chaque mois');
    expect(loyer).toContain('fixe :');
    expect(loyer).toContain(`7 opérations · dernière le ${shortDate(mois(9, 5))} · prochaine le ${shortDate(mois(10, 5))}`);
    expect(t(serie('SALAIRE'))).toMatch(/Revenu · .*variable : .* en moyenne, à \d+ % près/);
    expect(t(serie('Virement Livret A'))).toContain('Ordre permanent vers « Livret A » · sur « Compte principal »');
  });

  it('[niveau 4] les opérations d’une série, de la plus ancienne à la plus récente, 12 puis 12 de plus ; rien ne s’écrit', async () => {
    const l = historique();
    for (const d of ['2025-08-05', '2025-09-05', '2025-10-05', '2025-11-05', '2025-12-05', '2026-01-05', '2026-02-05']) l.operations.push(op(d, LOYER, -euros(700)));
    await bilanSur(l);
    const avant = ecrit();
    await ouvrirListe();
    await presser(bouton(serie('LOYER'), 'Ses opérations'));
    const lignes = () => tous<HTMLElement>('.operation-serie', serie('LOYER'));
    expect(lignes()).toHaveLength(12);
    expect(t(lignes()[0])).toContain(shortDate('2025-08-05'));
    await presser(bouton(serie('LOYER'), 'Afficher 2 de plus'));
    expect(lignes()).toHaveLength(14);
    expect(t(lignes()[13])).toContain(shortDate(mois(9, 5)));
    expect(ecrit()).toBe(avant);
  });

  it('[niveau 4] plus de 12 séries : 12 d’abord, puis « Afficher … de plus »', async () => {
    await bilanSur(historique(14));
    expect(t(bloc())).toContain('17 séries proposées');
    await ouvrirListe();
    expect(series()).toHaveLength(12);
    await presser(bouton(bloc()!, 'Afficher 5 de plus'));
    expect(series()).toHaveLength(17);
  });
});

describe('#458 · 8, 9, 11 — garder, modifier', () => {
  it('[niveau 4] « Garder » ouvre le panneau sous sa ligne, les opérations de la série cochées ; le fermer n’écrit rien ; « Modifier » l’ouvre corrections ouvertes ; un seul à la fois', async () => {
    await bilanSur(historique());
    const avant = ecrit();
    await ouvrirListe();
    await presser(bouton(serie('LOYER'), 'Garder'));
    expect(serie('LOYER').contains(panneau())).toBe(true);
    expect(t(panneau()!.querySelector('.titre-panneau'))).toContain('Garder la série « ');
    const cases = tous<HTMLInputElement>('.panneau-flux .occurrence input[type=checkbox]');
    expect(cases).toHaveLength(7);
    expect(cases.every((c) => c.checked)).toBe(true);
    expect(t(panneau())).toContain('Aucune ventilation');
    expect(panneau()!.querySelector('fieldset.correction')).toBeNull();
    await presser(bouton(serie('SALAIRE'), 'Modifier'));
    expect(tous('.panneau-flux')).toHaveLength(1);
    expect(serie('SALAIRE').contains(panneau())).toBe(true);
    expect(panneau()!.querySelector('fieldset.correction')).not.toBeNull();
    await presser(bouton(panneau()!, 'Fermer'));
    expect(panneau()).toBeNull();
    expect(ecrit()).toBe(avant);
  });

  it('[niveau 4] enregistrer en laissant de côté les trois plus anciennes : quatre reprises, la série sort, le bloc le dit ; après redémarrage, elle n’est plus proposée', async () => {
    await bilanSur(historique());
    await ouvrirListe();
    await presser(bouton(serie('LOYER'), 'Garder'));
    const cases = tous<HTMLInputElement>('.panneau-flux .occurrence input[type=checkbox]');
    // La liste du panneau va de la plus récente à la plus ancienne.
    for (const c of cases.slice(4)) await presser(c);
    await presser(bouton(panneau()!, 'Enregistrer ce flux prévu'));
    expect(panneau()).toBeNull();
    expect(series().map((s) => t(s.querySelector('.label')))).not.toContainEqual(expect.stringContaining('LOYER'));
    expect(t(bloc())).toMatch(/Flux prévu « .* » enregistré · il reprend 4 opérations\./);
    expect(t(bloc())).toContain('2 séries proposées');
    const p = projet();
    expect(p.plannedFlows).toHaveLength(1);
    expect(p.plannedFlows[0]!.periodicity.anchorDate).toBe(mois(6, 5));
    await rouvrirLApplication();
    await allerA('Bilan');
    expect(t(bloc())).toContain('2 séries proposées');
    expect(t(bloc())).not.toContain('enregistré');
  });

  it('[niveau 4] le virement se garde comme ordre permanent, sans budget, et sans reprise : le bloc dit zéro', async () => {
    await bilanSur(historique());
    await ouvrirListe();
    await presser(bouton(serie('Virement Livret A'), 'Garder'));
    expect(t(panneau())).toContain('Ordre permanent de « Compte principal » vers « Livret A »');
    await presser(bouton(panneau()!, 'Tout décocher'));
    await presser(bouton(panneau()!, 'Enregistrer mon ordre permanent'));
    expect(t(bloc())).toContain('il reprend 0 opération.');
    expect(projet().plannedFlows[0]!.kind).toBe('transfer');
    expect(series()).toHaveLength(2);
  });
});

describe('#458 · 10, 11 — écarter', () => {
  it('[niveau 4] écarter retire la série sans rien écrire, tient en quittant le Bilan, se remet d’un geste, et revient au redémarrage', async () => {
    await bilanSur(historique());
    const avant = ecrit();
    await ouvrirListe();
    await presser(bouton(serie('LOYER'), 'Écarter'));
    expect(series()).toHaveLength(2);
    expect(t(bloc())).toContain('2 séries proposées · 1 écartée.');
    await allerA('Opérations');
    await allerA('Bilan');
    expect(t(bloc())).toContain('2 séries proposées · 1 écartée.');
    await presser(bouton(bloc()!, 'Remettre les séries écartées'));
    expect(t(bloc())).toContain('3 séries proposées.');
    await ouvrirListe();
    await presser(bouton(serie('LOYER'), 'Écarter'));
    await presser(bouton(serie('SALAIRE'), 'Écarter'));
    await presser(bouton(serie('Virement Livret A'), 'Écarter'));
    expect(t(bloc())).toContain('Aucune série proposée · 3 écartées.');
    expect(bloc()!.querySelector('.ouvrir-series')).toBeNull();
    expect(ecrit()).toBe(avant);
    await rouvrirLApplication();
    await allerA('Bilan');
    expect(t(bloc())).toContain('3 séries proposées.');
  });
});

describe('#458 · 3 — une profondeur trop courte pour tous les rythmes se dit', () => {
  it('[niveau 4] une semaine d’opérations : aucune série, et le bloc dit pourquoi', async () => {
    const l = historique();
    l.operations = l.operations.filter((o) => o.date >= mois(9, 13));
    l.operations.push(op(mois(9, 19), 'CARTE BOULANGERIE', -euros(3)));
    await bilanSur(l);
    expect(t(bloc())).toContain('Aucune série proposée.');
    expect(t(bloc())).toContain('trop court pour repérer une série, quel qu’en soit le rythme');
  });
});
