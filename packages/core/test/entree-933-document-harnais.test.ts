// Harnais d'audit de #933 : niveau 1, cité en entier par le registre (I8, docs/gardes.md). Test du codeur retenu par l'auditeur.
// Point 35 du « Fait quand » : un programme écrit d'après `docs/synchronisation.md` seul demande à entrer, lit l'accueil et ouvre les données.
// À part du reste, parce qu'il n'emploie que `node:crypto` et `node:zlib`, et rien du cœur, sinon pour l'hôte. Données et clés inventées (D84).
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, hkdfSync, randomBytes, scryptSync, sign as signer, verify, type KeyObject } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { approveEntry, entryReplyText, inviteToGroup, makeBundleFile, readEntryRequest } from '../src/index.js';
import { ecrire, instance } from './membres-932-essai.js';

type Objet = Record<string, string>;
const b64 = (o: Uint8Array) => Buffer.from(o).toString('base64url');
const oct = (s: string) => Buffer.from(s, 'base64url');
const hkdf = (cle: Uint8Array, info: string, n: number) => Buffer.from(hkdfSync('sha256', cle, new Uint8Array(0), info, n));
const PKCS8 = { ed25519: '302e020100300506032b657004220420', x25519: '302e020100300506032b656e04220420' };
const SPKI = { ed25519: '302a300506032b6570032100', x25519: '302a300506032b656e032100' };
const privee = (c: keyof typeof PKCS8, o: Uint8Array) => createPrivateKey({ key: Buffer.concat([Buffer.from(PKCS8[c], 'hex'), o]), format: 'der', type: 'pkcs8' });
const publique = (c: keyof typeof SPKI, s: string) => createPublicKey({ key: Buffer.concat([Buffer.from(SPKI[c], 'hex'), oct(s)]), format: 'der', type: 'spki' });
const brute = (k: KeyObject) => b64(createPublicKey(k).export({ format: 'der', type: 'spki' }).subarray(-32));
const idDe = (sign: string, seal: string) => b64(createHash('sha256').update(oct(sign)).update(oct(seal)).digest().subarray(0, 16));
const dechiffrer = (cle: Uint8Array, iv: string, blob: string, aad: string) => {
  const d = createDecipheriv('aes-256-gcm', cle, oct(iv)).setAAD(Buffer.from(aad)).setAuthTag(oct(blob).subarray(-16));
  return Buffer.concat([d.update(oct(blob).subarray(0, -16)), d.final()]);
};
const kidDe = (cle: string) => b64(hkdf(oct(cle), 'tirelire/empreinte/v1', 16));
const chiffrement = (cle: string) => hkdf(oct(cle), 'tirelire/chiffrement/v1', 32);

function fermer(secret: string, by: string, cleDeSignature: KeyObject, message: string) {
  const kid = kidDe(secret);
  const sig = b64(signer(null, Buffer.from(`tirelire-enveloppe\n2\n${kid}\n${by}\n${message}`), cleDeSignature));
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chiffrement(secret), iv).setAAD(Buffer.from(`tirelire-enveloppe\n2\n${kid}`));
  const blob = Buffer.concat([c.update(deflateRawSync(JSON.stringify({ by, sig, message }))), c.final(), c.getAuthTag()]);
  return { format: 'tirelire-enveloppe', v: 2, kid, iv: b64(iv), blob: b64(blob) };
}
function ouvrir(secret: string, e: Objet) {
  const kid = kidDe(secret);
  expect(e['kid']).toBe(kid);
  const { by, sig, message } = JSON.parse(inflateRawSync(dechiffrer(chiffrement(secret), e['iv']!, e['blob']!, `tirelire-enveloppe\n2\n${kid}`)).toString()) as { by: string; sig: string; message: string };
  return { by, message, tient: (sign: string) => verify(null, Buffer.from(`tirelire-enveloppe\n2\n${kid}\n${by}\n${message}`), publique('ed25519', sign), oct(sig)) };
}

async function entrer(accueil = 'tirelire/accueil/v1') {
  const h = await instance('h');
  ecrire(h, 'Courses');
  const texte = inviteToGroup(h, { kind: 'appareil', name: 'Hôte' });
  const invitation = JSON.parse(oct(texte.slice('#rejoindre='.length)).toString()) as Objet;
  const secret = invitation['secret']!;

  const mien = randomBytes(32);
  const [cleSign, cleSeal] = [privee('ed25519', hkdf(mien, 'tirelire/signature/v1', 32)), privee('x25519', hkdf(mien, 'tirelire/reception/v1', 32))];
  const [sign, seal] = [brute(cleSign), brute(cleSeal)];
  const moi = idDe(sign, seal);
  const demande = JSON.stringify({ type: 'entree', sign, seal, site: 'autre-programme', name: 'Autre' });
  const vue = await readEntryRequest(h, `#entree=${b64(Buffer.from(JSON.stringify(fermer(secret, moi, cleSign, demande))))}`);
  const tire = scryptSync(Buffer.concat([oct(sign), oct(seal)]), oct(secret), 8, { N: 65536, r: 8, p: 1, maxmem: 2 ** 27 });
  expect(vue.asking).toMatchObject({ id: moi, name: 'Autre', number: String(tire.readBigUInt64BE() % 100_000_000n).padStart(8, '0') });
  approveEntry(h, vue.asking!);

  const reponse = JSON.parse(oct((await entryReplyText(h))!.text.slice('#accueil='.length)).toString()) as Objet;
  const { by, message, tient } = ouvrir(secret, reponse);
  const m = JSON.parse(message) as Objet;
  expect([by, idDe(m['sign']!, m['seal']!), tient(m['sign']!)]).toEqual([invitation['by'], by, true]);
  expect([m['type'], m['to'], m['request']]).toEqual(['accueil', moi, b64(createHash('sha256').update(demande).digest().subarray(0, 16))]);
  const kid = kidDe(secret);
  const commun = diffieHellman({ privateKey: cleSeal, publicKey: publique('x25519', m['epk']!) });
  const recu = JSON.parse(dechiffrer(hkdf(commun, `${accueil}\n${kid}\n${m['epk']}\n${seal}`, 32), m['iv']!, m['blob']!, `tirelire-accueil\n1\n${kid}\n${by}\n${moi}`).toString()) as { dataset: string; key: string; appareils: { members: Objet[] } };
  expect([recu.dataset, recu.appareils.members.map((x) => x['id']).sort()]).toEqual([invitation['dataset'], [by, moi].sort()]);
  const paquet = ouvrir(recu.key, JSON.parse((await makeBundleFile(h)).text) as Objet);
  expect([paquet.tient(m['sign']!), paquet.message]).toEqual([true, expect.stringContaining('Courses')]);
}

it('[niveau 1] #933 · 35. un programme écrit d’après le document entre dans le groupe', () => entrer());
it.fails('[niveau 1] témoin rouge · un programme qui dérive autrement la clé de l’accueil', () => entrer('tirelire/accueil/v0'));
