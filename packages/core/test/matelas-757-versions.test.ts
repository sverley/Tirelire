/** Tests du codeur de #757 : ce que couvre chaque version d'un matelas révisé, à l'écran Tirelires et par la ligne de commande. Foyer inventé (D84). */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { bufferCharges, emptyLedger, LedgerStore } from '../src/index.js';

const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });

/** L'eau, puis la redevance qui la remplace en mai ; un matelas de janvier à avril, révisé à partir de mai. */
function foyer() {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte', kind: 'principal', openingBalance: 300000, openingDate: '2026-01-01' });
  l.tirelires.push({ id: 'ch', name: 'Charges', placement: [], openingBalances: [], openingDate: '2026-01-01' });
  l.needs.push(
    { id: 'eau', tirelireId: 'ch', kind: 'dueDate', name: 'Eau', amount: 60000, periodicity: M(12, '2026-04-20'), priority: 10, activeTo: '2026-04-30' },
    { id: 'red', tirelireId: 'ch', kind: 'dueDate', name: 'Redevance', amount: 30000, periodicity: M(12, '2027-04-20'), priority: 10, activeFrom: '2026-05-01' },
    { id: 'm1', tirelireId: 'ch', kind: 'buffer', amount: 12000, periodicity: M(12, '2026-01-01'), priority: 15, activeTo: '2026-04-30' },
    { id: 'm2', tirelireId: 'ch', kind: 'buffer', amount: 24000, periodicity: M(12, '2026-01-01'), priority: 15, activeFrom: '2026-05-01' },
  );
  l.plannedFlows.push({ id: 'ass', name: 'Assurance', kind: 'fixedCharge', amount: -4000, accountId: 'acc-principal', periodicity: M(1, '2026-01-08'), dateWindowDays: 5, bufferTirelireId: 'ch' });
  return l;
}

describe('[niveau 4] #757 · 1 — chaque version d’un matelas dit ce qu’elle couvre', () => {
  it.each(['2026-04-10', '2026-06-10'])('lu le %s : la première l’eau, la suivante la redevance, et l’assurance pour les deux', async (jour) => {
    const l = foyer();
    const noms = (id: string) => bufferCharges(l, l.needs.find((n) => n.id === id)!, jour).map((c) => c.name);
    expect([noms('m1'), noms('m2'), noms('eau')]).toEqual([['Eau', 'Assurance'], ['Redevance', 'Assurance'], []]);

    const depot = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'a' });
    for (const cle of ['accounts', 'tirelires', 'needs', 'plannedFlows'] as const) for (const row of l[cle]) depot.upsert(cle, row as never);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-757-'));
    writeFileSync(join(dossier, 'b.sqlite'), depot.export());
    let sortie = '';
    expect(await executer(['tirelires', join(dossier, 'b.sqlite'), '--date', jour, '--etats', 'active,upcoming,closed'], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (sortie += t) }), sortie).toBe(0);
    const lus = JSON.parse(sortie).shelves.flatMap((r: any) => r.tirelires ?? r.cards ?? []).flatMap((c: any) => c.needs).filter((n: any) => n.kind === 'buffer');
    expect(Object.fromEntries(lus.map((n: any) => [n.needId, n.charges.map((c: any) => c.name)]))).toEqual({ m1: noms('m1'), m2: noms('m2') });
  });
});
