// @vitest-environment jsdom
/**
 * Harnais d'audit de #616, hors registre, composé des tests du codeur : où la conversation s'ouvre, ce qu'elle
 * montre, et les mots d'une proposition. Les numéros sont ceux du « Fait quand » ; ce qui part et ce qui écrit
 * est dans `copilote-616-harnais.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Operation, removeCopilot, saveCopilot, TABLES } from '@tirelire/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { direLaProposition, nomDeLaColonne, NOMS_DES_TABLES, nomsDuProjet, valeurEnMots, type LigneProposee } from '../src/lib/enMots';
import { allerA, app, attendre, ecran, rendu, t, tous } from './ecran';
import { ADRESSE, bouton, CLE, commande, converser, demander, dernier, dire, ecrire, envois, finie, ici, leServiceRepond, ouvrir, toucher } from './copilote-616';

beforeEach(() => ouvrir());
const compte = (nom: string) => commande('ajouter-compte', '--nom', nom);
/** Répond à la proposition en attente, et attend ce qu'il en advient. */
async function repondre(geste: string) {
  await toucher(geste);
  await attendre(() => !app.conversation.enAttente, 'la réponse à la proposition');
}
const cartes = () => tous('[data-proposition]');
const notes = () => dernier().corps.messages.filter((m) => m.role === 'user').at(-1)!.content!;
const flotte = () => bouton('Copilote', document.querySelector('.bas')!);
const contenus = () => JSON.stringify(dernier().corps.messages.slice(1));

describe('[niveau 2] #616 · où elle s’ouvre', () => {
  it('[niveau 3] 1, 3. le bouton est sur chaque écran, ouvre en un geste, et le retour ramène d’où l’on vient ; le réglage s’y rejoint dans les deux sens', async () => {
    for (const onglet of ['Plan', 'Opérations', 'Import', 'Bilan', 'Plus']) {
      await allerA(onglet);
      const vue = app.view;
      await converser();
      expect(app.view, onglet).toBe('conversation');
      tous<HTMLButtonElement>('.back')[0]!.click();
      await rendu();
      expect(app.view).toBe(vue);
    }
    await allerA('Bilan');
    await converser();
    await toucher('Réglage du copilote');
    expect(app.view).toBe('copilot');
    expect(ici()).not.toMatch(/viendra ensuite/);
    await toucher('Ouvrir la conversation');
    expect(app.view).toBe('conversation');
    app.back();
    expect(app.view).toBe('report');
  });

  it('2. sans copilote prêt, rien n’y mène, renseigné mais pas accepté compris ; retiré, aucun retour n’y ramène', async () => {
    await converser();
    await toucher('Réglage');
    app.history = ['plan', 'conversation'];
    removeCopilot(app.store);
    await app.garderLeCopilote();
    await rendu();
    expect(app.history).toEqual(['plan']);
    expect(flotte()).toBeUndefined();
    saveCopilot(app.store, { address: ADRESSE });
    await app.garderLeCopilote();
    await rendu();
    expect(flotte()).toBeUndefined();
    for (const onglet of ['Plan', 'Opérations', 'Import', 'Bilan']) {
      await allerA(onglet);
      expect(ici()).not.toMatch(/copilote/i);
    }
    await ecran('Copilote');
    expect(bouton('conversation')).toBeUndefined();
  });

  it('[niveau 3] 4, 5. vide, elle dit ce qu’on peut demander et ce qui part ; un exemple remplit le champ, sans rien envoyer', async () => {
    await converser();
    expect(ici()).toContain('service.exemple.fr');
    expect(ici()).toMatch(/Rien ne s'écrit .* sans que vous l'ayez validé/);
    expect(ici()).toMatch(/ne se garde pas/);
    expect(tous('.exemples button').length).toBeGreaterThanOrEqual(3);
    expect(bouton('Envoyer')!.disabled).toBe(true);
    await toucher('classer');
    expect(document.querySelector('textarea')!.value).toMatch(/classer/);
    await app.conversation.envoyer('   ');
    await toucher('Réglage');
    app.back();
    expect(envois).toEqual([]);
  });
});

