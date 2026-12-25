// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { alive, type PlannedFlow } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, t, tous } from './ecran';

async function exemple() {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.accounts).some((a) => a.name === 'Livret A'), 'l’exemple');
}

describe('[niveau 4] #837, à l’écran', () => {
  it('le Plan nomme la tirelire de l’ordre, et le panneau la garde (points 1 et 2)', async () => {
    await exemple();
    for (const f of alive(app.ledger.plannedFlows)) if (f.kind === 'transfer') app.store.remove('plannedFlows', f.id);
    const voyage = alive(app.ledger.tirelires)[0]!;
    app.store.upsert('plannedFlows', {
      id: 'ordre-837', name: 'Ordre inventé', kind: 'transfer', accountId: 'acc-principal', counterpartAccountId: 'acc-livret', amount: -5000,
      periodicity: { anchorDate: '2026-09-01', interval: 1, unit: 'month' }, dateWindowDays: 4, labelPattern: 'ORDRE', action: { tirelireId: voyage.id },
    } as PlannedFlow);
    app.reload();
    await allerA('Plan');
    const bloc = () => tous('main .ordre-enregistre')[0]!;
    expect(t(bloc())).toContain(voyage.name);
    expect(t(bloc())).not.toContain('Sans tirelire');
    expect(await cliquer('Corriger mon ordre')).toBe(true);
    const enregistrer = tous<HTMLButtonElement>('main button[type="submit"].primary').find((b) => t(b) === 'Enregistrer')!;
    expect(t(enregistrer.closest('form'))).toContain(voyage.name);
    expect(t(enregistrer.closest('form'))).not.toContain('Sans tirelire');
    await presser(enregistrer);
    const ordre = alive(projet().plannedFlows).find((f) => f.id === 'ordre-837')!;
    expect(ordre.action?.allocation?.map((l) => l.tirelireId)).toEqual([voyage.id]);
  });

  it('le premier import reconnaît le compte par son nom (points 4, 7 et 8)', async () => {
    await exemple();
    const principal = alive(app.ledger.accounts).find((a) => a.id === 'acc-principal')!;
    await allerA('Import');
    const octets = new TextEncoder().encode(['Date;Libellé;Montant;Nom du compte', ...[1, 2, 3, 4].map((i) => `0${i}/09/2026;ACHAT ${i};-${i},00;${principal.name.toUpperCase()}`)].join('\n'));
    const champ = document.querySelector('main input[type="file"]') as HTMLInputElement;
    Object.defineProperty(champ, 'files', { configurable: true, value: [{ name: 'releve.csv', arrayBuffer: async () => octets.slice().buffer }] });
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    await attendre(() => tous('main button').some((b) => t(b).includes('Vérifier les doublons')), 'la lecture');
    expect(tous<HTMLSelectElement>('main select').some((s) => s.value === 'acc-principal')).toBe(true);
    const memoriser = tous<HTMLInputElement>('main label.check').filter((l) => t(l).startsWith('Mémoriser'));
    expect(memoriser.every((l) => !l.querySelector('input')!.checked)).toBe(true);
    await cliquer('Vérifier les doublons');
    expect(tous('main .stat').map((s) => [t(s.querySelector('.k')), t(s.querySelector('.v'))])).toContainEqual(['Opérations ignorées', '0']);
    expect(await cliquer('Importer 4 opérations')).toBe(true);
  });
});
