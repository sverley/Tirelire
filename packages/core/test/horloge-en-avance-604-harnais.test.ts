// Harnais d'audit de #604 : niveaux 0 et 1, cité en entier par le registre (I8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; l'écran et le relais sont dans
// apps/web/test/horloge-en-avance-604-ecran-harnais.test.ts, au niveau 2, hors registre.
/**
 * #604 — L'horloge logique à la limite de son compteur (points 1 à 3), l'appareil en avance signalé par le
 * cœur (4, 5) et par la ligne de commande (7). Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  exportBundle,
  HLC,
  importBundle,
  LedgerStore,
  makeBundleFile,
  memoryTransportPair,
  openMessage,
  receiveBundleFile,
  runSync,
  sealMessage,
  type InstanceState,
  type Operation,
  type StateBundle,
  type SubOperation,
  type SyncMessage,
  type Transport,
} from '../src/index.js';
import { relie, relierLeFichier } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const T0 = Date.UTC(2026, 2, 1, 12);
const JOUR = 86_400_000;
const AN = 365 * JOUR;
const FORME = /^\d{13}:[0-9a-f]{4}:.+$/;
const A = 'aaaaaaaaaaaa';
const B = 'bbbbbbbbbbbb';
const C = 'cccccccccccc';

type Montre = { t: number };
const ouvrir = (siteId: string, montre: Montre, plus: { bytes?: Uint8Array; instance?: InstanceState } = {}) =>
  relie({ sqlJs: SQL, now: () => montre.t, ...(plus.bytes ? { bytes: plus.bytes, verifier: true } : {}), instance: plus.instance ?? { siteId } });
const categorie = (s: LedgerStore, id: string, name = id) => s.upsert('categories', { id, name, nature: 'expense' });
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
const envoyer = (de: LedgerStore, vers: LedgerStore, name?: string) => importBundle(vers, JSON.parse(JSON.stringify(exportBundle(de, undefined, name))) as StateBundle);
/** La même instance, son horloge à deux crans de la limite. */
const presDeLaLimite = (s: LedgerStore, montre: Montre) => {
  const etat = s.instanceState();
  return ouvrir(s.siteId, montre, { bytes: s.export(), instance: { ...etat, lastHlc: etat.lastHlc!.replace(/:[0-9a-f]{4}:/, ':fffd:') } });
};
async function direct(a: LedgerStore, b: LedgerStore, transforme: (m: SyncMessage) => SyncMessage = (m) => m) {
  const [ta, tb] = memoryTransportPair();
  const deA: Transport = { ...ta, send: async (e) => ta.send(await sealMessage(a, transforme((await openMessage(a, e)) as SyncMessage))) };
  const [ra, rb] = await Promise.all([runSync(a, deA, { name: 'Téléphone' }), runSync(b, tb, { name: 'Ordinateur' })]);
  return { ra, rb };
}

/** Les constats du point 1, que le témoin rouge rejoue sur l'horloge d'avant. */
async function centEchanges(): Promise<void> {
  const mA = { t: T0 + AN };
  const mB = { t: T0 };
  let a = await ouvrir(A, mA);
  let b = await ouvrir(B, mB, { bytes: a.export() }); // le même jeu (D100)
  let passages = 0;
  for (let i = 0; i < 100; i++) {
    if (i % 10 === 5) {
      [a, b] = [await presDeLaLimite(a, mA), await presDeLaLimite(b, mB)];
      passages++;
    }
    for (let k = 0; k < 4; k++) {
      categorie(a, `a${k}`, `A ${i}`);
      categorie(b, `b${k}`, `B ${i}`);
    }
    categorie(i % 2 ? a : b, 'commune', `tour ${i}`);
    expect(envoyer(a, b).conflicts).toEqual([]);
    expect(envoyer(b, a).conflicts).toEqual([]);
  }
  expect(passages).toBe(10);
  // Une milliseconde de plus à chaque passage : la limite a bien été franchie, dix fois.
  expect(Math.max(...lignes(a).map((r) => Number(r.hlc.slice(0, 13))))).toBeGreaterThanOrEqual(T0 + AN + 10);
  expect(lignes(a)).toEqual(lignes(b));
  for (const [s, m] of [[a, mA], [b, mB]] as const) {
    const etat = s.instanceState();
    for (const h of [...lignes(s).map((r) => r.hlc), etat.lastHlc!, ...Object.values(etat.knowledge!), ...Object.values(etat.peers!).flatMap((p) => Object.values(p.knowledge))]) expect(h).toMatch(FORME);
    const bytes = s.export();
    expect(lignes(await ouvrir(s.siteId, m, { bytes, instance: etat }))).toEqual(lignes(s));
    expect(lignes(await ouvrir(C, m, { bytes }))).toEqual(lignes(s));
    const fichier = join(mkdtempSync(join(tmpdir(), 'tirelire-604-')), 'budget.sqlite');
    writeFileSync(fichier, bytes);
    expect(await executer(['verifier-fichier', fichier], { cwd: tmpdir(), sortie: () => undefined, erreur: () => undefined })).toBe(0);
  }
}