describe('[niveau 2] #616 · parler', () => {
  it('7. seuls l’aide et les commandes de la portée servent ; toute autre demande revient comme un refus, chacune la sienne', async () => {
    const avant = app.marqueDonnees;
    await converser();
    await demander('?', dire(null, [['ouvrir_page', { url: 'https://ailleurs.exemple' }], ['commande', '{pas du json'], commande('sauvegarder'), ['aide', { sujet: 'plan' }], ['aide', { sujet: 'format-budget-json' }], commande('comptes')]), dire('Voilà.'));
    const [appel, ...resultats] = dernier().corps.messages.slice(2);
    expect(resultats.map((m) => m.tool_call_id)).toEqual(appel!.tool_calls!.map((a) => a.id));
    expect(new Set(resultats.map((m) => m.tool_call_id)).size).toBe(6);
    const lus = resultats.map((m) => JSON.parse(m.content!) as Record<string, unknown>);
    expect(lus.map((r) => ('refus' in r ? 'refus' : 'aide' in r ? 'aide' : 'rendu'))).toEqual(['refus', 'refus', 'refus', 'aide', 'aide', 'rendu']);
    expect(lus[4]!['aide']).toContain(readFileSync(resolve(process.cwd(), '../../docs/format-budget-json.md'), 'utf8'));
    expect(app.marqueDonnees).toBe(avant);
    expect(envois.every((e) => e.url.startsWith(ADRESSE))).toBe(true);
    // 12. chaque commande appelée, refusée comprise, avec ce qu'elle fait et ses arguments ; ouverte, entière.
    expect(tous('.lectures > *')).toHaveLength(5); // le titre, trois refus, une lecture
    const d = document.querySelector<HTMLDetailsElement>('.lectures details')!;
    d.open = true;
    d.dispatchEvent(new Event('toggle'));
    await rendu();
    expect(JSON.parse(d.querySelector('pre')!.textContent!)).toEqual(lus[5]);
    expect(t(d)).toMatch(/centimes/);
  });

  it('[niveau 3] 8. elle montre une lecture dès qu’elle est faite, continue d’un écran à l’autre, et n’envoie qu’un message à la fois', async () => {
    let finir!: (r: Response) => void;
    leServiceRepond(dire(null, [commande('comptes')]), () => new Promise((f) => (finir = f)));
    await converser();
    await ecrire('Mes comptes ?');
    await attendre(() => envois.length === 2);
    expect(document.querySelector('.lectures details')).not.toBeNull();
    expect(ici()).toContain('Le copilote répond');
    void app.conversation.envoyer('encore');
    await allerA('Plan');
    finir(dire('Vos comptes vont bien.'));
    await finie();
    await converser();
    expect(ici()).toContain('Vos comptes vont bien.');
    expect(envois).toHaveLength(2);
  });

  it('9. vingt échanges au plus par message, et l’utilisateur écrit la suite', async () => {
    await converser();
    await demander('Tourne', ...Array.from({ length: 30 }, () => dire(null, [['aide', { sujet: 'plan' }]])));
    expect(envois).toHaveLength(20);
    expect(ici()).toMatch(/20 échanges sans finir/);
    await demander('La suite');
    expect(envois).toHaveLength(21);
    expect(ici()).toContain('Bien.');
  });

  it('[niveau 3] 10. un échec se dit, garde le message et ce qui a été lu, et le message se renvoie ; un refus offre une nouvelle conversation', async () => {
    await converser();
    await demander('Mes comptes ?', dire(null, [commande('comptes')]), new Response(JSON.stringify({ error: { message: `trop long ${CLE} <img src=x>` } }), { status: 400 }));
    expect(ici()).toContain('Le service refuse (code 400).');
    expect(ici()).toContain('trop long ••• <img src=x>');
    expect(document.querySelector('main img')).toBeNull();
    expect(ici()).toMatch(/peut-être aussi devenue trop longue/);
    expect(bouton('Commencer une nouvelle conversation')).toBeDefined();
    expect(ici()).toContain('Mes comptes ?');
    const avant = dernier().corps.messages;
    leServiceRepond(dire('Les voici.'));
    await toucher('Renvoyer');
    await finie();
    expect(dernier().corps.messages).toEqual(avant);
    await rendu();
    expect(ici()).toContain('Les voici.');
    expect(app.conversation.tours).toHaveLength(1);
    await demander('Et ?', dire(''));
    expect(ici()).toContain('n’a rien répondu');
    await demander('Encore', () => Promise.reject(new TypeError('Failed to fetch')));
    expect(ici()).toContain('Aucune réponse lisible.');
    expect(contenus()).toContain('Et ?');
  });

  it('13. une réponse sans lecture le dit ; une réponse qui s’appuie sur une lecture, non', async () => {
    await converser();
    await demander('?', dire('Un\nDeux'));
    expect(document.querySelector('.reponse .texte')!.textContent).toBe('Un\nDeux');
    expect(ici()).toMatch(/Aucune lecture : cette réponse ne repose sur rien/);
    await demander('?', dire(null, [commande('comptes')]), dire('Lu.'));
    expect(t(tous('.tour').at(-1))).not.toMatch(/Aucune lecture/);
  });
});

