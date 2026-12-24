// @vitest-environment jsdom
/** Tests du codeur de #616, second tour : une opération nommée sans ambiguïté, un vide qui a un sens, et les jeux de données (#299). Données inventées (D84). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Operation } from '@tirelire/core';
import { app, attendre, rendu, t } from './ecran';
import { bouton, commande, converser, demander, dire, ecrire, envois, finie, leServiceRepond, ouvrir, preparer, toucher } from './copilote-616';
import { direLaProposition, nomsDuProjet, valeurEnMots, type LigneProposee } from '../src/lib/enMots';

beforeEach(() => ouvrir());

const espaces = (s: string) => s.replace(/\s/g, ' ');
const operation = (id: string, date: string, amount: number, state: Operation['state'] = 'reconciled'): Operation =>
  ({ id, accountId: app.ledger.accounts[0]!.id, origin: 'imported', date, label: 'CARTE MARCHE', normalizedLabel: 'carte marche', amount, state });

describe('[niveau 4] #616, tour 2 · les mots', () => {
  it('14 · deux opérations de même libellé se distinguent, partout où elles sont nommées', () => {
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

  it('14 · un vide qui a un sens se dit par lui', () => {
    const nommer = nomsDuProjet(app.ledger);
    expect(valeurEnMots('tirelires', 'rollover', null, nommer)).toBe('gardé');
    expect([valeurEnMots('operations', 'one_off', null, nommer), valeurEnMots('planned_flows', 'kept', null, nommer)]).toEqual(['non', 'non']);
    expect(valeurEnMots('accounts', 'bank', null, nommer)).toBe('(vide)');
  });
});

describe('[niveau 4] #616, tour 2 · plusieurs jeux de données (#299)', () => {
  it('8, 21 · ouvrir un autre jeu interrompt et efface, même si l’autre a le même copilote ; la conversation y repart, et s’y interrompt encore', async () => {
    const attente = () => new Promise<Response>(() => undefined);
    const premier = app.jeu;
    await converser();
    await demander('Bonjour', dire(null, [commande('comptes')]), dire('Lu.'));
    expect(app.conversation.tours).toHaveLength(1);
    leServiceRepond(attente);
    await ecrire('Et ensuite ?');
    await attendre(() => envois.length === 3, 'le troisième échange');
    const { signal } = envois.at(-1)!.init;
    await app.creerJeu({ nom: 'Second', nomDuSeul: 'Premier' });
    expect([signal!.aborted, app.conversation.enCours, app.conversation.tours.length, app.copilotePret]).toEqual([true, undefined, 0, false]);
    // Le même service, dans le second jeu.
    await preparer();
    await converser();
    leServiceRepond(attente);
    await ecrire('Bonjour encore');
    await attendre(() => envois.length === 4, 'l’échange du second jeu');
    expect(JSON.stringify(envois.at(-1)!.corps.messages)).not.toContain('Et ensuite');
    await app.ouvrirJeu(premier);
    await rendu();
    expect([envois.at(-1)!.init.signal!.aborted, app.jeu, app.conversation.tours.length, app.copilotePret, envois.length]).toEqual([true, premier, 0, true, 4]);
  });
});
