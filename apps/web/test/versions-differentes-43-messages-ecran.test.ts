// @vitest-environment jsdom
/**
 * #43, retour 3 de l'audit : un geste que le dépôt refuse, la ventilation venant d'une version plus récente, n'annonce
 * rien. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, type Ledger, type RowState } from '@tirelire/core';
import { allerAuBilan, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
// Les sources telles quelles : ce que chaque message suit se lit là, pour les gestes que rien ne fait refuser aujourd'hui.
const sources = import.meta.glob(['../src/**/*.svelte', '../src/**/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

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

describe('[niveau 4] #43 — rien ne s’annonce après un refus', () => {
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

  it('aucun écran n’affiche un message après une écriture dont il ignore le refus', () => {
    const fautes: string[] = [];
    for (const [nom, texte] of Object.entries(sources)) {
      const lignes = texte.split('\n');
      lignes.forEach((l, i) => {
        if (!/^\s*app\.apply(Ecriture|Patch|PatchQuiet)\(/.test(l)) return;
        const suite = lignes.slice(i + 1, i + 12);
        const fin = suite.findIndex((x) => /^ {2}\}/.test(x));
        if (suite.slice(0, fin < 0 ? undefined : fin).some((x) => /\b(saved|message\w*|enregistrees|repondus)\s*=|onfermer\(/.test(x))) fautes.push(`${nom}:${i + 1}`);
      });
    }
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    expect(fautes).toEqual([]);
  });
});
