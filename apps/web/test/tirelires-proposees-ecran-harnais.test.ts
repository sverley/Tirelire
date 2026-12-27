// @vitest-environment jsdom
/**
 * Harnais d'audit de #459 : le bloc « Tirelires proposées » du Bilan, l'application montée sous jsdom sur un
 * projet inventé sans budget (U4). Chaque titre dit le point du « Fait quand » qu'il tranche.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. De niveau 1 : où le bloc se lit (I3, I4,
 * I5), rien ne s'écrit avant le geste (I10), garder (point 12). De niveau 2 : les panneaux et leurs refus, ce
 * qui manque. Le cœur et la ligne de commande sont dans
 * `packages/core/test/tirelires-proposees-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, readTirelireProposals, type Ledger, type Operation } from '@tirelire/core';
import { allerA, allerAuBilan, app, JOUR, ouvrirLApplication, presser, projet, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';

const CC = 'acc-principal';
let n = 0;
const op = (date: string, label: string, amount: number, extra: Partial<Operation> = {}): Operation => ({ id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...extra });

/** D'octobre 2025 à septembre 2026 : `categories` catégories de dépense classées chaque mois, une dépense à classer, une taxe annuelle gardée, une série annuelle non gardée. */
function historique(categories = 1): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.operations.push(op('2024-10-01', 'VIR SALAIRE', euros(2000)));
  for (let c = 0; c < categories; c++) {
    l.categories.push({ id: `cat${c}`, name: `Courses ${c}`, nature: 'expense' });
    for (let k = 0; k < 14; k++) {
      const o = op(new Date(Date.UTC(2025, 6 + k, 10)).toISOString().slice(0, 10), `CARTE ${c}-${k}`, -euros(300 - c));
      l.operations.push(o);
      l.subOperations.push({ id: `${o.id}-s`, operationId: o.id, categoryId: `cat${c}`, share: { kind: 'variable' } });
    }
  }
  l.operations.push(op('2026-08-12', 'CARTE INCONNUE', -euros(12)));
  for (const d of ['2024-11-20', '2025-11-20']) l.operations.push(op(d, 'PRLV ASSURANCE HABITATION', -euros(240)));
  l.plannedFlows.push({ id: 'taxe', name: 'Taxe foncière', kind: 'fixedCharge', amount: -euros(1200), accountId: CC, periodicity: { interval: 1, unit: 'year', anchorDate: '2025-10-15' }, dateWindowDays: 5, labelPattern: 'TAXE' });
  return l;
}
async function bilanSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerAuBilan('À ajuster');
}
const bloc = () => document.querySelector<HTMLElement>('.tirelires-proposees')!;
const lignes = () => tous<HTMLElement>('.proposition', bloc());
const ligne = (texte: string) => lignes().find((x) => t(x.querySelector('.label')).includes(texte))!;
const bouton = (dans: ParentNode, texte: string) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).startsWith(texte))!;
const panneau = () => document.querySelector<HTMLFormElement>('.panneau-proposition');
const ecrit = () => JSON.stringify(projet());
const ouvrir = () => presser(bouton(bloc(), 'Voir les propositions'));

