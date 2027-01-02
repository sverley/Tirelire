// @vitest-environment jsdom
/**
 * Harnais d'audit de #473 — le Bilan en trois groupes, sans navigateur ; le point 9 (téléphone) est dans
 * `navigateur/bilan-trois-groupes-harnais.test.ts`. Composé des tests du codeur, complétés par l'auditeur.
 * Points tranchés ici : 1 (trois groupes), 2 (soldes prévus et manques de « Où j’en suis »), 3 (manques, ordre, nombre
 * et vide de « À ajuster »), 5 et 6 (ce qui sort du Bilan, ce qui quitte le Plan), 7 (les valeurs montrées viennent
 * des fonctions du cœur que le Plan appelait), 10 (la ligne de commande, sur le fichier que l'application exporte, dit ce
 * que l'écran montre). Décors : l'exemple chargé par « Charger l'exemple », lu au 6 septembre
 * 2026 ; un budget sans opération, posé comme l'application pose l'exemple (`replaceWith`) ; une base vide. Les valeurs
 * attendues se relisent dans le cœur, par `computePlan`, `computeForecast` et `readAlerts`, non par les fonctions du
 * Bilan qu'elles vérifient.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { alive, bilanPeriods, computeForecast, computePlan, emptyLedger, euros, exampleLedger, formatCents, periodReadingDate, normalizeLabel, readAlerts, readDetectedSeries, readTirelireProposals, readToAdjust, refuseAdjustment, shortDate, type Forecast, type ForecastBalance, type Ledger } from '@tirelire/core';
import { JOUR, allerA, allerAuBilan, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, t, tous, choisirLecture, lectureAffichee, lecturesDuBilan } from './ecran';

const LECTURE_EXEMPLE = '2026-09-06';

async function ouvrirLExemple(): Promise<void> {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.accounts).some((a) => a.name === 'Livret A') && app.asOf === LECTURE_EXEMPLE, 'l’exemple');
  await rendu();
}

async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  expect(app.asOf).toBe(JOUR);
}

/** Un point par série repérée et par tirelire proposée, que l'exemple a depuis #899. */
const proposees = (l: Ledger, today: string) => readDetectedSeries(l, today).series.length + readTirelireProposals(l, today).proposals.length;

const titres = () => tous('main h2').map(t);
const texte = () => t(document.querySelector('main'));
const fmt = (c: number) => formatCents(c).replace(/[\s  ]+/g, ' ').trim();
/** Les lignes de la carte qui suit le titre `titre` (h3) de « Où j’en suis » : [libellé, montant de droite]. */
function lignesSous(titre: string): Array<[string, string]> {
  const h = tous('main h3').find((x) => t(x) === titre);
  // Une liste longue se replie sous son chiffre (#1030) : ses lignes sont alors sous le repli.
  const carte = h?.nextElementSibling?.querySelector(':scope > details[data-repli]') ?? h?.nextElementSibling;
  if (!carte) return [];
  return tous(':scope > .row', carte).map((r) => [t(r.querySelector('.label')), t(r.lastElementChild)]);
}
/**
 * Le solde prévu d'une période, relu dans le cœur : celui du plan de la période à venir, comme le Plan le montrait ; pour
 * la période en cours, celui de `computeForecast`, dont le manque se recompte ici à partir du réel à la date de lecture
 * (D88) : le point le plus bas des soldes de fin de journée, du jour de lecture à la fin de la période.
 */
function soldePrevu(l: Ledger, i: number): Forecast {
  const p = bilanPeriods(l, app.asOf)[i]!;
  if (i > 0) return computePlan(l, periodReadingDate(p, app.asOf), app.asOf).forecast!;
  const f = computeForecast(l, p, app.asOf);
  const depuisLaLecture = <T extends ForecastBalance>(b: T): T => {
    const { shortfall: _, ...reste } = b;
    const jours = [app.asOf, ...new Set(b.movements.map((m) => m.date).filter((d) => d > app.asOf))].sort();
    const soldes = jours.map((date) => ({ date, amount: b.movements.filter((m) => m.date <= date).reduce((s, m) => s + m.amount, b.start) }));
    const bas = soldes.reduce((min, x) => (x.amount < min.amount ? x : min));
    return { ...reste, ...(bas.amount < 0 && !('unknownBalance' in b) ? { shortfall: bas } : {}) } as T;
  };
  return { ...f, accounts: f.accounts.map(depuisLaLecture), tirelires: f.tirelires.map(depuisLaLecture) };
}

