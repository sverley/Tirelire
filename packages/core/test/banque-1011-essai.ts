/** Ce que partagent les harnais de #1011 : lire la banque simulée sur un geste, puis à l'ouverture, comme le fait l'application. Tout y est inventé (D84). */
import {
  JOUR_DE_L_EXEMPLE, LedgerStore, acceptBank, bankAccountRead, bankOpeningPlan, bankOpeningView, importBankOpening, noteBankImported, noteBankReading, noteBankReadingStart, readBankAccounts,
} from '../src/index.js';
import { accorder, decor, lireEtImporter, MAINTENANT, plan } from './banque-1000-essai.js';
import type { BanqueSimulee } from './banque-simulee-1000.js';

export const H = 3_600_000;
export const jour = JOUR_DE_L_EXEMPLE;
export const vue = (s: LedgerStore, t = MAINTENANT) => bankOpeningView(s, s.load(), jour, t);
export const aLire = (s: LedgerStore, t = MAINTENANT) => bankOpeningPlan(s, s.load(), jour, t);
export const lignes = (s: LedgerStore) => JSON.stringify(s.load());

/** Ce que fait l'application sur un geste : lire, importer, retenir. */
export async function geste(s: LedgerStore, banque: BanqueSimulee, t: number) {
  noteBankReadingStart(s, t);
  const { outcomes } = await readBankAccounts(s, plan(s), { fetch: banque.fetch, now: () => t });
  noteBankReading(s, outcomes, t);
  const avant = new Set(s.load().operations.map((o) => o.id));
  await lireEtImporter(s, banque);
  noteBankImported(s, outcomes.flatMap((o) => ('reading' in o ? [{ plan: o.plan, ...bankAccountRead(o) }] : [])), s.load().operations.filter((o) => !avant.has(o.id)));
}
/** Ce qu'elle fait à son ouverture. */
export async function ouverture(s: LedgerStore, banque: BanqueSimulee, t: number) {
  const plans = aLire(s, t);
  if (!plans.length) return undefined;
  noteBankReadingStart(s, t);
  const { outcomes } = await readBankAccounts(s, plans, { fetch: banque.fetch, now: () => t });
  return importBankOpening(s, outcomes, t);
}
export async function accepte(operations: unknown[]) {
  const d = await decor(operations);
  for (const s of [d.a, d.b]) {
    await accorder(s, d.banque);
    acceptBank(s);
  }
  return d;
}
