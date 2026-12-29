/** Tests du codeur de #1012 : la lecture des automatismes, le geste du rang et leurs commandes. Données inventées (D84). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  alive, automationsByRank, emptyLedger, exampleLedger, JOUR_DE_L_EXEMPLE, LedgerStore, LEDGER_KEYS, moveAutomation, normalizeLabel, readAutomations, writeEcriture,
  type Automation, type Ledger, type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();

const op = (id: string, date: string, label: string, plus: Partial<Operation> = {}): Operation => ({ id, accountId: 'c', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: -1000, state: 'untreated', ...plus });
const auto = (id: string, rank: string, motif: string, action: Automation['action'], plus: Partial<Automation> = {}): Automation => ({ id, rank, selection: { labelPattern: motif }, action, ...plus });

function fabrique(automations: Automation[], operations: Operation[] = []): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'c', name: 'Compte inventé', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' });
  l.tirelires.push({ id: 't', name: 'Vie courante', accountId: 'c' } as never);
  l.categories.push({ id: 'courses', name: 'Courses', nature: 'expense', tirelireId: 't' }, { id: 'loisirs', name: 'Loisirs', nature: 'expense' });
  l.automations.push(...automations);
  l.operations.push(...operations);
  return l;
}

describe('[niveau 4] #1012 · la lecture', () => {
  it('« Chaque automatisme se lit en clair » : rang, phrases, validité, ce qu’il pose', () => {
    const l = fabrique([
      auto('a', 'm', 'BOULANGERIE', { categoryId: 'courses', state: 'reconcile' }, { validFrom: '2026-01-01', validTo: '2026-12-31' }),
      auto('b', 'h', 'X{2}', { allocation: [{ categoryId: 'loisirs', share: { kind: 'fixed', amount: -500 } }, { categoryId: 'disparue', share: { kind: 'percent', pct: 40 } }, { tirelireId: 't', share: { kind: 'variable' } }], oneOff: false }, { name: 'Partage' }),
      auto('c', 'd', 'RIEN', { state: 'none' }),
    ]);
    const [a, b, c] = readAutomations(l);
    expect([a!.rank, a!.title, a!.validity, a!.effect]).toEqual([1, 'Le libellé contient « BOULANGERIE »', 'Valable à partir du 01/01/2026 jusqu’au 31/12/2026', 'catégorie « Courses » · tirelire « Vie courante » (de la catégorie) · Classer']);
    expect(b!.title).toBe('Partage');
    expect(b!.selection).toContain('expression régulière « X{2} »');
    expect(b!.effect.replace(/\s/g, ' ')).toBe('en parts : catégorie « Loisirs », −5,00 € ; catégorie supprimée, 40 % ; tirelire « Vie courante », le reste · pas une dépense ponctuelle');
    expect(c!.effect).toBe('rien');
  });

  it('« Avec les opérations qu’il classe » : classées, verrouillées, recouvertes ; un automatisme qui ne pose rien ne compte rien', () => {
    const l = fabrique(
      [auto('haut', 'm', 'ABC', { categoryId: 'loisirs' }), auto('bas', 'h', 'ABC', { categoryId: 'courses' }), auto('etat', 'f', 'ABC', { state: 'reconcile' }), auto('muet', 'd', 'ABC', {})],
      [op('1', '2026-02-01', 'ABC un'), op('2', '2026-03-01', 'ABC deux'), op('3', '2026-03-02', 'ABC trois', { state: 'locked' }), op('4', '2026-03-02', 'ZZZ'), op('5', '2026-03-03', 'ABC supprimée', { deletedAt: 'x' })],
    );
    expect(readAutomations(l).map((r) => [r.automation.id, r.classified.map((o) => o.operationId), r.lockedRetained, r.overridden])).toEqual([
      ['haut', ['2', '1'], 1, 0],
      ['bas', [], 1, 2],
      ['etat', ['2', '1'], 1, 0],
      ['muet', [], 0, 0],
    ]);
  });

  it('sur l’exemple, chaque automatisme se lit sans expression régulière et la lecture n’écrit rien', () => {
    const l = exampleLedger();
    const avant = JSON.stringify(l);
    const lus = readAutomations(l);
    expect(lus.length).toBe(alive(l.automations).length);
    expect(lus.length).toBeGreaterThan(0);
    for (const r of lus) expect(r.selection).not.toContain('expression régulière');
    expect(JSON.stringify(l)).toBe(avant);
  });
});

describe('[niveau 4] #1012 · « Le rang se change »', () => {
  const trois = (rangs: [string, string, string]) =>
    fabrique(
      [auto('a', rangs[0], 'ABC', { categoryId: 'courses' }), auto('b', rangs[1], 'ABC', { categoryId: 'loisirs' }), auto('c', rangs[2], 'ABC', { oneOff: true })],
      [op('1', '2026-02-01', 'ABC'), op('2', '2026-02-02', 'ABC', { state: 'locked' })],
    );

  it('aperçu puis écriture de ce qu’il montre, une seule clé récrite', () => {
    const l = trois(['m', 'h', 'd']);
    const avant = JSON.stringify(l);
    const r = moveAutomation(l, 'b', 1);
    if (!r.ok) throw new Error(r.message);
    expect(JSON.stringify(l)).toBe(avant);
    expect(r.ecriture.automations!.map((a) => a.id)).toEqual(['b']);
    expect(r.changes.map((c) => c.operationId)).toEqual(['1']);
    expect(r.changes[0]!.after.parts[0]!.categoryId).toBe('loisirs');
    expect(r.ecriture.operations.map((o) => o.id)).toEqual(['1']);
    expect(automationsByRank({ ...l, automations: l.automations.map((a) => r.ecriture.automations!.find((x) => x.id === a.id) ?? a) }).map((a) => a.id)).toEqual(['b', 'a', 'c']);
  });

  it('le même rang ne s’écrit pas ; inconnu ou hors bornes : refusé', () => {
    const l = trois(['m', 'h', 'd']);
    const meme = moveAutomation(l, 'a', 1);
    expect(meme.ok && meme.message).toBe('Cet automatisme est déjà au rang 1.');
    expect(meme.ok && meme.ecriture.automations).toBeUndefined();
    for (const [id, rang] of [['z', 1], ['a', 0], ['a', 4], ['a', 1.5]] as const) expect(moveAutomation(l, id, rang).ok).toBe(false);
  });

  it('des clés égales : la liste demandée est obtenue, avec le moins d’écritures', () => {
    for (const rangs of [['h', 'h', 'h'], ['m', 'h', 'h'], ['h', 'h', 'd']] as Array<[string, string, string]>) {
      const l = trois(rangs);
      const ids = automationsByRank(l).map((a) => a.id);
      for (const id of ids)
        for (let rang = 1; rang <= 3; rang++) {
          const r = moveAutomation(l, id, rang);
          if (!r.ok || r.message) continue;
          const voulu = ids.filter((x) => x !== id);
          voulu.splice(rang - 1, 0, id);
          const apres = l.automations.map((a) => r.ecriture.automations!.find((x) => x.id === a.id) ?? a);
          expect(automationsByRank({ ...l, automations: apres }).map((a) => a.id), `${rangs} ${id} ${rang}`).toEqual(voulu);
          expect(r.ecriture.automations!.length).toBeLessThan(3);
        }
    }
  });
});

describe('[niveau 4] #1012 · « La ligne de commande »', () => {
  it('rend les phrases, les nombres et l’aperçu de l’écran, et n’écrit qu’une fois validée', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL });
    const l = exampleLedger();
    for (const k of LEDGER_KEYS) for (const row of l[k]) s.upsert(k, row as never);
    s.upsert('automations', auto('essai', '0z', 'CARTE', { categoryId: 'cat-courses' }));
    const chemin = join(mkdtempSync(join(tmpdir(), 't1012-')), 'b.sqlite');
    const octets = s.export();
    writeFileSync(chemin, octets);
    const jouer = async (args: string[], attendu = 0) => {
      let sortie = '';
      let erreur = '';
      const code = await executer([...args, '--date', JOUR_DE_L_EXEMPLE], { cwd: tmpdir(), sortie: (t) => void (sortie += t), erreur: (t) => void (erreur += t) });
      expect(code, erreur).toBe(attendu);
      return attendu ? erreur : JSON.parse(sortie);
    };
    const ecran = readAutomations(s.load());
    const lu = await jouer(['automatismes', chemin]);
    expect(lu.automations.map((a: any) => [a.automationId, a.rank, a.says.effect, a.classified, a.lockedRetained, a.overridden])).toEqual(ecran.map((r) => [r.automation.id, r.rank, r.effect, r.classified.length, r.lockedRetained, r.overridden]));
    const un = await jouer(['automatismes', chemin, '--automatisme', 'essai']);
    expect(un.automations).toHaveLength(1);
    expect(un.automations[0].operations).toHaveLength(un.automations[0].classified);
    await jouer(['automatismes', chemin, '--automatisme', 'z'], 1);
    const args = ['rang-automatisme', chemin, '--automatisme', 'essai', '--rang', '1'];
    const p = await jouer(args);
    const r = moveAutomation(s.load(), 'essai', 1);
    if (!r.ok) throw new Error(r.message);
    expect(p.count).toBe(r.changes.length);
    expect(p.preview).toMatchObject(JSON.parse(JSON.stringify(r.changes)));
    expect(Buffer.compare(readFileSync(chemin), Buffer.from(octets))).toBe(0);
    await jouer([...args, '--valider', p.proposal]);
    writeEcriture(s, r.ecriture);
    const ecrit = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
    const lire = (x: Ledger) => [x.operations, x.subOperations.map(({ deletedAt, ...y }) => ({ ...y, retiree: !!deletedAt })), automationsByRank(x).map((a) => [a.id, a.rank])];
    expect(lire(ecrit.load())).toEqual(lire(s.load()));
    expect((await jouer(args)).message).toBe('Cet automatisme est déjà au rang 1.');
    await jouer(['rang-automatisme', chemin, '--automatisme', 'essai', '--rang', '99'], 1);
  });
});
