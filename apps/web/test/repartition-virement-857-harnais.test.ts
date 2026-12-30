// @vitest-environment jsdom
/** Harnais d'audit de #857 : un virement importé des deux côtés, aux écrans Opérations et Saisie : une seule répartition, montrée et corrigée depuis chaque ligne, et le doute (points 6, 7, 8 et 12). Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { normalizeLabel, type Ledger, type Operation, type SubOperation } from '@tirelire/core';
import { allerA, app, ecran, fixerLeJour, ouvrirLApplication, presser, projet, rendu, saisir, t, tous, panneauDeSelection } from './ecran';
import { livreCumule } from './virement-cumule-817';

fixerLeJour('2026-10-31');

const op = (id: string, accountId: string, date: string, amount: number, label: string, plus: Partial<Operation>): Operation => ({ id, accountId, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'locked', ...plus });
const part = (operationId: string, tirelireId: string, amount: number): SubOperation => ({ id: `${operationId}-${tirelireId}`, operationId, tirelireId, share: { kind: 'fixed', amount } });

async function ouvrir(subOperations: SubOperation[], state: Operation['state'] = 'locked', plus: Partial<Operation> = {}) {
  const l: Ledger = livreCumule();
  await ouvrirLApplication();
  await app.replaceWith({
    ...l,
    categories: [...l.categories, { id: 'frais', name: 'Frais', nature: 'expense', tirelireId: 'vacances' }],
    operations: [
      op('debit', 'acc-principal', '2026-10-20', -50000, 'VIR EXEMPLE', { transferAccountId: 'livret', transferOperationId: 'credit', ...plus }),
      op('credit', 'livret', '2026-10-22', 50000, 'VIREMENT RECU EXEMPLE', { state, transferAccountId: 'acc-principal', transferOperationId: 'debit', ...plus }),
    ],
    subOperations,
  });
  await rendu();
  await allerA('Opérations');
}
const ligne = (id: string) => document.querySelector(`main [data-operation="${id}"]`)!;
const porteuses = () => [...new Set(projet().subOperations.filter((s) => s.tirelireId && !s.deletedAt).map((s) => s.operationId))];
async function toutMontrer() {
  const choix = tous<HTMLSelectElement>('main select').find((s) => [...s.options].some((o) => o.value === 'transfer'))!;
  choix.value = 'transfer';
  choix.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}

describe('[niveau 2] #857 · les écrans Opérations et Saisie', () => {
  it('6 et 7. chaque ligne montre la répartition, et la corriger depuis l’autre la déplace', async () => {
    await ouvrir([part('debit', 'epargne', -40000), part('debit', 'vacances', -10000)], 'reconciled');
    await toutMontrer();
    for (const id of ['debit', 'credit']) {
      expect(t(ligne(id))).toMatch(id === 'debit' ? /Épargne \/ −400,00 € \+ Vacances \/ −100,00 €/ : /Épargne \/ 400,00 € \+ Vacances \/ 100,00 €/);
      expect(t(ligne(id).querySelector('.repartition-virement'))).toContain('la même pour ses deux lignes');
    }
    await presser(ligne('credit').querySelector<HTMLElement>('button.label')!);
    const tirelires = () => tous<HTMLSelectElement>('form.edit label.f', panneauDeSelection()!).filter((x) => t(x).startsWith('Tirelire')).map((x) => x.querySelector('select')!);
    expect(tirelires().map((s) => s.value)).toEqual(['epargne', 'vacances']);
    tirelires()[1]!.value = 'epargne';
    tirelires()[1]!.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(porteuses()).toEqual(['credit']);
    expect(t(ligne('debit'))).not.toContain('Vacances');
  });

  it('12. deux répartitions décidées : le doute sur chaque ligne, et « Garder celle-ci » le lève', async () => {
    await ouvrir([part('debit', 'epargne', -50000), part('credit', 'vacances', 50000)]);
    for (const id of ['debit', 'credit']) expect(t(ligne(id).querySelector('.repartition-en-doute'))).toMatch(/deux répartitions.*Épargne.*Vacances.*retiennent celle de « Compte courant »/);
    const garder = tous<HTMLButtonElement>('.garder-repartition', ligne('credit')).find((b) => t(b).startsWith('Garder celle-ci'))!;
    expect(porteuses()).toEqual(['debit', 'credit']);
    await presser(garder);
    expect(porteuses()).toEqual(['credit']);
    expect(document.querySelector('.repartition-en-doute')).toBeNull();
  });

  it('8. l’aperçu de l’action groupée montre la répartition du virement, sur chacune de ses lignes', async () => {
    await ouvrir([part('debit', 'epargne', -40000), part('debit', 'vacances', -10000)], 'reconciled');
    await toutMontrer();
    await presser(tous<HTMLButtonElement>('main button').find((b) => t(b).startsWith('Actions sur'))!);
    const tirelire = tous<HTMLSelectElement>('form.edit select').find((s) => [...s.options].some((o) => o.value === 'epargne'))!;
    tirelire.value = 'epargne';
    tirelire.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    const lignes = tous('form.edit .card .row').map((x) => t(x)).concat(tous('.card .row .label').map((x) => t(x))).filter((x) => /→/.test(x));
    expect(lignes.filter((x) => /« Épargne » 500,00 €/.test(x) && !x.includes('Vacances')).length).toBeGreaterThanOrEqual(2);
  });

  const champ = (nom: string) => tous<HTMLElement>('form.edit label.f').find((x) => t(x).startsWith(nom))!.querySelector<HTMLSelectElement>('select')!;
  const modifier = async () => {
    await ouvrir([part('debit', 'epargne', -40000), part('debit', 'vacances', -10000)], 'locked', { origin: 'manual' });
    expect(await ecran('Saisie')).toBe(true);
    const rang = tous('main .card .row').find((x) => t(x).includes('VIREMENT RECU EXEMPLE'))!;
    expect(t(rang)).toMatch(/Épargne.*400,00 €.*Vacances.*100,00 €/);
    await presser([...rang.querySelectorAll('button')].find((b) => t(b) === 'Modifier')!);
    expect(t(document.querySelector('form.edit'))).toMatch(/Ce virement est réparti : .*Épargne.*Vacances/);
  };
  const enregistrer = () => presser(tous<HTMLButtonElement>('form.edit button').find((b) => t(b) === 'Enregistrer')!);

  it('7. la Saisie montre la répartition que porte l’autre ligne ; y choisir une tirelire la corrige', async () => {
    await modifier();
    await saisir(champ('Tirelire'), 'vacances');
    await enregistrer();
    expect(porteuses()).toEqual(['credit']);
  });

  it('7. dans la Saisie, choisir une catégorie qui propose une tirelire ne remplace pas la répartition du virement', async () => {
    await modifier();
    await saisir(champ('Catégorie'), 'frais');
    await enregistrer();
    expect(projet().subOperations.some((s) => s.operationId === 'credit' && s.categoryId === 'frais' && !s.deletedAt)).toBe(true);
    expect(porteuses()).toEqual(['debit']);
  });
});
