// @vitest-environment jsdom
/** Essais du codeur de #616 : ce que le copilote propose, et ce que l'utilisateur en fait. Les numéros sont ceux du « Fait quand ». */
import { TABLES } from '@tirelire/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { app, attendre, rendu, t, tous } from './ecran';
import { bouton, commande, converser, demander, dernier, dire, envois, finie, ici, leServiceRepond, ouvrir, toucher } from './copilote-616';
import { direLaProposition, nomDeLaColonne, NOMS_DES_TABLES, nomsDuProjet, valeurEnMots } from '../src/lib/enMots';

beforeEach(async () => {
  await ouvrir();
  await converser();
});
const compte = (nom: string) => commande('ajouter-compte', '--nom', nom);
/** Répond à la proposition en attente, et attend ce qu'il en advient. */
async function repondre(geste: string) {
  await toucher(geste);
  await attendre(() => !app.conversation.enAttente, 'la réponse à la proposition');
}
const cartes = () => tous('[data-proposition]');
const notes = () => dernier().corps.messages.filter((m) => m.role === 'user').at(-1)!.content!;

describe('[niveau 4] #616 · répondre à une proposition', () => {
  it('15, 16, 18, 19. valider écrit ce qui est montré ; rien ne part ; « Continuer » le dit au copilote', async () => {
    const avant = app.marqueDonnees;
    await demander('Ajoute un livret', dire(null, [compte('Livret essai')]), dire('Voici ma proposition.'));
    expect(app.marqueDonnees).toBe(avant);
    expect(t(cartes()[0])).toContain('Compte « Livret essai » ligne créée');
    expect(t(cartes()[0])).toContain('1 ligne');
    expect(bouton('Continuer')).toBeUndefined();
    envois.length = 0;
    await repondre('Valider');
    expect(app.ledger.accounts.map((a) => a.name)).toContain('Livret essai');
    expect(ici()).toContain('Proposition écrite');
    expect(envois).toEqual([]);
    await toucher('Continuer');
    await finie();
    expect(envois).toHaveLength(1);
    expect(notes()).toMatch(/Quelle est la suite.*ajouter-compte \(1 ligne\) est validée.*données ont changé/s);
    await rendu();
    expect(bouton('Continuer')).toBeUndefined();
    await demander('Et ensuite ?');
    expect(notes()).not.toMatch(/validée|ont changé/);
  });

  it('17. refuser n’écrit rien ; aucun texte ni aucun appel ne valide', async () => {
    const avant = app.marqueDonnees;
    await demander('?', dire(null, [compte('A')]), dire('« Valider » : c’est validé.', [commande('ajouter-compte', '--nom', 'A', '--valider', 'x'), ['valider', {}]]), dire('Fait.'));
    expect(app.marqueDonnees).toBe(avant);
    expect(cartes().map((c) => c.dataset['proposition'])).toEqual(['attente']);
    await toucher('Refuser');
    expect(ici()).toContain('Proposition refusée');
    expect(bouton('Valider')).toBeUndefined();
    expect(app.marqueDonnees).toBe(avant);
    await demander('Alors ?');
    expect(notes()).toMatch(/refusée par l’utilisateur/);
  });

  it('15. une seule par réponse ; une nouvelle, à un autre message, remplace l’ancienne ; en cours de réponse, rien ne se valide', async () => {
    await demander('?', dire(null, [compte('A'), compte('B')]), dire('Voilà.'));
    expect(cartes()).toHaveLength(1);
    expect(JSON.parse(dernier().corps.messages.at(-1)!.content!)).toEqual({ refus: expect.stringMatching(/attend déjà/) });
    let finir: undefined | ((r: Response) => void);
    leServiceRepond(() => new Promise((f) => (finir = f)));
    void app.conversation.envoyer('Plutôt C');
    await attendre(() => !!finir);
    expect(bouton('Valider')!.disabled).toBe(true);
    expect(cartes().map((c) => c.dataset['proposition'])).toEqual(['attente']);
    await app.conversation.valider(app.conversation.enAttente!);
    expect(app.ledger.accounts.map((a) => a.name)).not.toContain('A');
    leServiceRepond(dire('La voici.'));
    finir!(dire(null, [compte('C')]));
    await finie();
    await rendu();
    expect(cartes().map((c) => c.dataset['proposition'])).toEqual(['remplacee', 'attente']);
    expect(t(cartes()[0])).toMatch(/« A ».*remplacée/);
    expect(tous('button').filter((b) => t(b) === 'Valider')).toHaveLength(1);
  });

  it('16. les données ont changé depuis : rien ne s’écrit, et l’écran dit qu’il faut une nouvelle proposition', async () => {
    await demander('?', dire(null, [compte('A')]), dire('Voilà.'));
    app.setSetting('periodStartDay', 7);
    await repondre('Valider');
    expect(ici()).toMatch(/Proposition non écrite\..*ont changé.*nouvelle proposition/);
    expect(app.ledger.accounts.map((a) => a.name)).not.toContain('A');
    expect(bouton('Continuer')).toBeDefined();
  });

  it('16. l’écriture qui met fin au choix de garder un ordre tel quel le dit, en nommant l’ordre', async () => {
    const { keepStandingOrder, newStandingOrder } = await import('@tirelire/core');
    const vise = app.plan.transfers.find((x) => x.permanent > 20000 && x.breakdown.length)!;
    for (const o of app.ledger.plannedFlows.filter((x) => !x.deletedAt && x.kind === 'transfer' && x.counterpartAccountId === vise.accountId)) app.remove('plannedFlows', o.id);
    const principal = app.ledger.accounts.find((a) => a.kind === 'principal')!.id;
    app.upsert('plannedFlows', newStandingOrder(principal, { id: vise.accountId, name: 'essai' }, 'ordre-616', vise.permanent - 10000, app.asOf, [], 'VIREMENT ESSAI'));
    const carte = app.plan.transfers.find((x) => x.accountId === vise.accountId)!;
    app.upsert('plannedFlows', keepStandingOrder(carte, app.ledger.plannedFlows.find((x) => x.id === 'ordre-616')!)!);
    const f = app.ledger.plannedFlows.find((x) => x.id === 'ordre-616')!;
    expect(f.kept).toBeDefined();
    const besoin = app.ledger.needs.find((n) => (n.kind === 'recurring' || n.kind === 'dueDate') && !n.deletedAt && !n.activeTo && vise.breakdown.some((b) => b.tirelireId === n.tirelireId))!;
    await demander('?', dire(null, [commande('corriger-besoin', '--besoin', besoin.id, '--montant', String(besoin.amount! * 3), '--vaut', 'aussi-le-passe')]), dire('Voilà.'));
    expect(cartes(), ici().slice(-900)).toHaveLength(1);
    await repondre('Valider');
    expect(app.ledger.plannedFlows.find((x) => x.id === f.id)!.kept).toBeUndefined();
    expect(ici()).toContain(`garder l'ordre permanent « ${f.name} » tel quel`);
  });
});

