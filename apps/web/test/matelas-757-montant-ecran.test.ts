// @vitest-environment jsdom
/** Tests du codeur de #757 : le montant proposé suit les charges cochées et la tirelire, jusqu'à ce qu'on le saisisse — une hypothèse, sans réponse du porteur (D98). Foyer inventé (D84). */
import { expect, it } from 'vitest';
import { app, ecran, fixerLeJour, ouvrirLApplication, presser, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';

const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });
const bloc = () => document.querySelector<HTMLElement>('[data-charges-sans-matelas]')!;
const montant = () => tous('label', bloc()).find((l) => t(l).startsWith('Montant pour l'))!.querySelector('input')!;
const energie = async () => {
  bloc().querySelector<HTMLInputElement>('[data-charge="ene"] input')!.click();
  await rendu();
};

it('[niveau 4] #757 · 5 : décocher une charge ou changer de tirelire refait le montant ; saisi, il ne bouge plus', async () => {
  fixerLeJour('2026-04-10');
  await ouvrirLApplication();
  const P = app.store.load().accounts.find((a) => a.kind === 'principal')!.id;
  for (const [id, name, amount] of [['ch', 'Charges', 60000], ['im', 'Impôt', 30000]] as const) {
    app.upsert('tirelires', { id, name, placement: [], openingBalances: [], openingDate: '2026-01-01' });
    app.upsert('needs', { id: `n-${id}`, tirelireId: id, kind: 'dueDate', amount, periodicity: M(12, '2026-09-10'), priority: 10 });
  }
  for (const [id, amount] of [['ass', -4000], ['ene', -12000]] as const) app.upsert('plannedFlows', { id, name: id, kind: 'fixedCharge', amount, accountId: P, periodicity: M(1, '2026-01-08'), dateWindowDays: 5 });
  await rouvrirLApplication();
  await ecran('Tirelires');
  await presser(tous<HTMLButtonElement>('button', bloc()).find((b) => t(b) === 'Prévoir un matelas')!);
  expect(montant().value).toBe('130,00');
  expect(t(bloc())).toMatch(/Proposé : 130,00 €, soit 5 % des 2 520,00 € par an/);
  await energie();
  expect(montant().value).toBe('50,00');
  await saisir(bloc().querySelector('select')!, 'im');
  expect(montant().value).toBe('40,00');
  await saisir(montant(), '75');
  await energie();
  expect(montant().value).toBe('75');
  expect(t(bloc())).toContain('6,25 € à mettre de côté par période');
});
