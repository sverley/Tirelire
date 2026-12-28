// Harnais d'audit de #924 : niveau 1, cité en entier par le registre (I8, docs/gardes.md).
// Point 30 du « Fait quand » : un programme écrit d'après `docs/synchronisation.md` seul (« Un assistant ») range une copie et propose le même retour. Écrit par l'auditeur.
// À part du reste, parce qu'il n'emploie rien du cœur, sinon pour ce qui fait les données et le retour à comparer. Données et clés inventées (D84).
import { describe, expect, it } from 'vitest';
import { memberList, planRollback, rollBack, type LedgerStore } from '../src/index.js';
import { copie, donner, estAssistant, groupe, heure, idDe, jourLocal, operation, part, partsDe, passer } from './assistant-924-essai.js';
import { SalonFerme } from './membres-932-essai.js';

type Colonnes = Record<string, string | number | null>;
type Valeur = Colonnes | Array<{ id: string; v: Colonnes }> | null;
interface Ligne {
  t: string;
  id: string;
  hlc: string;
  v: Colonnes;
}
interface Entree {
  t: string;
  id: string;
  level?: string | null;
  hlc: string;
  v?: Valeur;
  as?: string;
  undone?: true;
}
interface Membre {
  id: string;
  site?: string;
  left?: string[];
  kind: string;
  at: number;
}
/** Ce que tient le programme : la liste, les lignes et la copie, tels qu'ils voyagent, et l'heure. */
interface Etat {
  liste: { members: Membre[]; removed: Array<{ id: string; was?: Omit<Membre, 'id'> }>; former?: Membre[] };
  lignes: Ligne[];
  avant: Entree[];
  heure: number;
}

/** Choisies pour passer par chaque raison de laisser une ligne. */
const GRAINES = [2, 3, 5, 7, 9, 20];
const JOURS_90 = 90 * 24 * 3600_000;
const PARTS = 'sub_operations';
const DEFAUTS: Record<string, string> = { periodStartDay: '1', principalCushion: '0', transferThreshold: '1000', orderRounding: '1000' };
/** Les colonnes qui désignent une ligne, dans les tables de cet essai. */
const DESIGNE: Record<string, Record<string, string>> = { categories: { parent_id: 'categories' }, operations: { account_id: 'accounts' }, [PARTS]: { category_id: 'categories', parent_id: PARTS, operation_id: 'operations' } };
const milli = (h: string) => Number(h.slice(0, 13));
const jour = (h: string) => {
  const d = new Date(h ? milli(h) : -1e14);
  return [String(d.getFullYear()).padStart(4, '0'), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};
const sansVides = (v: Colonnes) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).sort(([a], [b]) => (a < b ? -1 : 1)));
const pareil = (a: Valeur, b: Valeur) => JSON.stringify(a) === JSON.stringify(b);
const vivante = (v: Valeur) => (Array.isArray(v) ? v.length > 0 : v !== null && !v['deleted_at']);
const cle = (t: string, id: string, level: string | null = null) => JSON.stringify([t, id, level]);

/** « Un assistant », « La copie d'avant » : de qui est une horloge, ce que tient le fichier, la copie rangée. */
class Programme {
  readonly fichier = new Map<string, { hlc: string; v: Valeur }>();
  readonly morts = new Map<string, string>();
  readonly copie = new Map<string, Map<string, Entree>>();

  constructor(private readonly e: Etat, private readonly garde = JOURS_90) {
    for (const { t, id, hlc, v } of e.lignes) {
      const k = t === PARTS ? cle(t, String(v['operation_id']), (v['parent_id'] ?? null) as string | null) : cle(t, id);
      const la = this.fichier.get(k) ?? { hlc: '', v: t === PARTS ? [] : null };
      if (t === PARTS) {
        if (!v['deleted_at']) (la.v as Array<{ id: string; v: Colonnes }>).push({ id, v: sansVides(v) });
        (la.v as Array<{ id: string }>).sort((a, b) => (a.id < b.id ? -1 : 1));
      } else la.v = sansVides(v);
      this.fichier.set(k, { hlc: hlc > la.hlc ? hlc : la.hlc, v: la.v });
      if (v['deleted_at']) this.morts.set(cle(t, id), hlc);
    }
    for (const x of e.avant) {
      const k = cle(x.t, x.id, x.level ?? null);
      const versions = this.copie.get(k) ?? new Map<string, Entree>();
      const y = versions.get(x.hlc);
      const grand = <T>(a?: T, b?: T) => (a === undefined ? b : b === undefined || JSON.stringify(a) >= JSON.stringify(b) ? a : b);
      const [v, as] = [grand(x.v, y?.v), grand(x.as, y?.as)];
      versions.set(x.hlc, { t: x.t, id: x.id, ...(x.t === PARTS ? { level: x.level ?? null } : {}), hlc: x.hlc, ...(v !== undefined ? { v } : {}), ...(as !== undefined ? { as } : {}), ...(x.undone || y?.undone ? { undone: true } : {}) });
      this.copie.set(k, versions);
    }
    for (const [k, versions] of this.copie) this.ranger(k, versions);
  }