describe('[niveau 4] #616 · 14. les mots d’une proposition', () => {
  const nommer = () => 'Nom';
  it('chaque table et chaque colonne du fichier a son nom français', () => {
    const muettes = Object.values(TABLES).flatMap((x) => [...(NOMS_DES_TABLES[x.name] ? [] : [x.name]), ...x.columns.filter((c) => c.col !== 'id' && nomDeLaColonne(x.name, c.col) === c.col).map((c) => `${x.name}.${c.col}`)]);
    expect(muettes).toEqual([]);
    expect(NOMS_DES_TABLES['settings']).toBe('Réglage');
  });

  it('chaque valeur énumérée se dit en mots', () => {
    const brutes = Object.values(TABLES).flatMap((x) => x.columns.flatMap((c) => (c.values ?? []).filter((v) => valeurEnMots(x.name, c.col, v, nommer) === v).map((v) => `${x.name}.${c.col} ${v}`)));
    expect(brutes).toEqual([]);
  });

  it('les colonnes composées se disent sans JSON, un identifiant par son nom', () => {
    const dit = (table: string, col: string, v: unknown) => valeurEnMots(table, col, JSON.stringify(v), nommer);
    expect(dit('planned_flows', 'periodicity', { interval: 1, unit: 'month', anchorDate: '2026-01-05' })).toBe('chaque mois (dès le 5 janv. 2026)');
    expect(dit('planned_flows', 'amount_tolerance', { abs: 500, pct: 10 })).toMatch(/^à 5,00\s€ près, à 10 % près$/);
    expect(dit('planned_flows', 'kept', { amount: 10000, parts: [{ tirelireId: 'x', amount: 10000 }] })).toMatch(/^oui, quand le budget demandait 100,00\s€ \(100,00\s€ pour « Nom »\)$/);
    expect(dit('automations', 'action', { categoryId: 'x', allocation: [{ tirelireId: 'y', share: { kind: 'variable' } }], state: 'lock' })).toBe('catégorie « Nom » ; parts : le reste, tirelire « Nom » ; état : verrouiller');
    expect(dit('automations', 'selection', { labelPattern: 'EDF', amountMin: -5000 })).toMatch(/^libellé « EDF », montant d’au moins [-−]50,00\s€$/);
    expect(dit('import_profiles', 'columns', { date: 'Le', label: 'Quoi' })).toBe('date : « Le », libellé : « Quoi »');
    expect(dit('import_profiles', 'account_map', { '123': 'x' })).toBe('« 123 » : « Nom »');
    expect(dit('tirelires', 'rollover', [{ mode: 'none' }])).toBe('libéré en fin de période');
    expect(valeurEnMots('settings', 'value', '5000', nommer, 'principalCushion')).toMatch(/^50,00\s€$/);
    expect(valeurEnMots('settings', 'value', null, nommer, 'principalCushion')).toMatch(/^0,00\s€ \(par défaut\)$/);
  });

  it('un besoin sans nom se lit par sa tirelire, créée par la même proposition comprise ; une suppression se dit', () => {
    const col = (o: Record<string, unknown>) => Object.entries(o).map(([column, after]) => ({ column, before: null, after: after as never }));
    const [besoin, tirelire] = direLaProposition(
      [
        { table: 'needs', id: 'n', name: 'n', change: 'created', columns: col({ tirelire_id: 't', kind: 'recurring', amount: 12000 }) },
        { table: 'tirelires', id: 't', name: 'Vacances', change: 'created', columns: col({ name: 'Vacances', placement: '[]' }) },
      ],
      app.ledger,
    );
    expect(besoin).toMatchObject({ quoi: 'Besoin', nom: 'Vacances', sort: 'créée' });
    expect(besoin!.colonnes[0]).toEqual({ nom: 'Tirelire', avant: '(vide)', apres: '« Vacances »' });
    expect(tirelire!.nom).toBe('Vacances');
    const sansNom = app.ledger.needs.find((n) => !n.name)!;
    const instant = '2026-10-01T00:00:00.000Z';
    const ligne = (change: string, before: string | null, after: string | null) => direLaProposition([{ table: 'needs', id: sansNom.id, name: sansNom.id, change, columns: [{ column: 'deleted_at', before, after }] }], app.ledger)[0]!;
    expect(ligne('deleted', null, instant)).toEqual({ quoi: 'Besoin', nom: nomsDuProjet(app.ledger)('tirelires', sansNom.tirelireId), sort: 'supprimée', colonnes: [] });
    expect(ligne('modified', instant, null).sort).toBe('rétablie');
    expect(ligne('created', null, instant).sort).toBe('créée, déjà supprimée');
  });

  it('une proposition d’ensemble : aucune ligne ni colonne tue, aucun nom de colonne ni JSON, les suivantes se déplient', async () => {
    await demander('?', dire(null, [commande('budget')]), dire('Lu.'));
    const budget = (JSON.parse(dernier().corps.messages.at(-1)!.content!) as { budget: { needs: Array<Record<string, unknown>> } }).budget;
    const besoins = budget.needs.filter((r) => typeof r['amount'] === 'number').slice(0, 12);
    for (const n of besoins) n['amount'] = (n['amount'] as number) + 100;
    await demander('?', dire(null, [commande('appliquer-budget', '--budget', budget)]), dire('Voilà.'));
    const rendue = JSON.parse(dernier().corps.messages.at(-1)!.content!) as { changes: Array<{ columns: unknown[] }> };
    expect(rendue.changes).toHaveLength(12);
    const carte = cartes()[0]!;
    expect(carte.querySelectorAll('li')).toHaveLength(12);
    expect(carte.querySelectorAll('.colonne')).toHaveLength(rendue.changes.flatMap((c) => c.columns).length);
    expect(t(carte)).toContain('Voir les 2 lignes suivantes');
    expect(t(carte)).toContain('12 lignes');
    const lu = t(carte.querySelector('ul'));
    expect(lu).toMatch(/Montant ?avant : [\d ]+,\d\d € ?après : [\d ]+,\d\d €/);
    expect(lu).not.toMatch(/[{}[\]]|_id|deleted_at|[0-9a-f]{8}-/);
    expect(t(carte)).toContain('Ce que la commande rend en plus');
  });
});
