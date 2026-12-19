// @vitest-environment jsdom
/**
 * #495 — un flux prévu enregistré sans reprise se relit aussitôt : l'écran Opérations offre ce qu'il
 * offre après un redémarrage, et l'écran Flux prévus porte le flux.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, shortDate, type Ledger, type Operation } from '@tirelire/core';
import { allerA, app, cliquer, ecran, ouvrirLApplication, presser, projet, rendu, rouvrirLApplication, t, tous } from './ecran';

const CC = 'acc-principal';
const LOYER = 'PRLV SEPA LOYER IMMO';

function projetDeDepart(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  for (let k = 3; k <= 8; k++) {
    const o: Operation = { id: `op${k}`, accountId: CC, origin: 'imported', date: `2026-0${k}-05`, label: LOYER, normalizedLabel: normalizeLabel(LOYER), amount: -euros(700), state: 'untreated' };
    l.operations.push(o);
  }
  return l;
}

/** Les lignes de l'écran qui offrent le geste de reprise, par leur date. */
const lignesAvecGeste = () => tous<HTMLElement>('main button.reprendre-occurrence').map((b) => t(b.parentElement));

describe('#495 [niveau 4] point 1 — sans reprise, l’écran montre le projet enregistré', () => {
  it('le geste « Reprendre une occurrence » est offert aussitôt, comme après un redémarrage, et le flux se lit sur Flux prévus', async () => {
    await ouvrirLApplication();
    await app.replaceWith(projetDeDepart());
    await rendu();
    await allerA('Opérations');
    const b = tous<HTMLButtonElement>('button.label').find((x) => t(x).includes(LOYER) && t(x).includes(shortDate('2026-08-05')))!;
    await presser(b);
    expect(await cliquer('En faire un flux prévu')).toBe(true);
    for (const c of tous<HTMLInputElement>('.panneau-flux .occurrence input[type=checkbox]')) if (c.checked) await presser(c);
    const avant = JSON.stringify(projet());
    expect(await cliquer('Enregistrer ce flux prévu')).toBe(true);
    await rendu();
    const apres = projet();
    expect(apres.plannedFlows).toHaveLength(1);
    expect(apres.operations).toEqual(JSON.parse(avant).operations);
    expect(t(document.body)).toContain('il reprend 0 opération(s)');
    const montre = lignesAvecGeste();
    expect(montre.length).toBeGreaterThan(0);
    expect(await ecran('Flux prévus')).toBe(true);
    expect(t(document.body)).toContain('Loyer');
    await rouvrirLApplication();
    await allerA('Opérations');
    expect(lignesAvecGeste()).toEqual(montre);
  });
});
