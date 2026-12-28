// Harnais d'audit de #944 : niveau 1, cité en entier par le registre (I8, docs/gardes.md). Tests du codeur retenus et complétés par l'auditeur.
// Point 20 du « Fait quand » : un programme écrit d'après `docs/synchronisation.md` seul (« Entrer par une passkey ») lit l'exemple figé, lit et dépose un trousseau, et fait entrer un appareil.
// À part du reste, parce qu'il n'emploie que `node:crypto` et `node:zlib` ; le cœur ne sert qu'à l'autre bout. Données inventées (D84).
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, hkdfSync, randomBytes, randomUUID, sign, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { enterByPasskey, findByPasskey, FORMAT_VERSION, memberList, syncGroup } from '../src/index.js';
import { ecrire, entres, noms } from './radier-923-essai.js';
import { essai, neuf, SECRET } from './passkey-944-essai.js';

const b64 = (o: Uint8Array) => Buffer.from(o).toString('base64url');
const oct = (s: string) => Buffer.from(s, 'base64url');
const hkdf = (k: Uint8Array, info: string, n = 32) => Buffer.from(hkdfSync('sha256', k, new Uint8Array(0), info, n));
type Fermee = { format: string; v: number; iv: string; blob: string };

function fermer(cle: Uint8Array, aad: string, v: unknown): { iv: string; blob: string } {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cle, iv).setAAD(Buffer.from(aad));
  return { iv: b64(iv), blob: b64(Buffer.concat([c.update(deflateRawSync(Buffer.from(JSON.stringify(v)))), c.final(), c.getAuthTag()])) };
}
function ouvrir(cle: Uint8Array, aad: string, { iv, blob }: { iv: string; blob: string }): any {
  const o = oct(blob);
  const d = createDecipheriv('aes-256-gcm', cle, oct(iv)).setAAD(Buffer.from(aad)).setAuthTag(o.subarray(-16));
  return JSON.parse(inflateRawSync(Buffer.concat([d.update(o.subarray(0, -16)), d.final()])).toString());
}

