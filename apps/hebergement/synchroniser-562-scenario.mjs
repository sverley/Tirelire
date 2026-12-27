/**
 * Une ligne de commande et une instance de l'application se synchronisent par un vrai relais (#562, points 7, 12,
 * 13 et 19). Joué par `synchroniser-562-harnais.test.mjs`, dans un programme à part : il lit le cœur dans ses sources
 * TypeScript, comme la ligne de commande, et toute connexion hors de la machine y est refusée. Reçoit l'adresse du
 * relais et, pour le témoin rouge, ce qu'il y casse. Entre les deux, un passage sur la machine peut couper. Données inventées (D84).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

const COEUR = new URL('../../packages/core/', import.meta.url);
const coeur = await import(new URL('src/index.ts', COEUR).href);
const { cheminInstance, executer } = await import(new URL('bin/commandes.ts', COEUR).href);
const { LedgerStore, approveEntry, changeDatasetKey, inviteThroughRelay, syncGroup, verifierFichier } = coeur;

const [vraiRelais, casse] = process.argv.slice(2);

// ── Le passage ──
/** `coupe` : la lecture passe, le dépôt est coupé ; `retient` : le relais range le dépôt, mais la réponse n'arrive jamais. */
let coupure;
let retenu = () => {};
let ailleurs = 0;
const passage = createServer(async (req, res) => {
  let corps = '';
  for await (const t of req.setEncoding('utf8')) corps += t;
  ailleurs++;
  if (corps && coupure === 'coupe') return res.destroy();
  const r = await fetch(vraiRelais + req.url, { method: req.method, ...(corps ? { body: corps, headers: { 'content-type': 'application/json' } } : {}) });
  const texte = await r.text();
  if (corps && coupure === 'retient') return retenu();
  res.writeHead(r.status, { 'content-type': 'application/json' }).end(texte);
});
await new Promise((ok) => passage.listen(0, '127.0.0.1', ok));
const RELAIS = `http://127.0.0.1:${passage.address().port}`;

// ── Les deux instances ──
const cwd = mkdtempSync(path.join(tmpdir(), 'synchroniser-562-'));
const fichier = path.join(cwd, 'budget.sqlite');
const app = await LedgerStore.create({ siteId: 'aaaaaaaaaaaa' });
/** « Synchroniser maintenant », dans l'application : sans échec ; qui demande à entrer est dans `host`. */
const syncApp = async () => {
  const r = await syncGroup(app, RELAIS, { name: 'Téléphone' });
  if (r.failure) throw r.failure.err;
  return r;
};
const ecrire = (id) => app.upsert('categories', { id, name: id, nature: 'expense' });

async function jouer(attendu, ...args) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
  assert.equal(code, attendu, `${args.join(' ')} : code ${code} : ${erreur}`);
  return sortie ? JSON.parse(sortie) : {};
}
const proposer = async (...args) => (await jouer(0, ...args)).proposal;
const valider = async (attendu, ...args) => jouer(attendu, ...args, '--valider', await proposer(...args));
const synchroniser = (attendu = 0, ...plus) => valider(attendu, 'synchroniser', 'budget.sqlite', ...plus);
const regler = (coussin) => valider(0, 'regler', 'budget.sqlite', '--coussin', String(coussin));

const triees = (s) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
async function lignesDuFichier() {
  const s = await LedgerStore.create({ bytes: new Uint8Array(readFileSync(fichier)), instance: JSON.parse(readFileSync(cheminInstance(fichier), 'utf8')).instance });
  try {
    return triees(s);
  } finally {
    s.close();
  }
}
const memes = async () => assert.deepEqual(await lignesDuFichier(), triees(app));

