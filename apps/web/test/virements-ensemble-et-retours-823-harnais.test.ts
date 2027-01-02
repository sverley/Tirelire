// @vitest-environment jsdom
/**
 * Harnais d'audit de #823 — à l'écran Opérations : valider ensemble les répartitions que montre « Non traitées », et répartir un
 * retour. Composé des tests du codeur, relus. Données inventées (D84). La règle est au cœur : `packages/core/test/virements-ensemble-et-retours-823-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { countedLines, type TransferSplit } from '@tirelire/core';
import { lignesRepartition } from '../src/lib/repartitionLue';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';
import { livreCumule } from './virement-cumule-817';
import { livreEnsemble } from './virements-ensemble-823';

fixerLeJour('2026-10-31');

async function ouvrir(l = livreEnsemble()) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
}
const carte = () => document.querySelector('main [data-repartitions-ensemble]')!;
const lignes = () => tous('[data-repartition]', carte());
const coche = (id: string) => carte().querySelector<HTMLInputElement>(`[data-repartition="${id}"] input`)!;
const valider = () => carte().querySelector<HTMLButtonElement>('.valider-ensemble')!;
const ligne = (id: string) => document.querySelector(`main [data-operation="${id}"]`)!;
const bouton = (id: string, texte: string) => tous<HTMLButtonElement>('button', ligne(id)).find((b) => t(b) === texte)!;
const parts = (id: string) => Object.fromEntries(countedLines(projet().operations.find((o) => o.id === id)!, projet().subOperations).filter((l) => l.tirelireId).map((l) => [l.tirelireId!, l.amount]));

describe('[niveau 2] #823 · la validation d’ensemble', () => {
  it('1 à 3. dit combien elles sont, les montre toutes, cochées, et les écrit d’un geste', async () => {
    await ouvrir(livreCumule());
    const avant = JSON.stringify([projet().operations, projet().subOperations]);
    expect(t(carte())).toBe('Valider ensemble 2 répartitions');
    await presser(carte().querySelector('button')!);
    expect(JSON.stringify([projet().operations, projet().subOperations])).toBe(avant);
    const [oct, ponctuel] = lignes().map(t);
    expect(oct).toMatch(/« VIR LIVRET EXEMPLE » du 3 .*vers « Livret ».*Vacances 100,00 €, Épargne 400,00 €.*Hors tirelires : 0,00 €.*Rapprochée de « Virement Livret » prévu le .*n’aura pas lieu.*« ponctuelle ».*500,00 €/);
    expect(ponctuel).toMatch(/du 20 .*Vacances 60,00 €, Épargne 240,00 €/);
    expect(t(valider())).toBe('Valider 2 répartitions');
    await presser(valider());
    expect([parts('oct'), parts('ponctuel')]).toEqual([{ vacances: -10000, epargne: -40000 }, { vacances: -6000, epargne: -24000 }]);
    expect(carte()).toBeNull();
    expect(ligne('oct'), 'elles restent à l’écran').toBeTruthy();
  });

  it('2, 4 et 5. décochée, une répartition n’est pas touchée ; aucune cochée, le bouton ne valide rien', async () => {
    await ouvrir(livreCumule());
    await presser(carte().querySelector('button')!);
    await presser(coche('oct'));
    expect(t(lignes()[1])).toMatch(/Vacances 60,00 €, Épargne 240,00 €/);
    expect(t(valider())).toBe('Valider 1 répartition');
    await presser(coche('ponctuel'));
    expect(valider().disabled).toBe(true);
    await presser(coche('ponctuel'));
    await presser(valider());
    expect([parts('oct'), parts('ponctuel')]).toEqual([{}, { vacances: -6000, epargne: -24000 }]);
    expect(bouton('oct', 'Valider la répartition')).toBeTruthy();
  });

  it('1. la recherche restreint ce qui se valide ensemble ; une seule, rien ne s’offre', async () => {
    await ouvrir();
    expect(t(carte())).toBe('Valider ensemble 3 répartitions');
    const champ = tous<HTMLInputElement>('main input').find((i) => i.placeholder === 'SUPERMARCHE')!;
    await saisir(champ, 'LIVRET');
    expect(t(carte())).toBe('Valider ensemble 2 répartitions');
    await saisir(champ, 'RECU');
    expect(carte()).toBeNull();
  });
});

describe('[niveau 2] #823 · 2. ce que dit chaque répartition', () => {
  const nu: TransferSplit = {
    operationId: 'x', operationLabel: 'VIR', date: '2026-10-03', amount: 50000, accountId: 'livret', accountName: 'Livret',
    parts: [{ tirelireId: 'vacances', tirelireName: 'Vacances', amount: 0, filled: 0, advance: 0, missing: 0 }],
    unallocated: 50000, forCharges: 3000, occurrences: [], oneOff: false, unknownBalanceNote: 'Le solde initial de « Livret » n’est pas connu.',
  };
  const dit = (x: TransferSplit) => t({ textContent: lignesRepartition(x).join(' / ') } as Element);

  it('une part nulle, les charges, le solde inconnu ; sur un retour, ce qui vient du non affecté et ce que rien ne donne', () => {
    expect(dit(nu)).toMatch(/^Vacances 0,00 € \/ Hors tirelires : 500,00 €, dont 30,00 € pour les charges de ce compte \/ Le solde initial/);
    expect(dit({ ...nu, forCharges: 0, takenBack: { fromUnallocated: 40000, uncovered: 10000 } })).toMatch(/Sans part : 500,00 €, dont 400,00 € de l’argent hors tirelires de ce compte et 100,00 € que ses tirelires ne peuvent pas donner/);
  });
});

describe('[niveau 2] #823 · un retour', () => {
  it('8. ce qui était non affecté revient d’abord, et rien ne se propose', async () => {
    await ouvrir();
    await presser(bouton('oct', 'Laisser hors tirelires'));
    await presser(bouton('ponctuel', 'Laisser hors tirelires'));
    // Les 500 € laissés non affectés reviennent d'abord : le retour de 100 € n'a rien à proposer.
    expect(ligne('retour')).toBeNull();
  });

  it('10 et 11. la ligne et le détail disent ce qui était à ramener ; une part trop grande se refuse', async () => {
    await ouvrir(livreEnsemble(8, 60000));
    expect(t(ligne('retour').querySelector('.proposition-repartition'))).toMatch(/répartir ce retour : .*à ramener.*pas moins/);
    await presser(bouton('retour', 'Voir et corriger')!);
    const detail = () => ligne('retour').querySelector('.repartition')!;
    expect(t(detail())).toMatch(/600,00 € revenus de « Livret ».*Vacances.*à ramener · tient .* sur ce compte/);
    const [vacances, epargne] = tous<HTMLInputElement>('.part-repartie input', detail());
    await saisir(vacances!, '5000');
    expect(t(detail().querySelector('.err'))).toMatch(/« Vacances » ne tient que/);
    await saisir(vacances!, '10');
    await saisir(epargne!, '0');
    expect(t(detail())).toContain('Sans part : 590,00 €.');
    expect(detail().querySelector('.au-dela-du-retour')).toBeNull();
    await presser(tous<HTMLButtonElement>('button', detail()).find((b) => t(b) === 'Valider la répartition')!);
    expect(parts('retour')).toEqual({ vacances: 1000 });
  });
});
