// @vitest-environment jsdom
// Harnais d'audit de #1086 : l'écran de la banque et la section d'Import, montés comme dans l'APK.
// Tests du codeur retenus et complétés par l'auditeur. Tout y est inventé (D84). Numéros : ceux du « Fait quand ».
import { beforeEach, describe, expect, it } from 'vitest';
import { alive } from '@tirelire/core';
import { allerA, app, attendre, cliquer, presser, rendu, saisir, t, tous } from './ecran';
import { accepter, banque, bouton, champ, demander, geste, ici, lien, lienDe, natifs, op, ouvrir, P, rattacher, renseigner, retenue, rouvrirLApplication } from './banque-1004';

const IBAN = 'FR7600000000000000000000077';
const phrase = () => t(document.querySelector('main [data-etat-de-la-lecture]'));
const choix = (etiquette: string) => [...(champ(etiquette) as unknown as HTMLSelectElement).options].map((o) => o.textContent!.trim());
const demandes = () => natifs.filter((n) => String(n['url']).includes('/transactions'));
async function accord(): Promise<void> {
  await renseigner();
  await accepter();
  await demander();
  await lien(lienDe(banque.retour()));
  await attendre(() => ici().includes('Vous revenez de'), 'le retour');
  await geste('Finir l’accord', 'a donné son accord');
}
/** L'accord gardé, changé comme s'il venait d'ailleurs. */
async function changer(faire: (b: any) => void): Promise<void> {
  const s = JSON.parse(app.store.getLocal('banque')!);
  faire(s.banks[0]);
  app.store.setLocal('banque', JSON.stringify(s));
  await app.garderLaBanque();
  await rendu();
}

