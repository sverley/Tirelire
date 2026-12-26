/**
 * Harnais d'audit de #903 : la clé d'un profil, son code de secours et ce qu'elle chiffre, point par point du
 * « Fait quand ». Hors registre : rien ne s'en sert avant #904, qui inscrira ce qui garde I7. Tout est inventé.
 */
import { createDecipheriv, hkdfSync } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  closeProfileKey, newProfileKey, newRescueCode, openProfileData, openProfileDataSync, openProfileKey, ProfileRefused, profileOpeners, sealProfileData, sealProfileDataSync,
  type ClosedProfileKey, type ProfileRefusal, type ProfileSecret,
} from '../src/index.js';

const suite = (n: number, de = 0, pas = 1) => Uint8Array.from({ length: n }, (_, i) => de + pas * i);
const CLE = suite(32);
const PASSKEY = suite(32, 255, -1);
const AUTRE_PASSKEY = suite(32, 100);
const CODE = 'ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456';
const texte = (s: string) => new TextEncoder().encode(s);
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const ouvrir = (closed: unknown, secret: ProfileSecret) => openProfileKey([{ profile: 'seul', closed }], secret).then((r) => r.key);
const VOIES = { asynchrone: { fermer: sealProfileData, ouvrir: openProfileData }, synchrone: { fermer: sealProfileDataSync, ouvrir: openProfileDataSync } };

async function refusDe(f: () => unknown): Promise<ProfileRefused> {
  try {
    await f();
  } catch (e) {
    if (e instanceof ProfileRefused) return e;
    throw e;
  }
  throw new Error('Rien n’a été refusé.');
}
const raison = async (f: () => unknown): Promise<ProfileRefusal> => (await refusDe(f)).reason;

/** Un autre caractère du base64url à la place du premier. */
const changer = (s: string) => (s[0] === 'A' ? 'B' : 'A') + s.slice(1);
/** Chaque façon d'abîmer une clé fermée qui touche la serrure d'un secret, ou ce qui l'entoure. */
function abimees(f: ClosedProfileKey): Array<[string, unknown]> {
  const avec = (nom: string, geste: (c: ClosedProfileKey) => void): [string, unknown] => {
    const c = json(f);
    geste(c);
    return [nom, c];
  };
  return [
    avec('iv', (c) => c.serrures.forEach((s) => (s.iv = changer(s.iv)))),
    avec('iv trop court', (c) => c.serrures.forEach((s) => (s.iv = s.iv.slice(4)))),
    avec('cle', (c) => c.serrures.forEach((s) => (s.cle = changer(s.cle)))),
    avec('cle vide', (c) => c.serrures.forEach((s) => (s.cle = ''))),
    avec('par', (c) => c.serrures.forEach((s) => (s.par = s.par === 'code' ? 'passkey' : 'code'))),
    avec('par inconnu', (c) => c.serrures.forEach((s) => ((s as { par: string }).par = 'autre'))),
    avec('serrures vides', (c) => (c.serrures = [])),
    avec('serrures nulles', (c) => ((c as { serrures: unknown }).serrures = [null])),
    avec('format', (c) => ((c as { format: string }).format = 'autre')),
    avec('version 0', (c) => ((c as { v: number }).v = 0)),
    avec('version en texte', (c) => ((c as { v: unknown }).v = '2')),
    ['rien', undefined], ['null', null], ['un texte', 'abc'], ['une liste', []], ['un objet vide', {}],
  ];
}