describe('[niveau 0] #604 · l’horloge logique', () => {
  it('point 1 : cent échanges, le compteur passant plusieurs fois sa limite, puis tout se rouvre', centEchanges, 60_000);

  it('point 2 a et c : plus de 65 536 écritures dans la même milliseconde restent strictement croissantes', () => {
    const h = new HLC(A, () => T0);
    let avant = '';
    const vues: string[] = [];
    let croissantes = true;
    for (let i = 0; i < 140_000; i++) {
      const t = h.tick();
      croissantes &&= t > avant && FORME.test(t);
      vues.push((avant = t));
    }
    expect(croissantes).toBe(true);
    expect(vues[65_535]).toBe(`${T0}:ffff:${A}`);
    expect(vues[65_536]).toBe(`${T0 + 1}:0000:${A}`);
  });

  it('point 2 a : une instance qui écrit à la limite de son compteur passe à la milliseconde d’après, dans le fichier', async () => {
    const mA = { t: T0 };
    let a = await ouvrir(A, mA);
    categorie(a, 'x');
    const mur = Number(a.instanceState().lastHlc!.slice(0, 13));
    a = await presDeLaLimite(a, mA);
    for (let k = 0; k < 4; k++) categorie(a, `y${k}`);
    expect(lignes(a).filter((r) => r.id.startsWith('y')).map((r) => r.hlc)).toEqual([`${mur}:fffe:${A}`, `${mur}:ffff:${A}`, `${mur + 1}:0000:${A}`, `${mur + 1}:0001:${A}`]);
  });

  it('point 2 b : après une ligne reçue à « ffff », l’écriture suivante est à la milliseconde d’après et l’emporte des deux côtés', async () => {
    const mA = { t: T0 + AN };
    let a = await ouvrir(A, mA);
    categorie(a, 'x', 'première');
    a = await presDeLaLimite(a, mA);
    categorie(a, 'y');
    categorie(a, 'x', 'de A');
    const deA = lignes(a).find((r) => r.id === 'x')!.hlc;
    expect(deA).toContain(':ffff:');
    const mur = Number(deA.slice(0, 13));
    const b = await ouvrir(B, { t: T0 });
    envoyer(a, b);
    categorie(b, 'x', 'de B');
    expect(lignes(b).find((r) => r.id === 'x')!.hlc).toBe(`${mur + 1}:0000:${B}`);
    expect(envoyer(b, a).conflicts).toEqual([]);
    expect(envoyer(a, b).conflicts).toEqual([]);
    for (const s of [a, b]) expect(lignes(s).find((r) => r.id === 'x')!.v['name']).toBe('de B');
  });

  it('point 2 : ce que la fusion écrit elle-même vient après tout ce que le paquet apprend', async () => {
    const b = await ouvrir(B, { t: T0 });
    b.upsert('accounts', { id: 'p', name: 'Compte', kind: 'courant', openingBalance: 0, openingDate: '2026-01-01' });
    b.upsert('operations', { id: 'o', accountId: 'p', date: '2026-02-01', amount: -100, label: 'O', state: 'locked', origin: 'manual' } as Operation);
    b.upsert('subOperations', { id: 's', operationId: 'o', share: { kind: 'variable' } });
    const a = await ouvrir(A, { t: T0 });
    envoyer(b, a);
    a.remove('subOperations', 's');
    b.upsert('subOperations', { id: 'ss', operationId: 'o', parentId: 's', share: { kind: 'variable' } });
    // L'émetteur sait de B une horloge plus grande que toutes ses lignes : B a été restauré.
    const paquet = exportBundle(a);
    const sue = `${T0 + AN}:0005:${B}`;
    importBundle(b, { ...paquet, knowledge: { ...paquet.knowledge, [B]: sue } });
    const retiree = lignes(b).find((r) => r.id === 'ss')!;
    expect(retiree.v['deleted_at']).not.toBeNull();
    expect(retiree.hlc > sue).toBe(true);
  });

  it('point 3 : recevoir ce qui est déjà connu n’avance rien, par fichier comme en direct', async () => {
    const suivantes: string[] = [];
    for (const combien of [0, 1, 100]) {
      const mB = { t: T0 };
      const a = await ouvrir(A, { t: T0 + AN });
      const b = await ouvrir(B, mB);
      categorie(a, 'x');
      categorie(a, 'y');
      const vieux = exportBundle(a);
      envoyer(a, b);
      categorie(b, 'x', 'plus récente');
      for (let i = 0; i < combien; i++) {
        importBundle(b, vieux);
        if (i < 3) await direct(a, b);
      }
      categorie(b, 'z');
      suivantes.push(lignes(b).find((r) => r.id === 'z')!.hlc);
    }
    expect(new Set(suivantes).size, suivantes.join(', ')).toBe(1);
  });
});

