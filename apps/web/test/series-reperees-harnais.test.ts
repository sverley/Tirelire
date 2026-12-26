// @vitest-environment jsdom
/**
 * Harnais d'audit de #458 — « Séries repérées » sur l'écran Bilan, et le cœur qui les lit, sans navigateur.
 * Composé par l'auditeur à partir des tests du codeur (`series-reperees-ecran.test.ts` et, pour le cœur,
 * `packages/core/test/series-reperees.test.ts`), complétés : la liste ne dépend pas du nombre de périodes
 * (point 1), une correction faite puis abandonnée n'écrit rien (point 11), le flux gardé se lit sur
 * l'écran Flux prévus sans automatisme et ses reprises se relisent (point 9), et « rien ne s'écrit » se lit
 * sur tout le projet, réglages compris (points 10 et 11). L'application est montée sous jsdom (`ecran.ts`),
 * sur un projet sans budget ni tirelire (U4), posé comme l'application pose l'exemple (`replaceWith`). Ce
 * qui se lit : le DOM du Bilan, et le projet que le dépôt relit après chaque geste. Chaque titre dit le
 * point du « Fait quand » qu'il tranche et son niveau (D83). Les mesures à 375 px (ligne « Navigateur »)
 * sont dans `navigateur/series-reperees-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, readDetectedSeries, recordFlowFromOperations, seriesKey, seriesWeight, shortDate, type Ledger, type Operation, type Patch, type PlannedFlow } from '@tirelire/core';
import { allerA, allerAuBilan, app, ecran, ouvrirLApplication, presser, projet, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';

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
  await allerAuBilan('À ajuster');
}

const bloc = () => document.querySelector<HTMLElement>('.series-reperees');
const series = () => tous<HTMLElement>('.series-reperees .serie');
const serie = (texte: string) => series().find((s) => t(s.querySelector('.label')).includes(texte))!;
const bouton = (dans: ParentNode, texte: string) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).startsWith(texte))!;
const panneau = () => document.querySelector<HTMLElement>('.panneau-flux');
/** Tout le projet relu, réglages compris : « le fichier n'a aucune donnée de plus » (points 10 et 11). */
const ecrit = () => JSON.stringify(projet());
async function ouvrirListe(): Promise<void> {
  await presser(document.querySelector<HTMLButtonElement>('.series-reperees .ouvrir-series')!);
}

describe('#458 · 1, 2 — le bloc, en tête du Bilan, fermé à l’arrivée', () => {
  it('[niveau 1] I3, I5 · sans opération importée, pas de bloc ; avec, juste sous le titre, avant le choix du nombre de périodes, fermé', async () => {
    const vide = emptyLedger({ periodStartDay: 1 });
    vide.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2020-01-01' });
    vide.operations.push(op(mois(9, 1), 'Courses', -euros(30), { origin: 'manual' }));
    await bilanSur(vide);
    expect(bloc()).toBeNull();

    await bilanSur(historique());
    const b = bloc()!;
    expect(b).not.toBeNull();
    expect(t(b.querySelector('h2'))).toBe('Séries repérées');
    // Depuis #473 (point 3, vi), le bloc est dans le groupe « À ajuster » du Bilan, et nulle part ailleurs.
    expect(tous<HTMLButtonElement>('main [data-groupes] button').find((x) => x.getAttribute('aria-pressed') === 'true')?.textContent).toMatch(/^À ajuster/);
    expect(t(b)).toContain('rien ne s’enregistre ni ne compte avant');
    expect(t(b)).toContain('3 séries proposées');
    expect(t(b)).toContain(`remonte au ${shortDate(mois(3, 5))}`);
    expect(t(b)).toContain('trop court pour repérer les séries annuelles.');
    expect(series()).toHaveLength(0);
    await allerAuBilan('Où j’en suis');
    expect(bloc()).toBeNull();
  });

  it('[niveau 1] I4, I5 · la liste s’ouvre et se referme par le bouton du bloc, et est fermée à chaque arrivée', async () => {
    await bilanSur(historique());
    await ouvrirListe();
    expect(series()).toHaveLength(3);
    await ouvrirListe();
    expect(series()).toHaveLength(0);
    await ouvrirListe();
    await allerA('Opérations');
    await allerAuBilan('À ajuster');
    expect(series()).toHaveLength(0);
  });
});