describe('#903 · 1 à 3. le code de secours', () => {
  it('[niveau 0] 1. au moins 128 bits, en groupes, sans deux caractères qui se confondent ; chaque caractère sort, et deux tirages diffèrent', () => {
    const codes = Array.from({ length: 2000 }, newRescueCode);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c).toMatch(/^[2-9A-HJKMNP-Z]{4}(-[2-9A-HJKMNP-Z]{4}){6}$/);
    const comptes = new Map<string, number>();
    for (const c of codes.join('').replaceAll('-', '')) comptes.set(c, (comptes.get(c) ?? 0) + 1);
    expect(comptes.size).toBe(31);
    expect(28 * Math.log2(comptes.size)).toBeGreaterThan(128);
    const attendu = (2000 * 28) / 31;
    for (const n of comptes.values()) expect(Math.abs(n - attendu)).toBeLessThan(attendu * 0.2);
  });

  it('[niveau 2] 2. il ouvre la même clé quelle que soit la façon de le taper', async () => {
    const code = newRescueCode();
    const nu = code.replaceAll('-', '');
    const f = await closeProfileKey(CLE, { code: code.toLowerCase() });
    const tapes = [
      code, code.toLowerCase(), nu, [...nu].map((c, i) => (i % 2 ? c.toLowerCase() : c)).join(''), [...nu].join(' '), `\n ${code}\t`, code.replace('-', '\r\n'),
      ...['\u00a0', '\u202f', '\u2009', '‐', '‑', '–', '—', ' - '].map((s) => code.replaceAll('-', s)), [...nu].join('\u00a0'),
    ];
    for (const t of tapes) expect(await ouvrir(f, { code: t }), JSON.stringify(t)).toEqual(CLE);
  });

  it('[niveau 2] 3. un caractère changé, ôté ou ajouté, un texte vide ou quelconque : un mauvais code, rien d’autre', async () => {
    const f = await closeProfileKey(CLE, { passkey: PASSKEY, code: CODE });
    const faux = ['', ' ', '-', 'n’importe quoi', '🔑', 'é'.repeat(28), CODE + CODE, `${CODE}A`, `A${CODE}`, CODE.replace('A', '0'), 'ſ'.repeat(28)];
    for (let i = 0; i < CODE.length; i++) if (CODE[i] !== '-') faux.push(CODE.slice(0, i) + CODE.slice(i + 1), CODE.slice(0, i) + (CODE[i] === 'Z' ? 'Y' : 'Z') + CODE.slice(i + 1));
    for (const code of faux) expect(await raison(() => ouvrir(f, { code })), JSON.stringify(code)).toBe('mauvais-code');
    expect(await raison(() => ouvrir(f, { code: undefined as unknown as string }))).toBe('mauvais-code');
  });
});

