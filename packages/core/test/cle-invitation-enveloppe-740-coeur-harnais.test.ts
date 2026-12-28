// Harnais d'audit de #740, hors registre : le cœur et la ligne de commande (tests du codeur retenus, et complétés).
// Au registre (I8), niveaux 0 et 1 : `apps/web/test/cle-invitation-enveloppe-740-harnais.test.ts` ; l'écran, à côté,
// dans `-ecran-harnais.test.ts`.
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
  approveEntry,
  beginGroup,
  entryReplyText,
  entryRequestText,
  instanceIdentity,
  inviteToGroup,
  readEntryInvitation,
  readEntryReply,
  readEntryRequest,
  requestEntry,
  exampleLedger,
  exportBundle,
  hasDatasetKey,
  instanceApresRemplacement,
  keyId,
  LedgerStore,
  makeBundleFile,
  receiveBundleFile,
  relayAddress,
  relayRoom,
  setRelayAddress,
  type Envelope,
  type InstanceState,
  type InviteOptions,
} from '../src/index.js';
import { parTexte } from './entree-933-essai.js';
import { CLE, dansSonJeu, JEU } from './jeu-d-essai.js';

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
/** La clé du jeu, dont le premier geste commence le groupe. */
const cleDe = (s: LedgerStore) => (beginGroup(s), s.getLocal('dataset_key')!);
const inviter = (s: LedgerStore, options: Partial<InviteOptions> = {}) => inviteToGroup(s, { kind: 'appareil', ...options });

describe('[niveau 2] #740 · 1 à 3. la clé', () => {
  it('« Inviter » tire 32 octets, une fois pour toutes ; deux jeux n’ont pas la même', async () => {
    const [a, b] = [await garni('a'), await garni('b')];
    expect(hasDatasetKey(a)).toBe(false);
    inviter(a);
    const cle = cleDe(a);
    expect(Buffer.from(cle, 'base64url')).toHaveLength(32);
    inviter(a);
    expect([cleDe(a), hasDatasetKey(a)]).toEqual([cle, true]);
    expect(cleDe(b)).not.toBe(cle);
  });

  it('[niveau 1] le salon, le kid et une enveloppe se retrouvent d’après docs/synchronisation.md seul, sans le code du cœur', async () => {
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
    const signe = JSON.parse(inflateRawSync(Buffer.concat([d.update(blob.subarray(0, -16)), d.final()])).toString('utf8')) as { by: string; sig: string; message: string };
    expect(Object.keys(signe).sort()).toEqual(['by', 'message', 'sig']);
    const clair = JSON.parse(signe.message);
    expect(clair).toMatchObject({ format: 'tirelire-etat', type: 'lignes', dataset: a.datasetId, name: 'Téléphone', rows: a.rowsNewerThan({}) });
  });

  it('la clé et le relais survivent à la réouverture et à la restauration du même jeu, et s’oublient avec un autre', async () => {
    const a = await garni('a');
    const cle = cleDe(a);
    setRelayAddress(a, 'https://relais.exemple.invalid');
    const [fichier, etat] = [a.export(), a.instanceState()];
    for (const instance of [etat, instanceApresRemplacement(etat)]) {
      const r = await ouvrir(fichier, instance);
      expect([cleDe(r), relayAddress(r)]).toEqual([cle, 'https://relais.exemple.invalid']);
      const autre = await ouvrir((await garni('b')).export(), instance);
      expect([hasDatasetKey(autre), relayAddress(autre)]).toEqual([false, undefined]);
      expect(hasDatasetKey(await neuf(undefined, instance))).toBe(false);
    }
  });

  it('[niveau 0] ni la clé, ni le salon, ni l’invitation ne sont dans le fichier, le paquet ou le budget JSON, sous aucune écriture', async () => {
    const a = await garni('a');
    const invitation = inviter(a, { name: 'Téléphone' });
    const octets = Buffer.from(cleDe(a), 'base64url');
    const secrets = [octets, Buffer.from(relayRoom(a), 'base64url')].flatMap((o) => [o.toString('base64url'), o.toString('base64').replace(/=+$/, ''), o.toString('hex'), o.toString('latin1')]);
    secrets.push(invitation.split('=')[1]!);
    const sorties = { fichier: Buffer.from(a.export()).toString('latin1'), paquet: (await makeBundleFile(a)).text, budget: JSON.stringify(ecrireBudgetJson(a.load())) };
    for (const [nom, s] of Object.entries(sorties)) for (const secret of secrets) expect(s.includes(secret), nom).toBe(false);
  });
});