describe('#459 · le bloc « Tirelires proposées »', () => {
  it('[niveau 1] 1, 2 · absent sans opération importée ; sinon juste sous « Séries repérées », fermé, avec ce qu’il propose et ce qui manque, quel que soit le nombre de périodes', async () => {
    const vide = historique(0);
    vide.operations = [op('2026-09-01', 'Courses', -euros(5), { origin: 'manual' })];
    await bilanSur(vide);
    expect(document.querySelector('.tirelires-proposees')).toBeNull();
    await bilanSur(historique());
    expect(document.querySelector('.series-reperees')!.nextElementSibling).toBe(bloc());
    const texte = t(bloc());
    expect(texte).toContain('rien ne s’enregistre ni ne compte avant');
    expect(texte).toContain('2 propositions.');
    expect(texte).not.toMatch(/enveloppe/i);
    expect(texte).toMatch(/1 dépense des six dernières périodes terminées et entières reste à classer, pour 12,00/);
    expect(texte).toContain('1 série trimestrielle ou annuelle attend dans « Séries repérées »');
    expect(lignes()).toHaveLength(0);
    await allerAuBilan('Ce qui a été dépensé');
    await presser(tous<HTMLButtonElement>('main button').find((x) => t(x) === '3 périodes')!);
    await allerAuBilan('À ajuster');
    expect(t(bloc())).toBe(texte);
    await ouvrir();
    expect(lignes()).toHaveLength(2);
    await allerA('Opérations');
    await allerAuBilan('À ajuster');
    expect(lignes()).toHaveLength(0);
  });

  it('[niveau 1] 7, 8, 11 · une ligne dit sa sorte, sa tirelire, ce qui la fonde et ses opérations ; 12 d’abord ; lire n’écrit rien', async () => {
    await bilanSur(historique(14));
    const avant = ecrit();
    await ouvrir();
    expect(lignes()).toHaveLength(12);
    await presser(bouton(bloc(), 'Afficher 3 de plus'));
    expect(lignes()).toHaveLength(15);
    const budget = t(ligne('« Courses 0 »'));
    expect(budget).toContain('Budget · nouvelle tirelire « Courses 0 »');
    expect(budget).toMatch(/moyenne de 300,00.*par période, sur 6 périodes, de mars 2026 à août 2026/);
    expect(budget).toContain('Les prochaines dépenses classées dans « Courses 0 » iront dans cette tirelire.');
    const taxe = t(ligne('Taxe'));
    expect(taxe).toContain('Échéance · nouvelle tirelire « Taxe foncière »');
    expect(taxe).toContain('Le flux « Taxe foncière » deviendra l’échéance de cette tirelire à partir du ');
    expect(taxe).toMatch(/La tirelire recevra 100,00/);
    expect(taxe).toContain('Elle part de zéro');
    await presser(bouton(ligne('Taxe'), 'Ses opérations (0)'));
    expect(t(ligne('Taxe'))).toContain('Aucune opération rapprochée.');
    await presser(bouton(ligne('« Courses 0 »'), 'Ses opérations (6)'));
    expect(tous('.operation-proposition', ligne('« Courses 0 »')).map((x) => t(x))[0]).toContain('CARTE 0-13');
    await presser(bouton(bloc(), 'Voir les dépenses à classer (1)'));
    expect(t(bloc())).toContain('CARTE INCONNUE');
    await presser(bouton(ligne('Taxe'), 'Modifier'));
    await saisir(panneau()!.querySelector<HTMLInputElement>('.montant')!, '5');
    await presser(bouton(panneau()!, 'Fermer'));
    expect(ecrit()).toBe(avant);
  });

  it('[niveau 1] 10 · écarter n’enregistre rien, tient d’un écran à l’autre, se remet d’un geste, et revient à l’ouverture suivante', async () => {
    await bilanSur(historique());
    const avant = ecrit();
    await ouvrir();
    await presser(bouton(ligne('Taxe'), 'Écarter'));
    expect(t(bloc())).toContain('1 proposition · 1 écartée.');
    await allerA('Opérations');
    await allerAuBilan('À ajuster');
    expect(t(bloc())).toContain('1 proposition · 1 écartée.');
    await presser(bouton(bloc(), 'Remettre'));
    expect(t(bloc())).toContain('2 propositions.');
    await ouvrir();
    await presser(bouton(ligne('Taxe'), 'Écarter'));
    expect(ecrit()).toBe(avant);
    await rouvrirLApplication();
    await allerAuBilan('À ajuster');
    expect(t(bloc())).toContain('2 propositions.');
  });

  it('[niveau 2] 9 · un seul panneau à la fois sur l’écran, au titre figé, « Séries repérées » compris ; un refus se dit sans rien écrire', async () => {
    await bilanSur(historique());
    const avant = ecrit();
    await ouvrir();
    await presser(bouton(ligne('Taxe'), 'Modifier'));
    await presser(bouton(ligne('« Courses 0 »'), 'Modifier'));
    expect(tous('.panneau-proposition')).toHaveLength(1);
    expect(t(panneau()!.querySelector('.titre-panneau'))).toBe('Modifier puis garder le budget « Courses 0 »');
    await presser(document.querySelector<HTMLButtonElement>('.ouvrir-series')!);
    await presser(document.querySelector<HTMLButtonElement>('.serie .garder')!);
    expect(panneau()).toBeNull();
    expect(document.querySelector('.panneau-flux')).not.toBeNull();
    await presser(bouton(ligne('« Courses 0 »'), 'Modifier'));
    expect(document.querySelector('.panneau-flux')).toBeNull();
    for (const [champ, v] of [['.montant', '0'], ['.montant', 'abc'], ['.nom', ' ']] as const) {
      await saisir(panneau()!.querySelector<HTMLInputElement>(champ)!, v);
      await presser(bouton(panneau()!, 'Enregistrer'));
      expect(panneau()!.querySelector('[role=alert]')).not.toBeNull();
      if (champ === '.montant') await saisir(panneau()!.querySelector<HTMLInputElement>(champ)!, '310');
    }
    expect(ecrit()).toBe(avant);
  });

  it('[niveau 1] 12 · garder un budget en un geste, puis une échéance modifiée dans la tirelire créée : les lignes sortent, le bloc le dit, tout se relit après un redémarrage', async () => {
    await bilanSur(historique());
    await ouvrir();
    const attendu = readTirelireProposals(app.ledger, JOUR).proposals.find((p) => p.kind === 'recurring')!;
    await presser(bouton(ligne('« Courses 0 »'), 'Garder'));
    expect(lignes()).toHaveLength(1);
    expect(t(bloc())).toMatch(/Enregistré : nouvelle tirelire « Courses 0 », budget de 320,00.*par période/);
    const tirelire = projet().tirelires.find((x) => x.name === 'Courses 0')!;
    expect(projet().needs).toEqual([expect.objectContaining({ tirelireId: tirelire.id, kind: 'recurring', amount: attendu.amount })]);
    expect(projet().categories[0]!.tirelireId).toBe(tirelire.id);
    await presser(bouton(ligne('Taxe'), 'Modifier'));
    await saisir(panneau()!.querySelector<HTMLInputElement>('.montant')!, '1300');
    await saisir(panneau()!.querySelector<HTMLSelectElement>('.tirelire')!, tirelire.id);
    await presser(bouton(panneau()!, 'Enregistrer'));
    expect(panneau()).toBeNull();
    expect(lignes()).toHaveLength(0);
    expect(t(bloc())).toMatch(/Enregistré : tirelire « Courses 0 », échéance « Taxe foncière » de 1 ?300,00/);
    expect(projet().tirelires).toHaveLength(1);
    // L'échéance d'octobre 2025 reste une charge fixe : une version succède au flux, à la période en cours (#682).
    expect(projet().plannedFlows.map((f) => f.kind).sort()).toEqual(['dueDate', 'fixedCharge']);
    expect(projet().plannedFlows.find((f) => f.kind === 'dueDate')).toMatchObject({ amount: -euros(1200), action: { tirelireId: tirelire.id } });
    await rouvrirLApplication();
    await allerAuBilan('À ajuster');
    expect(t(bloc())).toContain('Aucune proposition.');
    expect(projet().needs).toHaveLength(2);
  });

  it('[niveau 2] 2, 11 · ce qui manque se dit : historique trop court, rien de classé, catégorie trop récente ; les échéances se proposent quand même', async () => {
    const court = historique(0);
    court.operations = [op('2026-07-20', 'CARTE A', -euros(8)), op('2026-08-20', 'CARTE B', -euros(9))];
    await bilanSur(court);
    const texte = t(bloc());
    expect(texte).toMatch(/Votre historique remonte au 20.*il faut deux périodes terminées et entières pour proposer un budget/);
    expect(texte).toContain('Aucune dépense n’est classée');
    expect(texte).toContain('1 proposition.');
    const recent = historique();
    recent.categories.push({ id: 'neuve', name: 'Jardin', nature: 'expense' });
    const o = op('2026-08-14', 'CARTE JARDIN', -euros(40));
    recent.operations.push(o);
    recent.subOperations.push({ id: 's-jardin', operationId: o.id, categoryId: 'neuve', share: { kind: 'variable' } });
    await bilanSur(recent);
    expect(t(bloc())).toMatch(/il faut deux périodes terminées et entières : « Jardin »/);
    expect(t(bloc())).not.toContain('Votre historique remonte');
    expect(t(bloc())).not.toContain('Aucune dépense n’est classée');
  });

  it('[niveau 2] 6, 7, 9, 11 · une tirelire qui porte déjà l’échéance, ou celle de deux catégories, se lit comme existante ; les opérations viennent par 12 ; garder relie sans ajouter de besoin', async () => {
    const l = historique(2);
    l.tirelires.push({ id: 'tir', name: 'Foyer', placement: [], openingBalances: [], openingDate: '2025-01-01', rollover: [{ mode: 'unlimited' }] });
    l.needs.push({ id: 'besoin', tirelireId: 'tir', kind: 'dueDate', name: 'Impôts', amount: euros(1200), periodicity: { interval: 1, unit: 'year', anchorDate: '2025-10-15' }, priority: 10 });
    l.plannedFlows[0]!.action = { tirelireId: 'tir' };
    for (const c of l.categories) c.tirelireId = 'tir';
    for (let k = 0; k < 13; k++) l.operations.push(op('2026-08-13', `CARTE VRAC ${k}`, -euros(1)));
    await bilanSur(l);
    await ouvrir();
    const budget = ligne('Budget');
    expect(t(budget)).toContain('Budget · dans la tirelire « Foyer »');
    expect(t(budget)).toContain('dans « Courses 0 » et « Courses 1 » iront dans cette tirelire');
    expect(t(budget)).toMatch(/moyenne de 599,00/);
    await presser(bouton(budget, 'Ses opérations (12)'));
    expect(tous('.operation-proposition', budget)).toHaveLength(12);
    await presser(bouton(bloc(), 'Voir les dépenses à classer (14)'));
    const aClasser = () => tous('.operation-proposition', bloc()).filter((x) => /VRAC|INCONNUE/.test(t(x)));
    expect(aClasser()).toHaveLength(12);
    await presser(bouton(bloc(), 'Afficher 2 de plus'));
    expect(aClasser()).toHaveLength(14);
    expect(t(ligne('Échéance'))).toContain('La tirelire porte déjà l’échéance « Impôts »');
    expect(t(ligne('Échéance'))).not.toContain('Elle part de zéro');
    await presser(bouton(ligne('Échéance'), 'Garder'));
    expect(projet().needs).toHaveLength(1);
    expect(projet().tirelires).toHaveLength(1);
    expect(projet().plannedFlows[0]).toMatchObject({ kind: 'dueDate', action: { tirelireId: 'tir' } });
  });
});
