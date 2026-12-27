/** Tests du codeur de #940, au cœur : fermer et ouvrir un fichier chiffré (points 1 à 8 et 21). Tout est inventé (D84). */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { datasetFileKeys, exampleLedger, fileKeyFromSecret, LedgerStore, newRescueCode, openSealedFile, readFileKind, sealFile, SealedFileRefused, type FileKey } from '../src/index.js';

const EXEMPLAIRE = '{"format":"tirelire-fichier","v":1,"serrures":[{"par":"code","iv":"9XYK3E7gWF6yAELu","cle":"wCe7oCKoYAP6SNTSTqrUJMzGwf1ET_BVAfXfoEWulQzPRVkX404Q7Q_T62mSWsnX"},{"par":"passkey","iv":"QKpeKvNUbSf0QdHt","cle":"ylySYpwMa247B0JLsDpJ5t3I4i6yLegnKjTBz39zEEyMK95lABXZnWBvuaFk3clp"},{"par":"jeu","kid":"yXg5hrdg2NB4lGBIC9Yq6w","iv":"QfnZKg3LDREFxy9T","cle":"vPzJuxWAYF7j1HLnSlOPnLA3G2hMMKei-eahzw74PyNQI3tjatW-Yo5HloFe5JNh"}],"iv":"tA8AQWXq0HRm4oWL","blob":"Cizk_Z9bQA8pDcOo_h7T_4FwfLQx5xkDdnh5Snqu_3ecZzBmcxig4m8Fj761LRQnWfYaXwfpuuIERN4"}';
const CODE = 'ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456';
const PASSKEY = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
const JEU = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';
const KID = 'yXg5hrdg2NB4lGBIC9Yq6w'; // l'exemple de docs/synchronisation.md
const AUTRE_JEU = 'Zm9ybWF0cy1wdWJsaWVzLWNsZS1pbnZlbnRlZS04MjE';
const code: FileKey = { code: fileKeyFromSecret({ code: CODE }) };
const passkey: FileKey = { passkey: fileKeyFromSecret({ passkey: PASSKEY }) };
const jeu: FileKey = { jeu: JEU };
const TOUTES = { code, passkey, jeu };
const autreCode = (): FileKey => ({ code: fileKeyFromSecret({ code: newRescueCode() }) });

interface Scelle {
  format: string;
  v: number;
  serrures: Array<Record<string, unknown>>;
  iv: string;
  blob: string;
}
const lire = (t: string) => JSON.parse(t) as Scelle;
const octets = (t: string) => new TextEncoder().encode(t);
const enClair = (o: Uint8Array) => new TextDecoder().decode(o);
const CLAIR = '{"format":"tirelire-budget","version":11}';
const raison = async (contenu: string | Uint8Array, cles: FileKey[]) =>
  openSealedFile(contenu, cles).then(
    () => 'ouvert',
    (e: unknown) => {
      expect(e).toBeInstanceOf(SealedFileRefused);
      return (e as SealedFileRefused).reason;
    },
  );
const change = async (f: (s: Scelle) => unknown, cles: FileKey[] = Object.values(TOUTES)) => {
  const s = lire(await sealFile(octets(CLAIR), cles));
  return JSON.stringify(f(s) ?? s);
};
/** Le même base64url, un bit changé à cet octet. */
const gate = (t: unknown, i = 0) => {
  const o = Buffer.from(t as string, 'base64url');
  o[i]! ^= 1;
  return o.toString('base64url');
};