interface Identite {
  id: string;
  sign: string;
  seal: string;
  prive: KeyObject;
}
function identite(secret: Uint8Array): Identite {
  const cle = (oid: string, graine: Uint8Array) => createPrivateKey({ key: Buffer.concat([Buffer.from(`302e020100300506032b65${oid}04220420`, 'hex'), graine]), format: 'der', type: 'pkcs8' });
  const pub = (k: KeyObject) => createPublicKey(k).export({ format: 'der', type: 'spki' }).subarray(-32);
  const prive = cle('70', hkdf(secret, 'tirelire/signature/v1'));
  const [s, r] = [pub(prive), pub(cle('6e', hkdf(secret, 'tirelire/reception/v1')))];
  return { id: b64(createHash('sha256').update(s).update(r).digest().subarray(0, 16)), sign: b64(s), seal: b64(r), prive };
}
const salon = (secret: Uint8Array, n: number) => b64(hkdf(secret, `tirelire/trousseau/salon/v1\n${n}`));
const passkeyDe = (secret: Uint8Array, jeu: string) => identite(hkdf(secret, `tirelire/trousseau/identite/v1\n${jeu}`));
const cleDuTrousseau = (secret: Uint8Array) => hkdf(secret, 'tirelire/trousseau/chiffrement/v1');
const ouvrirTrousseau = (secret: Uint8Array, n: number, e: Fermee) => ouvrir(cleDuTrousseau(secret), `tirelire-trousseau\n1\n${n}`, e);
const lire = async (relais: string, s: string) => (await (await fetch(`${relais}/r/${s}?site=${b64(randomBytes(16))}&after=0`)).json()) as { latest: number; records: Array<{ envelope: any }> };
const deposer = async (relais: string, s: string, envelope: unknown, site = b64(randomBytes(16))) => (await fetch(`${relais}/r/${s}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site, envelope }) })).status;

/** L'entrée de chaque jeu du trousseau, au plus grand `at`, et le dernier rang. */
async function trousseau(relais: string, secret: Uint8Array) {
  const jeux = new Map<string, any>();
  for (let n = 0; ; n++) {
    const { latest, records } = await lire(relais, salon(secret, n));
    if (!latest) return { jeux, rang: n - 1 };
    for (const { envelope } of records) for (const j of ouvrirTrousseau(secret, n, envelope).jeux) if (!((jeux.get(j.dataset)?.at ?? -1) >= j.at)) jeux.set(j.dataset, j);
  }
}

/** L'exemple figé, tel que le document l'écrit. */
const DOC = readFileSync(new URL('../../../docs/synchronisation.md', import.meta.url), 'utf8');
const exemple = DOC.slice(DOC.indexOf('### Un exemple', DOC.indexOf('## Entrer par une passkey')));
const dit = (motif: RegExp) => exemple.match(motif)![1]!;

const e = essai();

describe('[niveau 1] #944 · un programme écrit d’après le document', () => {
  it('20. l’exemple figé : les salons des rangs 0 et 1, l’identité de la passkey, et le trousseau fermé', () => {
    const secret = oct(dit(/`40` à `5f`, `([\w-]{43})`/));
    expect([...secret]).toEqual(Array.from({ length: 32 }, (_, i) => 0x40 + i));
    for (const n of [0, 1]) expect(dit(new RegExp(`rang ${n} : \`([\\w-]{43})\``))).toBe(salon(secret, n));
    const jeu = dit(/Dans le jeu `([0-9a-f-]{36})`/);
    const p = passkeyDe(secret, jeu);
    expect([dit(/`sign` : `([^`]+)`/), dit(/`seal` : `([^`]+)`/), dit(/`id` : `([^`]+)`/)]).toEqual([p.sign, p.seal, p.id]);
    const ferme = JSON.parse(dit(/```json\n(.*)\n```/)) as Fermee;
    const { jeux } = ouvrirTrousseau(secret, 0, ferme);
    expect(jeux).toMatchObject([{ dataset: jeu, key: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8', keys: [], replaced: [], at: 1790000002000 }]);
    expect(jeux[0].appareils.members.map((m: any) => [m.name, m.kind, m.id])).toEqual([['Téléphone', 'appareil', 'uiS0HD5y-ksMqM36DrTDHA'], ['Trousseau', 'passkey', p.id]]);
    expect(() => ouvrirTrousseau(secret, 1, ferme)).toThrow();
  });

  it.fails('témoin rouge · un programme qui ferme le trousseau sans en dire le rang', () => {
    ouvrir(cleDuTrousseau(oct(dit(/`40` à `5f`, `([\w-]{43})`/))), 'tirelire-trousseau\n1', JSON.parse(dit(/```json\n(.*)\n```/)));
  });

  it('20. l’exemple figé s’ouvre de même par le cœur', async () => {
    const secret = oct(dit(/`40` à `5f`, `([\w-]{43})`/));
    await deposer(e().relais.adresse, dit(/rang 0 : `([^`]+)`/), JSON.parse(dit(/```json\n(.*)\n```/)));
    expect(await findByPasskey(new Uint8Array(secret), e().relais.adresse)).toMatchObject({ status: 'found', datasets: [{ dataset: dit(/Dans le jeu `([^`]+)`/), effect: 'join', empty: true }] });
  });

  it('20. il lit le trousseau d’une application, fait entrer un appareil, et elle le reconnaît ; il en dépose un, qu’elle lit', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const relais = e().relais.adresse;
    const { jeux, rang } = await trousseau(relais, SECRET);
    expect([jeux.size, rang]).toEqual([1, 0]);
    const j = [...jeux.values()][0];

    // Entrer : l'entrée signée par la passkey, dans une demande signée par le nouveau.
    const p = passkeyDe(SECRET, j.dataset);
    const moi = identite(randomBytes(32));
    const at = Date.now();
    const site = randomBytes(6).toString('hex');
    const entree = { id: moi.id, site, sign: moi.sign, seal: moi.seal, name: 'écrit d’après le document', kind: 'appareil', at, by: p.id, updated: at, admission: b64(sign(null, Buffer.from(`tirelire-admission\n1\n${j.dataset}\n${moi.id}\nappareil\n${at}`), p.prive)) };
    const message = JSON.stringify({
      format: 'tirelire-etat', version: FORMAT_VERSION, min: FORMAT_VERSION, dataset: j.dataset, site, sentAt: new Date(at).toISOString(), type: 'demande', knowledge: {},
      appareils: { members: [...j.appareils.members, entree], removed: j.appareils.removed },
    });
    const cle = oct(j.key);
    const kid = b64(hkdf(cle, 'tirelire/empreinte/v1', 16));
    const contenu = { by: moi.id, sig: b64(sign(null, Buffer.from(`tirelire-enveloppe\n2\n${kid}\n${moi.id}\n${message}`), moi.prive)), message };
    const enveloppe = { format: 'tirelire-enveloppe', v: 2, kid, ...fermer(hkdf(cle, 'tirelire/chiffrement/v1'), `tirelire-enveloppe\n2\n${kid}`, contenu) };
    expect(await deposer(relais, b64(hkdf(cle, 'tirelire/salon/v1')), enveloppe)).toBe(201);
    ecrire(a!, 'encore');
    const r = await syncGroup(a!, relais);
    expect(r.arrived).toMatchObject([{ id: moi.id, name: 'écrit d’après le document', kind: 'appareil', enteredBy: { name: 'iCloud' } }]);
    expect(entres(a!)).toContain('écrit d’après le document');

    // Déposer : un autre jeu, à côté, sans toucher à celui-ci.
    const autre = { dataset: randomUUID(), key: b64(randomBytes(32)), appareils: { members: [], removed: [] }, keys: [], replaced: [], at };
    const neuve = { format: 'tirelire-trousseau', v: 1, ...fermer(cleDuTrousseau(SECRET), `tirelire-trousseau\n1\n${rang}`, { jeux: [j, autre] }) };
    expect(await deposer(relais, salon(SECRET, rang), neuve)).toBe(201);
    const lus = (await e().trouver()).datasets;
    expect(lus.map((d) => d.dataset).sort()).toEqual([a!.datasetId, autre.dataset].sort());
    expect(lus.find((d) => d.dataset === autre.dataset)).toMatchObject({ effect: 'refused' });
    const n = await neuf('n');
    expect(await enterByPasskey(n, SECRET, lus.find((d) => d.dataset === a!.datasetId)!, { name: 'n' })).toMatchObject({ entered: true, complete: true });
    expect(noms(n)).toEqual(noms(a!));
    expect(memberList(n)!.members.some((m) => m.id === moi.id)).toBe(true);
  });
});