  assistant(hlc: string): string | undefined {
    if (!hlc) return undefined;
    const site = hlc.split(':').slice(2).join(':');
    const { members, removed, former = [] } = this.e.liste;
    const tous = [...members, ...removed.flatMap((r) => (r.was ? [{ ...r.was, id: r.id }] : [])), ...former];
    const a = tous.filter((m) => m.site === site || m.left?.includes(site)).sort((x, y) => x.at - y.at || (x.id < y.id ? -1 : 1))[0];
    return a?.kind === 'assistant' ? a.id : undefined;
  }

  vaut(versions: Map<string, Entree> | undefined, hlc: string): string {
    const as = versions?.get(hlc)?.as;
    return as === undefined ? hlc : this.vaut(versions, as);
  }

  /** « Fondre et ranger ». */
  private ranger(k: string, versions: Map<string, Entree>): void {
    const H = this.fichier.get(k)?.hlc;
    if (H === undefined) return;
    const ordre = [...new Set([...versions.keys(), H])].filter((h) => h <= H).sort();
    const de = new Map(ordre.map((h) => [h, this.assistant(this.vaut(versions, h))]));
    let plancher = ordre.length - 1;
    while (plancher >= 0 && de.get(ordre[plancher]!)) plancher--;
    const range = new Map<string, Entree>();
    ordre.forEach((h, i) => {
      const { v, as, undone, ...ligne } = versions.get(h) ?? { ...([...versions.values()][0]!), v: undefined, as: undefined, undone: undefined, hlc: h };
      const defaite = undone ? { undone } : {};
      const vaut = as !== undefined ? { as } : {};
      if (i < plancher) {
        if (this.assistant(h) && this.e.heure - milli(h) <= this.garde) range.set(h, { ...ligne, ...defaite });
      } else if (h === H) {
        if (de.get(h)) range.set(h, { ...ligne, ...vaut, ...defaite });
      } else if (this.e.heure - milli(ordre[i + 1]!) <= this.garde) range.set(h, { ...ligne, ...(v !== undefined && !undone ? { v } : {}), ...vaut, ...defaite });
    });
    this.copie.set(k, range);
  }

