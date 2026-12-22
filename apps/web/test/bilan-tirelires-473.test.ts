// @vitest-environment jsdom
/**
 * Test du codeur de #473, point 3 (vii) et nombre du bouton : « Tirelires proposées » se lit dans « À ajuster »,
 * sous « Séries repérées », et chaque proposition compte pour un point ; écartée ou gardée, elle ne compte plus.
 * Un projet inventé, sans budget (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, readDetectedSeries, readTirelireProposals, readToAdjust, type Ledger } from '@tirelire/core';
import { allerA, allerAuBilan, app, JOUR, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

/** Deux catégories de dépense classées chaque mois, et un prélèvement mensuel que rien ne prévoit : une série. */
function historique(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  const poser = (id: string, date: string, label: string, amount: number, categoryId?: string) => {
    l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' });
    if (categoryId) l.subOperations.push({ id: `${id}-s`, operationId: id, categoryId, share: { kind: 'variable' } });
  };
  for (const [c, nom] of ['Marché', 'Essence'].entries()) l.categories.push({ id: `c${c}`, name: nom, nature: 'expense' });
  for (let k = 0; k < 12; k++) {
    const mois = new Date(Date.UTC(2025, 8 + k, 1)).toISOString().slice(0, 7);
    for (const c of [0, 1]) poser(`o${c}-${k}`, `${mois}-1${c + (k % 7)}`, `CARTE ${c} ${'abcdefghijkl'[k]}`, -euros(200 - c * 50), `c${c}`);
    poser(`p-${k}`, `${mois}-05`, 'PRLV TELEPHONE INVENTE', -euros(20));
  }
  return l;
}
const boutonAjuster = () => tous<HTMLButtonElement>('main [data-groupes] button').find((b) => t(b).startsWith('À ajuster'))!;
const nombre = () => Number(t(boutonAjuster()).split('·')[1] ?? 0);
const bloc = () => document.querySelector<HTMLElement>('.tirelires-proposees');
const bouton = (texte: string) => tous<HTMLButtonElement>('button', bloc()!).find((b) => t(b).startsWith(texte))!;

describe('[niveau 4] #473 · point 3, vii — les tirelires proposées dans « À ajuster »', () => {
  it('le bouton les compte dès l’ouverture ; le bloc n’est que dans son groupe, sous les séries ; écarter et garder ôtent un point', async () => {
    await ouvrirLApplication();
    await app.replaceWith(historique());
    await rendu();
    await allerA('Bilan');
    const series = readDetectedSeries(app.ledger, JOUR).series.length;
    const proposees = readTirelireProposals(app.ledger, JOUR).proposals.length;
    expect(series).toBeGreaterThan(0);
    expect(proposees).toBe(2);
    const total = readToAdjust(app.ledger, JOUR).count + series + proposees;
    expect(nombre()).toBe(total);
    expect(bloc()).toBeNull();
    await allerAuBilan('Ce qui a été dépensé');
    expect(bloc()).toBeNull();
    await allerAuBilan('À ajuster');
    expect(document.querySelector('.series-reperees')!.nextElementSibling).toBe(bloc());
    await presser(bouton('Voir les propositions'));
    await presser(bouton('Écarter'));
    expect(nombre()).toBe(total - 1);
    await presser(bouton('Remettre'));
    expect(nombre()).toBe(total);
    await presser(bouton('Garder'));
    const reste = readTirelireProposals(app.ledger, JOUR).proposals.length;
    expect(reste).toBe(1);
    expect(nombre()).toBe(readToAdjust(app.ledger, JOUR).count + readDetectedSeries(app.ledger, JOUR).series.length + reste);
  });
});