describe('[niveau 2] #473 · point 1 — trois groupes', () => {
  it('trois lectures dans la liste ; le nombre de points sur « À ajuster » ; le choix ne change pas la date de lecture, et se retrouve (#895)', async () => {
    await ouvrirLExemple();
    await allerAuBilan('Où j’en suis');
    const n = readToAdjust(app.ledger, app.asOf).count + proposees(app.ledger, app.asOf);
    expect(n, 'l’exemple n’a rien à ajuster : ce test ne vérifie pas le nombre').toBeGreaterThan(0);
    expect(await lecturesDuBilan()).toEqual(['Où j’en suis', `À ajuster · ${n}`, 'Ce qui a été dépensé']);
    expect(lectureAffichee()).toBe('Où j’en suis');
    expect(titres().some((x) => x.startsWith('Soldes prévus au'))).toBe(true);
    await choisirLecture('Ce qui a été dépensé');
    expect(lectureAffichee()).toBe('Ce qui a été dépensé');
    expect(titres().some((x) => x.startsWith('Soldes prévus au'))).toBe(false);
    expect(app.asOf).toBe(LECTURE_EXEMPLE);
    // Quitter le Bilan et y revenir : le dernier choisi (#895, point 5).
    await allerA('Plan');
    await allerA('Bilan');
    expect(lectureAffichee()).toBe('Ce qui a été dépensé');
  });

  it('sur une base sans besoin ni opération : le texte d’aujourd’hui et « Construire mon budget »', async () => {
    await ouvrirLApplication();
    await allerAuBilan('Où j’en suis');
    expect(texte()).toContain('Le Bilan lira votre budget');
    expect(tous('main button').map(t)).toContain('Construire mon budget');
    expect(titres(), 'l’accueil seul, rien d’une lecture').toEqual([]);
  });
});

describe('[niveau 2] #473 · point 2 — Où j’en suis', () => {
  it('quatre périodes à choisir ; chaque compte et chaque tirelire avec son solde prévu ; le non affecté du compte principal à la date de lecture', async () => {
    await ouvrirLExemple();
    await allerAuBilan('Où j’en suis');
    const periodes = tous<HTMLButtonElement>('main .actions button').filter((b) => /^\S+ \d{4}/.test(t(b)));
    expect(periodes).toHaveLength(4);
    expect(t(periodes[0])).toMatch(/en cours$/);
    expect(texte()).toMatch(/Hors tirelires sur le compte principal au 6 sept\S* 2026/);
    const lignes = tous('main h3').map(t);
    expect(lignes).toEqual(['Comptes', 'Tirelires']);
  });

  it('[niveau 1] dans chacune des quatre périodes, chaque compte et chaque tirelire montrent leur solde prévu et leur manque, montant et date, tels que le cœur les calcule, jamais datés d’avant la lecture (principe 1.4, D88, point 7)', async () => {
    await ouvrirLExemple();
    await allerAuBilan('Où j’en suis');
    const boutons = () => tous<HTMLButtonElement>('main .actions button').filter((b) => /^\S+ \d{4}/.test(t(b)));
    let manques = 0;
    let manquesEnCours = 0;
    for (let i = 0; i < 4; i++) {
      await presser(boutons()[i]!);
      const f = soldePrevu(projet(), i);
      for (const [titre, soldes] of [['Comptes', f.accounts], ['Tirelires', f.tirelires]] as const) {
        const lignes = lignesSous(titre);
        expect(lignes.map(([l]) => soldes.find((x) => l.startsWith(x.name))?.id), `${t(boutons()[i])}, ${titre}`).toEqual(soldes.map((x) => x.id));
        soldes.forEach((x, k) => {
          const [label, montant] = lignes[k]!;
          if (!('unknownBalance' in x && x.unknownBalance)) expect(montant, `${x.name}, ${t(boutons()[i])}`).toBe(fmt(x.end));
          if (x.shortfall) {
            manques++;
            expect(x.shortfall.date >= LECTURE_EXEMPLE, `${x.name}, ${t(boutons()[i])}`).toBe(true);
            if (i === 0) manquesEnCours++;
            expect(label, `${x.name}, ${t(boutons()[i])}`).toContain(`Manque : ${fmt(x.shortfall.amount)} le ${shortDate(x.shortfall.date)}`);
          } else expect(label).not.toContain('Manque');
        });
      }
    }
    expect(manques, 'l’exemple n’a aucun manque : ce test ne vérifie pas le manque').toBeGreaterThan(0);
    expect(manquesEnCours, 'aucun manque dans la période en cours : ce test ne vérifie pas sa date').toBeGreaterThan(0);
  });
});