describe('[niveau 2] #740 · 4. le texte de l’invitation', () => {
  it('dit le jeu, le nom s’il y en a un, qui invite et son secret, jamais la clé ni un relais qu’elle ne joint pas', async () => {
    const a = await garni('a');
    expect(inviter(a)).toMatch(/^#rejoindre=[A-Za-z0-9_-]+$/);
    setRelayAddress(a, 'https://relais.exemple.invalid/t');
    const nue = inviter(a, { appAddress: 'https://exemple.invalid/app/#ailleurs' });
    expect(nue).toMatch(/^https:\/\/exemple\.invalid\/app\/#rejoindre=[A-Za-z0-9_-]+$/);
    const [by, secret] = [instanceIdentity(a).id, expect.stringMatching(/^[\w-]{43}$/)];
    expect(contenu(nue)).toEqual({ v: 2, dataset: a.datasetId, by, secret });
    const nommee = inviter(a, { name: 'Téléphone d’Élodie' });
    expect(contenu(nommee)).toEqual({ v: 2, dataset: a.datasetId, name: 'Téléphone d’Élodie', by, secret });
    expect(readEntryInvitation(nommee)).toEqual({ dataset: a.datasetId, name: 'Téléphone d’Élodie', by, secret: contenu(nommee)['secret'] });
    expect(nue + nommee).not.toContain(cleDe(a));
  });

  it('se lit avec des blancs autour, coupée en lignes, sans l’adresse, avec un champ inconnu', async () => {
    const a = await garni('a');
    const texte = inviter(a, { appAddress: 'https://exemple.invalid/' });
    const lue = readEntryInvitation(texte);
    for (const t of [`  \n${texte}\r\n `, texte.slice(texte.indexOf('#')), texte.replace(/(.{40})/g, '$1\n'), invitationDe({ ...contenu(texte), nouveau: { x: 1 } })]) expect(readEntryInvitation(t)).toEqual(lue);
  });

  it('étrangère, tronquée, abîmée ou plus récente, elle se refuse en le disant, sans redire son texte', async () => {
    const a = await garni('a');
    const texte = inviter(a);
    const c = contenu(texte);
    const codes = texte.split('=')[1]!;
    expect(() => readEntryInvitation('bonjour')).toThrow(/ne vient pas de Tirelire/);
    expect(() => readEntryInvitation(invitationDe({ ...c, v: 3, secret: undefined }))).toThrow(/version plus récente.*mettez à jour Tirelire sur cet appareil/);
    const abimees = [
      ...Array.from({ length: codes.length }, (_, n) => '#rejoindre=' + codes.slice(0, n)),
      '#rejoindre=é', invitationDe('null'), invitationDe('[]'), invitationDe({ ...c, v: 0 }), invitationDe({ ...c, v: '2' }), invitationDe({ ...c, dataset: 'x' }), invitationDe({ ...c, secret: c['secret'].slice(1) }),
      invitationDe({ ...c, name: 3 }),
    ];
    for (const t of abimees) {
      let dit = '';
      try {
        readEntryInvitation(t);
      } catch (e) {
        dit = (e as Error).message;
      }
      expect(dit, t).toMatch(/incomplète ou abîmée.*Rien n’a changé/);
      expect(dit).not.toContain(c['secret']);
    }
    // Une adresse de relais qui n'en est pas une s'écarte, et l'invitation vaut encore (#31, point 14).
    const { relay, relayRefused, secret } = readEntryInvitation(invitationDe({ ...c, relay: 'javascript:alert(1)' }));
    expect([relay, !!relayRefused, secret]).toEqual([undefined, true, c['secret']]);
  });
});

describe('[niveau 2] #740 · 5 et 6. rejoindre', () => {
  it('le même jeu : la clé et la liste seulement ; une instance vierge : l’identité aussi, et une autre invitation la remplace', async () => {
    const a = await garni('a');
    const copie = await ouvrir(a.export());
    expect(await parTexte(a, copie)).toMatchObject({ accepted: true, effect: 'key' });
    expect([copie.datasetId, lignes(copie), cleDe(copie)]).toEqual([a.datasetId, lignes(a), cleDe(a)]);

    const v = await neuf('v');
    expect(await parTexte(await garni('b'), v)).toMatchObject({ effect: 'join' });
    expect(v.isBlank()).toBe(true);
    expect(await parTexte(a, v)).toMatchObject({ effect: 'join' });
    expect([v.datasetId, keyId(v), lignes(v)]).toEqual([a.datasetId, keyId(a), []]);
  });

  it('un autre jeu : refus, et rien ne change', async () => {
    const [a, b] = [await garni('a'), dansSonJeu(await garni('b'))];
    const avant = tout(b);
    expect(() => requestEntry(b, readEntryInvitation(inviter(a)))).toThrow(/deux jeux de données différents.*invitation.*l’ouvre à côté/);
    expect(tout(b)).toEqual(avant);
  });

  it('une clé différente fait repartir le relais de zéro, la même non', async () => {
    const a = await garni('a');
    const b = await ouvrir(a.export());
    await parTexte(a, b);
    b.setLocal('relay_pushed', '{"a":"z"}');
    b.setLocal('relay_pulled_after', '7');
    await parTexte(a, b);
    expect([b.getLocal('relay_pushed'), b.getLocal('relay_pulled_after')]).toEqual(['{"a":"z"}', '7']);
    await parTexte(await ouvrir(a.export()), b);
    expect([b.getLocal('relay_pushed'), b.getLocal('relay_pulled_after')]).toEqual([undefined, undefined]);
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

/** Un secret que tient l'instance de ce fichier. */
const tenu = (f: string, cle: string) => (JSON.parse(readFileSync(cheminInstance(f), 'utf8')) as { instance: InstanceState }).instance.local![cle]!;
/** `app` demande à entrer par cette invitation, et la session l'approuve : proposé, puis validé (#925). */
async function approuvee(app: LedgerStore, f: string, d: string, invitation: string) {
  requestEntry(app, readEntryInvitation(invitation), { name: 'Téléphone' });
  writeFileSync(join(d, 'demande.txt'), await entryRequestText(app));
  const args = ['approuver', f, '--demande', 'demande.txt'];
  const p = await jouer(args, d);
  expect(p.code, p.erreur).toBe(0);
  const a = await jouer([...args, '--valider', p.json()['proposal']], d);
  expect(a.code, a.erreur).toBe(0);
  expect(await readEntryReply(app, readFileSync(a.json()['reply'], 'utf8'))).toMatchObject({ accepted: true });
}
/** La session demande à entrer chez `app`, qui l'approuve. */
async function approuveePar(app: LedgerStore, f: string, d: string, invitation: string) {
  writeFileSync(join(d, 'invitation.txt'), invitation + '\n');
  const args = ['rejoindre', f, '--invitation', 'invitation.txt'];
  const p = await jouer(args, d);
  expect(p.code, p.erreur).toBe(0);
  const avant = readFileSync(f);
  const r = await jouer([...args, '--valider', p.json()['proposal']], d);
  expect(r.code, r.erreur).toBe(0);
  expect(readFileSync(f).equals(avant)).toBe(true); // demander ne change rien aux données
  const vue = await readEntryRequest(app, readFileSync(r.json()['request'], 'utf8'));
  expect(vue.asking!.number).toBe(r.json()['number']);
  approveEntry(app, vue.asking!);
  writeFileSync(join(d, 'reponse.txt'), (await entryReplyText(app))!.text);
  const q = await jouer(['rejoindre', f, '--reponse', 'reponse.txt'], d);
  expect(q.code, q.erreur).toBe(0);
  const e = await jouer(['rejoindre', f, '--reponse', 'reponse.txt', '--valider', q.json()['proposal']], d);
  expect(e.code, e.erreur).toBe(0);
  return q.json();
}

describe('[niveau 2] #740 · 16 et 17. la ligne de commande', () => {
  it('[niveau 0] inviter, rejoindre, puis un paquet dans chaque sens avec l’application ; aucune sortie ne dit la clé', async () => {
    const [{ d, f }, { d: d2, f: f2 }] = [await dossier(), await dossier()];
    const app = await neuf('app');
    ecrireLeProjet(app, exampleLedger());
    writeFileSync(f, app.export());
    const octets = readFileSync(f);

    // Sans clé : rien.
    const sans = await jouer(['faire-paquet', f], d);
    expect([sans.code, sans.erreur]).toEqual([1, expect.stringMatching(/pas de clé/)]);
    // La session invite : le groupe commence, et l'invitation ne porte pas la clé.
    const inv = await jouer(['inviter', f], d);
    expect(inv.code, inv.erreur).toBe(0);
    const chemin = join(d, 'budget.sqlite.invitation.txt');
    const premiere = readFileSync(chemin, 'utf8');
    expect([premiere.startsWith('#rejoindre='), readFileSync(f).equals(octets), statSync(chemin).mode & 0o077, statSync(cheminInstance(f)).mode & 0o077]).toEqual([true, true, 0, 0]);
    await jouer(['inviter', f, '--sortie', 'deux.txt', '--application', 'https://exemple.invalid/'], d);
    const texte = readFileSync(join(d, 'deux.txt'), 'utf8');
    for (const x of [premiere, texte]) expect(Buffer.from(x.trim().split('=')[1]!, 'base64url').toString()).not.toContain(tenu(f, 'dataset_key'));

    // L'application demande à entrer, la session l'approuve, et le paquet passe.
    await approuvee(app, f, d, texte);
    const paquet = readFileSync((await jouer(['faire-paquet', f], d)).json()['bundle'], 'utf8');
    expect(Object.keys(JSON.parse(paquet))).toEqual(['format', 'v', 'kid', 'iv', 'blob']);
    await receiveBundleFile(app, paquet);

    // L'application fait entrer un fichier vierge ; ensuite son paquet s'y reçoit.
    writeFileSync(f2, (await neuf()).export());
    const deuxieme = inviteToGroup(app, { kind: 'appareil', name: 'Téléphone' });
    expect((await ouvrir(new Uint8Array(readFileSync(f2)))).datasetId).not.toBe(app.datasetId);
    expect(await approuveePar(app, f2, d2, deuxieme)).toMatchObject({ accepted: true, effect: 'join', host: 'Téléphone' });
    writeFileSync(join(d2, 'p.json'), (await makeBundleFile(app, undefined, 'Téléphone')).text);
    const q = await jouer(['recevoir-paquet', f2, '--paquet', 'p.json'], d2);
    expect(q.code, q.erreur).toBe(0);
    expect((await jouer(['recevoir-paquet', f2, '--paquet', 'p.json', '--valider', q.json()['proposal']], d2)).code).toBe(0);
    const lu = await ouvrir(new Uint8Array(readFileSync(f2)));
    expect([lu.datasetId, lignes(lu)]).toEqual([app.datasetId, lignes(app)]);

    const secrets = [tenu(f, 'dataset_key'), tenu(f, 'identity_secret'), tenu(f2, 'identity_secret'), relayRoom(app), '#rejoindre=', ...[texte, deuxieme, readFileSync(join(d2, 'reponse.txt'), 'utf8')].map((x) => x.trim().split('=')[1]!)];
    for (const secret of secrets) expect(sorties).not.toContain(secret);
  });

  it('[niveau 0] rejoindre refuse un autre jeu et une invitation abîmée, code 1 ; une invitation en argument, code 2 sans la redire', async () => {
    const { d, f } = await dossier();
    writeFileSync(f, (await garni('a')).export());
    const autre = inviteToGroup(await garni('b'), { kind: 'appareil' });
    writeFileSync(join(d, 'autre.txt'), autre);
    writeFileSync(join(d, 'abimee.txt'), autre.slice(0, -5));
    writeFileSync(join(d, 'avant.txt'), invitationDe({ v: 1, dataset: JEU, key: CLE })); // celle qui portait la clé (#925)
    const avant = Object.fromEntries(readdirSync(d).map((n) => [n, readFileSync(join(d, n), 'latin1')]));
    for (const [n, dit] of [['autre.txt', /deux jeux/], ['abimee.txt', /abîmée/], ['avant.txt', /mettez à jour Tirelire/]] as const) {
      const r = await jouer(['rejoindre', f, '--invitation', n], d);
      expect([r.code, r.erreur]).toEqual([1, expect.stringMatching(dit)]);
    }
    for (const args of [['rejoindre', f, '--invitation', autre], ['rejoindre', f, autre], ['inviter', f, '--sortie', autre]]) expect((await jouer(args, d)).code).toBe(2);
    expect(sorties).not.toContain(autre.split('=')[1]!);
    expect(Object.fromEntries(readdirSync(d).map((n) => [n, readFileSync(join(d, n), 'latin1')]))).toEqual(avant);
    expect(COMMANDES.map((c) => c.nom)).toEqual(expect.arrayContaining(['inviter', 'rejoindre']));
  });

  it('rejoindre le jeu que le fichier tient déjà : la clé et la liste seulement, et le fichier reste le même octet pour octet', async () => {
    const { d, f } = await dossier();
    const a = await garni('a');
    writeFileSync(f, a.export());
    const octets = readFileSync(f);
    expect((await jouer(['faire-paquet', f], d)).code).toBe(1);
    expect(await approuveePar(a, f, d, inviteToGroup(a, { kind: 'appareil' }))).toMatchObject({ accepted: true, effect: 'key', written: false });
    expect(readFileSync(f).equals(octets)).toBe(true);
    await receiveBundleFile(a, readFileSync((await jouer(['faire-paquet', f], d)).json()['bundle'], 'utf8'));
  });

  it('un paquet fermé avec une autre clé, abîmé ou en clair : recevoir-paquet refuse, code 1, sans rien écrire', async () => {
    const { d, f } = await dossier();
    const a = await garni('a');
    writeFileSync(f, a.export());
    await jouer(['inviter', f], d);
    const ailleurs = await ouvrir(a.export());
    beginGroup(ailleurs); // le même jeu, dans un autre groupe
    writeFileSync(join(d, 'autre.json'), (await makeBundleFile(ailleurs)).text);
    writeFileSync(join(d, 'clair.json'), JSON.stringify(exportBundle(ailleurs)));
    const bon = JSON.parse(readFileSync((await jouer(['faire-paquet', f], d)).json()['bundle'], 'utf8')) as { iv: string };
    writeFileSync(join(d, 'abime.json'), JSON.stringify({ ...bon, iv: 'AAAAAAAAAAAAAAAA' }));
    const contenuDuDossier = () => Object.fromEntries(readdirSync(d).map((n) => [n, readFileSync(join(d, n), 'latin1')]));
    const avant = contenuDuDossier();
    for (const [n, dit] of [['autre.json', /pas la même clé/], ['clair.json', /version antérieure/], ['abime.json', /abîmé/]] as const) {
      const r = await jouer(['recevoir-paquet', f, '--paquet', n], d);
      expect([r.code, r.erreur]).toEqual([1, expect.stringMatching(dit)]);
    }
    expect(contenuDuDossier()).toEqual(avant);
  });
});
