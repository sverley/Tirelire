/**
 * Tests du codeur de #546 (tour 2) : la réponse à « Où dort chaque tirelire ? » par la commande qui
 * applique un budget JSON (points 3, 4 et 5), et la commande qui la déclare faite l'appelant (point 9).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/assistant-resume.js', async (original) => {
  const m = await original<typeof import('../src/assistant-resume.js')>();
  return { ...m, tirelirePlaceeSur: vi.fn(m.tirelirePlaceeSur) };
});

const coeur = await import('../src/index.js');
const { COMMANDES, executer } = await import('../bin/commandes.js');
const { LEDGER_KEYS, LedgerStore, alive, avantDeValider, brouillonDUnBudget, comptesOuDort, ecrireDansLeBrouillon, exampleLedger, montrerLeBrouillon, placementsDemandes, tirelirePlaceeSur, validerLeBrouillon } = coeur;

const SQL = await initSqlJs();
const DATE = '2026-09-06';

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}

async function fichierInvente(): Promise<{ dossier: string; fichier: string }> {
  const store = await LedgerStore.create({ sqlJs: SQL });
  const ex = exampleLedger();
  for (const k of LEDGER_KEYS) for (const r of ex[k] as unknown[]) store.upsert(k, r as never);
  for (const [k, v] of Object.entries(ex.settings)) if (k !== 'siteId') store.setSetting(k as never, v as never);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-546-placements-'));
  const fichier = join(dossier, 'budget.sqlite');
  writeFileSync(fichier, store.export());
  store.close();
  return { dossier, fichier };
}

async function charger(fichier: string) {
  const store = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)), verifier: true });
  return { store, ledger: store.load() };
}

function lignes(store: import('../src/index.js').LedgerStore): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const r of store.rowsNewerThan({}) as Array<{ t: string; id: string; v: Record<string, unknown> }>) out[`${r.t}/${r.id}`] = r.v;
  return out;
}

/** Le budget du projet, gardé comme la lecture que rend la commande, et ce qu'en demande le résumé. */
async function preparer(section?: string) {
  const { dossier, fichier } = await fichierInvente();
  const lecture = await jouer(['budget', fichier, ...(section ? ['--section', section] : []), '--date', DATE], dossier);
  expect(lecture.code, lecture.erreur).toBe(0);
  const budget = join(dossier, 'b.json');
  writeFileSync(budget, lecture.sortie);
  const { store, ledger } = await charger(fichier);
  store.close();
  return { dossier, fichier, budget, ledger };
}