  rangee(): Entree[] {
    return [...this.copie].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([, v]) => [...v.values()].sort((a, b) => (a.hlc < b.hlc ? -1 : 1)));
  }

  private designees(k: string, v: Valeur): string[] {
    const [t] = JSON.parse(k) as [string];
    return (Array.isArray(v) ? v.map((p) => p.v) : v ? [v] : []).flatMap((c) => Object.entries(DESIGNE[t] ?? {}).flatMap(([col, vers]) => (c[col] ? [cle(vers, String(c[col]))] : [])));
  }

  /** « Revenir en arrière » : ce qui se remet, se retire et reste. */
  proposer(qui: string, depuis?: string): { remis: string[]; retires: string[]; restent: string[] } {
    const defaire = new Map<string, { back: Valeur; de: string }>();
    const restent = new Map<string, string>();
    for (const [k, { hlc: H, v: ici }] of this.fichier) {
      const versions = this.copie.get(k);
      const suite: Array<{ vaut: string; v?: Valeur; de?: string; undone: boolean }> = [];
      for (const h of [...new Set([...(versions?.keys() ?? []), H])].filter((x) => x <= H).sort()) {
        const x = versions?.get(h);
        const d = { vaut: this.vaut(versions, h), v: h === H ? ici : x?.v, de: this.assistant(this.vaut(versions, h)), undone: x?.undone === true };
        const p = suite.at(-1);
        // Aux mêmes valeurs que la précédente, elle est de l'auteur de la précédente.
        if (d.de && p?.v !== undefined && d.v !== undefined && pareil(p.v, d.v)) Object.assign(d, { vaut: p.vaut, de: p.de });
        suite.push(d as (typeof suite)[number]);
      }
      const dedans = (d: (typeof suite)[number]) => d.de === qui && (depuis === undefined || jour(d.vaut) >= depuis);
      const derniere = suite.pop()!;
      if (derniere.de !== qui) {
        if (suite.some((d) => dedans(d) && !d.undone)) restent.set(k, 'rewritten');
        continue;
      }
      if (!dedans(derniere)) continue;
      const reprise = suite.reverse().find((d) => !d.undone && !dedans(d));
      if (reprise?.v === undefined) {
        restent.set(k, 'lost');
        continue;
      }
      const [t, id] = JSON.parse(k) as [string, string];
      let back = reprise.v;
      if (back === null && Array.isArray(ici)) back = [];
      if (back === null && t === 'settings') back = { value: DEFAUTS[id]! };
      if ((vivante(back) || vivante(ici)) && !pareil(back, ici)) defaire.set(k, { back, de: reprise.vaut });
    }

    const apres = (k: string): Valeur => (defaire.has(k) ? defaire.get(k)!.back : (this.fichier.get(k)?.v ?? null));
    const niveauDe = (p: string, ou: (k: string) => Valeur) => [...new Set([...this.fichier.keys(), ...defaire.keys()])].find((k) => k.startsWith(`["${PARTS}"`) && (ou(k) as Array<{ id: string }> | null)?.some((x) => x.id === p));
    const avant = (k: string): Valeur => this.fichier.get(k)?.v ?? null;
    const vit = (r: string, ou: (k: string) => Valeur) => {
      const [t, id] = JSON.parse(r) as [string, string];
      return t === PARTS ? niveauDe(id, ou) !== undefined : vivante(ou(r));
    };
    const compte = (k: string): boolean => {
      const [t, op, level] = JSON.parse(k) as [string, string, string | null];
      if (t !== PARTS) return true;
      if (!vit(cle('operations', op), avant) && !vit(cle('operations', op), apres)) return false;
      if (level === null) return true;
      const la = niveauDe(level, avant) ?? niveauDe(level, apres);
      return la !== undefined && compte(la);
    };
    for (let encore = true; encore; ) {
      encore = false;
      const laisser = (k: string, raison: string) => void (defaire.delete(k), restent.set(k, raison), (encore = true));
      for (const [k, { back, de }] of [...defaire]) if (vivante(back) && this.designees(k, back).some((r) => !vit(r, avant) && !vit(r, apres) && (this.morts.get(r) ?? '') > de)) laisser(k, 'gone');
      if (encore) continue;
      const employees = new Set([...new Set([...this.fichier.keys(), ...defaire.keys()])].filter((k) => vivante(apres(k)) && compte(k)).flatMap((k) => this.designees(k, apres(k))));
      for (const [k, { back }] of [...defaire]) {
        const [t, id] = JSON.parse(k) as [string, string];
        const ici = avant(k);
        const finies = Array.isArray(ici) ? ici.filter((p) => !(back as Array<{ id: string }>).some((q) => q.id === p.id)).map((p) => cle(PARTS, p.id)) : vivante(ici) && !vivante(back) ? [cle(t, id)] : [];
        if (finies.some((r) => employees.has(r))) laisser(k, 'used');
      }
    }
    const [remis, retires] = [true, false].map((v) => [...defaire].filter(([, d]) => vivante(d.back) === v).map(([k]) => k).sort());
    return { remis: remis!, retires: retires!, restent: [...restent].map(([k, r]) => `${k} ${r}`).sort() };
  }
}

const etat = (s: LedgerStore, avant = copie(s)): Etat => JSON.parse(JSON.stringify({ liste: memberList(s), lignes: [...s.allRows()], avant, heure: heure.t })) as Etat;
const duCoeur = (s: LedgerStore, assistant: string, since?: string) => {
  const p = planRollback(s, { assistant, ...(since ? { since } : {}) });
  const k = (l: { table: string; id: string; level?: string | null }) => cle(l.table, l.id, l.level ?? null);
  return { remis: p.restored.map(k).sort(), retires: p.removed.map(k).sort(), restent: p.kept.map((l) => `${k(l)} ${l.reason}`).sort() };
};

