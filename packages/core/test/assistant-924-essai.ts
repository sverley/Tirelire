/**
 * Ce que partagent les tests de #924 : un groupe d'appareils et d'assistants, dont l'heure se donne, et de quoi lire ce qu'un retour montre.
 * Données et clés inventées (D84).
 */
import { assistantChanges, enterGroup, instanceIdentity, LedgerStore, memberList, planRollback, rollBack, startGroup, type AssistantChange, type RollbackPlan, type StateBundle } from '../src/index.js';
import { sealMessage } from '../src/enveloppe.js';
import { exportBundle, receiveBundleFile } from '../src/sync.js';
import { entrer, instance } from './membres-932-essai.js';

export const JOUR = 24 * 3600_000;
export const heure = { t: Date.UTC(2026, 0, 10, 12) };
export const now = () => (heure.t += 1000);
export const passer = (jours: number) => void (heure.t += jours * JOUR);
export const jourLocal = () => {
  const d = new Date(heure.t);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};

/** `x`, `y`, `z` sont des assistants ; les autres, des appareils. */
export const estAssistant = (site: string) => /^[xyz]/.test(site);
export async function groupe(...sites: string[]): Promise<LedgerStore[]> {
  heure.t = Date.UTC(2026, 0, 10, 12);
  const tous = await Promise.all(sites.map((s) => instance(s, now)));
  startGroup(tous[0]!, sites[0]);
  for (const s of tous.slice(1)) entrer(tous[0]!, s, estAssistant(s.siteId) ? 'assistant' : 'appareil');
  for (const s of tous) enterGroup(s, memberList(tous[0]!));
  return tous;
}
export const idDe = (s: LedgerStore) => instanceIdentity(s).id;

/** Par fichier : `de` donne tout ce qu'il a, ou ce qui dépasse ce que sait `a`. */
export async function donner(de: LedgerStore, a: LedgerStore, change: (b: StateBundle) => void = () => {}) {
  const b = JSON.parse(JSON.stringify(exportBundle(de, a.getKnowledge()))) as StateBundle;
  change(b);
  return receiveBundleFile(a, JSON.stringify(await sealMessage(de, b)));
}

export const nomDe = (s: LedgerStore, id: string) => {
  const c = s.load().categories.find((x) => x.id === id);
  return !c ? undefined : c.deletedAt ? 'supprimée' : c.name;
};
export const effacer = (s: LedgerStore, id: string) => s.remove('categories', id);
/** Les lignes que `s` dit changées par cet assistant, en bref : table/id. */
export const changees = (s: LedgerStore, x: LedgerStore): AssistantChange[] => assistantChanges(s).find((a) => a.id === idDe(x))!.lines;
export const bref = (p: RollbackPlan) => ({ remis: p.restored.map((l) => l.id), retires: p.removed.map((l) => l.id), restent: p.kept.map((l) => `${l.id} ${l.reason}`) });
export function revenir(s: LedgerStore, x: LedgerStore, since?: string): RollbackPlan {
  const plan = planRollback(s, { assistant: idDe(x), ...(since ? { since } : {}) });
  const r = rollBack(s, plan);
  if (!r.done) throw new Error('le retour montré ne s’est pas écrit');
  return plan;
}
/** La copie, telle que l'instance la garde. */
export const copie = (s: LedgerStore) => JSON.parse(s.getLocal('replaced_versions') ?? '[]') as Array<Record<string, unknown>>;
export const versionsDe = (s: LedgerStore, id: string) => copie(s).filter((e) => e['id'] === id);

export const operation = (s: LedgerStore, id: string, label = 'CARTE EXEMPLE', amount = -3000) =>
  s.upsert('operations', { id, accountId: 'acc-principal', origin: 'imported', date: '2026-01-05', label, normalizedLabel: label, amount, state: 'untreated' });
/** Une part d'une opération, sous un niveau s'il est donné. */
export const part = (s: LedgerStore, id: string, op: string, categoryId: string, amount: number, parentId?: string) =>
  s.upsert('subOperations', { id, operationId: op, categoryId, share: { kind: 'fixed', amount }, ...(parentId ? { parentId } : {}) });
export const partsDe = (s: LedgerStore, op: string) => s.division(op).filter((p) => p.v['deleted_at'] === null).map((p) => p.id);
