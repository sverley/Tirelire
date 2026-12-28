// Harnais d'audit de #923 : niveau 1, cité en entier par le registre (I8, docs/gardes.md). Tests du codeur retenus et complétés par l'auditeur.
// Point 32 du « Fait quand » : un programme écrit d'après `docs/synchronisation.md` seul lit une annonce et en vérifie l'auteur, qu'il ne connaît pas.
// À part du reste, parce qu'il n'emploie que `node:crypto` et `node:zlib`, et rien du cœur, sinon pour ceux qui la font. Données et clés inventées (D84).
import { createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, hkdfSync, verify } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { changeDatasetKey, groupStanding, keyAnnouncementText, memberList, type LedgerStore } from '../src/index.js';
import { sealAnnouncement } from '../src/radier.js';
import { Cercle, cle, entrer, entres, gardees, groupe, id, instance, radier } from './radier-923-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

type Objet = Record<string, string>;
interface Entree {
  id?: string;
  sign: string;
  seal: string;
  kind: string;
  at: number;
  by: string;
  admission?: string;
}
const b64 = (o: Uint8Array) => Buffer.from(o).toString('base64url');
const oct = (s: string) => Buffer.from(s, 'base64url');
const hkdf = (k: Uint8Array, info: string, n = 32) => Buffer.from(hkdfSync('sha256', k, new Uint8Array(0), info, n));
const SPKI = { ed25519: '302a300506032b6570032100', x25519: '302a300506032b656e032100' };
const publique = (c: keyof typeof SPKI, s: string) => createPublicKey({ key: Buffer.concat([Buffer.from(SPKI[c], 'hex'), oct(s)]), format: 'der', type: 'spki' });
const reception = (secret: string) => createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), hkdf(oct(secret), 'tirelire/reception/v1')]), format: 'der', type: 'pkcs8' });
const idDe = (e: Entree) => b64(createHash('sha256').update(oct(e.sign)).update(oct(e.seal)).digest().subarray(0, 16));
const kidDe = (k: string) => b64(hkdf(oct(k), 'tirelire/empreinte/v1', 16));
function dechiffrer(k: Uint8Array, { iv, blob }: Objet, aad: string): Buffer {
  const d = createDecipheriv('aes-256-gcm', k, oct(iv!)).setAAD(Buffer.from(aad)).setAuthTag(oct(blob!).subarray(-16));
  return Buffer.concat([d.update(oct(blob!).subarray(0, -16)), d.final()]);
}

/** Ce qu'un programme a gardé du groupe : sa liste, le jeu, son secret. */
interface Lecteur {
  id: string;
  secret: string;
  dataset: string;
  members: Entree[];
  removed: Array<{ id: string }>;
}
const lecteur = (s: LedgerStore): Lecteur => JSON.parse(JSON.stringify({ id: id(s), secret: s.getLocal('identity_secret'), dataset: s.datasetId, ...memberList(s) })) as Lecteur;

/** Lit l'annonce de cette enveloppe, avec la clé qui la ferme, en vérifiant son auteur. */
function lire(moi: Lecteur, sous: string, e: Objet, etiquette = 'tirelire-admission') {
  const kid = kidDe(sous);
  expect(e['kid']).toBe(kid);
  const { by, sig, message } = JSON.parse(inflateRawSync(dechiffrer(hkdf(oct(sous), 'tirelire/chiffrement/v1'), e, `tirelire-enveloppe\n2\n${kid}`)).toString()) as { by: string; sig: string; message: string };
  const m = JSON.parse(message) as Objet & { chain: Entree[]; removed: Array<{ id: string; by: string }>; boxes: Record<string, Objet> };
  // L'auteur : de lui jusqu'à un membre que l'on connaît, puis chaque signature en revenant.
  const suite: Entree[] = [];
  let cur = by;
  while (!moi.members.some((x) => x.id === cur)) {
    const a = m.chain.find((x) => idDe(x) === cur);
    if (!a || a.kind !== 'appareil' || moi.removed.some((r) => r.id === cur) || suite.includes(a)) throw new Error('auteur inconnu');
    suite.unshift(a);
    cur = a.by;
  }
  const connu = moi.members.find((x) => x.id === cur)!;
  if (connu.kind !== 'appareil') throw new Error('auteur inconnu');
  let sign = connu.sign;
  for (const a of suite) {
    if (!verify(null, Buffer.from(`${etiquette}\n1\n${moi.dataset}\n${idDe(a)}\n${a.kind}\n${a.at}`), publique('ed25519', sign), oct(a.admission!))) throw new Error('admission fausse');
    sign = a.sign;
  }
  if (!verify(null, Buffer.from(`tirelire-enveloppe\n2\n${kid}\n${by}\n${message}`), publique('ed25519', sign), oct(sig))) throw new Error('signature fausse');
  expect([m['type'], m['dataset']]).toEqual(['cle_remplacee', moi.dataset]);

  const boite = m.boxes[moi.id];
  if (!boite) return { by, traverses: suite.length, m };
  const prive = reception(moi.secret);
  const seal = b64(createPublicKey(prive).export({ format: 'der', type: 'spki' }).subarray(-32));
  const commun = diffieHellman({ privateKey: prive, publicKey: publique('x25519', boite['epk']!) });
  const pour = JSON.parse(dechiffrer(hkdf(commun, `tirelire/accueil/v1\n${kid}\n${boite['epk']}\n${seal}`), boite, `tirelire-annonce\n1\n${kid}\n${by}\n${moi.id}`).toString()) as { key?: string; keys?: string[]; name?: string };
  const porte = pour.key ? (JSON.parse(dechiffrer(hkdf(oct(pour.key), 'tirelire/annonce/v1'), m, `tirelire-annonce\n1\n${kid}\n${by}`).toString()) as { appareils: { members: Array<{ name: string }> }; replaced: string[] }) : undefined;
  return { by, traverses: suite.length, m, pour, porte };
}