/** Des gestes tirés au sort, dont des catégories qui en contiennent, des parts qui les emploient et des réglages ; `chaque` : à plusieurs moments, un appareil. */
async function gestes(graine: number, chaque: (s: LedgerStore, assistants: LedgerStore[], jours: string[], appareils: LedgerStore[]) => void) {
  const alea = (k: number) => (graine = (graine * 48271) % 2147483647) % k;
  const un = <T>(xs: readonly T[]) => xs[alea(xs.length)]!;
  const tous = await groupe('a', 'b', 'x', 'y');
  const [appareils, assistants] = [tous.filter((s) => !estAssistant(s.siteId)), tous.filter((s) => estAssistant(s.siteId))];
  const salon = new SalonFerme();
  for (const id of ['c0', 'c1']) tous[0]!.upsert('categories', { id, name: id, nature: 'expense' });
  operation(tous[0]!, 'op');
  await salon.calmer(...tous);
  const jours = [jourLocal()];
  for (let i = 0; i < 60; i++) {
    const s = un(tous);
    const geste = alea(14);
    const vives = s.load().categories.filter((c) => !c.deletedAt).map((c) => c.id);
    const id = `c${alea(6)}`;
    if (geste < 4) {
      const parentId = alea(2) ? vives.find((c) => c < id) : undefined;
      if (vives.includes(id) && !alea(3)) s.remove('categories', id);
      else s.upsert('categories', { id, name: `v${alea(3)}`, nature: 'expense', ...(parentId ? { parentId } : {}) });
    } else if (geste < 6 && vives.length) {
      const p = `p${alea(3)}`;
      if (partsDe(s, 'op').includes(p) && alea(2)) s.remove('subOperations', p);
      else part(s, p, 'op', un(vives), -100 * (i + 1));
    } else if (geste === 6 && vives.length) {
      const p = un(partsDe(s, 'op').filter((q) => q.startsWith('p')).concat('p0'));
      if (partsDe(s, 'op').includes(p)) part(s, `q${alea(2)}-${p}`, 'op', un(vives), -i, p);
    } else if (geste === 7) s.setSetting('periodStartDay', 1 + alea(4));
    else if (geste < 10) await salon.synchroniser(s);
    else if (geste === 10) await donner(s, un(tous.filter((t) => t !== s))).catch((e: { reason?: string }) => expect(e.reason).toBe('incomplet'));
    else if (geste === 11 && !alea(2)) {
      const d = un(appareils);
      rollBack(d, planRollback(d, { assistant: idDe(un(assistants)), ...(alea(2) ? { since: un(jours) } : {}) }));
    } else {
      passer(alea(5) ? alea(3) : 40);
      jours.push(jourLocal());
    }
    if (!(i % 6)) chaque(un(appareils), assistants, jours, appareils);
  }
}

describe('[niveau 1] #924 · 30. un programme écrit d’après le document', () => {
  it('lit la copie, et propose le même retour que le cœur, sur tout et depuis un jour', async () => {
    const vus = new Map<string, number>();
    for (const g of GRAINES)
      await gestes(g * 7919, (s, assistants, jours) => {
        const p = new Programme(etat(s));
        for (const x of assistants)
          for (const depuis of [undefined, jours.at(-1), jours.at(-3)]) {
            const attendu = duCoeur(s, idDe(x), depuis);
            expect(p.proposer(idDe(x), depuis), `graine ${g}, ${depuis}`).toEqual(attendu);
            for (const r of [...attendu.remis.map(() => 'remis'), ...attendu.retires.map(() => 'retiré'), ...attendu.restent.map((q) => q.split(' ').at(-1)!)]) vus.set(r, (vus.get(r) ?? 0) + 1);
          }
      });
    // Les tirages passent par chaque raison que ce programme sait dire.
    expect([...vus.keys()].sort()).toEqual(['gone', 'lost', 'remis', 'retiré', 'rewritten', 'used']);
  }, 120_000);

  /** Une copie, où ce que dit le fichier est à sa place : une entrée à son horloge ne porte pas de valeur. */
  const tenues = (s: LedgerStore) => {
    const { fichier } = new Programme(etat(s));
    return (copie(s) as unknown as Entree[]).map((e) => {
      const ici = fichier.get(cle(e.t, e.id, e.level ?? null));
      return ici?.hlc === e.hlc && !e.undone ? { ...e, v: ici.v } : e;
    });
  };

  /** Deux appareils dont les copies diffèrent : ce qu'en fait un échange, et ce qu'en fait ce programme. */
  async function fondues(garde?: number) {
    const [a, b, x] = (await groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    for (const id of ['c0', 'c1', 'c2']) a.upsert('categories', { id, name: id, nature: 'expense' });
    operation(a, 'op');
    part(a, 'p0', 'op', 'c0', -3000);
    for (const s of [b, x]) await donner(a, s);
    b.upsert('categories', { id: 'c1', name: 'de b', nature: 'expense' });
    x.upsert('categories', { id: 'c0', name: 'x', nature: 'expense' });
    x.upsert('categories', { id: 'c1', name: 'x', nature: 'expense' });
    part(x, 'p0', 'op', 'c1', -3000);
    await donner(x, a);
    passer(60);
    x.upsert('categories', { id: 'c0', name: 'x encore', nature: 'expense' });
    x.upsert('categories', { id: 'neuve', name: 'x', nature: 'expense' });
    await donner(x, b);
    passer(35);
    a.upsert('categories', { id: 'c2', name: 'de a', nature: 'expense' });
    const reunies = [...tenues(a), ...tenues(b)];
    await donner(b, a);
    await donner(a, b);
    expect(copie(b)).toEqual(copie(a));
    // Une version oubliée d'un côté pendant que l'autre la tenait encore se range de même : par l'heure.
    expect(new Programme(etat(a, reunies as never), garde).rangee()).toEqual(copie(a));
  }

  it('fond et range deux copies comme le cœur', () => fondues());

  it.fails('témoin rouge · un programme qui garderait trente jours ce qu’un assistant a remplacé', () => fondues(30 * 24 * 3600_000));
});
