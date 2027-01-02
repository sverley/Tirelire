// @vitest-environment jsdom
// Harnais d'audit de #837, hors registre : le Plan, le panneau qui corrige l'ordre et l'écran Import.
// Tests du codeur retenus et complétés ; données inventées sur l'exemple (D84).
import { describe, expect, it } from 'vitest';
import { alive, type PlannedFlow } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, saisir, t, tous } from './ecran';

async function exemple() {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.accounts).some((a) => a.name === 'Livret A'), 'l’exemple');
}

async function plan(action: PlannedFlow['action']) {
  await exemple();
  for (const f of alive(app.ledger.plannedFlows)) if (f.kind === 'transfer') app.store.remove('plannedFlows', f.id);
  app.store.upsert('tirelires', { ...alive(app.ledger.tirelires)[0]!, id: 't-voyage', name: 'Voyage' });
  app.store.upsert('plannedFlows', {
    id: 'ordre-837', name: 'Ordre inventé', kind: 'transfer', accountId: 'acc-principal', counterpartAccountId: 'acc-livret', amount: -5000,
    periodicity: { anchorDate: '2026-09-01', interval: 1, unit: 'month' }, dateWindowDays: 4, labelPattern: 'ORDRE', ...(action ? { action } : {}),
  } as PlannedFlow);
  app.reload();
  await allerA('Plan');
}
const bloc = () => t(tous('main .ordre-enregistre')[0]);

describe('#837 · la tirelire d’un ordre, à l’écran', () => {
  it('[niveau 2] le Plan la nomme, sans « Sans tirelire » (point 1)', async () => {
    await plan({ tirelireId: 't-voyage' });
    expect(bloc()).toContain('Voyage');
    expect(bloc()).not.toContain('Sans tirelire');
  });

  it('[niveau 2] un ordre sans tirelire reste « Sans tirelire » ; des parts se lisent (point 3)', async () => {
    await plan(undefined);
    expect(bloc()).toContain('Sans tirelire');
    await plan({ allocation: [{ tirelireId: 't-voyage', share: { kind: 'fixed', amount: -2000 } }] });
    expect(bloc()).toContain('Voyage');
    expect(bloc()).toContain('Sans tirelire');
  });

  for (const montant of [undefined, '60']) {
    it(`[niveau 0] corriger l’ordre, ${montant ? 'montant changé' : 'sans rien changer'}, garde la tirelire (point 2)`, async () => {
      await plan({ tirelireId: 't-voyage' });
      expect(await cliquer('Corriger mon ordre')).toBe(true);
      const enregistrer = tous<HTMLButtonElement>('main button[type="submit"].primary').find((b) => t(b) === 'Enregistrer')!;
      const panneau = enregistrer.closest('form')!;
      expect(t(panneau)).toContain('Voyage');
      expect(t(panneau)).not.toContain('Sans tirelire');
      if (montant) {
        const champ = [...panneau.querySelectorAll('label')].find((l) => t(l).startsWith('Montant de l’ordre'))!.querySelector('input')!;
        await saisir(champ, montant);
      }
      await presser(enregistrer);
      const ordre = alive(projet().plannedFlows).find((f) => f.id === 'ordre-837')!;
      expect(Math.abs(ordre.amount)).toBe(montant ? 6000 : 5000);
      expect(ordre.action?.allocation?.map((l) => l.tirelireId)).toEqual(['t-voyage']);
    });
  }
});

async function releve(nom: string) {
  await allerA('Import');
  const octets = new TextEncoder().encode(['Date;Libellé;Montant;Nom du compte', ...[1, 2, 3, 4].map((i) => `0${i}/09/2026;ACHAT ${i};-${i},00;${nom}`)].join('\n'));
  const champ = document.querySelector('main input[type="file"]') as HTMLInputElement;
  Object.defineProperty(champ, 'files', { configurable: true, value: [{ name: 'releve.csv', arrayBuffer: async () => octets.slice().buffer }] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => tous('main button').some((b) => t(b).includes('Vérifier les doublons')), 'la lecture');
}
const compteChoisi = () => tous<HTMLSelectElement>('main select').find((s) => [...s.options].some((o) => t(o) === '— ignorer') && [...s.options].some((o) => o.value === 'acc-livret'))!;
const memoriser = () => tous<HTMLLabelElement>('main label.check').filter((l) => t(l).startsWith('Mémoriser')).map((l) => l.querySelector('input')!.checked);
const stats = () => tous('main .stat').map((s) => [t(s.querySelector('.k')), t(s.querySelector('.v'))]);
const nomPrincipal = () => alive(app.ledger.accounts).find((a) => a.id === 'acc-principal')!.name;

describe('#837 · le premier import, à l’écran', () => {
  it('[niveau 2] le compte de ce nom est présélectionné, case décochée, les 4 opérations s’importent (points 4 et 7)', async () => {
    await exemple();
    await releve(nomPrincipal().toUpperCase());
    expect(compteChoisi().value).toBe('acc-principal');
    expect(memoriser().every((c) => !c)).toBe(true);
    await cliquer('Vérifier les doublons');
    expect(stats()).toContainEqual(['Nouvelles', '4']);
    expect(await cliquer('Importer 4 opérations')).toBe(true);
  });

  it('[niveau 0] le choix d’un autre compte, puis « — ignorer », n’est pas remplacé à la relecture (point 6)', async () => {
    await exemple();
    await releve(nomPrincipal());
    const relire = async () => {
      const format = tous<HTMLSelectElement>('main select').find((s) => [...s.options].some((o) => o.value === 'DMY'))!;
      await saisir(format, 'MDY');
      await saisir(format, 'DMY');
    };
    await saisir(compteChoisi(), 'acc-livret');
    // Un autre compte que celui du nom : la case est cochée d'office.
    expect(memoriser()).toEqual([true]);
    await relire();
    expect(compteChoisi().value).toBe('acc-livret');
    await saisir(compteChoisi(), '');
    await relire();
    expect(compteChoisi().value).toBe('');
  });

  it('[niveau 3] le compteur parle d’opérations ignorées (point 8)', async () => {
    await exemple();
    await releve('Compte inconnu');
    expect(compteChoisi().value).toBe('create');
    await saisir(compteChoisi(), '');
    await cliquer('Vérifier les doublons');
    expect(stats()).toContainEqual(['Opérations ignorées', '4']);
  });
});
