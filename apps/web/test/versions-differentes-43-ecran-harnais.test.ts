// @vitest-environment jsdom
/**
 * Harnais d'audit de #43, l'écran : ce qu'une version plus récente a mis dans une ventilation ne s'y perd pas (point 11),
 * un refus n'annonce rien, et un conflit sur une donnée inconnue se montre sans erreur (point 12). Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { applyBulkAction, editDivision, emptyLedger, resetOperation, type Ledger, type RowState } from '@tirelire/core';
import { allerA, allerAuBilan, app, attendre, cliquer, fixerLeJour, ouvrirLApplication, presser, rendu, saisir, t, tous } from './ecran';
import { livreCumule } from './virement-cumule-817';

const texte = () => document.body.textContent!.replace(/\s+/g, ' ');
const HLC = (n: number) => `17880000000${String(n).padStart(2, '0')}:0000:recente`;

it('[niveau 2] #43 · 11 et 12. le refus, le nombre laissé et le conflit inconnu se disent', async () => {
  await ouvrirLApplication();
  await cliquer("Charger l'exemple");
  await attendre(() => app.ledger.accounts.some((a) => a.name === 'Livret A'), 'l’exemple');
  const op = (id: string) => app.store.upsert('operations', { id, accountId: 'acc-principal', origin: 'imported', date: '2026-09-02', label: id, normalizedLabel: id.toUpperCase(), amount: -5000, state: 'reconciled' });
  op('partagee');
  op('simple');
  const part = (id: string, share: object, person: string): RowState => ({ t: 'sub_operations', id, hlc: HLC(1), v: { operation_id: 'partagee', share: JSON.stringify(share), person_id: person } });
  const recevoir = (rows: RowState[]) => app.store.receive(rows, { senderKnowledge: {} });
  recevoir([part('p-1', { kind: 'fixed', amount: -2000 }, 'a'), part('p-2', { kind: 'variable' }, 'b')]);
  app.reload();
  const parts = () => app.store.query("SELECT id, extra, deleted_at FROM sub_operations WHERE operation_id = 'partagee' ORDER BY id");
  const avant = parts();
  expect(avant).toEqual([{ id: 'p-1', extra: '{"person_id":"a"}', deleted_at: null }, { id: 'p-2', extra: '{"person_id":"b"}', deleted_at: null }]);

  // À la main : refusé, rien n'est écrit.
  expect(app.applyEcriture(resetOperation(app.ledger, 'partagee'))).toBe(false);
  await attendre(() => texte().includes('mettez à jour Tirelire sur cet appareil'), 'le refus');
  expect(parts()).toEqual(avant);
  expect(() => editDivision(app.ledger, 'partagee', [{ share: { kind: 'variable' } }])).toThrow(/version plus récente/);

  // Une action groupée la laisse, fait le reste, et dit combien.
  const tirelireId = app.ledger.tirelires[0]!.id;
  expect(app.applyPatch(applyBulkAction(app.ledger, ['partagee', 'simple'], { tirelireId, state: 'lock' }))).toBe(true);
  await attendre(() => texte().includes('1 opération laissée telle quelle'), 'le nombre laissé');
  expect(parts()).toEqual(avant);
  expect(app.ledger.operations.find((o) => o.id === 'simple')!.state).toBe('locked');
  await cliquer('Fermer');
  await attendre(() => !texte().includes('laissée telle quelle'), 'l’avis fermé');

  // Deux versions d'une ligne d'une table inconnue, et d'une part qui ne diffère que par l'inconnu.
  recevoir([{ t: 'persons', id: 'a', hlc: HLC(2), v: { name: 'Alix' } }]);
  const { conflicts } = recevoir([{ t: 'persons', id: 'a', hlc: `${HLC(3)}2`, v: { name: 'Alex' } }]);
  expect(conflicts).toHaveLength(1);
  app.conflicts = conflicts;
  app.go('sync');
  await attendre(() => texte().includes('Modifiées des deux côtés'), 'les conflits');
  expect(texte()).toMatch(/persons « Alex ».*retenu : Alex.*écarté : Alix/);
});

function donnees(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: 900000, openingDate: '2020-01-01' });
  l.tirelires.push({ id: 'tir', name: 'Courses', placement: [], openingBalances: [], openingDate: '2020-01-01' });
  l.needs.push({ id: 'n', tirelireId: 'tir', kind: 'recurring', amount: 60000, periodicity: { interval: 1, unit: 'month', anchorDate: '2020-01-01' }, priority: 1 });
  l.categories.push({ id: 'ca', name: 'Alimentation', nature: 'expense' });
  for (const [id, date] of [['protegee', '2026-08-11'], ['simple', '2026-08-12']] as const) l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: id, normalizedLabel: id.toUpperCase(), amount: -13000, state: 'locked' });
  l.subOperations.push({ id: 'simple-0', operationId: 'simple', categoryId: 'ca', share: { kind: 'variable' } });
  return l;
}
const part = (id: string, v: Record<string, string>): RowState => ({ t: 'sub_operations', id, hlc: '1788000000001:0000:recente', v: { operation_id: 'protegee', ...v } });
const ligne = () => tous('main .card > div').find((d) => t(d).startsWith('Budget « Courses »'))!;
const bouton = (texte: string, dans: ParentNode = ligne()) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).startsWith(texte))!;
const panneau = () => document.querySelector<HTMLFormElement>('form.relier-categories');
const page = () => t(document.body);

async function ouvrirLePanneau() {
  await ouvrirLApplication();
  await app.replaceWith(donnees());
  app.store.receive([part('niveau', { category_id: 'ca', share: '{"kind":"variable"}', person_id: 'p' }), part('dedans', { parent_id: 'niveau', tirelire_id: 'tir', share: '{"kind":"fixed","amount":-1000}' })], { senderKnowledge: {} });
  app.reload();
  await rendu();
  await allerAuBilan('Ce qui a été dépensé');
  if (!bouton('Relier une catégorie')) await presser(ligne().querySelector('button')!); // déplier la ligne
  await presser(bouton('Relier une catégorie'));
  await presser(tous<HTMLInputElement>('.choix-categories input', panneau()!)[0]!);
}
async function valider() {
  panneau()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await rendu();
}

describe('[niveau 2] #43 · 11. relier une catégorie', () => {
  it('relier une catégorie : la ventilation protégée est laissée, hors de l’aperçu et du message', async () => {
    await ouvrirLePanneau();
    expect(t(panneau()!.querySelector('[data-apercu]'))).toMatch(/1 opération sera rattachée, pour 130,00 €/);
    await valider();
    expect(page()).toMatch(/Enregistré : « Alimentation » reliée à la tirelire « Courses »\. 1 opération rattachée, pour 130,00 €/);
    expect(page()).toContain('1 opération laissée telle quelle');
    expect(app.ledger.categories[0]!.tirelireId).toBe('tir');
    // Il ne reste que celle-là à rattacher : rien ne s'écrit, et rien ne s'annonce.
    await presser(bouton('Les rattacher'));
    await valider();
    expect(page()).not.toContain('Enregistré');
    expect(page()).toContain('1 opération laissée telle quelle');
  });

  it('un refus du dépôt laisse le panneau ouvert, sans « Enregistré »', async () => {
    await ouvrirLePanneau();
    app.applyEcriture = () => false;
    await valider();
    expect(panneau()).not.toBeNull();
    expect(page()).not.toContain('Enregistré');
  });
});

// En dernier : la date fixée vaut pour la suite du fichier.
it.each(['Valider la répartition', 'Laisser hors tirelires'])('[niveau 2] #43 · 11. « %s » refusé laisse le panneau ouvert, la saisie intacte', async (geste) => {
  fixerLeJour('2026-10-31');
  await ouvrirLApplication();
  await app.replaceWith(livreCumule());
  await rendu();
  await allerA('Opérations');
  const ligne = () => document.querySelector('main [data-operation="oct"]')!;
  const bouton = (texte: string, dans: ParentNode) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte)!;
  await presser(bouton('Voir et corriger', ligne()));
  const champ = () => ligne().querySelector<HTMLInputElement>('.part-repartie input')!;
  await saisir(champ(), '50');
  app.applyEcriture = () => false;
  await presser(bouton(geste, ligne().querySelector('.repartition')!));
  expect(ligne().querySelector('.repartition')).not.toBeNull();
  expect(champ().value).toBe('50');
});