describe('[niveau 4] #546 · 3, 4 et 5. Où dort chaque tirelire, par la commande qui applique un budget JSON', () => {
  it('la réponse se pose comme l’assistant la pose : elle se lit dans la proposition, et la validation écrit ce qu’écrit « Valider mon budget »', async () => {
    const { dossier, fichier, budget, ledger } = await preparer();
    const sans = await jouer(['appliquer-budget', fichier, '--budget', budget, '--date', DATE], dossier);
    expect(sans.code, sans.erreur).toBe(0);
    const demandees = sans.json().summary.placements as Array<{ tirelireId: string }>;
    expect(demandees.length).toBeGreaterThan(1);
    // Une tirelire placée sur un autre compte offert que le sien, une autre sur « Peu importe ».
    const lu0 = brouillonDUnBudget(ledger, JSON.parse(readFileSync(budget, 'utf8')).budget);
    if (!lu0.ok) throw new Error(lu0.message);
    const montre = montrerLeBrouillon(ledger, lu0.brouillon);
    const [t1, t2] = placementsDemandes(montre, DATE);
    const compte = comptesOuDort(montre, t1!, DATE).find((a) => a.id !== t1!.placement[0]?.accountId)!;
    expect(compte).toBeDefined();
    const reponses = `${t1!.id}=${compte.id},${t2!.id}=`;
    const args = ['appliquer-budget', fichier, '--budget', budget, '--placements', reponses, '--date', DATE];
    const p = await jouer(args, dossier);
    expect(p.code, p.erreur).toBe(0);
    const placements = p.json().summary.placements as Array<{ tirelireId: string; placement: unknown[] }>;
    expect(placements.find((x) => x.tirelireId === t1!.id)!.placement).toEqual([{ accountId: compte.id, accountName: compte.name, share: { kind: 'variable' } }]);
    expect(placements.find((x) => x.tirelireId === t2!.id)!.placement).toEqual([]);
    // Par l'assistant : les mêmes réponses posées par sa fonction, puis « Valider mon budget ».
    const copie = join(dossier, 'copie.sqlite');
    writeFileSync(copie, readFileSync(fichier));
    const { store, ledger: projet } = await charger(copie);
    const lu = brouillonDUnBudget(projet, JSON.parse(readFileSync(budget, 'utf8')).budget);
    if (!lu.ok) throw new Error(lu.message);
    ecrireDansLeBrouillon(lu.brouillon, 'tirelires', tirelirePlaceeSur(t1!, compte.id));
    ecrireDansLeBrouillon(lu.brouillon, 'tirelires', tirelirePlaceeSur(t2!, ''));
    avantDeValider(projet, lu.brouillon, DATE);
    validerLeBrouillon(store, projet, lu.brouillon);
    const parLAssistant = lignes(store);
    store.close();
    const e = await jouer([...args, '--valider', p.json().proposal], dossier);
    expect(e.code, e.erreur).toBe(0);
    const apres = await charger(fichier);
    expect(lignes(apres.store)).toEqual(parLAssistant);
    expect(alive(apres.ledger.tirelires).find((t) => t.id === t1!.id)!.placement).toEqual([{ accountId: compte.id, share: { kind: 'variable' } }]);
    expect(alive(apres.ledger.tirelires).find((t) => t.id === t2!.id)!.placement).toEqual([]);
    apres.store.close();
  });

  it('une tirelire dont le résumé ne demande pas où elle dort, ou un compte qu’il n’offre pas, est refusé en le disant, code 1, rien n’étant écrit', async () => {
    const { dossier, fichier, budget, ledger } = await preparer();
    const avant = readFileSync(fichier);
    const t = alive(ledger.tirelires)[0]!;
    const compteFerme = await jouer(['appliquer-budget', fichier, '--budget', budget, '--placements', `${t.id}=inconnu`, '--date', DATE], dossier);
    expect([compteFerme.code, compteFerme.erreur]).toEqual([1, expect.stringContaining('n’offre pas le compte inconnu')]);
    const inconnue = await jouer(['appliquer-budget', fichier, '--budget', budget, '--placements', 'inconnue=', '--date', DATE], dossier);
    expect([inconnue.code, inconnue.erreur]).toEqual([1, expect.stringContaining('ne demande pas où dort la tirelire inconnue')]);
    const malFormee = await jouer(['appliquer-budget', fichier, '--budget', budget, '--placements', t.id, '--date', DATE], dossier);
    expect(malFormee.code).toBe(2);
    expect(readFileSync(fichier).equals(avant)).toBe(true);
  });
});

describe('[niveau 4] #546 · 9. Une commande ne déclare faite que ce qu’elle exécute', () => {
  it('la commande qui déclare la réponse à « Où dort chaque tirelire ? » l’appelle ; le retrait d’une ligne du brouillon est déclaré par la lecture de ce que l’exemple propose', async () => {
    const declarent = (f: unknown) => COMMANDES.filter((c) => c.fait.includes(f as never)).map((c) => c.nom);
    expect(declarent(coeur.tirelirePlaceeSur)).toEqual(['appliquer-budget']);
    expect(declarent(coeur.retirerDuBrouillon)).toEqual(['propositions-budget']);
    const { dossier, fichier, budget, ledger } = await preparer();
    const t = alive(ledger.tirelires)[0]!;
    vi.mocked(coeur.tirelirePlaceeSur).mockClear();
    expect((await jouer(['appliquer-budget', fichier, '--budget', budget, '--placements', `${t.id}=`, '--date', DATE], dossier)).code).toBe(0);
    expect(vi.mocked(coeur.tirelirePlaceeSur)).toHaveBeenCalled();
    // Le retrait d'une ligne du brouillon : aucune lecture de ce que l'exemple propose ne l'exécute (voir la question à l'architecte, #546).
  });
});