describe('[niveau 0] #604 · l’horloge logique, sur des ventilations', () => {
  it('point 3 : recevoir de nouveau des ventilations fusionnées, retirées ou écartées n’avance rien et ne réécrit rien', async () => {
    const b = await ouvrir(B, { t: T0 });
    b.upsert('accounts', { id: 'p', name: 'Compte', kind: 'courant', openingBalance: 0, openingDate: '2026-01-01' });
    for (const id of ['o', 'o2']) b.upsert('operations', { id, accountId: 'p', date: '2026-02-01', amount: -100, label: id, state: 'locked', origin: 'manual' } as Operation);
    const part = (st: LedgerStore, id: string, operationId: string, parentId?: string) => st.upsert('subOperations', { id, operationId, ...(parentId ? { parentId } : {}), share: { kind: 'variable' } } as SubOperation);
    part(b, 's', 'o');
    const a = await ouvrir(A, { t: T0 + AN });
    envoyer(b, a);
    // Un niveau retiré par A où B ajoutait une part, et une ventilation écrite des deux côtés.
    a.remove('subOperations', 's');
    part(b, 'ss', 'o', 's');
    part(b, 'deB', 'o2');
    part(a, 'deA', 'o2');
    const vieux = exportBundle(a);
    expect(envoyer(a, b).conflicts.length).toBeGreaterThan(0);
    const [horloge, etat] = [b.instanceState().lastHlc, lignes(b)];
    for (let i = 0; i < 100; i++) importBundle(b, vieux);
    expect(b.instanceState().lastHlc).toBe(horloge);
    expect(lignes(b)).toEqual(etat);
    envoyer(b, a);
    expect(lignes(a)).toEqual(etat);
  });
});

