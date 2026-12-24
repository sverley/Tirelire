/** La clé d'un jeu, l'invitation et l'enveloppe, au cœur et par la ligne de commande (#740). Données et clés inventées (D84). */
import { createDecipheriv, hkdfSync } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { cheminInstance, COMMANDES, executer } from '../bin/commandes.js';
import {
  ecrireBudgetJson,
  ecrireLeProjet,
  createInvitation,
  exampleLedger,
  exportBundle,
  hasDatasetKey,
  importBundle,
  instanceApresRemplacement,
  invitationEffect,
  joinWithInvitation,
  keyId,
  LedgerStore,
  makeBundleFile,
  memoryTransportPair,
  openMessage,
  readInvitation,
  receiveBundleFile,
  relayRoom,
  runSync,
  sealMessage,
  setRelayAddress,
  type Envelope,
  type InstanceState,
} from '../src/index.js';
import { dansSonJeu, rejoint } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const neuf = (siteId?: string, instance?: InstanceState) => LedgerStore.create({ sqlJs: SQL, ...(siteId ? { siteId } : {}), ...(instance ? { instance } : {}) });
const ouvrir = (bytes: Uint8Array, instance?: InstanceState) => LedgerStore.create({ sqlJs: SQL, bytes, verifier: true, ...(instance ? { instance } : {}) });
const garni = async (siteId: string) => {
  const s = await neuf(siteId);
  s.upsert('categories', { id: `cat-${siteId}`, name: `Courses de ${siteId}`, nature: 'expense' });
  return s;
};
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
const tout = (s: LedgerStore) => ({ octets: Buffer.from(s.export()).toString('base64'), instance: s.instanceState() });
/** Le JSON que code une invitation, lu sans le cœur. */
const contenu = (invitation: string) => JSON.parse(Buffer.from(invitation.split('#rejoindre=')[1]!, 'base64url').toString('utf8')) as Record<string, any>;
const invitationDe = (o: unknown) => '#rejoindre=' + Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const cleDe = (s: LedgerStore) => contenu(createInvitation(s))['key'] as string;
const refus = (p: Promise<unknown>) => p.then(() => 'accepté', (e: Error) => e.message);

