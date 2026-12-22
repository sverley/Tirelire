// @vitest-environment jsdom
/**
 * Harnais d'audit de #623 — l'écran, sans navigateur : la ligne d'une tirelire dit pourquoi elle ne se
 * compare pas, et le panneau relie des catégories, passé compris ou non. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, type Ledger } from '@tirelire/core';
import { allerAuBilan, app, centimes, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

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

describe('[niveau 2] #623 — relier une tirelire depuis le Bilan', () => {
  it('[niveau 1] points 1 à 6, I10 — dit pourquoi, relie sans le passé, puis rattache ; rien ne s’écrit avant « Valider »', async () => {
    await ouvrir();
    const avant = JSON.stringify(projet());
    expect(t(ligne())).toContain('aucune dépense classée');
    expect(t(ligne())).toContain('Aucune dépense n’est rattachée à cette tirelire : aucune catégorie ne lui est reliée.');
    await presser(bouton('Relier une catégorie')!);
    expect(t(panneau()!.querySelector('.titre-panneau'))).toContain('« Courses »');
    expect(ligne().contains(panneau())).toBe(true);
    expect(t(panneau()!.querySelector('[data-prochaines]'))).toMatch(/prochaines opérations .* sauf si un automatisme, un flux ou vous-même/);
    expect(t(panneau()!.querySelector('[data-partager]'))).toMatch(/qu’une tirelire par défaut.*sous-catégorie.*automatisme.*sur l’opération/);
    const cases = () => tous<HTMLInputElement>('.choix-categories input', panneau()!);
    expect(tous('.choix-categories label', panneau()!).map(t)).toEqual(['Abriaucune dépense sans tirelire', expect.stringContaining('Alimentation15 dépenses sans tirelire')]);
    expect(cases().map((c) => c.checked)).toEqual([false, false]);
    expect(bouton('Valider', panneau()!)!.disabled).toBe(true);
    expect(panneau()!.querySelector('.reprendre')).toBeNull();
    await presser(cases()[1]!);
    const passe = panneau()!.querySelector<HTMLInputElement>('.reprendre')!;
    expect(passe.checked).toBe(true);
    expect(t(panneau()!.querySelector('[data-apercu]'))).toMatch(/15 opérations seront rattachées, pour 1 950,00 €/);
    const [soldeAvant, soldeApres] = tous('[data-solde] .num', panneau()!).map((e) => centimes(t(e)));
    expect(soldeApres! - soldeAvant!).toBe(-euros(1950));
    await presser(bouton('Voir les opérations', panneau()!)!);
    expect(tous('.operation-rattachee', panneau()!)).toHaveLength(12);
    await presser(bouton('Afficher', panneau()!)!);
    expect(tous('.operation-rattachee', panneau()!)).toHaveLength(15);
    expect(t(tous('.operation-rattachee', panneau()!)[0])).toMatch(/^ACHAT o084.*[−-]130,00 €$/);
    expect(t(tous('.operation-rattachee', panneau()!)[14])).toContain('ACHAT o060');
    await presser(passe);
    expect(t(panneau()!.querySelector('[data-laissees]'))).toBe('15 opérations déjà classées resteront sans tirelire.');
    expect(JSON.stringify(projet())).toBe(avant);

    await valider();
    expect(panneau()).toBeNull();
    expect(projet().categories.find((c) => c.id === 'ca')!.tirelireId).toBe('tir');
    expect(t(ligne())).toContain('15 dépenses de ces périodes');
    const relie = JSON.stringify(projet());
    await presser(bouton('Les rattacher')!);
    await presser(bouton('Fermer', panneau()!)!);
    expect(panneau()).toBeNull();
    expect(JSON.stringify(projet())).toBe(relie);
    await presser(bouton('Les rattacher')!);
    expect(cases().map((c) => c.checked)).toEqual([true]);
    expect(panneau()!.querySelector('.reprendre')).toBeNull();
    await valider();
    expect(ligne().querySelector('[data-attache]')).toBeNull();
    expect(t(ligne())).toMatch(/en moyenne 50,00 € au-dessus du budget/);
    await presser(ligne().querySelector('button')!);
    expect(bouton('Relier une catégorie')).toBeDefined();
  });

  it('points 1.3 et 3 — « Rien n’a été dépensé », sans bouton que dans la ligne dépliée ; ce que les automatismes classent se dit à part', async () => {
    const l = donnees();
    l.categories.find((c) => c.id === 'cb')!.tirelireId = 'tir';
    l.automations.push({ id: 'a', name: 'Marché', selection: { labelPattern: 'MARCHE' }, action: { categoryId: 'ca' }, rank: 'm' });
    l.operations.push({ id: 'auto', accountId: 'acc-principal', origin: 'imported', date: '2026-08-20', label: 'MARCHE', normalizedLabel: 'MARCHE', amount: -euros(30), state: 'untreated' });
    l.subOperations.push({ id: 'auto-s', operationId: 'auto', categoryId: 'ca', share: { kind: 'variable' } });
    await ouvrir(l);
    expect(t(ligne().querySelector('[data-attache]'))).toBe('Rien n’a été dépensé sur ces périodes.');
    expect(bouton('Relier une catégorie')).toBeUndefined();
    await presser(ligne().querySelector('button')!);
    await presser(bouton('Relier une catégorie')!);
    await presser(tous<HTMLInputElement>('.choix-categories input', panneau()!)[0]!);
    expect(t(panneau()!.querySelector('[data-automatismes]'))).toMatch(/^1 est classée par vos automatismes : elle sera rattachée, que la case soit cochée ou non/);
    await presser(panneau()!.querySelector<HTMLInputElement>('.reprendre')!);
    await valider();
    expect(projet().subOperations.filter((s) => s.tirelireId === 'tir').map((s) => s.id)).toEqual(['auto-s']);
    expect(projet().operations.find((o) => o.id === 'auto')!.state).toBe('untreated');
  });

  it('[niveau 1] points 2 et 8, U5 et I3 — sans catégorie à relier, le dit et mène à l’écran Catégories ; sans tirelire, rien n’en paraît', async () => {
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
