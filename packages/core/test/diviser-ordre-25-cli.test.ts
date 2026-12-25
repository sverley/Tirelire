/** Tests du codeur de #25, point 18 : la ligne de commande divise, regroupe et rend les mêmes refus que le panneau (I12) ; l'assistant n'y touche pas (I11). Données inventées (D84). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, MAIN_ACCOUNT_ID, checkDivision, nouveauBrouillon, regroupOrders, resumeDeLAssistant, type Ledger, type Settings } from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { JOUR, VACANCES_A_PART, enregistrer, lire, projet, verifier } from './diviser-ordre-25.js';

const SQL = await initSqlJs();

/** Le compte principal d'un fichier porte l'identifiant que l'application lui donne. */
const duFichier = (l: Ledger): Ledger => JSON.parse(JSON.stringify(l).replaceAll('"courant"', JSON.stringify(MAIN_ACCOUNT_ID)));
async function fichier(projete: Ledger): Promise<string> {
  const l = duFichier(projete);
  const store = await LedgerStore.create({ sqlJs: SQL });
  for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
  for (const k of ['periodStartDay', 'orderRounding'] as const) store.setSetting(k as keyof Settings, l.settings[k] as never);
  const f = join(mkdtempSync(join(tmpdir(), 'tirelire-25-')), 'livre.sqlite');
  writeFileSync(f, store.export());
  return f;
}
const relire = async (f: string) => (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) })).load();
async function jouer(...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd: tmpdir(), sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
  return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
/** Propose, puis écrit ce qui est validé. */
const valider = async (...args: string[]) => jouer(...args, '--valider', (await jouer(...args)).json()['proposal']);
const VACANCES = JSON.stringify([{ tirelires: ['Vacances'] }]);

describe('[niveau 4] #25 · point 18, par la ligne de commande', () => {
  it('divise puis regroupe, comme le panneau ; sans --valider, rien ne s’écrit', async () => {
    const f = await fichier(projet());
    const plan = await jouer('plan', f, '--date', JOUR);
    expect(plan.json()['cards'].find((c: any) => c.accountId === 'livret').divisible).toBe(true);
    const essai = await jouer('diviser-ordre', f, '--date', JOUR, '--compte', 'livret', '--ordres', VACANCES);
    expect(essai.code, essai.erreur).toBe(0);
    expect((await relire(f)).plannedFlows.filter((x) => x.kind === 'transfer')).toHaveLength(1);
    const d = (await valider('diviser-ordre', f, '--date', JOUR, '--compte', 'livret', '--ordres', VACANCES)).json();
    const attendu = verifier(projet(), VACANCES_A_PART);
    expect(d['bank']).toEqual(attendu.ok && attendu.bank.map((b) => expect.objectContaining(b)));
    const divise = await relire(f);
    expect(lire(divise).t.ranged).toBe(true);
    const r = await valider('regrouper-ordres', f, '--date', JOUR, '--compte', 'livret');
    expect(r.code, r.erreur).toBe(0);
    expect(r.json()['removedOrders']).toHaveLength(1);
    const apres = await relire(f);
    expect(apres.plannedFlows.find((x) => x.id === 'livret-ordre')).toEqual((await relire(await fichier(projet()))).plannedFlows.find((x) => x.id === 'livret-ordre'));
  });

  it('rend les refus du panneau, et n’écrit rien', async () => {
    const f = await fichier(projet());
    const avant = readFileSync(f);
    const essais: Array<[string, string]> = [
      ['[{"flowId":"livret-ordre","tirelires":["taxe"]}]', 'à ranger'],
      ['[{"tirelires":["vacances"],"label":"TIRELIRE LIVRET VACANCES"}]', 'se confond avec « TIRELIRE LIVRET »'],
      ['[{"tirelires":["vacances"],"day":40}]', 'de 1 à 31'],
      ['[{"flowId":"livret-ordre","amount":5000}]', '« Vacances »'],
      ['[{"tirelires":["vacances"]},{"tirelires":["vacances"]}]', 'deux ordres'],
      ['[{"flowId":"livret-ordre","label":"AUTRE"}]', 'modifier-flux'],
    ];
    for (const [ordres, dit] of essais) {
      const r = await jouer('diviser-ordre', f, '--date', JOUR, '--compte', 'livret', '--ordres', ordres);
      expect(r.code, ordres).toBe(1);
      expect(r.erreur, ordres).toContain(dit);
    }
    expect((await jouer('diviser-ordre', f, '--date', JOUR, '--compte', 'livret', '--ordres', '{}')).code).toBe(2);
    expect(readFileSync(f).equals(avant)).toBe(true);
    const un = await fichier(projet({ taxe: 10000 }, []));
    expect((await jouer('regrouper-ordres', un, '--date', JOUR, '--compte', 'livret')).erreur).toContain('pas de quoi se diviser');
  });

  it('un panneau ouvert avant un changement des ordres ne s’enregistre pas', () => {
    const l = projet();
    const divise = enregistrer(l, VACANCES_A_PART);
    const { plan, t } = lire(divise);
    expect(checkDivision(divise, plan, t, regroupOrders(l, lire(l).plan, lire(l).t), () => 'x')).toMatchObject({ ok: false, message: expect.stringContaining('ont changé') });
  });

  it('l’assistant montre les ordres divisés tels quels, sans l’ordre arrêté, et n’en réécrit aucun', () => {
    const l = enregistrer(projet(), VACANCES_A_PART);
    const vu = (x: Ledger) => resumeDeLAssistant(x, nouveauBrouillon(x, undefined), JOUR);
    expect(vu(l).ordres.map((o) => [Math.abs(o.ordre.amount), o.demande, o.pourLui])).toEqual([[10000, 10000, true], [20000, 20000, true]]);
    expect(vu(l).montre.plannedFlows).toEqual(l.plannedFlows);
    const arrete = { ...l, plannedFlows: l.plannedFlows.map((f) => (f.id.startsWith('neuf') ? { ...f, activeTo: '2026-06-09' } : f)) };
    expect(vu(arrete).ordres.map((o) => o.ordre.id)).toEqual(['livret-ordre']);
  });
});