describe('[niveau 4] #740 · 1 à 3. la clé', () => {
  it('« Inviter » tire 32 octets, une fois pour toutes ; deux jeux n’ont pas la même', async () => {
    const [a, b] = [await garni('a'), await garni('b')];
    expect(hasDatasetKey(a)).toBe(false);
    const cle = cleDe(a);
    expect(Buffer.from(cle, 'base64url')).toHaveLength(32);
    expect([cleDe(a), hasDatasetKey(a)]).toEqual([cle, true]);
    expect(cleDe(b)).not.toBe(cle);
  });

  it('sans clé, le direct et le fichier refusent, n’en créent pas, n’envoient et n’écrivent rien', async () => {
    const [a, sans] = [dansSonJeu(await garni('a')), await garni('s')];
    const avant = tout(sans);
    const [x] = memoryTransportPair();
    let partis = 0;
    const paquet = (await makeBundleFile(a)).text;
    for (const essai of [runSync(sans, { ...x, send: () => void partis++ }), makeBundleFile(sans), receiveBundleFile(sans, paquet), sealMessage(sans, {})])
      expect(await refus(essai)).toMatch(/pas de clé.*Invitez.*rejoignez/);
    expect(() => relayRoom(sans)).toThrow(/pas de clé/);
    expect([partis, tout(sans)]).toEqual([0, avant]);
  });

  it('le salon, le kid et une enveloppe se retrouvent d’après docs/synchronisation.md seul, sans le code du cœur', async () => {
    const a = dansSonJeu(await garni('a'));
    const cle = Buffer.from(cleDe(a), 'base64url');
    const derive = (etiquette: string, n: number) => Buffer.from(hkdfSync('sha256', cle, Buffer.alloc(0), Buffer.from(etiquette, 'utf8'), n));
    expect(relayRoom(a)).toBe(derive('tirelire/salon/v1', 32).toString('base64url'));
    expect(keyId(a)).toBe(derive('tirelire/empreinte/v1', 16).toString('base64url'));
    // Valeurs figées pour la clé 00 01 … 1f : les changer couperait les appareils déjà reliés.
    expect([relayRoom(a), keyId(a)]).toMatchInlineSnapshot(`
      [
        "AbfoNeId2tTm1pqy0aAXj5LZ4UXSSqsTOQDg0ln49yA",
        "yXg5hrdg2NB4lGBIC9Yq6w",
      ]
    `);
    // Ce qu'exigent les relais d'aujourd'hui d'un salon (server.mjs, relais.php).
    expect(relayRoom(a)).toMatch(/^[A-Za-z0-9_-]{8,64}$/);

    const e = JSON.parse((await makeBundleFile(a, undefined, 'Téléphone')).text) as Envelope;
    const blob = Buffer.from(e.blob, 'base64url');
    const d = createDecipheriv('aes-256-gcm', derive('tirelire/chiffrement/v1', 32), Buffer.from(e.iv, 'base64url'));
    d.setAAD(Buffer.from(`${e.format}\n${e.v}\n${e.kid}`, 'utf8'));
    d.setAuthTag(blob.subarray(-16));
    const clair = JSON.parse(inflateRawSync(Buffer.concat([d.update(blob.subarray(0, -16)), d.final()])).toString('utf8'));
    expect(clair).toMatchObject({ format: 'tirelire-etat', type: 'paquet', dataset: a.datasetId, name: 'Téléphone', rows: a.rowsNewerThan({}) });
  });

  it('la clé et le relais survivent à la réouverture et à la restauration du même jeu, et s’oublient avec un autre', async () => {
    const a = await garni('a');
    const cle = cleDe(a);
    setRelayAddress(a, 'https://relais.exemple.invalid');
    const [fichier, etat] = [a.export(), a.instanceState()];
    for (const instance of [etat, instanceApresRemplacement(etat)]) {
      const r = await ouvrir(fichier, instance);
      expect([cleDe(r), contenu(createInvitation(r))['relay']]).toEqual([cle, 'https://relais.exemple.invalid']);
      const autre = await ouvrir((await garni('b')).export(), instance);
      expect([hasDatasetKey(autre), contenu(createInvitation(autre))['relay']]).toEqual([false, undefined]);
      expect(hasDatasetKey(await neuf(undefined, instance))).toBe(false);
    }
  });

  it('ni la clé, ni le salon, ni l’invitation ne sont dans le fichier, le paquet ou le budget JSON, sous aucune écriture', async () => {
    const a = await garni('a');
    const invitation = createInvitation(a, { name: 'Téléphone' });
    const octets = Buffer.from(cleDe(a), 'base64url');
    const secrets = [octets, Buffer.from(relayRoom(a), 'base64url')].flatMap((o) => [o.toString('base64url'), o.toString('base64').replace(/=+$/, ''), o.toString('hex'), o.toString('latin1')]);
    secrets.push(invitation.split('=')[1]!);
    const sorties = { fichier: Buffer.from(a.export()).toString('latin1'), paquet: (await makeBundleFile(a)).text, budget: JSON.stringify(ecrireBudgetJson(a.load())) };
    for (const [nom, s] of Object.entries(sorties)) for (const secret of secrets) expect(s.includes(secret), nom).toBe(false);
  });
});