describe('#903 · 4 à 10. la clé du profil', () => {
  it('[niveau 0] 4. 32 octets, jamais deux fois les mêmes', () => {
    const cles = Array.from({ length: 100 }, newProfileKey);
    for (const c of cles) expect(c.length).toBe(32);
    expect(new Set(cles.map((c) => Buffer.from(c).toString('hex'))).size).toBe(100);
  });

  it('[niveau 0] 5 et 6. fermée par l’un, l’autre ou les deux : chacun l’ouvre seul, elle dit par quoi, et passe par du JSON', async () => {
    const cas: Array<[Parameters<typeof closeProfileKey>[1], string[]]> = [[{ passkey: PASSKEY }, ['passkey']], [{ code: CODE }, ['code']], [{ passkey: PASSKEY, code: CODE }, ['passkey', 'code']]];
    for (const [secrets, dit] of cas) {
      const f = await closeProfileKey(CLE, secrets);
      const relue = json(f);
      expect(relue).toEqual(f);
      expect(profileOpeners(relue)).toEqual(dit);
      const par = async (nom: string, s: ProfileSecret, r: ProfileRefusal) => (dit.includes(nom) ? expect(await ouvrir(relue, s)).toEqual(CLE) : expect(await raison(() => ouvrir(relue, s))).toBe(r));
      await par('passkey', { passkey: PASSKEY }, 'passkey-inconnue');
      await par('code', { code: CODE }, 'mauvais-code');
    }
  });

  it('[niveau 2] 5. sans secret, avec un secret de passkey qui n’a pas 32 octets, ou un code qui n’en est pas un : rien n’est rendu', async () => {
    for (const s of [{}, { passkey: suite(31) }, { passkey: suite(33) }, { passkey: suite(0), code: CODE }, { code: '' }, { passkey: PASSKEY, code: 'azerty' }]) expect(await raison(() => closeProfileKey(CLE, s))).toBe('secret-impropre');
    await expect(closeProfileKey(suite(16), { code: CODE })).rejects.toThrow('32 octets');
  });

  it('[niveau 2] 7. parmi plusieurs : le profil qui s’ouvre et sa clé, quel que soit son rang, à côté de clés abîmées ou plus récentes', async () => {
    const profils = await Promise.all([0, 1, 2].map(async (i) => {
      const secrets = { passkey: suite(32, 10 * i), code: newRescueCode() };
      const key = newProfileKey();
      return { profile: { nom: `profil ${i}` }, key, secrets, closed: json(await closeProfileKey(key, secrets)) as unknown };
    }));
    const gene = [...abimees(profils[0]!.closed as ClosedProfileKey).map(([, closed]) => closed), { ...(profils[0]!.closed as object), v: 2 }].map((closed) => ({ profile: { nom: 'gêneur' }, closed }));
    for (const p of profils) {
      for (const s of [{ passkey: p.secrets.passkey }, { code: p.secrets.code }]) {
        for (const liste of [profils, [...profils].reverse(), [p], [...gene, ...profils], [...profils, ...gene]]) {
          const r = await openProfileKey(liste, s);
          expect(r.profile).toBe(p.profile);
          expect(r.key).toEqual(p.key);
        }
      }
    }
    expect(await raison(() => openProfileKey([], { code: CODE }))).toBe('mauvais-code');
    expect(await raison(() => openProfileKey(profils, { passkey: AUTRE_PASSKEY }))).toBe('passkey-inconnue');
    expect(await raison(() => openProfileKey([...profils, gene[0]!], { passkey: AUTRE_PASSKEY }))).toBe('cle-abimee');
    expect(await raison(() => openProfileKey([gene[0]!, ...profils, gene.at(-1)!], { code: newRescueCode() }))).toBe('cle-recente');
  });

  it('[niveau 2] 8. une clé abîmée se dit abîmée, même devant un bon secret ; une plus récente demande la mise à jour', async () => {
    const f = await closeProfileKey(CLE, { passkey: PASSKEY, code: CODE });
    for (const [nom, closed] of abimees(f)) {
      for (const s of [{ passkey: PASSKEY }, { code: CODE }, { passkey: AUTRE_PASSKEY }, { code: newRescueCode() }]) expect(await raison(() => ouvrir(closed, s)), nom).toBe('cle-abimee');
      expect(await raison(() => profileOpeners(closed)), nom).toBe('cle-abimee');
    }
    const recente = { format: 'tirelire-profil', v: 2, autrement: true };
    for (const s of [{ passkey: PASSKEY }, { code: CODE }, { code: 'un code d’une autre forme' }]) expect(await raison(() => ouvrir(recente, s))).toBe('cle-recente');
    expect(await raison(() => profileOpeners(recente))).toBe('cle-recente');
  });

  it('[niveau 2] 8. un caractère quelconque changé : le bon secret ouvre la bonne clé ou se dit devant une clé abîmée, jamais mauvais', async () => {
    const ecrit = JSON.stringify(await closeProfileKey(CLE, { passkey: PASSKEY, code: CODE }));
    for (let i = 0; i < ecrit.length; i++) {
      for (const c of ['A', '7', '_']) {
        const change = ecrit.slice(0, i) + c + ecrit.slice(i + 1);
        let closed: unknown = change;
        try {
          closed = JSON.parse(change);
        } catch {
          // Illisible comme JSON : l'appareil n'a que le texte à donner.
        }
        for (const s of [{ passkey: PASSKEY }, { code: CODE }]) {
          const lu = await ouvrir(closed, s).catch((e: unknown) => (e instanceof ProfileRefused ? e.reason : e));
          if (lu instanceof Uint8Array) expect(lu).toEqual(CLE);
          else expect(lu, change).toBe(/"v":[2-9]/.test(change) ? 'cle-recente' : 'cle-abimee');
        }
      }
    }
  });

  it('[niveau 2] 8. une serrure abîmée ne ferme pas l’autre : le secret de la serrure intacte ouvre encore', async () => {
    const f = await closeProfileKey(CLE, { passkey: PASSKEY, code: CODE });
    f.serrures[0]!.cle = changer(f.serrures[0]!.cle);
    expect(await ouvrir(f, { code: CODE })).toEqual(CLE);
    expect(await raison(() => ouvrir(f, { passkey: PASSKEY }))).toBe('cle-abimee');
  });

  it('[niveau 2] 9. un secret donné pour l’autre n’ouvre rien', async () => {
    const f = await closeProfileKey(CLE, { passkey: PASSKEY, code: CODE });
    const b = Buffer.from(PASSKEY);
    for (const code of [b.toString('base64'), b.toString('base64url'), b.toString('hex'), b.toString('latin1')]) expect(await raison(() => ouvrir(f, { code }))).toBe('mauvais-code');
    const nu = CODE.replaceAll('-', '');
    for (const passkey of [texte(CODE), texte(nu), texte(nu.padEnd(32)), Uint8Array.from([...texte(nu), 0, 0, 0, 0])]) expect(await raison(() => ouvrir(f, { passkey }))).toBe('passkey-inconnue');
  });

  it('[niveau 0] 10. remplacer : la même clé, les seuls nouveaux secrets ; l’ancienne clé fermée ne bouge pas', async () => {
    const avant = await closeProfileKey(CLE, { passkey: PASSKEY, code: CODE });
    const copie = json(avant);
    const donnee = await sealProfileData(CLE, texte('avant'));
    const code = newRescueCode();
    const apres = await closeProfileKey(await ouvrir(avant, { code: CODE }), { code });
    expect(profileOpeners(apres)).toEqual(['code']);
    expect(await openProfileData(await ouvrir(apres, { code }), donnee)).toEqual(texte('avant'));
    expect(await raison(() => ouvrir(apres, { code: CODE }))).toBe('mauvais-code');
    expect(await raison(() => ouvrir(apres, { passkey: PASSKEY }))).toBe('passkey-inconnue');
    expect(avant).toEqual(copie);
    expect(await ouvrir(avant, { passkey: PASSKEY })).toEqual(CLE);
  });
});

