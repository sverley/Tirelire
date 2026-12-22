// @vitest-environment jsdom
/**
 * Tests du codeur de #623 : la ligne d'une tirelire, dans « Ce qui a été dépensé », dit pourquoi elle ne se
 * compare pas, et le panneau relie des catégories, passé compris ou non. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, type Ledger } from '@tirelire/core';
import { allerAuBilan, app, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

function donnees(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(9000), openingDate: '2020-01-01' });
  l.tirelires.push({ id: 'tir', name: 'Courses', placement: [], openingBalances: [], openingDate: '2020-01-01' });
  l.needs.push({ id: 'n', tirelireId: 'tir', kind: 'recurring', amount: euros(600), periodicity: { interval: 1, unit: 'month', anchorDate: '2020-01-01' }, priority: 1 });
  l.categories.push({ id: 'ca', name: 'Alimentation', nature: 'expense' }, { id: 'cb', name: 'Abri', nature: 'expense' }, { id: 'cs', name: 'Salaire', nature: 'income' });
  const poser = (id: string, date: string, amount: number, categoryId: string) => {
    l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: `ACHAT ${id}`, normalizedLabel: normalizeLabel(`ACHAT ${id}`), amount, state: 'locked' });
    l.subOperations.push({ id: `${id}-s`, operationId: id, categoryId, share: { kind: 'variable' } });
  };
  poser('debut', '2026-05-20', euros(10), 'cs');
  for (const m of ['06', '07', '08']) for (let k = 0; k < 5; k++) poser(`o${m}${k}`, `2026-${m}-1${k}`, -euros(130), 'ca');
  return l;
}
const ligne = () => tous('main .card > div').find((d) => t(d).startsWith('Budget « Courses »'))!;
const bouton = (texte: string, dans: ParentNode = ligne()) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).startsWith(texte));
const panneau = () => document.querySelector<HTMLFormElement>('form.relier-categories');
async function valider() {
  panneau()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await rendu();
}
async function ouvrir(l = donnees()) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerAuBilan('Ce qui a été dépensé');
}

describe('[niveau 4] #623 — relier une tirelire depuis le Bilan', () => {
  it('dit pourquoi, relie sans le passé, puis rattache ; rien ne s’écrit avant « Valider »', async () => {
    await ouvrir();
    const avant = JSON.stringify(projet());
    expect(t(ligne())).toContain('aucune dépense classée');
    expect(t(ligne())).toContain('Aucune dépense n’est rattachée à cette tirelire : aucune catégorie ne lui est reliée.');
    await presser(bouton('Relier une catégorie')!);
    expect(t(panneau()!.querySelector('.titre-panneau'))).toContain('« Courses »');
    const cases = () => tous<HTMLInputElement>('.choix-categories input', panneau()!);
    expect(tous('.choix-categories label', panneau()!).map(t)).toEqual(['Abriaucune dépense sans tirelire', expect.stringContaining('Alimentation15 dépenses sans tirelire')]);
    expect(cases().map((c) => c.checked)).toEqual([false, false]);
    expect(bouton('Valider', panneau()!)!.disabled).toBe(true);
    expect(panneau()!.querySelector('.reprendre')).toBeNull();
    await presser(cases()[1]!);
    const passe = panneau()!.querySelector<HTMLInputElement>('.reprendre')!;
    expect(passe.checked).toBe(true);
    expect(t(panneau()!.querySelector('[data-apercu]'))).toContain('15 opérations seront rattachées');
    await presser(bouton('Voir les opérations', panneau()!)!);
    expect(tous('.operation-rattachee', panneau()!)).toHaveLength(12);
    await presser(bouton('Afficher', panneau()!)!);
    expect(tous('.operation-rattachee', panneau()!)).toHaveLength(15);
    await presser(passe);
    expect(t(panneau()!.querySelector('[data-laissees]'))).toBe('15 opérations déjà classées resteront sans tirelire.');
    expect(JSON.stringify(projet())).toBe(avant);

    await valider();
    expect(panneau()).toBeNull();
    expect(projet().categories.find((c) => c.id === 'ca')!.tirelireId).toBe('tir');
    expect(t(ligne())).toContain('15 dépenses de ces périodes');
    await presser(bouton('Les rattacher')!);
    expect(cases().map((c) => c.checked)).toEqual([true]);
    expect(panneau()!.querySelector('.reprendre')).toBeNull();
    await valider();
    expect(ligne().querySelector('[data-attache]')).toBeNull();
    expect(t(ligne())).toMatch(/en moyenne 50,00 € au-dessus du budget/);
    await presser(ligne().querySelector('button')!);
    expect(bouton('Relier une catégorie')).toBeDefined();
  });

  it('sans catégorie à relier, le dit et mène à l’écran Catégories ; sans tirelire, rien n’en paraît', async () => {
    const l = donnees();
    l.categories = l.categories.filter((c) => c.id === 'cs');
    await ouvrir(l);
    await presser(bouton('Relier une catégorie')!);
    expect(panneau()!.querySelector('[data-rien-a-relier]')).not.toBeNull();
    await presser(bouton('Ouvrir l’écran Catégories', panneau()!)!);
    expect(app.view).toBe('categories');

    const sans = donnees();
    sans.tirelires = [];
    sans.needs = [];
    await ouvrir(sans);
    expect(t(document.querySelector('main'))).toContain('Alimentation');
    expect(document.querySelector('[data-attache]')).toBeNull();
    expect(t(document.querySelector('main'))).not.toMatch(/tirelire/i);
  });
});
