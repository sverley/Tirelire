// @vitest-environment jsdom
/** #838, ce que les écrans montrent, sans navigateur. Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { exampleLedger } from '@tirelire/core';
import { etatEnMots } from '../src/lib/etatOrdre';
import { allerA, app, attendre, cliquer, ecran, ouvrirLApplication, presser, rendu, saisir, t, tous } from './ecran';

const ouvrirLExemple = async (retoucher: (l: ReturnType<typeof exampleLedger>) => void = () => {}) => {
  await ouvrirLApplication();
  const l = structuredClone(exampleLedger());
  retoucher(l);
  await app.replaceWith(l);
  await rendu();
};
const bouton = (texte: string) => tous('main button').find((b) => t(b).includes(texte));

describe('[niveau 4] #838, à l’écran', () => {
  it('[niveau 4] point 3 : un ordre arrondi le dit, mensuel ou par virement ; au montant exact, rien de plus', () => {
    expect(etatEnMots({ kind: 'toChange', amount: 10500 } as never, 10100)).toContain('arrondi au-dessus');
    expect(etatEnMots({ kind: 'toChange', amount: 10500 } as never, 3500, { requested: 10100 } as never)).toContain('par virement chez la banque, montant arrondi au-dessus,');
    expect(etatEnMots({ kind: 'toChange', amount: 10100 } as never, 10100)).not.toContain('arrondi');
  });

  it('[niveau 4] point 5 : les autres critères sont repliés, s’ouvrent d’un geste, et restent montrés tant qu’un est rempli', async () => {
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

  it('[niveau 4] point 6 : deux soldes inconnus tiennent en une ligne, l’explication une fois', async () => {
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

  it('[niveau 4] point 7 : les raccourcis avec montant disent leur origine', async () => {
    await ouvrirLExemple((l) => void (l.accounts = l.accounts.filter((a) => a.kind === 'principal')));
    expect(await ecran('Comptes')).toBe(true);
    await attendre(() => !!document.querySelector('main .propositions'), 'les raccourcis');
    expect(document.querySelector('[data-origine-raccourcis]')).not.toBeNull();
  });

  it('[niveau 4] point 8 : classer vient avant la reprise d’une occurrence', async () => {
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
      if (titres.includes('Reprendre une occurrence d’un flux')) {
        trouve = titres;
        break;
      }
    }
    expect(trouve, 'une opération qui offre la reprise').toBeDefined();
    expect(trouve!.indexOf('Ventilation')).toBeLessThan(trouve!.indexOf('Reprendre une occurrence d’un flux'));
  });
});