describe('#903 · 11 à 13. ce que l’appareil garde', () => {
  it('[niveau 0] 11 et 12. des octets quelconques, vides et plusieurs mégaoctets, par chaque voie et relus par l’autre ; deux fois, deux résultats', async () => {
    const gros = Uint8Array.from({ length: 3_000_001 }, (_, i) => (i * 7919) >> 5);
    // Une vue décalée dans un plus grand tampon, comme en rend une tranche.
    for (const clair of [new Uint8Array(), suite(1), texte('Épicerie 12,34 €'), gros, gros.subarray(1, 1000)]) {
      const copie = clair.slice();
      for (const a of Object.values(VOIES)) {
        const [f, g] = [await a.fermer(CLE, clair), await a.fermer(CLE, clair)];
        expect(Buffer.compare(f, g)).not.toBe(0);
        for (const b of Object.values(VOIES)) expect(Buffer.compare(await b.ouvrir(CLE, f), copie)).toBe(0);
      }
      expect(Buffer.compare(clair, copie)).toBe(0);
    }
    expect(sealProfileDataSync(CLE, suite(3))).toBeInstanceOf(Uint8Array);
  });

  it('[niveau 0] 13. tronquée, changée d’un octet, ou d’un autre profil : refusée, sans rien rendre ni toucher', async () => {
    const f = sealProfileDataSync(CLE, texte('Loyer 700,00 €'));
    const mauvaises: Array<[string, Uint8Array]> = [];
    for (let i = 0; i < f.length; i++) {
      mauvaises.push([`tronquée à ${i}`, f.slice(0, i)]);
      for (const x of [1, 0x80, 0xff]) mauvaises.push([`octet ${i} ^ ${x}`, f.map((o, j) => (i === j ? o ^ x : o))]);
    }
    for (const [nom, m] of mauvaises) {
      const copie = m.slice();
      for (const v of Object.values(VOIES)) expect(await raison(() => v.ouvrir(CLE, m)), nom).toMatch(nom.startsWith('octet 4 ') ? /^donnee-(abimee|recente)$/ : /^donnee-abimee$/);
      expect(m).toEqual(copie);
    }
    const recente = Uint8Array.of(...f.slice(0, 4), 2, 1, 2, 3);
    for (const v of Object.values(VOIES)) {
      expect(await raison(() => v.ouvrir(newProfileKey(), f))).toBe('donnee-abimee');
      expect(await raison(() => v.ouvrir(CLE, recente))).toBe('donnee-recente');
      // Une donnée en clair donnée par erreur n'est pas une donnée « plus récente ».
      expect(await raison(() => v.ouvrir(CLE, texte('SQLite format 3\0 et la suite des octets')))).toBe('donnee-abimee');
    }
  });
});