/** Un groupe où l'auteur de l'annonce est entré, de proche en proche, sans que B ni X le sachent. */
async function essai() {
  const relais = await new RelaisDEssai().demarrer();
  try {
    const c = new Cercle(relais);
    const [a, b, x, z] = (await c.groupe('a', 'b', 'x', 'z*')) as [LedgerStore, LedgerStore, LedgerStore, LedgerStore];
    const [n, m] = [await instance('n'), await instance('m')];
    entrer(a, n);
    entrer(n, m);
    const k = cle(b);
    await c.sync(m);
    radier(m, x);
    changeDatasetKey(m);
    await c.sync(m);
    return { a, b, x, z, m, k, enveloppe: c.salon(k)!.depots[0]!.envelope as Objet };
  } finally {
    await relais.arreter();
  }
}

describe('[niveau 1] #923 · 32. un programme écrit d’après le document', () => {
  it('lit l’annonce au salon quitté, en vérifie l’auteur qu’il ne connaissait pas, et prend la clé et la liste', async () => {
    const { b, x, z, m, k, enveloppe } = await essai();
    const deB = lire(lecteur(b), k, enveloppe);
    expect([deB.by, deB.traverses, deB.pour!.key, deB.pour!.keys]).toEqual([id(m), 2, cle(m), gardees(m)]);
    expect(deB.porte!.appareils.members.map((q) => q.name).sort()).toEqual(entres(m));
    expect(deB.porte!.replaced).toEqual(expect.arrayContaining(gardees(m).map(kidDe)));
    // L'assistant y a la clé seule ; le radié, le nom de qui l'a radié.
    expect(lire(lecteur(z), k, enveloppe).pour).toEqual({ key: cle(m) });
    const deX = lire(lecteur(x), k, enveloppe);
    expect([deX.m.removed, deX.pour, deX.porte]).toEqual([[expect.objectContaining({ id: id(x), by: id(m) })], { name: 'm' }, undefined]);
  });

  it.fails('témoin rouge · un programme qui écrit autrement ce que signe une admission', async () => {
    const { b, k, enveloppe } = await essai();
    lire(lecteur(b), k, enveloppe, 'tirelire-entree');
  });

  it('écarte celle d’un auteur dont l’admission n’est pas prouvée', async () => {
    const { a, b, k, enveloppe } = await essai();
    const sans = lecteur(b);
    expect(() => lire({ ...sans, members: sans.members.filter((q) => q.id !== id(a)) }, k, enveloppe)).toThrow('auteur inconnu');
    expect(() => lire({ ...sans, dataset: 'autre' }, k, enveloppe)).toThrow('admission fausse');
    // Un assistant qui se dit appareil.
    const z = await instance('z2');
    entrer(a, z, 'assistant');
    const liste = memberList(z)!;
    z.setLocal('members', JSON.stringify({ ...liste, members: liste.members.map((q) => (q.id === id(z) ? { ...q, kind: 'appareil' } : q)) }));
    const forge = JSON.parse(JSON.stringify(await sealAnnouncement(z, k))) as Objet;
    expect(() => lire(sans, k, forge)).toThrow('admission fausse');
  });

  it('lit le texte avec une clé d’avant, et trouve le salon et la clé de deux membres', async () => {
    const [a, b] = (await groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore];
    const k = cle(b);
    changeDatasetKey(a);
    const t = JSON.parse(oct((await keyAnnouncementText(a)).slice('#cle='.length)).toString()) as { v: number; envelope: Objet; keys: Objet[] };
    const e = t.keys.find((q) => q['kid'] === kidDe(k))!;
    const sous = dechiffrer(hkdf(oct(k), 'tirelire/annonce-texte/v1'), e, `tirelire-annonce-texte\n1\n${kidDe(k)}`);
    expect(lire(lecteur(b), b64(sous), t.envelope).pour!.key).toBe(cle(a));

    // Ce que deux membres partagent, tiré d'un seul côté par ce programme, de l'autre par le cœur.
    const { keyWith } = await import('../src/radier.js');
    const commun = diffieHellman({ privateKey: reception(a.getLocal('identity_secret')!), publicKey: publique('x25519', memberList(a)!.members.find((q) => q.id === id(b))!.seal) });
    const paire = b64(hkdf(commun, ['tirelire/paire/v1', ...[id(a), id(b)].sort()].join('\n')));
    expect(keyWith(b, id(a))).toBe(paire);
    expect(groupStanding(b)).toBeUndefined();
  });
});