try {
  // 12 et 19 · l'application invite, la ligne de commande arrive, dans les deux sens.
  ecrire('un');
  writeFileSync(path.join(cwd, 'i.txt'), await inviteThroughRelay(app, RELAIS, { kind: 'appareil', name: 'Téléphone' }));
  const avant = ailleurs;
  assert.equal((await valider(0, 'rejoindre', 'budget.sqlite', '--invitation', 'i.txt')).relay, RELAIS);
  await jouer(0, 'appareil', 'budget.sqlite', '--nom', 'Session');
  await proposer('synchroniser', 'budget.sqlite');
  assert.equal(ailleurs, avant, 'une requête est partie avant la validation');
  // Elle demande à entrer ; l'application l'approuve (#925).
  const { entry } = await synchroniser();
  const { asking } = (await syncApp()).host.invitation;
  assert.deepEqual([entry.status, entry.number], ['waiting', asking.number]);
  approveEntry(app, asking);
  await syncApp();
  const entree = await synchroniser();
  assert.deepEqual([entree.entry.status, entree.missing, existsSync(fichier)], ['approved', false, true]);
  assert.deepEqual((await syncApp()).sync.asking.map((a) => a.name), ['Session']);
  await regler(111);
  ecrire('deux');
  await syncApp();
  assert.equal((await synchroniser()).pushed > 0, true);
  await syncApp();
  await memes();

  // 7 · coupé après la lecture : ce qui est reçu est là, et la suite reprend.
  ecrire('trois');
  await syncApp();
  await regler(222);
  coupure = 'coupe';
  const avantCoupure = readFileSync(fichier);
  const coupe = await synchroniser(3);
  assert.deepEqual([coupe.completed, coupe.applied], [false, 1]);
  coupure = undefined;
  if (casse === 'lignes-non-ecrites') {
    // Le fichier d'avant, sous l'instance d'après : elle croit avoir ce qui n'est pas écrit.
    const gardee = JSON.parse(readFileSync(cheminInstance(fichier), 'utf8'));
    writeFileSync(fichier, avantCoupure);
    writeFileSync(cheminInstance(fichier), JSON.stringify({ ...gardee, fichier: createHash('sha256').update(avantCoupure).digest('hex') }));
  }
  assert.equal((await synchroniser()).applied, 0);
  await syncApp();
  assert.ok((await lignesDuFichier()).some((l) => l.id === 'trois'), 'la ligne « trois » est perdue');
  await memes();

  // 7 · tuée en plein échange, par son point d'entrée : le fichier est entier, et la suite retrouve tout.
  ecrire('quatre');
  await syncApp();
  await regler(333);
  const proposition = await proposer('synchroniser', 'budget.sqlite');
  coupure = 'retient';
  const range = new Promise((ok) => (retenu = ok));
  const p = spawn(process.execPath, [...process.execArgv, 'bin/tirelire.ts', 'synchroniser', 'budget.sqlite', '--valider', proposition], { cwd: COEUR, env: { ...process.env, INIT_CWD: cwd }, stdio: 'inherit' });
  const fin = new Promise((ok) => p.once('exit', (code, signal) => ok(signal ?? code)));
  assert.equal(await Promise.race([range.then(() => 'en cours'), fin]), 'en cours');
  p.kill('SIGKILL');
  assert.equal(await fin, 'SIGKILL');
  coupure = undefined;
  // Ce qu'elle a lu s'écrit avant son dépôt (#941) : le fichier est entier, avec la ligne reçue, qui ne se reçoit plus.
  assert.equal((await verifierFichier(new Uint8Array(readFileSync(fichier)))).ouvre, true);
  assert.ok((await lignesDuFichier()).some((l) => l.id === 'quatre'));
  assert.equal((await synchroniser()).applied, 0);
  await syncApp();
  await memes();

  // 13 · la ligne de commande change la clé : l'ancien salon l'apprend, le nouveau reçoit tout, et l'application suit sans invitation.
  ecrire('avant-la-cle');
  await syncApp();
  await valider(0, 'changer-cle', 'budget.sqlite');
  assert.deepEqual((await synchroniser()).cuts, []);
  ecrire('jamais-envoyee');
  const cle = app.getLocal('dataset_key');
  await syncApp();
  assert.notEqual(app.getLocal('dataset_key'), cle);
  await synchroniser();
  await syncApp();
  await memes();
  assert.ok(triees(app).some((l) => l.id === 'jamais-envoyee'));

  // Et dans l'autre sens.
  changeDatasetKey(app);
  await syncApp();
  await regler(444);
  await synchroniser();
  await syncApp();
  await memes();
  assert.equal(app.readSettings().principalCushion, 444);
} finally {
  passage.closeAllConnections();
  passage.close();
  rmSync(cwd, { recursive: true, force: true });
}