describe('[niveau 4] #740 · 4. le texte de l’invitation', () => {
  it('dit le jeu, le nom s’il y en a un, la clé, et le relais seulement s’il est enregistré', async () => {
    const a = await garni('a');
    expect(createInvitation(a)).toMatch(/^#rejoindre=[A-Za-z0-9_-]+$/);
    const nue = createInvitation(a, { appAddress: 'https://exemple.invalid/app/#ailleurs' });
    expect(nue).toMatch(/^https:\/\/exemple\.invalid\/app\/#rejoindre=[A-Za-z0-9_-]+$/);
    expect(contenu(nue)).toEqual({ v: 1, dataset: a.datasetId, key: cleDe(a) });
    setRelayAddress(a, 'https://relais.exemple.invalid/t');
    const complete = createInvitation(a, { name: 'Téléphone d’Élodie' });
    expect(contenu(complete)).toEqual({ v: 1, dataset: a.datasetId, name: 'Téléphone d’Élodie', key: cleDe(a), relay: 'https://relais.exemple.invalid/t' });
    expect(readInvitation(complete)).toEqual({ dataset: a.datasetId, name: 'Téléphone d’Élodie', key: cleDe(a), relay: 'https://relais.exemple.invalid/t' });
  });

  it('se lit avec des blancs autour, coupée en lignes, sans l’adresse, avec un champ inconnu', async () => {
    const a = await garni('a');
    const texte = createInvitation(a, { appAddress: 'https://exemple.invalid/' });
    const lue = readInvitation(texte);
    for (const t of [`  \n${texte}\r\n `, texte.slice(texte.indexOf('#')), texte.replace(/(.{40})/g, '$1\n'), invitationDe({ ...contenu(texte), nouveau: { x: 1 } })]) expect(readInvitation(t)).toEqual(lue);
  });

  it('étrangère, tronquée, abîmée ou plus récente, elle se refuse en le disant, sans redire son texte', async () => {
    const a = await garni('a');
    const texte = createInvitation(a);
    const c = contenu(texte);
    const codes = texte.split('=')[1]!;
    expect(() => readInvitation('bonjour')).toThrow(/pas une invitation de Tirelire/);
    expect(() => readInvitation(invitationDe({ ...c, v: 2, key: undefined }))).toThrow(/version plus récente.*mettez à jour Tirelire sur cet appareil/);
    const abimees = [
      ...Array.from({ length: codes.length }, (_, n) => '#rejoindre=' + codes.slice(0, n)),
      '#rejoindre=é', invitationDe('null'), invitationDe('[]'), invitationDe({ ...c, v: 0 }), invitationDe({ ...c, v: '1' }), invitationDe({ ...c, dataset: 'x' }), invitationDe({ ...c, key: c['key'].slice(1) }),
      invitationDe({ ...c, name: 3 }), invitationDe({ ...c, relay: 'javascript:alert(1)' }),
    ];
    for (const t of abimees) {
      let dit = '';
      try {
        readInvitation(t);
      } catch (e) {
        dit = (e as Error).message;
      }
      expect(dit, t).toMatch(/incomplète ou abîmée.*Rien n’a changé/);
      expect(dit).not.toContain(c['key']);
    }
  });
});

describe('[niveau 4] #740 · 5 à 7. rejoindre', () => {
  it('le même jeu : la clé et le relais seulement ; une instance vierge : l’identité aussi, et une autre invitation la remplace', async () => {
    const a = await garni('a');
    setRelayAddress(a, 'https://relais.exemple.invalid');
    const inv = readInvitation(createInvitation(a));
    const copie = await ouvrir(a.export());
    expect(joinWithInvitation(copie, inv)).toBe('key');
    expect([copie.datasetId, lignes(copie), createInvitation(copie)]).toEqual([a.datasetId, lignes(a), createInvitation(a)]);

    const v = await neuf('v');
    expect(joinWithInvitation(v, readInvitation(createInvitation(await garni('b'))))).toBe('join');
    expect([v.isBlank(), invitationEffect(v, inv), joinWithInvitation(v, inv)]).toEqual([true, 'join', 'join']);
    expect([v.datasetId, keyId(v), lignes(v)]).toEqual([a.datasetId, keyId(a), []]);
  });

  it('un autre jeu : refus, et rien ne change', async () => {
    const [a, b] = [await garni('a'), dansSonJeu(await garni('b'))];
    const avant = tout(b);
    expect(() => joinWithInvitation(b, readInvitation(createInvitation(a)))).toThrow(/deux jeux de données différents.*copie.*Tout effacer.*rejoignez/);
    expect(tout(b)).toEqual(avant);
  });

  it('une clé différente fait repartir le relais de zéro, la même non', async () => {
    const a = dansSonJeu(await garni('a'));
    a.setLocal('relay_pushed', '{"a":"z"}');
    a.setLocal('relay_pulled_after', '7');
    dansSonJeu(a);
    expect([a.getLocal('relay_pushed'), a.getLocal('relay_pulled_after')]).toEqual(['{"a":"z"}', '7']);
    const ailleurs = await ouvrir(a.export());
    joinWithInvitation(a, readInvitation(createInvitation(ailleurs)));
    expect([a.getLocal('relay_pushed'), a.getLocal('relay_pulled_after')]).toEqual([undefined, undefined]);
  });

  it('recevoir ne prend jamais l’identité d’un autre jeu, même vierge et avec la même clé', async () => {
    const a = dansSonJeu(await garni('a'));
    for (const v of [dansSonJeu(await neuf('v')), dansSonJeu(await garni('w'))]) {
      const avant = tout(v);
      expect(() => importBundle(v, exportBundle(a))).toThrow(/deux jeux/);
      expect(await refus(receiveBundleFile(v, (await makeBundleFile(a)).text))).toMatch(/deux jeux/);
      const [x, y] = memoryTransportPair();
      for (const r of await Promise.all([refus(runSync(a, x)), refus(runSync(v, y))])) expect(r).toMatch(/deux jeux/);
      expect(tout(v)).toEqual(avant);
    }
  });
});

describe('[niveau 4] #740 · 8 à 10. l’enveloppe', () => {
  it('le même message, deux fois sous enveloppe, donne deux iv et deux blob ; rien ne s’y relit', async () => {
    const a = dansSonJeu(await garni('a'));
    const [p, q] = [JSON.parse((await makeBundleFile(a, undefined, 'Téléphone')).text), JSON.parse((await makeBundleFile(a, undefined, 'Téléphone')).text)] as [Envelope, Envelope];
    expect(Object.keys(p)).toEqual(['format', 'v', 'kid', 'iv', 'blob']);
    expect([p.format, p.v, p.kid === q.kid, p.iv === q.iv, p.blob === q.blob]).toEqual(['tirelire-enveloppe', 1, true, false, false]);
    const lisible = JSON.stringify(p) + Buffer.from(p.blob, 'base64url').toString('latin1');
    for (const mot of ['Courses', 'Téléphone', a.datasetId, 'cat-a']) expect(lisible).not.toContain(mot);
  });

  it('en direct, tout message passe sous enveloppe', async () => {
    const a = dansSonJeu(await garni('a'));
    const b = rejoint(a, await neuf('b'));
    const [x, y] = memoryTransportPair();
    const vus: Envelope[] = [];
    const espion = (t: typeof x) => ({ ...t, send: (e: Envelope) => (vus.push(e), t.send(e)) });
    await Promise.all([runSync(a, espion(x), { name: 'A' }), runSync(b, espion(y), { name: 'B' })]);
    expect(vus.length).toBe(10);
    for (const e of vus) expect(Object.keys(e)).toEqual(['format', 'v', 'kid', 'iv', 'blob']);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('chaque refus dit son cas et quoi faire, et rien ne change', async () => {
    const a = dansSonJeu(await garni('a'));
    const b = rejoint(a, await neuf('b'));
    await receiveBundleFile(b, (await makeBundleFile(a, undefined, 'A')).text);
    b.setLocal('relay_pulled_after', '3');
    a.upsert('categories', { id: 'plus', name: 'Plus', nature: 'expense' });
    const autreCle = await ouvrir(a.export());
    createInvitation(autreCle);
    const bon = JSON.parse((await makeBundleFile(a)).text) as Envelope;
    const ABIME = /abîmé/;
    const cas: Array<[string, unknown, RegExp]> = [
      ['autre clé', JSON.parse((await makeBundleFile(autreCle)).text), /pas la même clé.*Invitez l’un depuis l’autre/],
      ['format', { ...bon, format: 'tirelire-enveloppf' }, ABIME],
      ['v', { ...bon, v: 0 }, ABIME],
      ['v plus grand, contenu d’ici', { ...bon, v: 2 }, ABIME],
      ['v absent', { ...bon, v: undefined }, ABIME],
      ['kid', { ...bon, kid: keyId(autreCle) }, ABIME],
      ['iv', { ...bon, iv: 'AAAAAAAAAAAAAAAA' }, ABIME],
      ['iv et blob échangés', { ...bon, iv: bon.blob, blob: bon.iv }, ABIME],
      ['blob tronqué', { ...bon, blob: bon.blob.slice(0, -4) }, ABIME],
      ['v plus grand', { ...bon, v: 2, blob: 'AAAA' }, /version plus récente.*mettez à jour Tirelire sur cet appareil/],
      ['en clair', exportBundle(a), /version antérieure.*mettez à jour/],
      ['en clair, d’avant D58', { format: 'tirelire-changes', entries: [] }, /version antérieure/],
      ['message direct en clair', { type: 'hello', site: 'x' }, /version antérieure/],
      ['étranger', { nom: 'x' }, /pas un paquet/],
      ['étranger', [1], /pas un paquet/],
    ];
    const avant = tout(b);
    for (const [nom, e, dit] of cas) {
      expect(await refus(receiveBundleFile(b, JSON.stringify(e))), nom).toMatch(dit);
      // En direct, le même refus, dit aussi à l'autre.
      const [x, y] = memoryTransportPair();
      const envoyes: Envelope[] = [];
      const fin = refus(runSync(b, { ...x, send: (m) => void envoyes.push(m) }));
      await y.send(e as Envelope);
      expect(await fin, nom).toMatch(dit);
      expect(await openMessage(a, envoyes.at(-1)), nom).toMatchObject({ type: 'bye', refused: expect.stringMatching(dit) });
      expect(tout(b), nom).toEqual(avant);
    }
    expect(await refus(receiveBundleFile(b, 'pas du JSON'))).toMatch(/illisible/);
    expect(tout(b)).toEqual(avant);
    expect((await receiveBundleFile(b, JSON.stringify(bon))).applied).toBe(1);
  });

  it('un caractère changé n’importe où dans l’iv, le blob ou le kid se refuse', async () => {
    const a = dansSonJeu(await garni('a'));
    const bon = await sealMessage(a, { type: 'x' });
    for (const champ of ['kid', 'iv', 'blob'] as const)
      for (let i = 0; i < bon[champ].length; i++) {
        const c = bon[champ];
        const e = { ...bon, [champ]: c.slice(0, i) + (c[i] === 'A' ? 'B' : 'A') + c.slice(i + 1) };
        expect(await refus(openMessage(a, e)), `${champ} ${i}`).toMatch(/abîmé/);
      }
  });

  it('en direct, deux clés différentes : les deux appareils le disent', async () => {
    const a = dansSonJeu(await garni('a'));
    const b = await ouvrir(a.export());
    createInvitation(b);
    const avant = [tout(a), tout(b)];
    const [x, y] = memoryTransportPair();
    for (const r of await Promise.all([refus(runSync(a, x)), refus(runSync(b, y))])) expect(r).toMatch(/pas la même clé/);
    expect([tout(a), tout(b)]).toEqual(avant);
  });
});

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (x) => (sortie += x + '\n'), erreur: (x) => (erreur += x + '\n') });
  sorties += sortie + erreur;
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
/** Tout ce que la ligne de commande a dit, pour y chercher un secret. */
let sorties = '';
async function dossier() {
  const d = mkdtempSync(join(tmpdir(), 'tirelire-740-'));
  sorties = '';
  const f = join(d, 'budget.sqlite');
  return { d, f };
}

describe('[niveau 4] #740 · 16 et 17. la ligne de commande', () => {
  it('inviter, rejoindre, puis un paquet dans chaque sens avec l’application ; aucune sortie ne dit la clé', async () => {
    const [{ d, f }, { d: d2, f: f2 }] = [await dossier(), await dossier()];
    const app = await neuf('app');
    ecrireLeProjet(app, exampleLedger());
    writeFileSync(f, app.export());
    const octets = readFileSync(f);

    // Sans clé : rien.
    const sans = await jouer(['faire-paquet', f], d);
    expect([sans.code, sans.erreur]).toEqual([1, expect.stringMatching(/pas de clé/)]);
    // La session invite.
    const inv = await jouer(['inviter', f], d);
    expect(inv.code, inv.erreur).toBe(0);
    const chemin = join(d, 'budget.sqlite.invitation.txt');
    const texte = readFileSync(chemin, 'utf8');
    expect([texte.startsWith('#rejoindre='), readFileSync(f).equals(octets), statSync(chemin).mode & 0o077, statSync(cheminInstance(f)).mode & 0o077]).toEqual([true, true, 0, 0]);
    await jouer(['inviter', f, '--sortie', 'deux.txt', '--application', 'https://exemple.invalid/'], d);
    expect(readInvitation(readFileSync(join(d, 'deux.txt'), 'utf8')).key).toBe(readInvitation(texte).key);

    // L'application rejoint, et le paquet passe.
    joinWithInvitation(app, readInvitation(texte));
    const paquet = readFileSync((await jouer(['faire-paquet', f], d)).json()['bundle'], 'utf8');
    expect(Object.keys(JSON.parse(paquet))).toEqual(['format', 'v', 'kid', 'iv', 'blob']);
    await receiveBundleFile(app, paquet);

    // L'application invite un fichier vierge : proposé, puis validé ; ensuite son paquet s'y reçoit.
    writeFileSync(f2, (await neuf()).export());
    writeFileSync(join(d2, 'invitation.txt'), createInvitation(app, { name: 'Téléphone' }) + '\n');
    const p = await jouer(['rejoindre', f2, '--invitation', 'invitation.txt'], d2);
    expect(p.code, p.erreur).toBe(0);
    const avant = readFileSync(f2);
    expect((await ouvrir(new Uint8Array(avant))).datasetId).not.toBe(app.datasetId);
    expect((await jouer(['rejoindre', f2, '--invitation', 'invitation.txt', '--valider', p.json()['proposal']], d2)).code).toBe(0);
    writeFileSync(join(d2, 'p.json'), (await makeBundleFile(app, undefined, 'Téléphone')).text);
    const q = await jouer(['recevoir-paquet', f2, '--paquet', 'p.json'], d2);
    expect(q.code, q.erreur).toBe(0);
    expect((await jouer(['recevoir-paquet', f2, '--paquet', 'p.json', '--valider', q.json()['proposal']], d2)).code).toBe(0);
    const lu = await ouvrir(new Uint8Array(readFileSync(f2)));
    expect([lu.datasetId, lignes(lu)]).toEqual([app.datasetId, lignes(app)]);

    for (const secret of [readInvitation(texte).key, relayRoom(app), texte.split('=')[1]!, createInvitation(app, { name: 'Téléphone' }).split('=')[1]!]) expect(sorties).not.toContain(secret);
  });

  it('rejoindre refuse un autre jeu et une invitation abîmée, code 1 ; une invitation en argument, code 2 sans la redire', async () => {
    const { d, f } = await dossier();
    writeFileSync(f, (await garni('a')).export());
    const autre = createInvitation(await garni('b'));
    writeFileSync(join(d, 'autre.txt'), autre);
    writeFileSync(join(d, 'abimee.txt'), autre.slice(0, -5));
    const avant = Object.fromEntries(readdirSync(d).map((n) => [n, readFileSync(join(d, n), 'latin1')]));
    for (const [n, dit] of [['autre.txt', /deux jeux/], ['abimee.txt', /abîmée/]] as const) {
      const r = await jouer(['rejoindre', f, '--invitation', n], d);
      expect([r.code, r.erreur]).toEqual([1, expect.stringMatching(dit)]);
    }
    for (const args of [['rejoindre', f, '--invitation', autre], ['rejoindre', f, autre], ['inviter', f, '--sortie', autre]]) expect((await jouer(args, d)).code).toBe(2);
    expect(sorties).not.toContain(autre.split('=')[1]!);
    expect(Object.fromEntries(readdirSync(d).map((n) => [n, readFileSync(join(d, n), 'latin1')]))).toEqual(avant);
    expect(COMMANDES.map((c) => c.nom)).toEqual(expect.arrayContaining(['inviter', 'rejoindre']));
  });

  it('un paquet fermé avec une autre clé, ou en clair : recevoir-paquet refuse, code 1', async () => {
    const { d, f } = await dossier();
    const a = await garni('a');
    writeFileSync(f, a.export());
    await jouer(['inviter', f], d);
    writeFileSync(join(d, 'autre.json'), (await makeBundleFile(dansSonJeu(await ouvrir(a.export())))).text);
    writeFileSync(join(d, 'clair.json'), JSON.stringify(exportBundle(a)));
    for (const [n, dit] of [['autre.json', /pas la même clé/], ['clair.json', /version antérieure/]] as const) {
      const r = await jouer(['recevoir-paquet', f, '--paquet', n], d);
      expect([r.code, r.erreur]).toEqual([1, expect.stringMatching(dit)]);
    }
  });
});
