// @vitest-environment jsdom
/**
 * Harnais d'audit de #624, points 1, 2 et 5 : le formulaire, le panneau, la carte et le Bilan, sans
 * navigateur. Composé du test du codeur, relu. Données inventées (D84).
 *
 * Niveau 2 (D83) : un écran qui dirait un montant faux, ou n'écrirait pas ce qu'il dit.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { emptyLedger, euros } from '@tirelire/core';
import { allerAuBilan, app, ecran, fixerLeJour, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const champ = <E extends HTMLElement = HTMLInputElement>(libelle: string, dans: ParentNode): E =>
  tous('label', dans).find((l) => t(l).startsWith(libelle))!.querySelector<E>('input, select')!;
async function mettre(libelle: string, valeur: string, dans: ParentNode) {
  const e = champ<HTMLInputElement>(libelle, dans);
  e.value = valeur;
  e.dispatchEvent(new Event('input', { bubbles: true }));
  e.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}
const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte)!;
const formulaire = () => document.querySelector<HTMLFormElement>('main form.edit')!;
async function envoyer() {
  formulaire().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await rendu();
}

describe('[niveau 2] #624 — les écrans', () => {
  beforeAll(async () => {
    fixerLeJour('2027-06-20');
    await ouvrirLApplication();
  });

  it('point 1 — le formulaire dit la facture moyenne et le mois avant d’enregistrer, puis écrit l’échéance et son flux variable', async () => {
    await ecran('Tirelires');
    await presser(bouton('Ajouter une tirelire'));
    await mettre('Quelle sorte', 'periodic', formulaire());
    expect(t(formulaire())).toContain('Montant de la facture');
    await mettre('Quoi', 'Électricité', formulaire());
    await mettre('Ce que vous connaissez', 'year', formulaire());
    await mettre('Elle revient', '2', formulaire());
    await mettre('Prochaine échéance', '2027-08-05', formulaire());
    await envoyer();
    expect(t(formulaire().querySelector('.err'))).toContain('total de l’année');
    await mettre('Total de l', '1440', formulaire());
    expect(t(formulaire())).toMatch(/240,00 € par facture en moyenne, et 120,00 € à mettre de côté par période/);
    await envoyer();
    expect(projet().needs[0]).toMatchObject({ amount: euros(240) });
    expect(projet().plannedFlows[0]).toMatchObject({ amount: -euros(240), variable: true });
    expect(t(document.querySelector('.card.tirelire'))).toContain('1 440,00 € par an');
  });

  it('point 2 — le panneau du besoin prend le total, dit celui qui résulte de l’arrondi, et ne change pas le flux', async () => {
    await presser(bouton('Modifier', document.querySelector('.par-besoin')!));
    expect(champ<HTMLSelectElement>('Ce que vous connaissez', formulaire()).value).toBe('bill');
    await mettre('Ce que vous connaissez', 'year', formulaire());
    expect(champ('Total de l', formulaire()).value).toMatch(/^1\s?440/);
    await mettre('Total de l', '1000', formulaire());
    expect(t(formulaire())).toMatch(/166,67 € par facture.*1 000,02 € par an/);
    await envoyer();
    expect(projet().needs[0]).toMatchObject({ amount: 16667 });
    expect(projet().plannedFlows[0]).toMatchObject({ amount: -euros(240) });
    expect(t(document.querySelector('.card.tirelire'))).toContain('1 000,02 € par an');
  });

  it('point 5 — le Bilan dit l’année de la charge, une fois, et garde les lignes par échéance', async () => {
    const l = emptyLedger({ periodStartDay: 1 });
    const periodicity = { interval: 2, unit: 'month' as const, anchorDate: '2027-02-05' };
    l.accounts.push({ id: 'acc-principal', name: 'Compte', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-12-31' });
    l.tirelires.push({ id: 'elec', name: 'Électricité', placement: [], openingBalances: [{ accountId: 'acc-principal', amount: euros(90) }], openingDate: '2027-01-01' });
    l.needs.push({ id: 'n', tirelireId: 'elec', kind: 'dueDate', amount: euros(240), periodicity, priority: 10 });
    l.plannedFlows.push({ id: 'f', name: 'Électricité', kind: 'dueDate', amount: -euros(240), accountId: 'acc-principal', action: { tirelireId: 'elec' }, periodicity, dateWindowDays: 7, variable: true });
    for (const [m, montant] of [['02', 310], ['04', 260], ['06', 190]] as const) {
      l.operations.push({ id: `o${m}`, accountId: 'acc-principal', origin: 'imported', date: `2027-${m}-05`, label: 'ELEC', normalizedLabel: 'ELEC', amount: -euros(montant), state: 'locked', plannedFlowId: 'f', plannedDate: `2027-${m}-05` });
      l.subOperations.push({ id: `s${m}`, operationId: `o${m}`, share: { kind: 'variable' }, tirelireId: 'elec' });
    }
    await app.replaceWith(l);
    await rendu();
    await allerAuBilan('Ce qui a été dépensé');
    const lignes = tous('main .row').map(t);
    expect(lignes.filter((x) => x.includes('sur douze mois'))).toEqual([expect.stringMatching(/Électricité.*3 factures · prévu 720,00 € · 1 440,00 € déclarés par an.*760,00 € \(\+40,00 €\)/)]);
    expect(lignes.filter((x) => x.includes('· mis de côté '))).toHaveLength(3);
  });
});