describe('#458 · 4, 5, 6 — les lignes, leurs opérations, l’ordre', () => {
  it('[niveau 2] la plus lourde d’abord ; chaque ligne dit genre, compte, rythme, montant, nombre, dernière et prochaine date', async () => {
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

  it('[niveau 2] les opérations d’une série, de la plus ancienne à la plus récente, 12 puis 12 de plus ; rien ne s’écrit', async () => {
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

  it('[niveau 2] plus de 12 séries : 12 d’abord, puis « Afficher … de plus »', async () => {
    await bilanSur(historique(14));
    expect(t(bloc())).toContain('17 séries proposées');
    await ouvrirListe();
    expect(series()).toHaveLength(12);
    await presser(bouton(bloc()!, 'Afficher 5 de plus'));
    expect(series()).toHaveLength(17);
  });
});

describe('#458 · 8, 9, 11 — garder, modifier', () => {
  it('[niveau 1] I4, I10 · « Garder » ouvre le panneau sous sa ligne, les opérations de la série cochées ; le fermer n’écrit rien ; « Modifier » l’ouvre corrections ouvertes ; un seul à la fois', async () => {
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
    // Corriger un champ, décocher une occurrence, puis fermer : rien ne s'écrit (point 11).
    await saisir(panneau()!.querySelector<HTMLInputElement>('fieldset.correction input')!, 'Salaire corrigé');
    await presser(tous<HTMLInputElement>('.panneau-flux .occurrence input[type=checkbox]')[0]!);
    await presser(bouton(panneau()!, 'Fermer'));
    expect(panneau()).toBeNull();
    expect(ecrit()).toBe(avant);
  });

  it('[niveau 2] enregistrer en laissant de côté les trois plus anciennes : quatre reprises, la série sort, le bloc le dit ; après redémarrage, elle n’est plus proposée', async () => {
    await bilanSur(historique());
    await ouvrirListe();
    await presser(bouton(serie('LOYER'), 'Garder'));
    const cases = tous<HTMLInputElement>('.panneau-flux .occurrence input[type=checkbox]');
    // La liste du panneau va de la plus récente à la plus ancienne.
    for (const c of cases.slice(4)) await presser(c);
    await presser(bouton(panneau()!, 'Enregistrer ce flux prévu'));
    expect(panneau()).toBeNull();
    expect(series().map((s) => t(s.querySelector('.label')))).not.toContainEqual(expect.stringContaining('LOYER'));
    expect(t(bloc())).toMatch(/Flux prévu « .* » enregistré · il rapproche 4 opérations\./);
    expect(t(bloc())).toContain('2 séries proposées');
    const p = projet();
    expect(p.plannedFlows).toHaveLength(1);
    expect(p.plannedFlows[0]!.periodicity.anchorDate).toBe(mois(6, 5));
    expect(p.automations).toHaveLength(0);
    const flux = p.plannedFlows[0]!;
    await rouvrirLApplication();
    // Le flux et ses reprises se relisent après un redémarrage (point 9).
    expect(projet().plannedFlows.map((f) => f.id)).toEqual([flux.id]);
    expect(projet().operations.filter((o) => JSON.stringify(o).includes(flux.id))).toHaveLength(4);
    await allerAuBilan('À ajuster');
    expect(t(bloc())).toContain('2 séries proposées');
    expect(t(bloc())).not.toContain('enregistré');
    // Il se lit sur l'écran Flux prévus (point 9).
    expect(await ecran('Flux prévus')).toBe(true);
    // Les revenus et charges fixes s'y lisent dans des champs (#364) : le nom est la valeur de l'un d'eux.
    expect(tous<HTMLInputElement>('main input').map((i) => i.value)).toContain(flux.name);
  });

  it('[niveau 2] le virement se garde comme ordre permanent, sans budget, et sans reprise : le bloc dit zéro', async () => {
    await bilanSur(historique());
    await ouvrirListe();
    await presser(bouton(serie('Virement Livret A'), 'Garder'));
    expect(t(panneau())).toContain('Ordre permanent de « Compte principal » vers « Livret A »');
    await presser(bouton(panneau()!, 'Tout décocher'));
    await presser(bouton(panneau()!, 'Enregistrer mon ordre permanent'));
    expect(t(bloc())).toContain('il rapproche 0 opération.');
    expect(projet().plannedFlows[0]!.kind).toBe('transfer');
    expect(series()).toHaveLength(2);
  });
});

describe('#458 · 10, 11 — écarter', () => {
  it('[niveau 1] I10 · écarter retire la série sans rien écrire, tient en quittant le Bilan, se remet d’un geste, et revient au redémarrage', async () => {
    await bilanSur(historique());
    const avant = ecrit();
    await ouvrirListe();
    await presser(bouton(serie('LOYER'), 'Écarter'));
    expect(series()).toHaveLength(2);
    expect(t(bloc())).toContain('2 séries proposées · 1 écartée.');
    await allerA('Opérations');
    await allerAuBilan('À ajuster');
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
    await allerAuBilan('À ajuster');
    expect(t(bloc())).toContain('3 séries proposées.');
  });
});

describe('#458 · 3 — une profondeur trop courte pour tous les rythmes se dit', () => {
  it('[niveau 2] une semaine d’opérations : aucune série, et le bloc dit pourquoi', async () => {
    const l = historique();
    l.operations = l.operations.filter((o) => o.date >= mois(9, 13));
    l.operations.push(op(mois(9, 19), 'CARTE BOULANGERIE', -euros(3)));
    await bilanSur(l);
    expect(t(bloc())).toContain('Aucune série proposée.');
    expect(t(bloc())).toContain('trop court pour repérer une série, quel qu’en soit le rythme');
  });
});

// Le cœur (`readDetectedSeries`), sans écran : l’ordre (point 6), l’exclusion (point 7), la profondeur (point 3), sans attente (point 13).
const AUTRE = 'joint';
const LECTURE = '2026-09-20';



/** Sans budget ni tirelire : de mars à septembre 2026, un loyer, un salaire variable, un virement vers le livret ; une assurance trimestrielle. */
function historiqueCoeur(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' },
    { id: AUTRE, name: 'Compte joint', kind: 'courant', openingBalance: 0, openingDate: '2020-01-01' },
  );
  const salaires = [2000, 2050, 1980, 2010, 2100, 1990, 2020];
  for (let k = 3; k <= 9; k++) {
    l.operations.push(op(mois(k, 5), 'PRLV SEPA LOYER IMMO', -euros(700)));
    l.operations.push(op(mois(k, 28), 'VIR SALAIRE ACME SAS', euros(salaires[k - 3]!)));
    l.operations.push(op(mois(k, 10), 'VIR EPARGNE LIVRET A', -euros(100), { transferAccountId: LIVRET }));
  }
  for (const k of [3, 6, 9]) l.operations.push(op(mois(k, 15), 'PRLV ASSURANCE HABITATION', -euros(900)));
  return l;
}

function appliquer(l: Ledger, r: { flow: PlannedFlow; patch: Patch }): Ledger {
  const parId = new Map(r.patch.operations.map((o) => [o.id, o]));
  return { ...l, plannedFlows: [...l.plannedFlows, r.flow], operations: l.operations.map((o) => parId.get(o.id) ?? o), subOperations: [...l.subOperations, ...r.patch.subOperations] };
}

const noms = (l: Ledger) => readDetectedSeries(l, LECTURE).series.map((s) => s.flow.name);

describe('#458 · cœur · 6 — l’ordre : ce qui pèse le plus par mois', () => {
  it('[niveau 2] le salaire, le loyer, l’assurance (900 € par trimestre pèsent 300 €), puis le virement', () => {
    const l = historiqueCoeur();
    const { series } = readDetectedSeries(l, LECTURE);
    expect(series.map((s) => s.operations[0]!.label)).toEqual(['VIR SALAIRE ACME SAS', 'PRLV SEPA LOYER IMMO', 'PRLV ASSURANCE HABITATION', 'VIR EPARGNE LIVRET A']);
    expect(series.map(seriesWeight).slice(1)).toEqual([euros(700), euros(300), euros(100)]);
    expect(series[3]!.flow.kind).toBe('transfer');
  });

  it('[niveau 2] à poids égal : le plus d’opérations, puis le nom, puis la plus ancienne date ; le même historique, dans un autre ordre, rend la même liste', () => {
    const l = historiqueCoeur();
    for (let k = 4; k <= 9; k++) l.operations.push(op(mois(k, 20), 'PRLV ZEN MUTUELLE', -euros(100)));
    for (let k = 5; k <= 9; k++) l.operations.push(op(mois(k, 12), 'PRLV ABO SPORT', -euros(100)));
    for (let k = 5; k <= 9; k++) l.operations.push(op(mois(k, 2), 'PRLV ABO SPORT', -euros(100), { accountId: AUTRE }));
    const attendu = readDetectedSeries(l, LECTURE).series.map((s) => `${s.operations[0]!.label}|${s.operations[0]!.accountId}`);
    expect(attendu.slice(3)).toEqual([`VIR EPARGNE LIVRET A|${CC}`, `PRLV ZEN MUTUELLE|${CC}`, 'PRLV ABO SPORT|joint', `PRLV ABO SPORT|${CC}`]);
    const melange = { ...l, operations: [...l.operations].reverse() };
    expect(readDetectedSeries(melange, LECTURE).series.map((s) => `${s.operations[0]!.label}|${s.operations[0]!.accountId}`)).toEqual(attendu);
  });
});

describe('#458 · cœur · 7 — ce que la liste ne propose pas', () => {
  const loyer = (l: Ledger) => readDetectedSeries(l, LECTURE).series.find((s) => s.operations[0]!.label.includes('LOYER'))!;

  it('[niveau 2] un flux vivant de son compte et de son sens, dont le motif reconnaît ses opérations, l’exclut, sans reprise et quels que soient montant, dates et tolérance', () => {
    const l = historiqueCoeur();
    const s = loyer(l);
    const flux: PlannedFlow = { ...s.flow, id: 'f1', amount: -euros(1), periodicity: { interval: 1, unit: 'year', anchorDate: '2030-01-01' }, activeFrom: '2030-01-01' };
    delete flux.amountTolerance;
    expect(noms({ ...l, plannedFlows: [flux] })).not.toContain(s.flow.name);
    // Un autre compte, l'autre sens, un flux supprimé, un motif qui ne le reconnaît pas : proposée.
    expect(noms({ ...l, plannedFlows: [{ ...flux, accountId: AUTRE }] })).toContain(s.flow.name);
    expect(noms({ ...l, plannedFlows: [{ ...flux, kind: 'income', amount: euros(1) }] })).toContain(s.flow.name);
    expect(noms({ ...l, plannedFlows: [{ ...flux, deletedAt: '2026-09-01T00:00:00Z' }] })).toContain(s.flow.name);
    expect(noms({ ...l, plannedFlows: [{ ...flux, labelPattern: 'EDF' }] })).toContain(s.flow.name);
  });

  it('[niveau 2] garder la série en laissant de côté ses trois plus anciennes opérations ne les fait pas revenir comme une autre série', () => {
    const l = historiqueCoeur();
    const s = loyer(l);
    const r = recordFlowFromOperations(l, { ...s.flow, id: 'f-loyer' }, s.operations.slice(3).map((o) => o.id))!;
    expect(r.patch.operations).toHaveLength(4);
    const apres = appliquer(l, r);
    expect(readDetectedSeries(apres, LECTURE).series.some((x) => x.operations[0]!.label.includes('LOYER'))).toBe(false);
    // Sans reprise du tout : de même.
    const r0 = recordFlowFromOperations(l, { ...s.flow, id: 'f-loyer' }, [])!;
    expect(readDetectedSeries(appliquer(l, r0), LECTURE).series.some((x) => x.operations[0]!.label.includes('LOYER'))).toBe(false);
  });

  it('[niveau 2] l’ordre permanent gardé depuis la série du virement l’exclut', () => {
    const l = historiqueCoeur();
    const s = readDetectedSeries(l, LECTURE).series.find((x) => x.flow.kind === 'transfer')!;
    const r = recordFlowFromOperations(l, { ...s.flow, id: 'f-ordre' }, [])!;
    expect(readDetectedSeries(appliquer(l, r), LECTURE).series.some((x) => x.flow.kind === 'transfer')).toBe(false);
  });

  it('[niveau 2] la clé d’une série change quand une de ses opérations change', () => {
    const l = historiqueCoeur();
    const s = loyer(l);
    const k = seriesKey(s);
    expect(seriesKey(loyer(l))).toBe(k);
    const change = { ...l, operations: l.operations.map((o) => (o.id === s.operations[6]!.id ? { ...o, date: mois(9, 6) } : o)) };
    expect(seriesKey(loyer(change))).not.toBe(k);
  });
});

describe('#458 · cœur · 3 — la profondeur, sur les opérations importées', () => {
  function entre(dates: string[], saisies: string[] = []): Ledger {
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2020-01-01' });
    for (const d of dates) l.operations.push(op(d, 'CARTE BOULANGERIE', -euros(3)));
    for (const d of saisies) l.operations.push(op(d, 'Courses', -euros(30), { origin: 'manual' }));
    return l;
  }
  it('[niveau 2] du 10 mars au 20 septembre : trop court pour les annuelles seulement ; du 1er juillet : trimestrielles et annuelles ; une semaine : tous', () => {
    expect(readDetectedSeries(entre(['2026-03-10', '2026-09-20'], ['2020-01-01']), LECTURE)).toMatchObject({ first: '2026-03-10', last: '2026-09-20', tooShortFor: ['yearly'] });
    expect(readDetectedSeries(entre(['2026-07-01', '2026-09-20']), LECTURE).tooShortFor).toEqual(['quarterly', 'yearly']);
    const semaine = readDetectedSeries(entre(['2026-09-13', '2026-09-20']), LECTURE);
    expect(semaine.tooShortFor).toEqual(['weekly', 'monthly', 'quarterly', 'yearly']);
    expect(semaine.series).toEqual([]);
    expect(readDetectedSeries(entre(['2025-03-10', '2026-09-20']), LECTURE).tooShortFor).toEqual([]);
  });
  it('[niveau 2] sans opération importée, ni liste ni profondeur', () => {
    expect(readDetectedSeries(entre([], ['2026-01-01', '2026-02-01']), LECTURE)).toEqual({ series: [], stopped: [], tooShortFor: [] });
  });
});

describe('#458 · cœur · 13 — sans attente', () => {
  it('[niveau 3] avec 5 000 opérations importées et 200 flux enregistrés, la liste entière se calcule en une durée bornée, rapportée à la machine', () => {
    const l = historiqueCoeur();
    for (let i = 0; l.operations.length < 5000; i++) {
      const m = (i % 18) + 1;
      const d = `${2025 + Math.floor((m - 1) / 12)}-${String(((m - 1) % 12) + 1).padStart(2, '0')}-${String(1 + (i % 27)).padStart(2, '0')}`;
      l.operations.push(op(d, i % 3 ? `CARTE COMMERCE${i % 157}` : `PRLV FOURNISSEUR${i % 40} CONTRAT`, -(500 + (i % 9000))));
    }
    for (let i = 0; i < 200; i++) {
      l.plannedFlows.push({ id: `f${i}`, name: `Flux ${i}`, kind: 'fixedCharge', amount: -euros(10), accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-01' }, dateWindowDays: 5, labelPattern: `FOURNISSEUR${i}\\b` });
    }
    expect(readDetectedSeries(l, LECTURE).series.length).toBeGreaterThan(0);
    // L'étalon (comme #869) : ranger et grouper les mêmes libellés, sans rien du cœur. Il ralentit avec la machine, comme le repérage.
    const etalon = () => {
      let total = 0;
      for (let k = 0; k < 20; k++) {
        const groupes = new Map<string, string[]>();
        for (const o of l.operations) {
          const cle = `${o.label.toLowerCase().split(' ').slice(k % 4).join('|')}${o.amount}`;
          groupes.set(cle, [...(groupes.get(cle) ?? []), o.date]);
        }
        total += [...groupes.keys()].sort((x, y) => x.localeCompare(y)).length;
      }
      return total;
    };
    const duree = (f: () => unknown) => {
      const t = performance.now();
      f();
      return performance.now() - t;
    };
    // À chaud, et la médiane de cinq paires d'essais prises l'une après l'autre : une pointe de charge ne fait pas rougir. Elle vaut environ 0,5, et environ 2 quand le repérage est quatre fois plus lent.
    const essais = Array.from({ length: 7 }, () => duree(() => readDetectedSeries(l, LECTURE)) / duree(etalon));
    const rapports = essais.slice(2).sort((x, y) => x - y);
    expect(rapports[2]!, rapports.map((x) => x.toFixed(2)).join(' ; ')).toBeLessThan(1.3);
  }, 60_000);
});
