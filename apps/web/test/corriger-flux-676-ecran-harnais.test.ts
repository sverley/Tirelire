// @vitest-environment jsdom
/**
 * Harnais d'audit de #676 à l'écran, sans navigateur, composé des tests du codeur : la question sur la ligne d'un flux,
 * dans ses panneaux et à l'étape de l'assistant. Le cœur et la ligne de commande :
 * `packages/core/test/corriger-flux-676-harnais.test.ts`. Données inventées (D84) : l'exemple de référence de l'issue.
 *
 * Niveau 1 (D83) : rien d'écrit sans réponse (principe 4, I10), et la même question dans l'assistant (I11).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, rouvrirAuxComptes, saisir, t, tous, validerTelQuel } from './ecran';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const ligne = (nom: string, n = 0) => tous('main .ligne-flux').filter((l) => l.querySelector<HTMLInputElement>('input.nom')!.value === nom)[n]!;
const champ = (l: ParentNode, nom: string) => l.querySelector<HTMLInputElement>(`input[aria-label="${nom}"]`)!;
const questions = (l: ParentNode = document) => tous('.question-passe', l);
const versions = (nom: string) => projet().plannedFlows.filter((f) => f.name === nom).sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? ''));
const etiquette = (l: ParentNode, debut: string) => tous('label', l).find((x) => t(x).startsWith(debut))!.querySelector<HTMLInputElement>('input, select')!;
const mensuel = (jour: string) => ({ interval: 1, unit: 'month' as const, anchorDate: `2026-01-${jour}` });

describe('[niveau 1] #676 — la question sur la ligne, dans les panneaux et dans l’assistant', () => {
  beforeAll(async () => {
    fixerLeJour('2026-06-10');
    await ouvrirLApplication();
    app.upsert('plannedFlows', { id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: -80000, accountId: 'acc-principal', periodicity: mensuel('05'), dateWindowDays: 3 });
    app.upsert('plannedFlows', { id: 'box', name: 'Box', kind: 'fixedCharge', amount: -3000, accountId: 'acc-principal', periodicity: mensuel('03'), dateWindowDays: 3 });
    app.upsert('plannedFlows', { id: 'prime', name: 'Prime', kind: 'income', amount: 120000, accountId: 'acc-principal', periodicity: { interval: 12, unit: 'month', anchorDate: '2026-03-25' }, dateWindowDays: 3, action: { tirelireId: 'reserve' } });
    app.upsert('tirelires', { id: 'reserve', name: 'Prime', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' }] });
    app.upsert('needs', { id: 'versement', tirelireId: 'reserve', kind: 'payout', amount: 120000, periodicity: { interval: 12, unit: 'month', anchorDate: '2026-03-25' }, priority: 0, activeFrom: '2026-01-01' });
    await ecran('Flux prévus');
  });

  it('une question pour deux corrections ; « Annuler » rend les valeurs, quitter n’écrit rien', async () => {
    const avant = JSON.stringify(projet().plannedFlows);
    await saisir(champ(ligne('Loyer'), 'Montant'), '900');
    await saisir(champ(ligne('Loyer'), 'Jour du mois'), '7');
    expect(questions()).toHaveLength(1);
    expect(t(questions(ligne('Loyer'))[0]!)).toMatch(/^Ce flux compte déjà dans des périodes passées.*À partir du 1er juillet 2026.*Corriger aussi le passé.*Annuler$/);
    expect([champ(ligne('Loyer'), 'Montant').value, champ(ligne('Loyer'), 'Jour du mois').value]).toEqual(['900,00', '7']);
    await presser(bouton('Annuler', ligne('Loyer'))!);
    expect([champ(ligne('Loyer'), 'Montant').value, champ(ligne('Loyer'), 'Jour du mois').value]).toEqual(['800,00', '5']);
    expect(questions()).toHaveLength(0);
    await saisir(champ(ligne('Loyer'), 'Montant'), '900');
    await ecran('Plan');
    await ecran('Flux prévus');
    expect(questions()).toHaveLength(0);
    expect(JSON.stringify(projet().plannedFlows)).toBe(avant);
  });

  it('ne plus répartir : la case attend la réponse, et « Annuler » la rend', async () => {
    const case_ = () => ligne('Prime').querySelector<HTMLInputElement>('.repartition input[type="checkbox"]')!;
    expect(case_().checked).toBe(true);
    case_().click();
    await rendu();
    expect(questions(ligne('Prime'))).toHaveLength(1);
    expect(case_().checked).toBe(false);
    await presser(bouton('Annuler', ligne('Prime'))!);
    expect(case_().checked).toBe(true);
    expect(projet().plannedFlows.find((f) => f.id === 'prime')!.action).toEqual({ tirelireId: 'reserve' });
  });

  it('à partir du 1er juillet : deux corrections, deux versions, chacune sur sa ligne avec sa date', async () => {
    await saisir(champ(ligne('Loyer'), 'Montant'), '900');
    await saisir(champ(ligne('Loyer'), 'Jour du mois'), '7');
    await presser(bouton('À partir du 1er juillet 2026', ligne('Loyer'))!);
    expect(versions('Loyer')).toMatchObject([
      { id: 'loyer', amount: -80000, activeTo: '2026-06-30', periodicity: mensuel('05') },
      { amount: -90000, activeFrom: '2026-07-01', periodicity: mensuel('07') },
    ]);
    expect(questions()).toHaveLength(0);
    expect(tous('main .ligne-flux').filter((l) => /30 juin|01 juil|1er juil/.test(t(l)))).not.toHaveLength(0);
    // L'ancienne version n'a plus de suite à elle ; la nouvelle, dont l'identifiant ne porte pas d'instant et vient avant, est la première ligne (#879).
    const ancienne = () => document.querySelector<HTMLElement>('main .ligne-flux[data-flux="loyer"]')!;
    await saisir(champ(ancienne(), 'Montant'), '850');
    expect(questions(ancienne()).map((q) => tous('button', q).map(t))).toEqual([['Corriger aussi le passé', 'Annuler']]);
    await presser(bouton('Corriger aussi le passé', ancienne())!);
    expect(versions('Loyer')).toMatchObject([{ amount: -85000, activeTo: '2026-06-30' }, { amount: -90000 }]);
  });

  it('le panneau demande à « Enregistrer » ; « Annuler » le rend à sa saisie, y toucher efface la question', async () => {
    await presser(bouton('Modifier', ligne('Box'))!);
    const form = () => document.querySelector<HTMLElement>('form.edit')!;
    await saisir(etiquette(form(), 'Type'), 'income');
    await presser(bouton('Enregistrer', form())!);
    expect(questions(form())).toHaveLength(1);
    await presser(bouton('Annuler', questions(form())[0]!)!);
    expect(questions()).toHaveLength(0);
    expect(etiquette(form(), 'Type').value).toBe('income');
    await presser(bouton('Enregistrer', form())!);
    await saisir(etiquette(form(), 'Fenêtre'), '6');
    expect(questions()).toHaveLength(0);
    expect(versions('Box')).toMatchObject([{ kind: 'fixedCharge', dateWindowDays: 3 }]);
    await presser(bouton('Enregistrer', form())!);
    await presser(bouton('À partir du 1er juillet 2026', form())!);
    expect(versions('Box')).toMatchObject([{ kind: 'fixedCharge', dateWindowDays: 3, activeTo: '2026-06-30' }, { kind: 'income', amount: 3000, dateWindowDays: 6, activeFrom: '2026-07-01' }]);
    expect(document.querySelector('form.edit')).toBeNull();
  });

  it('le panneau d’une échéance pose la question (#721), en faire une charge fixe aussi', async () => {
    app.upsert('plannedFlows', { id: 'vir', name: 'Pension', kind: 'dueDate', amount: -10000, accountId: 'acc-principal', periodicity: mensuel('09'), dateWindowDays: 3, action: { tirelireId: 'tp' } });
    app.upsert('tirelires', { id: 'tp', name: 'Pension', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    await rendu();
    const ouvrir = () => presser(bouton('Modifier', tous('main .row').find((l) => t(l).startsWith('Pension'))!)!);
    const form = () => document.querySelector<HTMLElement>('form.edit')!;
    await ouvrir();
    await saisir(etiquette(form(), 'Montant'), '120');
    await presser(bouton('Enregistrer', form())!);
    await presser(bouton('Corriger aussi le passé', form())!);
    expect(versions('Pension')).toMatchObject([{ amount: -12000 }]);
    await ouvrir();
    await saisir(etiquette(form(), 'Type'), 'fixedCharge');
    await presser(bouton('Enregistrer', form())!);
    expect(questions(form())).toHaveLength(1);
    await presser(bouton('Corriger aussi le passé', form())!);
    expect(versions('Pension')).toMatchObject([{ kind: 'fixedCharge' }]);
  });

  it('l’étape de l’assistant pose la même question ; la réponse va au brouillon, puis au projet', async () => {
    app.upsert('plannedFlows', { id: 'cantine', name: 'Cantine', kind: 'fixedCharge', amount: -6000, accountId: 'acc-principal', periodicity: mensuel('08'), dateWindowDays: 3 });
    app.upsert('operations', { id: 'm', accountId: 'acc-principal', origin: 'manual', date: '2026-08-08', label: 'Cantine', normalizedLabel: 'CANTINE', amount: 0, state: 'untreated', plannedFlowId: 'cantine', plannedDate: '2026-08-08' } as never);
    await rouvrirAuxComptes();
    expect(await etape('Charges fixes')).toBe(true);
    await saisir(champ(ligne('Cantine'), 'Montant'), '70');
    expect(questions(ligne('Cantine'))).toHaveLength(1);
    await presser(bouton('À partir du 1er juillet 2026', ligne('Cantine'))!);
    expect(versions('Cantine')).toHaveLength(1);
    await validerTelQuel();
    expect(versions('Cantine')).toMatchObject([{ amount: -6000, activeTo: '2026-06-30' }, { amount: -7000, activeFrom: '2026-07-01' }]);
    expect(projet().operations.find((o) => o.id === 'm')).toMatchObject({ amount: 0, plannedFlowId: versions('Cantine')[1]!.id, plannedDate: '2026-08-08' });
  });
});