/** L'exemplaire figé (point 16) : ne se régénère pas. Il porte `CLE`, fermée par `PASSKEY` et `CODE`. */
const FIGEE = {
  format: 'tirelire-profil',
  v: 1,
  serrures: [
    { par: 'passkey', iv: 'L5hEhPe6pQ9NDoNm', cle: 'd6Wxidx993XB-2nY8YfEXODtw8ZOkmEZ174fGNFFTK_GLPdz6dN5LuQVYZWQo-5Y' },
    { par: 'code', iv: 'W9XIaFvN0bWGslFI', cle: 'G7IFRingqN2ynWWd5O15pD85NuM8RA36fir5xboizshsH_LHFyfakWDu5TzhGMbX' },
  ],
  somme: 'IMsCJGMQMNDGbPTyYrGQZw',
};
const DONNEE_FIGEE = 'Donnée inventée du profil : 12,34 €';
const FERMEES_FIGEES = {
  asynchrone: 'VElSUAEWeWmih8Jg30lYT8HXhF1bdjPd4fMAz-SoCuc2w8OFMSPnvFMRIaYILukTpzYlN2mp7cmXBswjGNjNL3KYvndg-b8U',
  synchrone: 'VElSUAHkGVajb0H3Ljogl4fxYT7NM6nNsQCq1jnt7j8JELgJyx2hdxKh2Zs4KZrLvNRUcd3qFvlFa3I2-O0RvrR2FrvRpBFZ',
};