describe('[niveau 1] #604 · l’appareil en avance', () => {
  it('point 4 : en direct et par fichier, l’instance, son nom, son avance en jours entiers ; l’autre sens ne signale rien', async () => {
    const a = await ouvrir(A, { t: T0 + AN + JOUR / 2 });
    const b = await ouvrir(B, { t: T0 });
    const signal = { site: A, name: 'Téléphone', days: 365 };
    expect(envoyer(a, b, 'Téléphone').clockAhead).toEqual(signal);
    expect(envoyer(b, a)).not.toHaveProperty('clockAhead');
    const { ra, rb } = await direct(a, b);
    expect(rb.clockAhead).toEqual(signal);
    expect(ra).not.toHaveProperty('clockAhead');
  });

  it('point 4 : le nom vient du message, sinon du dernier entendu ; sans nom, l’instance seule', async () => {
    const a = await ouvrir(A, { t: T0 + AN });
    const b = await ouvrir(B, { t: T0 });
    expect(envoyer(a, b).clockAhead).toEqual({ site: A, days: 365 });
    envoyer(a, b, 'Entendu');
    expect(envoyer(a, b).clockAhead?.name).toBe('Entendu');
    expect(envoyer(a, b, 'Du message').clockAhead?.name).toBe('Du message');
  });

  it('point 4 a et b : rien à 23 h 59, un jour à 24 h, un jour à 47 h 59 ; rien pour un paquet ancien ni une instance en retard', async () => {
    const min = 60_000;
    for (const [avance, jours] of [[JOUR - min, undefined], [JOUR, 1], [2 * JOUR - min, 1], [2 * JOUR, 2], [0, undefined], [-5 * JOUR, undefined]] as const) {
      const a = await ouvrir(A, { t: T0 + avance });
      const b = await ouvrir(B, { t: T0 });
      expect(envoyer(a, b).clockAhead?.days, `fichier, ${avance}`).toBe(jours);
      expect((await direct(a, b)).rb.clockAhead?.days, `direct, ${avance}`).toBe(jours);
    }
  });

  it('point 4 c et d : une heure d’envoi absente ou illisible ne refuse ni ne signale rien', async () => {
    for (const sentAt of [undefined, null, '', 'demain', T0 + AN, {}, '2027-02-30T00:00:00.000Z', '2027-13-01T00:00:00.000Z', '2027-03-01']) {
      const a = await ouvrir(A, { t: T0 + AN });
      const b = await ouvrir(B, { t: T0 });
      categorie(a, 'x');
      const abimer = <T extends object>(m: T): T => {
        const { sentAt: _, ...reste } = m as T & { sentAt?: string };
        return (sentAt === undefined ? reste : { ...reste, sentAt }) as T;
      };
      const r = importBundle(b, abimer(exportBundle(a)));
      expect(r.applied, String(sentAt)).toBeGreaterThan(0);
      expect(r).not.toHaveProperty('clockAhead');
      expect((await direct(a, b, abimer)).rb).not.toHaveProperty('clockAhead');
    }
  });

  it('point 5 : une troisième instance ne signale personne, et l’heure corrigée ne se signale plus', async () => {
    const mA = { t: T0 + AN };
    const a = await ouvrir(A, mA);
    const b = await ouvrir(B, { t: T0 });
    const c = await ouvrir(C, { t: T0 });
    categorie(a, 'x');
    envoyer(a, b);
    categorie(b, 'y');
    expect(lignes(b).find((r) => r.id === 'y')!.hlc > String(T0 + AN)).toBe(true);
    expect(envoyer(b, c)).not.toHaveProperty('clockAhead');
    expect((await direct(b, c)).rb).not.toHaveProperty('clockAhead');
    mA.t = T0;
    categorie(a, 'z');
    expect(envoyer(a, b)).not.toHaveProperty('clockAhead');
  });

  it('point 7 : « recevoir-paquet » rend le signal, et rien sans avance ; « faire-paquet » dit l’heure de son envoi', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-604-'));
    const jouer = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(args, { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      expect(code, erreur).toBe(0);
      return JSON.parse(sortie) as Record<string, unknown>;
    };
    const vrai = Date.now();
    const b = await ouvrir(B, { t: vrai });
    writeFileSync(join(dossier, 'budget.sqlite'), b.export());
    const a = await ouvrir(A, { t: vrai + 3 * JOUR + JOUR / 2 });
    const enRetard = await ouvrir(C, { t: vrai - 2 * JOUR });
    await relierLeFichier(join(dossier, 'budget.sqlite'), [a, b, enRetard]);
    writeFileSync(join(dossier, 'a.json'), (await makeBundleFile(a, undefined, 'Téléphone')).text);
    const args = ['recevoir-paquet', 'budget.sqlite', '--paquet', 'a.json'];
    const propose = await jouer(...args);
    expect(propose['clockAhead']).toEqual({ site: A, name: 'Téléphone', days: 3 });
    expect((await jouer(...args, '--valider', propose['proposal'] as string))['clockAhead']).toEqual(propose['clockAhead']);
    writeFileSync(join(dossier, 'b.json'), (await makeBundleFile(b)).text);
    expect(await jouer('recevoir-paquet', 'budget.sqlite', '--paquet', 'b.json')).not.toHaveProperty('clockAhead');

    const fait = await jouer('faire-paquet', 'budget.sqlite');
    expect((await receiveBundleFile(enRetard, readFileSync(fait['bundle'] as string, 'utf8'))).clockAhead).toEqual({ site: fait['instance'], days: 2 });
  });
});

// Témoin rouge de la ligne Harnais de I8 (docs/gardes.md) : les constats du point 1 rejoués sur une version
// volontairement cassée du besoin, dont le compteur ne revient jamais à zéro.
describe('[niveau 0] #604 · témoin', () => {
  it.fails('témoin rouge · un compteur d’horloge sans limite', async () => {
    type Interne = { wall: number; counter: number; now: () => number; etat(): string };
    const sansLimite = vi.spyOn(HLC.prototype, 'tick').mockImplementation(function (this: HLC) {
      const h = this as unknown as Interne;
      const now = h.now();
      h.counter = now > h.wall ? 0 : h.counter + 1;
      h.wall = Math.max(h.wall, now);
      return h.etat();
    });
    try {
      await centEchanges();
    } finally {
      sansLimite.mockRestore();
    }
  });
});