describe('[niveau 2] #473 · point 3 — À ajuster', () => {
  it('dans l’ordre : échéances, soldes prévus en manque, propositions, virements du mois, avertissements', async () => {
    await ouvrirLExemple();
    await allerAuBilan('À ajuster');
    const ordre = ['Échéances en manque', 'Soldes prévus en manque', 'Propositions sur le budget', 'Virements à faire ce mois-ci'];
    const vus = titres().filter((x) => ordre.includes(x));
    expect(vus.length).toBeGreaterThan(0);
    expect(vus).toEqual(ordre.filter((x) => vus.includes(x)));
    expect(tous('main button').map(t)).not.toContain('Répondre dans le Plan');
  });

  it('[niveau 1] chaque manque d’un solde prévu, compte ou tirelire, une seule fois : le montant et la date de sa première période, et le nombre des autres périodes où il revient (principe 1.4, point 7)', async () => {
    await ouvrirLExemple();
    await allerAuBilan('À ajuster');
    const l = projet();
    const enCours = soldePrevu(l, 0);
    // Tous les manques, période par période : ceux de la période en cours, puis les `forecastShortfall` des trois suivantes.
    const tousLesManques = [
      ...[...enCours.accounts, ...enCours.tirelires].filter((x) => x.shortfall).map((x) => ({ id: x.id, periode: enCours.period.label, montant: x.shortfall!.amount, date: x.shortfall!.date })),
      ...readAlerts(l, { today: app.asOf, count: 4 }, ['forecastShortfall']).map((a) => ({ id: 'accountId' in a ? a.accountId : a.tirelireId, periode: a.period.label, montant: a.amount, date: a.date })),
    ];
    const ids = [...new Set(tousLesManques.map((m) => m.id))];
    expect(ids.length, 'l’exemple n’a aucun manque prévu : ce test ne vérifie rien').toBeGreaterThan(0);
    expect(ids.length, 'aucun manque ne revient : ce test ne vérifie pas qu’il se montre une seule fois').toBeLessThan(tousLesManques.length);
    const lignes = tous('main [data-manque-solde]');
    expect(lignes.map((r) => r.getAttribute('data-manque-solde')).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const [premier, ...autres] = tousLesManques.filter((m) => m.id === id);
      const label = t(lignes.find((r) => r.getAttribute('data-manque-solde') === id)!.querySelector('.label'));
      expect(label).toContain(premier!.periode);
      expect(label).toContain(`Manque : ${fmt(premier!.montant)} le ${shortDate(premier!.date)}`);
      if (autres.length === 0) expect(label).not.toContain('Revient');
      else expect(label).toContain(autres.length === 1 ? 'Revient dans une autre période' : `Revient dans ${autres.length} autres périodes`);
    }
  });

  it('le nombre du bouton : un point par échéance sans réponse, par manque, par train de vie, par proposition sans réponse, par compte à virement tiré du réel, par écart, par avertissement, par série repérée et par tirelire proposée, comptés sur ce que le groupe montre', async () => {
    await ouvrirLExemple();
    await allerAuBilan('À ajuster');
    const l = projet();
    const reading = { today: app.asOf, count: 4 };
    const echeances = readAlerts(l, reading, ['dueDateShortfall']).filter((a) => a.signaledIn.length > 0 && !a.answer).length;
    const propositions = readAlerts(l, reading, ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'cushionCut', 'flowAdjustment']).filter((a) => !('answer' in a && a.answer)).length;
    const manques = tous('main [data-manque-solde]').length;
    const trainsDeVie = readAlerts(l, reading, ['lifestyle']).length;
    const comptes = tous('main [data-virements-compte]').length;
    const ecartsTitre = tous('main h3').find((x) => t(x) === 'Écarts entre deux comptes');
    const ecarts = ecartsTitre ? tous('.row', ecartsTitre.nextElementSibling!).length : 0;
    const avertissements = tous('main .warnings > div').length;
    expect(comptes, 'l’exemple n’a aucun virement tiré du réel : ce test ne vérifie pas leur compte').toBeGreaterThan(0);
    const n = echeances + manques + trainsDeVie + propositions + comptes + ecarts + avertissements + proposees(l, app.asOf);
    expect((await lecturesDuBilan())[1]).toBe(`À ajuster · ${n}`);
  });

  it('iii. chaque proposition que le réel fait au budget, avec le message que le cœur lui donne et lui seul, répondue ou non, sans geste (#547)', async () => {
    // Un foyer dont chaque tirelire appelle une proposition (décor de #547) : une provision à sa cible, un objectif
    // dépassé, une enveloppe à verser qui ne suffit pas, une tirelire en déficit ; la marge sous le coussin.
    const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
    const l = emptyLedger({ principalCushion: euros(3000), periodStartDay: 1 });
    l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' });
    l.accounts.push({ id: 'acc-livret', name: 'Livret', kind: 'epargne', openingBalance: euros(10000), openingDate: '2025-12-31' });
    l.plannedFlows.push({ id: 'flow-salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: 'acc-principal', periodicity: mensuel('2026-01-02'), dateWindowDays: 3, amountTolerance: { pct: 0 } });
    const tirelire = (id: string, solde: number) => l.tirelires.push({ id, name: id, placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-livret', amount: euros(solde) }], openingDate: '2026-01-01' });
    tirelire('tf', 1200);
    l.needs.push({ id: 'n-tf', tirelireId: 'tf', kind: 'dueDate', amount: euros(1200), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-15' }, priority: 10 });
    tirelire('prec', 600);
    l.needs.push({ id: 'n-prec', tirelireId: 'prec', kind: 'goal', amount: euros(500), monthlyAmount: euros(50), priority: 30 });
    tirelire('saison', 900);
    l.needs.push({ id: 'n-saison', tirelireId: 'saison', kind: 'payout', amount: euros(1200), priority: 5 });
    tirelire('enf', -700);
    l.needs.push({ id: 'n-enf', tirelireId: 'enf', kind: 'recurring', amount: euros(200), periodicity: mensuel('2026-01-01'), priority: 20 });
    // L'une d'elles est déjà refusée : son message le dit, l'écran ne le répète pas, et elle ne compte pas.
    l.adjustmentAnswers.push(refuseAdjustment(l, JOUR, { kind: 'provisionAtTarget', needId: 'n-tf' }).answer);
    await ouvrirSur(l);
    const attendues = readAlerts(projet(), { today: app.asOf, count: 4 }, ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'cushionCut']);
    expect(attendues.length, 'le décor n’appelle aucune proposition : ce test ne vérifie rien').toBeGreaterThan(0);
    expect(attendues.filter((a) => 'answer' in a && a.answer), 'aucune proposition répondue : ce test ne vérifie pas son texte').toHaveLength(1);
    await allerAuBilan('À ajuster');
    const lues = tous('main [data-proposition]');
    expect(lues.map((r) => [r.getAttribute('data-proposition'), t(r)])).toEqual(attendues.map((a) => [a.code, a.message.replace(/[\s  ]+/g, ' ').trim()]));
    for (const r of lues) expect(tous('button', r)).toEqual([]);
    const sansReponse = readToAdjust({ ...app.ledger, adjustmentAnswers: [] }, app.asOf).count;
    expect((await lecturesDuBilan())[1]).toBe(`À ajuster · ${sansReponse - 1}`);
  });

  it('vii. les tirelires proposées se lisent sous les séries, dans leur groupe seul, et comptent chacune un point dès l’ouverture ; écartée ou gardée, elle ne compte plus', async () => {
    // Un foyer sans budget (U4) : deux catégories de dépense classées chaque mois, et un prélèvement mensuel : une série.
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
    for (const [c, nom] of ['Marché', 'Essence'].entries()) l.categories.push({ id: `c${c}`, name: nom, nature: 'expense' });
    for (let k = 0; k < 12; k++) {
      const mois = new Date(Date.UTC(2025, 8 + k, 1)).toISOString().slice(0, 7);
      const poser = (id: string, jour: string, label: string, amount: number, categoryId?: string) => {
        l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date: `${mois}-${jour}`, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' });
        if (categoryId) l.subOperations.push({ id: `${id}-s`, operationId: id, categoryId, share: { kind: 'variable' } });
      };
      for (const c of [0, 1]) poser(`o${c}-${k}`, `1${c + (k % 7)}`, `CARTE ${c} ${'abcdefghijkl'[k]}`, -euros(200 - c * 50), `c${c}`);
      poser(`p-${k}`, '05', 'PRLV TELEPHONE INVENTE', -euros(20));
    }
    await ouvrirSur(l);
    await allerA('Bilan');
    const nombre = async () => Number((await lecturesDuBilan())[1]!.split('·')[1] ?? 0);
    const bloc = () => document.querySelector<HTMLElement>('main .tirelires-proposees');
    const bouton = (debut: string) => tous<HTMLButtonElement>('button', bloc()!).find((b) => t(b).startsWith(debut))!;
    const points = () => readToAdjust(app.ledger, JOUR).count + readDetectedSeries(app.ledger, JOUR).series.length + readTirelireProposals(app.ledger, JOUR).proposals.length;
    expect(readTirelireProposals(app.ledger, JOUR).proposals).toHaveLength(2);
    const total = points();
    expect(await nombre()).toBe(total);
    expect(bloc()).toBeNull();
    await allerAuBilan('À ajuster');
    expect(document.querySelector('main .series-reperees')!.nextElementSibling).toBe(bloc());
    await presser(bouton('Voir les propositions'));
    await presser(bouton('Écarter'));
    expect(await nombre()).toBe(total - 1);
    await presser(bouton('Remettre'));
    expect(await nombre()).toBe(total);
    await presser(bouton('Garder'));
    expect(readTirelireProposals(app.ledger, JOUR).proposals).toHaveLength(1);
    expect(await nombre()).toBe(points());
  });

  it('[niveau 1] sans aucun point, le groupe le dit, et dit ce qui le remplirait, sans inviter à importer (I3, I5)', async () => {
    // Un budget tranquille : un salaire, une tirelire sur le compte principal, un besoin récurrent qu'il couvre.
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2026-01-01' });
    l.tirelires.push({ id: 'courses', name: 'Courses', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    l.needs.push({ id: 'n-courses', tirelireId: 'courses', kind: 'recurring', amount: euros(300), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
    l.plannedFlows.push({ id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(2000), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 3, amountTolerance: { pct: 0 } });
    await ouvrirSur(l);
    expect(readToAdjust(app.ledger, app.asOf).count, 'le décor a des points : le vide ne se vérifie pas ici').toBe(0);
    await allerAuBilan('À ajuster');
    const vide = document.querySelector('main [data-rien-a-ajuster]');
    expect(t(vide)).toMatch(/^Rien à ajuster pour l’instant\. Ce groupe se remplit quand/);
    expect(t(vide)).not.toMatch(/import/i);
  });
});

describe('[niveau 2] #473 · points 5 et 6 — ce qui sort du Bilan, ce qui quitte le Plan', () => {
  it('« Automatismes » n’est dans aucun groupe : le Bilan le montre sous tous (avant #472) ou sous aucun (après) ; le budget période par période n’y est plus', async () => {
    await ouvrirLExemple();
    const avec: boolean[] = [];
    for (const g of ['Où j’en suis', 'À ajuster', 'Ce qui a été dépensé']) {
      await allerAuBilan(g);
      expect(lectureAffichee(), g).toBe(g);
      avec.push(titres().includes('Automatismes'));
      expect(titres(), g).not.toContain('Le budget, période par période');
    }
    expect(new Set(avec).size, 'un groupe seulement montre « Automatismes »').toBe(1);
  });

  it('le Plan ne montre plus aucun solde, quelle que soit la période regardée ; il garde ses ordres et porte le budget période par période au bas', async () => {
    await ouvrirLExemple();
    await allerA('Plan');
    const boutons = () => tous<HTMLButtonElement>('main .actions button').filter((b) => /^\S+ \d{4}$/.test(t(b)));
    const n = boutons().length;
    expect(n).toBeGreaterThan(1);
    for (let i = 0; i < n; i++) {
      await presser(boutons()[i]!);
      const x = texte();
      for (const motif of [/Soldes prévus/, /Attendus, non reçus/, /Échéances en manque/, /à virer/, /rien à virer ce mois-ci/, /Complément exceptionnel/, /Règlement :/, /à rapatrier/, /non couvertes par le solde/, /Total net à sortir/, /Écarts entre deux comptes/, /retenu /, /Hors tirelires sur le compte principal au/, /rapproché d’une opération du relevé/, /attendu, non reçu/])
        expect(x, `${t(boutons()[i])} : ${motif}`).not.toMatch(motif);
      expect(titres().at(-1)).toBe('Le budget, période par période');
    }
    // La carte du Livret A garde son virement permanent et son ordre.
    const plan = computePlan(app.ledger, app.asOf);
    expect(plan.transfers.some((tr) => tr.accountName === 'Livret A')).toBe(true);
    expect(texte()).toContain('Virement permanent');
  });
});

describe('[niveau 1] #473 · point 10 — la ligne de commande dit ce que l’écran montre (I12)', () => {
  const COEUR = resolve(process.cwd(), '../../packages/core');
  /** La commande, lancée comme `pnpm run tirelire` la lance, sur une copie du fichier que l'application exporte, à la date de lecture de l'écran. */
  const commande = (dossier: string, nom: string, ...args: string[]): any =>
    JSON.parse(
      execFileSync(process.execPath, ['--experimental-transform-types', '--no-warnings', '--import', './bin/resolution-ts.mjs', 'bin/tirelire.ts', nom, join(dossier, 'export.sqlite'), '--date', app.asOf, ...args], { cwd: COEUR, encoding: 'utf8', maxBuffer: 1 << 26 }),
    );

  it('« Où j’en suis », pour chacune des quatre périodes, et « À ajuster », son nombre de points, ses séries et ses tirelires proposées compris', async () => {
    // L'exemple, l'échéance en manque sans réponse, et un prélèvement mensuel importé que le budget ne porte pas : une série.
    const l = exampleLedger();
    const lissages = new Set(l.shortfallAnswers.flatMap((a) => ('operationId' in a && a.operationId ? [a.operationId] : [])));
    l.shortfallAnswers = [];
    l.operations = l.operations.filter((o) => !lissages.has(o.id));
    l.subOperations = l.subOperations.filter((x) => !lissages.has(x.operationId));
    for (let m = 3; m <= 9; m++)
      l.operations.push({ id: `op-assur-${m}`, accountId: 'acc-principal', origin: 'imported', date: `2026-0${m}-03`, label: 'PRLV ASSURANCE INVENTEE', normalizedLabel: 'PRLV ASSURANCE INVENTEE', amount: -3150, state: 'untreated' });
    // Une catégorie sans tirelire, dépensée chaque mois : une tirelire proposée.
    l.categories.push({ id: 'cat-jardin', name: 'Jardin inventé', nature: 'expense' });
    for (let m = 3; m <= 8; m++) {
      l.operations.push({ id: `op-jardin-${m}`, accountId: 'acc-principal', origin: 'imported', date: `2026-0${m}-14`, label: `CARTE JARDIN ${m}`, normalizedLabel: `CARTE JARDIN ${m}`, amount: -4000 - m * 700, state: 'untreated' });
      l.subOperations.push({ id: `op-jardin-${m}-s`, operationId: `op-jardin-${m}`, categoryId: 'cat-jardin', share: { kind: 'variable' } });
    }
    // Le compte principal à découvert : un avertissement qui se lit sur un solde.
    const principal = l.accounts.find((a) => a.kind === 'principal')!;
    principal.openingBalance = (principal.openingBalance ?? 0) - euros(9000);
    await ouvrirSur(l);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-473-harnais-'));
    try {
      writeFileSync(join(dossier, 'export.sqlite'), app.store.export());
      await allerAuBilan('Où j’en suis');
      const boutons = () => tous<HTMLButtonElement>('main .actions button').filter((b) => /^\S+ \d{4}/.test(t(b)));
      const periodes = commande(dossier, 'situation').periods as Array<{ start: string; label: string }>;
      expect(boutons().map((b) => t(b).replace(' · en cours', ''))).toEqual(periodes.map((p) => p.label));
      let deplies = 0;
      for (const [i, p] of periodes.entries()) {
        await presser(boutons()[i]!);
        const d = commande(dossier, 'situation', ...(i ? ['--periode', p.start] : []));
        const manque = (x: any) => (x.shortfall ? ` Manque : ${fmt(x.shortfall.amount)} le ${shortDate(x.shortfall.date)}` : '');
        for (const [titre, soldes] of [['Comptes', d.forecast.accounts], ['Tirelires', d.forecast.tirelires]] as const) {
          const lignes = lignesSous(titre);
          expect(lignes.map(([, m]) => m), `${titre}, ${p.label}`).toEqual(soldes.map((x: any) => (x.unknownBalance ? 'Solde inconnu' : fmt(x.end))));
          soldes.forEach((x: any, k: number) => {
            const label = lignes[k]![0];
            expect(label).toContain(x.name);
            if (!x.unknownBalance) expect(label).toContain(`au ${shortDate(app.asOf)} : ${fmt(x.start)}`);
            expect(label.includes('Manque')).toBe(!!x.shortfall);
            expect(label).toContain(manque(x).trim());
          });
        }
        // Le détail de chaque solde : autant d'opérations, de gestes « Corriger » et de « retenu » que la commande en rend.
        for (;;) {
          const b = tous<HTMLButtonElement>('main button[aria-expanded="false"]').find((x) => t(x).startsWith('Détail · '));
          if (!b) break;
          deplies++;
          await presser(b);
        }
        const mouvements = [...d.forecast.accounts, ...d.forecast.tirelires].flatMap((x: any) => x.movements);
        const combien = (texteDuBouton: string) => tous('main button').filter((b) => t(b) === texteDuBouton).length;
        expect(combien('Corriger'), p.label).toBe(mouvements.filter((m: any) => m.correctable).length);
        expect(tous('main .orders .row .num').map(t).filter((x) => x.startsWith('retenu ')).sort(), p.label).toEqual(d.held.map((h: any) => `retenu ${fmt(h.held)}`).sort());
        expect(texte()).toContain(`Hors tirelires sur le compte principal au ${shortDate(app.asOf)} : ${fmt(d.principalUnallocated)}`);
        const attendus = tous('main h2').find((h) => t(h) === 'Attendus, non reçus')?.nextElementSibling;
        expect(attendus ? tous('.row', attendus).map((r) => t(r.querySelector('.num'))) : []).toEqual(d.missing.map((m: any) => fmt(m.amount)));
        expect(tous('main [data-ordres-compte]').map((c) => c.getAttribute('data-ordres-compte'))).toEqual(d.standingOrders.map((o: any) => o.accountId));
      }
      expect(deplies, 'aucun détail déplié : ce test ne vérifie pas les opérations').toBeGreaterThan(0);

      await allerAuBilan('À ajuster');
      const a = commande(dossier, 'a-ajuster');
      expect((await lecturesDuBilan())[1]).toBe(`À ajuster · ${a.count}`);
      expect(a.series.length, 'aucune série : ce test ne vérifie pas leur compte').toBeGreaterThan(0);
      expect(a.dueDates.length, 'aucune échéance en manque : ce test ne vérifie pas leur lecture').toBeGreaterThan(0);
      for (const x of a.dueDates) expect(texte()).toContain(fmt(x.amount));
      expect(tous('main [data-manque-solde]').map((r) => r.getAttribute('data-manque-solde'))).toEqual(a.shortfalls.map((x: any) => x.accountId ?? x.tirelireId));
      expect(tous('main [data-proposition]').map((r) => r.getAttribute('data-proposition'))).toEqual(a.proposals.map((x: any) => x.code));
      expect(tous('main [data-virements-compte]').map((r) => r.getAttribute('data-virements-compte'))).toEqual(a.transfers.accounts.map((x: any) => x.accountId));
      if (a.transfers.accounts.length) expect(t(document.querySelector('main .row.total .num'))).toBe(fmt(a.transfers.netOut));
      expect(a.warnings.length, 'aucun avertissement : ce test ne vérifie pas leur lecture').toBeGreaterThan(0);
      expect(tous('main [data-periode-avertie]').map((r) => r.getAttribute('data-periode-avertie'))).toEqual(a.warnings.map((w: any) => w.period.key));
      expect(texte()).toContain(`Voir les séries (${a.series.length})`);
      expect(a.tirelires.length, 'aucune tirelire proposée : ce test ne vérifie pas leur compte').toBeGreaterThan(0);
      await presser(document.querySelector<HTMLButtonElement>('main .ouvrir-propositions')!);
      expect(tous('main .proposition').map((x) => x.getAttribute('data-proposition'))).toEqual(a.tirelires.map((x: any) => x.key));
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  }, 60_000);

  it('sans opération importée, l’écran ne propose ni série ni tirelire : la commande n’en compte pas', async () => {
    // Un flux annuel gardé, sans relevé : le cœur en proposerait une provision, que l'écran ne montre pas (#459, point 1).
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
    l.plannedFlows.push({ id: 'taxe', name: 'Taxe foncière', kind: 'fixedCharge', amount: -euros(1200), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'year', anchorDate: '2025-10-15' }, dateWindowDays: 5, labelPattern: 'TAXE' });
    l.operations.push({ id: 'saisie', accountId: 'acc-principal', origin: 'manual', date: '2026-09-01', label: 'Courses', normalizedLabel: 'COURSES', amount: -euros(5), state: 'untreated' });
    await ouvrirSur(l);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-473-harnais-'));
    try {
      writeFileSync(join(dossier, 'export.sqlite'), app.store.export());
      await allerAuBilan('À ajuster');
      expect(await lecturesDuBilan()).toHaveLength(3);
      expect(document.querySelector('main .tirelires-proposees')).toBeNull();
      const a = commande(dossier, 'a-ajuster');
      expect((await lecturesDuBilan())[1]).toBe(a.count ? `À ajuster · ${a.count}` : 'À ajuster');
      expect(a.tirelires).toEqual([]);
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  }, 60_000);
});
