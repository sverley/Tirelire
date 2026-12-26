// Harnais d'audit de #611 (I3, U9) : la lecture côté application.
// Pour `parcours-u9-611-harnais.test.mjs` (#611) : ce que les écrans de l'application tirent d'un fichier, par les fonctions du
// cœur qu'ils appellent, à la date de lecture donnée. Lancé à part, avec la lecture des sources TypeScript du cœur.
//   node … parcours-u9-611-ecrans.mjs <fichier.sqlite> <AAAA-MM-JJ> <périodes du bilan>
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  LedgerStore, accountBalance, alive, budgetPeriodContaining, computePlan, indexLedger, lastPeriods, periodReadingDate,
  readBudgetComparison, readDurationTotals, tirelireBalance,
} from '../../packages/core/src/index.ts';

const [fichier, today, periodes] = process.argv.slice(2);
const initSqlJs = createRequire(new URL('../../packages/core/package.json', import.meta.url))('sql.js');
const store = await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: readFileSync(fichier), verifier: true });
const ledger = store.load();
store.close();
const periods = lastPeriods(ledger, today, Number(periodes));
const periode = budgetPeriodContaining(today, ledger.settings.periodStartDay);
const plan = computePlan(ledger, periodReadingDate(periode, today), today);
const index = indexLedger(ledger);
process.stdout.write(JSON.stringify({
  comptes: alive(ledger.accounts).map((a) => [a.name, accountBalance(a, ledger, today)]),
  tirelires: alive(ledger.tirelires).map((t) => [t.name, tirelireBalance(t, index, today)]),
  plan: plan.totals,
  ordres: plan.transfers.filter((t) => t.bankOrder).map((t) => [ledger.accounts.find((a) => a.id === t.accountId).name, t.bankOrder.amount]),
  bilan: readDurationTotals(ledger, periods, today).total,
  categories: readBudgetComparison(ledger, periods, periods.length, today).lines
    .filter((l) => l.review.categoryId)
    .map((l) => [l.review.name, l.review.periods.map((p) => p.spent)]),
}));
