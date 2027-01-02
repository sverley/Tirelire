// @vitest-environment jsdom
/**
 * Harnais d'audit de #715 à l'écran, tests du codeur retenus, sans navigateur : ce que dit la ligne d'un revenu réparti après avoir été encaissé,
 * et la question que pose le retrait d'un versement sans passé. Le cœur et la ligne de commande :
 * `packages/core/test/repartir-sans-reecrire-715-harnais.test.ts`. Données inventées (D84).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, ecran, fixerLeJour, ouvrirLApplication, presser, projet, t, tous } from './ecran';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const ligne = (nom: string) => tous('main .ligne-flux').find((l) => l.querySelector<HTMLInputElement>('input.nom')!.value === nom)!;
const poser = (table: string, row: object) => app.upsert(table as never, row as never);
const revenu = (id: string, name: string, periodicity: object, x: object = {}) =>
  poser('plannedFlows', { id, name, kind: 'income', amount: 120000, accountId: 'acc-principal', periodicity, dateWindowDays: 5, ...x });

describe('[niveau 1] #715 — à l’écran', () => {
  beforeAll(async () => {
    fixerLeJour('2026-07-05');
    await ouvrirLApplication();
    revenu('prime', 'Prime', { interval: 6, unit: 'month', anchorDate: '2026-01-04' });
    poser('operations', { id: 'recue', accountId: 'acc-principal', origin: 'manual', date: '2026-07-04', label: 'Prime', normalizedLabel: 'PRIME', amount: 120000, state: 'untreated', plannedFlowId: 'prime', plannedDate: '2026-07-04' });
    revenu('mars', 'Mars', { interval: 1, unit: 'year', anchorDate: '2026-03-15' }, { action: { tirelireId: 'res' } });
    poser('tirelires', { id: 'res', name: 'Réserve', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' }] });
    // L'ancien finit avec la période en cours : encore montré, il laisse à la ligne du nouveau son bouton de retrait.
    for (const [id, activeFrom, activeTo] of [['v1', '2026-01-01', '2026-07-31'], ['v2', '2026-07-01', undefined]])
      poser('needs', { id, tirelireId: 'res', kind: 'payout', amount: 120000, periodicity: { interval: 12, unit: 'month', anchorDate: '2026-03-15' }, priority: 0, activeFrom, ...(activeTo ? { activeTo } : {}) });
  });

  it('[niveau 2] la ligne dit la part et le jour où elle commence', async () => {
    await ecran('Flux prévus');
    await presser(ligne('Prime').querySelector<HTMLInputElement>('.repartition input[type="checkbox"]')!);
    expect(t(ligne('Prime').querySelector('.repartition')!)).toMatch(/Réparti : 200,00\s*€ par période à partir du 1er août 2026/);
  });

  it('retirer le versement sans passé pose la question à la place de la confirmation ; « Arrêter » garde la tirelire', async () => {
    await ecran('Tirelires');
    const question = () => tous('.question-passe')[0]!;
    const avant = JSON.stringify(projet().plannedFlows);
    const carte = tous('.card.tirelire').find((c) => c.querySelector<HTMLInputElement>('input.nom')!.value === 'Réserve')!;
    await presser(tous<HTMLButtonElement>('button[title="Retirer cet objectif"]', carte)[1]!);
    expect(t(question())).toMatch(/Ce versement n’a encore compté dans aucune période passée.*« Mars ».*1 occurrence.*1.200,00.*Arrêter au 31 juillet 2026.*Supprimer, passé compris.*Annuler$/);
    expect(JSON.stringify(projet().plannedFlows)).toBe(avant);
    await presser(bouton('Arrêter au 31 juillet 2026', question())!);
    expect(projet().needs.find((n) => n.id === 'v2')).toMatchObject({ activeTo: '2026-07-31' });
    expect(projet().tirelires.find((x) => x.id === 'res')!.deletedAt).toBeUndefined();
    expect(projet().plannedFlows.filter((f) => f.name === 'Mars')).toHaveLength(2);
  });
});