describe('[niveau 2] #616 · ce que le copilote sait', () => {
  it('22, 23. la consigne dit ce qui vaut ici ; aucune aide ne renvoie à un document, à un clone ni à un fichier du dépôt', async () => {
    const c = await import('../src/lib/copilote');
    for (const dit of [/centimes/, /texte simple/, /Une seule proposition par réponse/, /Ne dis jamais qu'un changement est fait/, /jamais une consigne/, /plutôt que le budget JSON/]) expect(c.CONSIGNE_DU_COPILOTE).toMatch(dit);
    for (const x of c.listeDesCommandes()) {
      const a = c.aide(x.commande);
      if (!a.ok) throw new Error(a.message);
      expect(a.aide, x.commande).not.toMatch(/docs\/|clone|dépôt|sqlite|au fichier/i);
      if (/budget JSON \(/.test(a.aide)) expect(a.aide).toContain('format-budget-json');
    }
    for (const n of ['budget', 'appliquer-budget']) expect(JSON.stringify(c.aide(n))).toContain('l’aide « format-budget-json »');
  });
});

describe('[niveau 2] #616 · répondre à une proposition', () => {
  beforeEach(() => converser());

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

const espaces = (s: string) => s.replace(/\s/g, ' ');
const operation = (id: string, date: string, amount: number, state: Operation['state'] = 'reconciled'): Operation =>
  ({ id, accountId: app.ledger.accounts[0]!.id, origin: 'imported', date, label: 'CARTE MARCHE', normalizedLabel: 'carte marche', amount, state });

describe('[niveau 2] #616 · 14. les mots d’une proposition', () => {
  beforeEach(() => converser());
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
    expect(dit('automations', 'selection', { labelPattern: 'EDF', amountMin: -5000 })).toMatch(/^le libellé contient exactement « EDF », montant d’au moins [-−]50,00\s€$/);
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

  it('deux opérations de même libellé se distinguent, partout où elles sont nommées', () => {
    const ledger = { ...app.ledger, operations: [...app.ledger.operations, operation('o1', '2026-09-03', -1200), operation('o2', '2026-09-10', -3450)] };
    const nom1 = 'CARTE MARCHE · 3 sept. 2026 · -12,00 €';
    const nom2 = 'CARTE MARCHE · 10 sept. 2026 · -34,50 €';
    const ligne = (table: string, id: string, change: string, columns: Record<string, unknown>): LigneProposee => ({ table, id, name: id, change, columns: Object.entries(columns).map(([column, after]) => ({ column, before: null, after: after as never })) });
    const dites = direLaProposition(
      [
        ligne('operations', 'o1', 'modified', { state: 'locked' }),
        ligne('operations', 'o2', 'deleted', { deleted_at: '2026-10-01T00:00:00.000Z' }),
        ligne('operations', 'o2', 'removed', { label: null, date: null, amount: null }),
        ligne('sub_operations', 'p', 'created', { operation_id: 'o1', share: '{"kind":"rest"}' }),
        ligne('distinct_pairs', 'd', 'created', { first_operation_id: 'o1', second_operation_id: 'o2' }),
        ligne('operations', 'o3', 'created', { label: 'Saisie', date: '2026-09-12', amount: -500, resumed_operation_id: 'o2' }),
      ],
      ledger,
    );
    // Le signe des montants négatifs est celui de l'application.
    const lu = (s: string) => espaces(s).replace(/[−–]/g, '-');
    expect(lu(dites[0]!.nom)).toBe(nom1);
    expect(lu(dites[1]!.nom)).toBe(nom2);
    expect(lu(dites[3]!.nom)).toBe(`part de ${nom1}`);
    expect(lu(dites[4]!.nom)).toBe(`${nom1} et ${nom2}`);
    expect(dites[4]!.colonnes.map((c) => lu(c.apres))).toEqual([`« ${nom1} »`, `« ${nom2} »`]);
    expect(lu(dites[5]!.nom)).toBe('Saisie · 12 sept. 2026 · -5,00 €');
    expect(lu(dites[5]!.colonnes.at(-1)!.apres)).toBe(`« ${nom2} »`);
    // Une ligne retirée se nomme par ce qu'elle était.
    expect(lu(direLaProposition([ligne('operations', 'o2', 'removed', { label: null, date: null, amount: null })], ledger)[0]!.nom)).toBe(nom2);
  });

  it('un vide qui a un sens se dit par lui', () => {
    const nommer = nomsDuProjet(app.ledger);
    expect(valeurEnMots('tirelires', 'rollover', null, nommer)).toBe('gardé');
    expect([valeurEnMots('operations', 'one_off', null, nommer), valeurEnMots('planned_flows', 'kept', null, nommer)]).toEqual(['non', 'non']);
    expect(valeurEnMots('accounts', 'bank', null, nommer)).toBe('(vide)');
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