// Écrit d'après docs/format-fichier-chiffre.md seul, sans rien du cœur.
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const derive = (secret: Uint8Array, etiquette: string, n: number) => Buffer.from(hkdfSync('sha256', secret, new Uint8Array(), etiquette, n));
const SECRETS = { code: Buffer.from('ABCDEFGHJKMNPQRSTUVWXYZ23456'), passkey: PASSKEY, jeu: Buffer.from(JEU, 'base64url') };
const dechiffre = (cle: Uint8Array, aad: string, iv: unknown, blob: unknown) => {
  const b = Buffer.from(blob as string, 'base64url');
  const d = createDecipheriv('aes-256-gcm', cle, Buffer.from(iv as string, 'base64url')).setAAD(Buffer.from(aad));
  d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(0, -16)), d.final()]);
};
const chiffre = (cle: Uint8Array, aad: string, clair: Uint8Array) => {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cle, iv).setAAD(Buffer.from(aad));
  return { iv: b64(iv), blob: b64(Buffer.concat([c.update(clair), c.final(), c.getAuthTag()])) };
};
const aadDe = (par: string, kid?: string) => `tirelire-fichier\n1\n${par}${kid ? `\n${kid}` : ''}`;

describe('[niveau 4] #940 · fermer et ouvrir', () => {
  it('21. l’exemplaire figé s’ouvre par chaque serrure, par le cœur et par un programme écrit d’après le document seul', async () => {
    const s = lire(EXEMPLAIRE);
    expect(readFileSync(new URL('../../../docs/format-fichier-chiffre.md', import.meta.url), 'utf8')).toContain(EXEMPLAIRE);
    for (const [par, cle] of Object.entries(TOUTES)) {
      expect(enClair((await openSealedFile(EXEMPLAIRE, [cle])).bytes)).toBe(CLAIR);
      const serrure = s.serrures.find((x) => x['par'] === par)!;
      const cleDuFichier = dechiffre(derive(SECRETS[par as 'code'], `tirelire/fichier/${par}/v1`, 32), aadDe(par, serrure['kid'] as string), serrure['iv'], serrure['cle']);
      expect(inflateRawSync(dechiffre(cleDuFichier, 'tirelire-fichier\n1', s.iv, s.blob)).toString()).toBe(CLAIR);
    }
  });

  it('21. ce que ce programme ferme, le cœur l’ouvre', async () => {
    const cle = randomBytes(32);
    const serrures = (['code', 'passkey', 'jeu'] as const).map((par) => {
      const kid = par === 'jeu' ? b64(derive(SECRETS.jeu, 'tirelire/empreinte/v1', 16)) : undefined;
      const { iv, blob } = chiffre(derive(SECRETS[par], `tirelire/fichier/${par}/v1`, 32), aadDe(par, kid), cle);
      return { par, iv, cle: blob, ...(kid ? { kid } : {}) };
    });
    const texte = JSON.stringify({ format: 'tirelire-fichier', v: 1, serrures, ...chiffre(cle, 'tirelire-fichier\n1', deflateRawSync(octets(CLAIR))) }, null, 2);
    for (const k of Object.values(TOUTES)) expect(enClair((await openSealedFile(octets(texte), [k])).bytes)).toBe(CLAIR);
  });

  it('1, 2 et 8. le texte ne porte que ses champs, une serrure par clé donnée, et rien d’autre ne s’y lit', async () => {
    for (const cles of [[code], [jeu], [code, jeu], [code, passkey, jeu], [code, autreCode()]]) {
      const texte = await sealFile(octets(CLAIR), cles);
      const s = lire(texte);
      expect(Object.keys(s).sort()).toEqual(['blob', 'format', 'iv', 'serrures', 'v']);
      expect([s.format, s.v]).toEqual(['tirelire-fichier', 1]);
      expect(s.serrures.map((x) => x['par'])).toEqual(cles.map((k) => Object.keys(k)[0]));
      for (const x of s.serrures) {
        expect(Object.keys(x).sort()).toEqual(x['par'] === 'jeu' ? ['cle', 'iv', 'kid', 'par'] : ['cle', 'iv', 'par']);
        if (x['par'] === 'jeu') expect(x['kid']).toBe(KID);
      }
      for (const secret of [CLAIR, 'budget', CODE, CODE.replaceAll('-', ''), JEU, b64(PASSKEY), b64((code as { code: Uint8Array }).code), b64((passkey as { passkey: Uint8Array }).passkey)]) expect(texte).not.toContain(secret);
    }
  });

  it('2. sans clé, ou avec ce qui n’en est pas une, rien n’est rendu', async () => {
    for (const cles of [[], [{ code: new Uint8Array(31) }], [code, { jeu: 'trop-court' }]] as FileKey[][]) await expect(sealFile(octets(CLAIR), cles)).rejects.toThrow(/Rien n’a été enregistré/);
  });

  it('3. deux fermetures des mêmes octets : aucun iv ni aucune clé ne se répète', async () => {
    const vus = [];
    for (let i = 0; i < 2; i++) {
      const s = lire(await sealFile(octets(CLAIR), Object.values(TOUTES)));
      vus.push(s.iv, s.blob, ...s.serrures.flatMap((x) => [x['iv'], x['cle']]));
      vus.push(b64(dechiffre((code as { code: Uint8Array }).code, aadDe('code'), s.serrures[0]!['iv'], s.serrures[0]!['cle'])));
    }
    expect(new Set(vus).size).toBe(vus.length);
  });

  it('4 et 5. une seule clé rend les octets exacts, la bonne se trouve parmi d’autres, et le contenu se dit', async () => {
    const store = await LedgerStore.create({});
    expect(datasetFileKeys(store)).toEqual([]);
    store.setLocal('dataset_key', JEU);
    expect(datasetFileKeys(store)).toEqual([jeu]);
    const base = store.export();
    store.close();
    const gros = randomBytes(300_000);
    for (const [clair, kind] of [[base, 'dataset'], [octets(CLAIR), 'budget'], [octets(`  ${CLAIR}\n`), 'budget'], [new Uint8Array(gros), 'other'], [new Uint8Array(), 'other']] as const) {
      const texte = await sealFile(clair, Object.values(TOUTES));
      expect(readFileKind(clair)).toEqual({ kind });
      expect(readFileKind(texte)).toEqual({ kind: 'sealed', openers: ['code', 'passkey', 'jeu'] });
      for (const cles of [[code], [passkey], [jeu], [autreCode(), { jeu: AUTRE_JEU }, code], [{ jeu: AUTRE_JEU }, jeu]]) {
        const ouvert = await openSealedFile(octets(texte), cles);
        expect(ouvert.kind).toBe(kind);
        expect(Buffer.from(ouvert.bytes).equals(clair)).toBe(true);
      }
    }
    // Un fichier fermé pour plusieurs jeux, ou plusieurs clés d'un même jeu.
    const deux = await sealFile(octets(CLAIR), [{ jeu: AUTRE_JEU }, jeu]);
    expect(await raison(deux, [jeu])).toBe('ouvert');
    for (const autre of ['', 'date;libellé', '{}', '[]', '{"format":"tirelire-enveloppe","iv":"","blob":""}', exampleLedger().accounts[0]!.name]) expect(readFileKind(autre)).toEqual({ kind: 'other' });
  });

  it('6. chaque refus se distingue, et dit quoi faire', async () => {
    const texte = await sealFile(octets(CLAIR), Object.values(TOUTES));
    const dit = async (t: string, cles: FileKey[]) => {
      const e = await openSealedFile(t, cles).catch((x: unknown) => x as SealedFileRefused);
      return [(e as SealedFileRefused).reason, (e as SealedFileRefused).message];
    };
    expect(await dit(texte, [])).toEqual(['aucune-cle', expect.stringMatching(/code de secours de l’appareil.*passkey.*relié au même jeu/)]);
    expect(await raison(texte, [{ jeu: AUTRE_JEU }])).toBe('aucune-cle');
    expect(await raison(await sealFile(octets(CLAIR), [jeu]), [code, passkey])).toBe('aucune-cle');
    const mauvaise: FileKey = { passkey: new Uint8Array(32) };
    expect(await dit(texte, [autreCode()])).toEqual(['mauvais-secret', expect.stringMatching(/^Ce code n’ouvre pas.*recopié en entier.*peut-être abîmé/)]);
    expect(await dit(texte, [mauvaise])).toEqual(['mauvais-secret', expect.stringMatching(/^Cette passkey n’ouvre pas.*peut-être abîmé/)]);
    expect(await dit(texte, [mauvaise, autreCode()])).toEqual(['mauvais-secret', expect.stringMatching(/^Ni ce code, ni cette passkey/)]);
    expect(await dit(await change((s) => void (s.v = 2)), [code])).toEqual(['recent', expect.stringMatching(/version plus récente.*mettez à jour/)]);
    expect(await dit(await change((s) => void (s.blob = gate(s.blob))), [code])).toEqual(['abime', expect.stringMatching(/abîmé.*autre copie/)]);
    expect(await raison(CLAIR, [code])).toBe('etranger');
  });

  it('6. abîmé : tronqué où que ce soit, un champ manquant ou illisible, un contenu changé', async () => {
    const texte = await sealFile(octets(CLAIR), Object.values(TOUTES));
    for (let n = 0; n < texte.length; n++) expect([n, await raison(texte.slice(0, n), [code])]).toEqual([n, n < '{"format":"tirelire-f'.length ? 'etranger' : 'abime']);
    expect(readFileKind(texte.slice(0, 200))).toEqual({ kind: 'sealed', openers: [], refused: 'abime' });
    for (const champ of ['format', 'v', 'serrures', 'iv', 'blob']) for (const valeur of [undefined, null, 0, '?', [], {}]) expect([champ, valeur, await raison(await change((s) => ({ ...s, [champ]: valeur })), [code, jeu])]).toEqual([champ, valeur, 'abime']);
    for (const champ of ['iv', 'blob'] as const) for (const i of [0, 5, 11]) expect(await raison(await change((s) => void (s[champ] = gate(s[champ], i))), [jeu])).toBe('abime');
    // La serrure du jeu porte l'empreinte de sa clé : abîmée, elle ne passe pas pour une autre clé.
    expect(await raison(await change((s) => void (s.serrures[2]!['cle'] = gate(s.serrures[2]!['cle']))), [jeu])).toBe('abime');
    // Celle d'un code ne s'en distingue pas.
    expect(await raison(await change((s) => void (s.serrures[0]!['cle'] = gate(s.serrures[0]!['cle']))), [code])).toBe('mauvais-secret');
    expect(await raison(await change((s) => void (s.serrures[0]!['cle'] = 'court')), [code])).toBe('abime');
    // Une serrure abîmée n'empêche pas les autres d'ouvrir.
    for (const sans of [{}, null, { par: 'code' }, { par: 'jeu', iv: 1 }]) expect(await raison(await change((s) => void (s.serrures[0] = sans as never)), [jeu])).toBe('ouvert');
  });

  it('7. un champ ou une sorte de serrure inconnus s’ignorent ; une serrure ne passe pas pour une autre', async () => {
    const plus = await change((s) => ({ note: 'inventée', ...s, serrures: [{ par: 'invente', autre: 1 }, ...s.serrures.map((x) => ({ ...x, plus: true }))] }));
    for (const k of Object.values(TOUTES)) expect(await raison(plus, [k])).toBe('ouvert');
    expect(readFileKind(plus)).toEqual({ kind: 'sealed', openers: ['code', 'passkey', 'jeu'] });
    const inconnue = await change((s) => void (s.serrures = [{ par: 'invente' }]));
    expect(await raison(inconnue, [code])).toBe('aucune-cle');
    const { code: brute } = code as { code: Uint8Array };
    expect(await raison(await change((s) => void (s.serrures[0]!['par'] = 'passkey'), [code]), [{ passkey: brute }])).toBe('mauvais-secret');
    expect(await raison(await change((s) => void Object.assign(s.serrures[0]!, { par: 'code' }), [jeu]), [code])).toBe('mauvais-secret');
    // Une serrure d'un autre fichier, fermée avec le même code, ouvre une autre clé.
    const autre = lire(await sealFile(octets('autre'), [code]));
    expect(await raison(await change((s) => void (s.serrures = autre.serrures)), [code])).toBe('abime');
  });
});