describe('[niveau 2] #1086 · l’écran dit où en est la lecture et quoi faire', () => {
  beforeEach(async () => {
    await ouvrir();
    banque.comptes.push({ hash: 'h-neuf', iban: IBAN, name: 'Livret inventé', operations: [op('2026-09-01', '-2.00', 'PAIN INVENTE')] });
  });

  it('[niveau 3] 1, 2. sans compte rattaché, la phrase en tête, avant les comptes ; depuis Import, le geste mène à leur liste', async () => {
    await accord();
    expect(phrase()).toContain('Rien n’est lu pour l’instant');
    const ordre = tous('main [data-etat-de-la-lecture], main [data-banque]');
    expect(ordre[0]!.hasAttribute('data-etat-de-la-lecture')).toBe(true);
    await allerA('Import');
    expect(phrase()).toContain('choisissez à quel compte de Tirelire');
    expect(bouton('Lire la banque')).toBeUndefined();
    await cliquer('Choisir les comptes');
    await attendre(() => app.view === 'bank' && document.activeElement?.tagName === 'SELECT', 'la liste des comptes');
    expect(document.activeElement!.closest('[data-question-comptes]')).not.toBeNull();
    expect(demandes()).toEqual([]);
  });

  it('[niveau 3] 1. jamais lu, en cours, lu, puis l’accord fini', async () => {
    await accord();
    await rattacher(P);
    expect(phrase()).toContain('Rien n’est encore lu');
    await allerA('Import');
    const lacher = retenue();
    await cliquer('Lire la banque');
    await attendre(() => phrase().includes('en cours'), 'la lecture');
    expect(bouton('Arrêter la lecture')).toBeDefined();
    lacher();
    await attendre(() => ici().includes('Ce que la banque a donné'), 'l’aperçu');
    await allerA('Plan');
    await allerA('Import');
    expect(phrase()).toContain('la lecture suivante attend un geste');
    await changer((b) => (b.validUntil = '2020-01-01T00:00:00Z'));
    expect(phrase()).toContain('est fini');
    await cliquer('Renouveler l’accord');
    expect(app.view).toBe('bank');
    await cliquer('Renouveler l’accord');
    expect(ici()).toContain('Avant d’aller chez');
  });

  it('3. créer le compte sur place, d’un geste ; celui qui porte déjà ce numéro se propose à sa place', async () => {
    await accord();
    const n = alive(app.ledger.accounts).length;
    expect(choix('Livret inventé')).toContain('Créer ce compte dans Tirelire');
    await saisir(champ('Livret inventé'), 'creer');
    await attendre(() => ici().includes('est créé dans Tirelire'), 'le compte créé');
    expect(alive(app.ledger.accounts)).toHaveLength(n + 1);
    const neuf = app.ledger.accounts.find((a) => a.accountNumber === IBAN)!;
    expect(app.banque.reglage!.banks[0]!.links['h-neuf']).toBe(neuf.id);
    expect(champ('Livret inventé').value).toBe(neuf.id);
    expect(ici()).toContain('Solde inconnu');
    await rouvrirLApplication();
    expect(app.banque.reglage!.banks[0]!.links['h-neuf']).toBe(neuf.id);
    app.go('bank');
    await rendu();
    await saisir(champ('Livret inventé'), '');
    await attendre(() => !app.banque.reglage!.banks[0]!.links['h-neuf'], 'le lien ôté');
    await rendu();
    expect(choix('Livret inventé')).not.toContain('Créer ce compte dans Tirelire');
    expect(choix('Livret inventé').filter((c) => c.startsWith('Livret inventé'))).toEqual(['Livret inventé — porte déjà ce numéro']);
  });

  it('4, 6. deux comptes rattachés : « Lire ce compte » ne demande que le sien, puis l’aperçu et « Importer »', async () => {
    await accord();
    await rattacher(P);
    expect(bouton('Lire ce compte')).toBeUndefined();
    await saisir(champ('Livret inventé'), 'creer');
    await attendre(() => tous('main button').filter((b) => t(b) === 'Lire ce compte').length === 2, 'les deux gestes');
    expect(demandes()).toEqual([]);
    await presser(tous<HTMLButtonElement>('main button').filter((b) => t(b) === 'Lire ce compte')[1]!);
    await attendre(() => ici().includes('Ce que la banque a donné'), 'l’aperçu');
    expect(demandes()).toHaveLength(1);
    expect(app.ledger.operations.some((o) => o.label === 'PAIN INVENTE')).toBe(false);
    await geste('Importer 1', 'Import terminé');
  });

  it('5. une carte se dit et prévient ; un accord dont le type n’a pas été gardé s’affiche comme avant', async () => {
    await accord();
    expect(document.querySelector('[data-carte]')).toBeNull();
    await changer((b) => (b.accounts[1].card = true));
    expect(t(document.querySelector('[data-carte]'))).toContain('compter deux fois');
    expect(t(champ('Livret inventé').closest('label'))).toContain('· carte');
  });

  const question = () => document.querySelector('[data-question-comptes]');
  const numeroter = (sauf: string[]) => {
    alive(app.ledger.accounts).forEach((a, i) => sauf.includes(a.id) || app.upsert('accounts', { ...a, accountNumber: `NUM-${100000 + i}` }));
  };

  it('3. le principal seul sans numéro : une question, avant toute création ; la réponse crée l’autre', async () => {
    numeroter([P]);
    const n = alive(app.ledger.accounts).length;
    await accord();
    expect(t(question())).toContain('Votre compte principal n’a pas de numéro');
    expect(alive(app.ledger.accounts)).toHaveLength(n);
    await cliquer('Valider, et créer les autres');
    await attendre(() => ici().includes('Dites quel compte de la banque est'), 'le refus sans réponse');
    await saisir(question()!.querySelector('select')!, 'h-courant');
    await geste('Valider, et créer les autres', 'Créé dans Tirelire et rattaché : « Livret inventé »');
    expect(question()).toBeNull();
    expect(app.ledger.accounts.find((a) => a.id === P)!.accountNumber).toBe('FR7600000000000000000000001');
    expect(champ('M. Inventé').value).toBe(P);
    expect(demandes()).toEqual([]);
  });

  it('[niveau 0] I7 · 3, 6. rattacher et créer d’office, à l’affichage de l’écran, ne fait rien partir et n’importe rien', async () => {
    await accord();
    await allerA('Plan');
    numeroter([]);
    const [partis, operations] = [natifs.length, app.ledger.operations.length];
    app.go('bank');
    await attendre(() => ici().includes('Créés dans Tirelire et rattachés'), 'les comptes créés');
    await new Promise((f) => setTimeout(f, 50));
    await rendu();
    expect(natifs).toHaveLength(partis);
    expect(app.ledger.operations).toHaveLength(operations);
    expect(app.banque.aImporter).toBeUndefined();
  });

  it('3, 7. un accord gardé en XXX : à l’affichage de l’écran, les comptes se créent, et XXX ne se lit nulle part', async () => {
    await accord();
    await changer((b) => b.accounts.forEach((c: any) => { c.currency = 'XXX'; delete c.card; }));
    expect(document.body.textContent).not.toContain('XXX');
    await allerA('Plan');
    numeroter([]);
    app.go('bank');
    await attendre(() => ici().includes('Créés dans Tirelire et rattachés'), 'les comptes créés');
    expect(Object.keys(app.banque.reglage!.banks[0]!.links)).toEqual(['h-courant', 'h-neuf']);
    expect(demandes()).toEqual([]);
    expect(phrase()).toContain('Rien n’est encore lu');
    await rouvrirLApplication();
    app.go('bank');
    await rendu();
    expect(ici()).not.toContain('Créés dans Tirelire');
    expect(app.ledger.accounts.filter((a) => a.accountNumber === IBAN)).toHaveLength(1);
  });
});