describe('#903 · 14 à 17. partout', () => {
  it('[niveau 0] 14. ni la clé, ni un secret, ni la donnée ne se lisent dans ce qui est fermé ni dans un refus', async () => {
    const [cle, passkey, code, clair] = [newProfileKey(), newProfileKey(), newRescueCode(), texte('Une donnée inventée, assez longue pour ne pas se trouver là par hasard')];
    const f = await closeProfileKey(cle, { passkey, code });
    const donnees = [await sealProfileData(cle, clair), sealProfileDataSync(cle, clair)];
    const abimee = { ...f, serrures: f.serrures.map((s) => ({ ...s, cle: changer(s.cle) })) };
    const refuses = await Promise.all([
      refusDe(() => ouvrir(f, { code: `${code}2` })), refusDe(() => ouvrir(f, { passkey: cle })), refusDe(() => ouvrir(abimee, { code })), refusDe(() => ouvrir({ ...f, v: 2 }, { passkey })),
      refusDe(() => closeProfileKey(cle, {})), refusDe(() => closeProfileKey(cle, { passkey: cle.slice(1) })), refusDe(() => closeProfileKey(cle, { code: `${code}2` })),
      refusDe(() => openProfileData(passkey, donnees[0]!)), refusDe(() => openProfileDataSync(cle, donnees[0]!.map((o, i) => (i === 4 ? 2 : o)))),
    ]);
    const paquet = Buffer.concat([
      texte(JSON.stringify(f)), ...f.serrures.flatMap((s) => [Buffer.from(s.iv, 'base64url'), Buffer.from(s.cle, 'base64url')]), ...donnees,
      ...refuses.map((r) => texte(`${r.message}\n${r.stack}\n${JSON.stringify(r)}\n${String(r.cause)}`)),
    ]);
    const cherche = paquet.toString('latin1').toLowerCase();
    for (const secret of [cle, passkey, clair, texte(code), texte(code.replaceAll('-', ''))]) {
      const b = Buffer.from(secret);
      // Le dernier caractère d'un base64 dépend de ce qui suivrait : le début suffit à trouver le secret.
      for (const e of [b.toString('latin1'), b.toString('hex'), b.toString('base64').replace(/=+$/, '').slice(0, -1), b.toString('base64url').slice(0, -1)]) expect(cherche.includes(e.toLowerCase())).toBe(false);
    }
  });

  it('[niveau 3] 15. les refus disent quoi faire, et que rien n’a été effacé quand une donnée est abîmée', async () => {
    const f = await closeProfileKey(CLE, { passkey: PASSKEY, code: CODE });
    const donnee = sealProfileDataSync(CLE, suite(3));
    const dit = async (g: () => unknown) => (await refusDe(g)).message;
    expect(await dit(() => ouvrir(f, { code: newRescueCode() }))).toMatch(/pas le bon.*recommencez/);
    expect(await dit(() => ouvrir(f, { passkey: AUTRE_PASSKEY }))).toMatch(/n’ouvre rien ici.*code de secours/);
    expect(await dit(() => ouvrir({ ...f, serrures: [] }, { code: CODE }))).toMatch(/peut-être le bon.*abîmé.*Rien n’a été effacé/);
    expect(await dit(() => openProfileData(newProfileKey(), donnee))).toMatch(/abîmées, ou ne sont pas de ce profil.*Rien n’a été effacé/);
    expect(await dit(() => closeProfileKey(CLE, {}))).toMatch(/Il faut une passkey ou un code de secours/);
    expect(await dit(() => closeProfileKey(CLE, { passkey: suite(31) }))).toMatch(/Choisissez-en une autre/);
    for (const g of [() => ouvrir({ ...f, v: 2 }, { code: CODE }), () => openProfileDataSync(CLE, donnee.map((o, i) => (i === 4 ? 2 : o)))]) expect(await dit(g)).toMatch(/version plus récente.*mettez à jour Tirelire.*Rien n’a été effacé/);
  });

  it('[niveau 0] 16. l’exemplaire figé s’ouvre avec ses secrets, par les deux voies', async () => {
    expect(profileOpeners(FIGEE)).toEqual(['passkey', 'code']);
    for (const s of [{ passkey: PASSKEY }, { code: CODE }]) {
      const cle = await ouvrir(FIGEE, s);
      expect(cle).toEqual(CLE);
      for (const f of Object.values(FERMEES_FIGEES)) for (const v of Object.values(VOIES)) expect(await v.ouvrir(cle, Buffer.from(f, 'base64url'))).toEqual(texte(DONNEE_FIGEE));
    }
  });

  it('[niveau 4] 16. l’exemplaire figé se lit sans le code du cœur : HKDF-SHA-256 et AES-256-GCM de Node', () => {
    const lire = (secret: Uint8Array, etiquette: string, authentifie: Uint8Array, iv: Buffer, blob: Buffer) => {
      const d = createDecipheriv('aes-256-gcm', Buffer.from(hkdfSync('sha256', secret, '', etiquette, 32)), iv);
      d.setAAD(authentifie);
      d.setAuthTag(blob.subarray(-16));
      return Buffer.concat([d.update(blob.subarray(0, -16)), d.final()]);
    };
    const secrets: Record<string, Uint8Array> = { passkey: PASSKEY, code: texte(CODE.replaceAll('-', '')) };
    for (const { par, iv, cle } of FIGEE.serrures) expect([...lire(secrets[par]!, `tirelire/profil/${par}/v1`, texte(`tirelire-profil\n1\n${par}`), Buffer.from(iv, 'base64url'), Buffer.from(cle, 'base64url'))]).toEqual([...CLE]);
    for (const f of Object.values(FERMEES_FIGEES)) {
      const b = Buffer.from(f, 'base64url');
      expect(lire(CLE, 'tirelire/profil/donnees/v1', b.subarray(0, 5), b.subarray(5, 17), b.subarray(17)).toString()).toBe(DONNEE_FIGEE);
    }
  });

  it('[niveau 4] 17. le chiffrement n’est écrit qu’une fois, dans `chiffrement.ts`', () => {
    const src = join(import.meta.dirname, '../src');
    const qui = readdirSync(src).filter((f) => /AES-GCM'|noble\/ciphers|noble\/hashes\/hkdf|\.subtle|btoa\(/.test(readFileSync(join(src, f), 'utf8')));
    expect(qui).toEqual(['chiffrement.ts']);
  });
});
