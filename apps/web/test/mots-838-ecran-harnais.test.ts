// @vitest-environment jsdom
/**
 * Harnais d'audit de #838 à l'écran, sans navigateur : points 1 à 3 et 5 à 8. Niveau 3 (des mots et de la
 * disposition), 2 pour un nombre faux ou un critère qui agirait sans se voir. Tests du codeur, retenus et
 * complétés. Point 4 : `bilan-synthese-563-harnais.test.ts` ; l'en-tête non compté au point 2 :
 * `numero-ligne-664-ecran-harnais.test.ts`. Hauteur à 375 px : `navigateur/mots-838-harnais.test.ts`.
 * Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, exampleLedger } from '@tirelire/core';
import { etatEnMots } from '../src/lib/etatOrdre';
import { allerA, allerAuBilan, app, arriverAuxComptes, attendre, avancer, cliquer, ecran, fixerLeJour, ouvrirLApplication, presser, rendu, saisir, t, tous } from './ecran';

const ouvrirLExemple = async (retoucher: (l: ReturnType<typeof exampleLedger>) => void = () => {}) => {
  await ouvrirLApplication();
  const l = structuredClone(exampleLedger());
  retoucher(l);
  await app.replaceWith(l);
  await rendu();
};
const bouton = (texte: string) => tous('main button').find((b) => t(b).includes(texte));

describe('#838, à l’écran', () => {
  it('[niveau 3] point 3 : un ordre arrondi le dit, mensuel ou par virement ; au montant exact, rien de plus', () => {
    expect(etatEnMots({ kind: 'toChange', amount: 10500 } as never, 10100)).toContain('arrondi au-dessus');
    expect(etatEnMots({ kind: 'toChange', amount: 10500 } as never, 3500, { requested: 10100 } as never)).toContain('par virement chez la banque, montant arrondi au-dessus,');
    expect(etatEnMots({ kind: 'toChange', amount: 10100 } as never, 10100)).not.toContain('arrondi');
  });

  it('[niveau 2] point 5 : les autres critères sont repliés, s’ouvrent d’un geste, et restent montrés tant qu’un est rempli', async () => {
    await ouvrirLExemple();
    await allerA('Opérations');
    const autres = () => document.querySelector('#autres-criteres') as HTMLElement;
    expect(autres().hidden).toBe(true);
    await presser(bouton('Expression régulière, compte, montants, dates')!);
    expect(autres().hidden).toBe(false);
    const montant = autres().querySelector('input[placeholder="-100,00"]') as HTMLInputElement;
    await saisir(montant, '-10');
    await rendu();
    expect(bouton('Expression régulière, compte')).toBeUndefined();
    await saisir(montant, '');
    await rendu();
    expect(autres().hidden).toBe(false);
    await saisir(montant, '-5');
    await rendu();
    expect(await cliquer('Effacer')).toBe(true);
    await rendu();
    expect(autres().hidden).toBe(true);
  });

  it('[niveau 3] point 6 : deux soldes inconnus tiennent en une ligne, l’explication une fois', async () => {
    await ouvrirLExemple((l) => {
      for (const a of l.accounts.filter((x) => x.kind !== 'principal')) delete a.openingBalance, delete a.openingDate;
      const suivis = new Set(l.accounts.filter((x) => x.kind !== 'principal').map((x) => x.id));
      l.operations = l.operations.filter((o) => !suivis.has(o.accountId));
    });
    await allerA('Plan');
    await attendre(() => !!document.querySelector('main .solde-inconnu'), 'les soldes inconnus');
    const carte = document.querySelector('main .solde-inconnu')!;
    const n = carte.querySelectorAll('button').length;
    expect(n).toBeGreaterThan(1);
    expect(t(carte.querySelector('summary'))).toBe(`${n} comptes au solde inconnu`);
    expect((carte.querySelector('details') as HTMLDetailsElement).open).toBe(false);
    expect(t(carte).split('sans lui').length).toBe(2);
  });

  it('[niveau 3] point 7 : les raccourcis avec montant disent leur origine', async () => {
    await ouvrirLExemple((l) => void (l.accounts = l.accounts.filter((a) => a.kind === 'principal')));
    expect(await ecran('Comptes')).toBe(true);
    await attendre(() => !!document.querySelector('main .propositions'), 'les raccourcis');
    expect(document.querySelector('[data-origine-raccourcis]')).not.toBeNull();
  });

  it('[niveau 3] point 8 : classer vient avant la reprise d’une occurrence', async () => {
    await ouvrirLExemple((l) => void l.operations.push({ id: 'i838', accountId: 'acc-principal', origin: 'imported', date: l.operations.at(-1)!.date, label: 'ACHAT INVENTE', normalizedLabel: 'ACHAT INVENTE', amount: -4200, state: 'untreated' }));
    await allerA('Opérations');
    const toutes = tous<HTMLSelectElement>('main select').find((s) => [...s.options].some((o) => o.value === 'all'))!;
    await saisir(toutes, 'all');
    toutes.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    let trouve: string[] | undefined;
    for (const ligne of tous('main [data-operation] button.label')) {
      await presser(ligne);
      const titres = tous('main form.edit h3').map((h) => t(h));
      if (titres.includes('Rapprocher d’une opération prévue')) {
        trouve = titres;
        break;
      }
    }
    expect(trouve, 'une opération qui offre la reprise').toBeDefined();
    expect(trouve!.indexOf('Ventilation')).toBeLessThan(trouve!.indexOf('Rapprocher d’une opération prévue'));
  });

  it('[niveau 2] point 5 : remplis par « Chercher ces opérations » ou depuis un autre écran, les critères se montrent', async () => {
    await ouvrirLExemple();
    await allerA('Opérations');
    const autres = () => document.querySelector('#autres-criteres') as HTMLElement;
    const filtre = tous<HTMLSelectElement>('main select').find((x) => [...x.options].some((o) => o.value === 'all'))!;
    await saisir(filtre, 'all');
    filtre.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    for (const c of tous<HTMLInputElement>('main label.cocher input[type=checkbox]').filter((c) => c.closest('label')!.getAttribute('aria-label')!.endsWith(' CARTE PHARMACIE')).slice(0, 2)) c.click();
    await rendu();
    expect(await cliquer('Chercher ces opérations')).toBe(true);
    await rendu();
    expect(autres().hidden).toBe(false);
    await allerA('Plan');
    app.automatismeAModifier = { selection: { labelPattern: 'ACHAT', accountId: 'acc-principal' }, action: {} } as never;
    await allerA('Opérations');
    expect(autres().hidden).toBe(false);
  });

  it('[niveau 2] point 2 : corriger le profil met le nombre de lignes lues à jour', async () => {
    await ouvrirLExemple();
    await allerA('Import');
    const champ = document.querySelector('main input[type=file]') as HTMLInputElement;
    const fichier = new File([], 'releve.csv');
    const releve = 'Date;Libellé;Montant\n05/11/2026;ACHAT UN;-1,00\n05/11/2026;ACHAT DEUX;-2,00\n';
    Object.defineProperty(fichier, 'arrayBuffer', { value: async () => new TextEncoder().encode(releve).slice().buffer });
    Object.defineProperty(champ, 'files', { configurable: true, value: [fichier] });
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    await attendre(() => document.querySelector('main form') !== null, 'le profil');
    const lu = () => t(document.querySelector('main'));
    expect(lu()).toContain('2 lignes lues');
    const entete = tous<HTMLInputElement>('main input[type=number]').find((c) => t(c.closest('label')).startsWith('Ligne d'))!;
    await saisir(entete, '1');
    entete.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(lu()).toContain('1 ligne lue');
  });

  it('[niveau 3] point 1 : au Bilan, la ligne d’une charge dit « pas encore payé », celle d’un revenu non', async () => {
    fixerLeJour('2026-11-20');
    await ouvrirLApplication();
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(1000), openingDate: '2026-11-01' });
    const periodicity = { interval: 1, unit: 'month' as const, anchorDate: '2026-11-05' };
    l.plannedFlows.push(
      { id: 'assurance', name: 'Assurance', kind: 'fixedCharge', amount: -euros(60), accountId: 'acc-principal', periodicity, dateWindowDays: 3 },
      { id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(1500), accountId: 'acc-principal', periodicity, dateWindowDays: 3 },
    );
    l.operations.push({ id: 'fin', accountId: 'acc-principal', origin: 'imported', date: '2026-11-20', label: 'FIN', normalizedLabel: 'FIN', amount: -500, state: 'untreated' });
    await app.replaceWith(l);
    await rendu();
    await allerAuBilan('Où j’en suis');
    const ligne = (id: string) => t(document.querySelector(`main [data-attendu="${id}|2026-11-05"]`));
    expect(ligne('assurance')).toContain('pas encore payé');
    expect(ligne('salaire')).toContain('attendu le');
    expect(ligne('salaire')).not.toContain('payé');
  });

  it('[niveau 3] point 7 : à l’assistant, chaque « Ajouter en un geste » avec montant le dit', async () => {
    await ouvrirLApplication();
    await arriverAuxComptes();
    let vus = 0;
    const etapes: string[] = [];
    for (let n = 0; n < 12; n++) {
      // L'assistant arrive rempli par l'exemple (D46) : retirer une ligne fait revenir son raccourci.
      const retrait = document.querySelector('main button.danger') as HTMLButtonElement | null;
      if (retrait) await presser(retrait);
      const avecMontant = tous('main .propositions').filter((p) => t(p).includes('€'));
      etapes.push(`${t(document.querySelector('main h2'))} : ${avecMontant.length}`);
      vus += avecMontant.length;
      expect(tous('main [data-origine-raccourcis]').length, etapes.join('\n')).toBe(avecMontant.length);
      if (!(await avancer())) break;
    }
    // Comptes, revenus et charges, tirelires et virements permanents.
    expect(vus, etapes.join('\n')).toBeGreaterThanOrEqual(4);
  });
});
