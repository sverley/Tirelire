// @vitest-environment jsdom
/**
 * Harnais d'audit de #585, points 6 et 7 : le Plan et le résumé de l'assistant disent la part mise en
 * réserve ou payée par une tirelire. Composé du test du codeur, complété (« ajouté par l'auditeur »).
 * Sans navigateur, l'application montée sous jsdom (`ecran.ts`). Montants inventés (D84, D89).
 *
 * Niveau 2 (D83) : une règle d'affichage qui donnerait un résultat faux.
 */
import { describe, expect, it } from 'vitest';
import { ecrireBudgetJson, emptyLedger, euros, type Ledger } from '@tirelire/core';
import { allerA, app, attendre, fixerLeJour, lire, ouvrirLApplication, rendu, t, tous } from './ecran';

const CC = 'acc-principal';
fixerLeJour('2026-06-01');

/** Un salaire et un abonnement directs, un treizième en partie réservé, un emprunt payé par deux tirelires. */
function budget(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' });
  for (const [id, name] of [['prime', 'Prime'], ['credit', 'Crédit'], ['assurance', 'Assurance']] as const)
    l.tirelires.push({ id, name, placement: [], openingBalances: [], openingDate: '2026-01-01' });
  const periodicity = { interval: 1, unit: 'month' as const, anchorDate: '2026-01-15' };
  const commun = { accountId: CC, periodicity, dateWindowDays: 5 };
  l.plannedFlows.push(
    { id: 's', name: 'Salaire', kind: 'income', amount: euros(3000), ...commun },
    { id: 'p', name: 'Treizième', kind: 'income', amount: euros(2400), ...commun, action: { allocation: [{ tirelireId: 'prime', share: { kind: 'fixed', amount: euros(1500) } }] } },
    { id: 'c', name: 'Emprunt', kind: 'fixedCharge', amount: euros(-800), ...commun, action: { allocation: [{ tirelireId: 'credit', share: { kind: 'fixed', amount: euros(-500) } }, { tirelireId: 'assurance', share: { kind: 'fixed', amount: euros(-100) } }] } },
    { id: 'a', name: 'Abonnement', kind: 'fixedCharge', amount: euros(-40), ...commun },
  );
  return l;
}

describe('[niveau 2] #585 · 6. le Plan le montre', () => {
  it('chaque ligne : sa part directe, sa part en réserve et ses tirelires ; chaque total, la somme des lignes', async () => {
    await ouvrirLApplication();
    await app.replaceWith(budget());
    await rendu();
    await allerA('Plan');
    // Sous chaque titre, son chiffre, avec son total (#1029), puis la carte de ses lignes.
    const chiffre = (titre: string) => tous<HTMLElement>('h2').find((h) => t(h) === titre)!.nextElementSibling!;
    const carte = (titre: string) => chiffre(titre).nextElementSibling!;
    const ligne = (titre: string, nom: string) => tous<HTMLElement>('.row', carte(titre)).find((r) => t(r).startsWith(nom))!;
    const montant = (r: HTMLElement) => t(r.querySelector(':scope > .num'));

    const treizieme = ligne('Revenus', 'Treizième');
    expect(montant(treizieme)).toBe('900,00 €');
    expect(t(treizieme)).toContain('Mis de côté : 1 500,00 € « Prime »');
    expect(t(ligne('Revenus', 'Salaire'))).not.toContain('Mis de côté');
    expect(t(chiffre('Revenus'))).toBe('2 revenus · 3 900,00 €');

    const emprunt = ligne('Charges fixes de la période', 'Emprunt');
    expect(montant(emprunt)).toBe('−200,00 €');
    expect(t(emprunt)).toContain('Payé par tirelire : 500,00 € « Crédit », 100,00 € « Assurance »');
    expect(t(ligne('Charges fixes de la période', 'Abonnement'))).not.toContain('Payé');
    expect(t(chiffre('Charges fixes de la période'))).toBe('2 charges fixes · −240,00 €');
  });
});

// Ajouté par l'auditeur : le résumé n'avait pas de test d'écran.
describe('[niveau 2] #585 · 7. le résumé de l’assistant le montre', () => {
  const resume = async (l: Ledger) => {
    await ouvrirLApplication(`/#budget=${encodeURIComponent(JSON.stringify(ecrireBudgetJson(l)))}`);
    await attendre(() => lire().primaires.includes('Valider mon budget'), 'le résumé de l’assistant');
    return (nom: string) => {
      const r = tous<HTMLElement>('main .row').find((x) => t(x.querySelector('.label')).startsWith(nom))!;
      return { texte: t(r), montant: t(r.querySelector(':scope > .num')) };
    };
  };

  it('les totaux en réserve et les tirelires, sans les ajouter aux revenus ni aux charges', async () => {
    const ligne = await resume(budget());
    expect(ligne('Revenus prévus').texte).toContain('Mis de côté : 1 500,00 € (« Prime » 1 500,00 €)');
    expect(ligne('Revenus prévus').montant).toBe('3 900,00 €');
    expect(ligne('Charges fixes').texte).toContain('Payé par des tirelires : 600,00 € (« Crédit » 500,00 €, « Assurance » 100,00 €)');
    expect(ligne('Charges fixes').montant).toBe('240,00 €');
    expect(ligne('Reste disponible').montant).toBe('3 660,00 €');
  });

  it('rien quand rien n’est en réserve', async () => {
    const l = budget();
    for (const f of l.plannedFlows) delete f.action;
    const ligne = await resume(l);
    expect(ligne('Revenus prévus').texte).not.toContain('Mis de côté');
    expect(ligne('Charges fixes').texte).not.toContain('Payé');
  });
});
