/**
 * Tests du codeur de #790 : le copilote par la ligne de commande — le lire, le renseigner, l'essayer, le retirer.
 * Un service d'essai sur la machine, une clé et des données inventées (D84). Aucune sortie, d'erreur comprise, n'y
 * passe sans qu'on y cherche la clé (point 13).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMANDES, aide, cheminInstance, executer, type Commande } from '../bin/commandes.js';
import { copilotAddressProblem, copilotTrialText, copilotWarning, exampleLedger, exportBundleFor, LedgerStore, tryCopilot, type CopilotTrial } from '../src/index.js';
import { ServiceDEssai } from './service-d-essai.js';

const sqlJs = await initSqlJs();
const CLE = 'sk-inventee/790+"abc"';
const RACINE = resolve(import.meta.dirname, '../../..');

let service: ServiceDEssai;
beforeEach(async () => void (service = await new ServiceDEssai().demarrer()));
afterEach(async () => {
  vi.useRealTimers();
  await service.arreter();
});

/** Une ligne de commande dans un dossier à elle, avec un export de l'application. */
async function terminal(table: readonly Commande[] = COMMANDES) {
  const cwd = mkdtempSync(join(tmpdir(), 'copilote-790-'));
  const fichier = join(cwd, 'budget.sqlite');
  const app = await LedgerStore.create({ sqlJs });
  for (const a of exampleLedger().accounts) app.upsert('accounts', a);
  writeFileSync(fichier, app.export());
  app.close();
  const jouer = async (nom: string, ...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([nom, 'budget.sqlite', ...args], { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) }, table);
    for (const forme of [CLE, JSON.stringify(CLE).slice(1, -1), 'sk-inventee']) expect(sortie + erreur, nom).not.toContain(forme);
    return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  };
  const cle = (texte = CLE) => (writeFileSync(join(cwd, 'cle.txt'), texte), ['--fichier-cle', 'cle.txt']);
  const instance = () => JSON.parse(readFileSync(cheminInstance(fichier), 'utf8')).instance as { siteId: string; local: Record<string, string> };
  return {
    cwd, fichier, jouer, cle, instance,
    copilote: async () => (await jouer('copilote')).json()['copilot'] as Record<string, any> | null,
    reglage: () => JSON.parse(instance().local['copilote'] ?? 'null') as Record<string, string> | null,
    proposer: async () => (await jouer('essayer-copilote')).json(),
    essayer: async () => jouer('essayer-copilote', '--valider', (await jouer('essayer-copilote')).json()['proposal'] as string),
    contenu: () => Object.fromEntries(readdirSync(cwd).sort().map((f) => [f, readFileSync(join(cwd, f)).toString('base64')])),
  };
}
type Terminal = Awaited<ReturnType<typeof terminal>>;
/** Renseigné avec le service d'essai, un modèle et la clé. */
async function renseigne(table?: readonly Commande[]) {
  const t = await terminal(table);
  const r = await t.jouer('renseigner-copilote', '--adresse', service.adresse, '--modele', 'm1', ...t.cle());
  expect(r.code, r.erreur).toBe(0);
  return t;
}

describe('[niveau 4] #790 · lire et renseigner', () => {
  it('1 à 5 · le réglage se garde ensemble, à côté du fichier ; ce qui n’est pas donné reste ; il se lit sans la clé, avec l’avertissement', async () => {
    const t = await terminal();
    const vide = t.contenu();
    expect(await t.copilote()).toBeNull();
    expect(t.contenu()).toEqual(vide);
    const octets = readFileSync(t.fichier);
    const r = await t.jouer('renseigner-copilote', '--adresse', ` ${service.adresse}/ `, '--modele', 'm1', ...t.cle(`\ufeff ${CLE}\r\n`));
    expect(r.json()).toMatchObject({ addressChanged: false, copilot: { address: service.adresse, calledAddress: `${service.adresse}/chat/completions`, model: 'm1', hasKey: true, accepted: false } });
    expect(r.json()['text']).toMatch(/à côté du fichier de données.*peut être supprimé.*n’est pas celui de l’application.*qu’à essayer/s);
    expect([readFileSync(t.fichier).equals(octets), existsSync(join(t.cwd, 'cle.txt')), t.reglage()]).toEqual([true, true, { address: service.adresse, model: 'm1', key: CLE }]);
    const avant = t.contenu();
    const lu = await t.copilote();
    expect(lu).toEqual({ ...r.json()['copilot'], warning: copilotWarning({ address: service.adresse, key: CLE }) });
    expect(t.contenu()).toEqual(avant);

    await t.essayer();
    expect(await t.copilote()).toMatchObject({ accepted: true });
    // Le modèle seul, puis la clé seule, gardent l'accord et le reste ; la même adresse appelée aussi.
    expect((await t.jouer('renseigner-copilote', '--modele', '')).json()).toMatchObject({ copilot: { model: null, hasKey: true, accepted: true } });
    expect((await t.jouer('renseigner-copilote', ...t.cle('autre-cle'))).json()).toMatchObject({ copilot: { hasKey: true, accepted: true } });
    expect((await t.jouer('renseigner-copilote', '--adresse', `${service.adresse}/chat/completions`)).json()).toMatchObject({ addressChanged: false, copilot: { hasKey: true, accepted: true } });
    // Une autre adresse oublie l'accord et la clé, et garde le modèle.
    await t.jouer('renseigner-copilote', '--modele', 'm2');
    const ailleurs = (await t.jouer('renseigner-copilote', '--adresse', 'https://autre.exemple.invalid/v1')).json();
    expect(ailleurs).toMatchObject({ addressChanged: true, copilot: { model: 'm2', hasKey: false, accepted: false }, text: expect.stringMatching(/votre accord et l’ancienne clé sont effacés/) });
    expect(t.reglage()).toEqual({ address: 'https://autre.exemple.invalid/v1', model: 'm2' });
    expect(service.requetes).toHaveLength(1);
  });

  it('3, 4, 13 et 16 · chaque refus : code 2, rien d’écrit, rien de parti, et rien de répété de ce qui est donné', async () => {
    const t = await terminal();
    t.cle();
    writeFileSync(join(t.cwd, 'vide.txt'), ' \n');
    writeFileSync(join(t.cwd, 'deux.txt'), 'une clé\nen deux lignes');
    symlinkSync(join(RACINE, 'package.json'), join(t.cwd, 'lien.txt'));
    const A = ['--adresse', service.adresse];
    for (const [args, dit, tu] of [
      [[], '--adresse <adresse>', ''],
      [['--modele', 'm'], 'donnez d’abord son adresse', ''],
      [['--adresse', ''], copilotAddressProblem('')!, ''],
      [['--adresse', 'http://secret-790.exemple/v1'], copilotAddressProblem('http://secret-790.exemple/v1')!, 'secret-790'],
      [['--adresse', 'https://moi:secret-790@service.exemple/v1'], 'identifiant', 'secret-790'],
      [['--adresse', 'https://service.exemple/v1?cle=secret-790'], '« ? »', 'secret-790'],
      [[...A, '--fichier-cle', 'secret-790'], 'introuvable', 'secret-790'],
      [[...A, '--fichier-cle', 'absent/secret-790'], 'introuvable', 'secret-790'],
      [[...A, '--fichier-cle', '.'], 'ne se lit pas', ''],
      [[...A, '--fichier-cle', 'vide.txt'], 'est vide', ''],
      [[...A, '--fichier-cle', 'deux.txt'], 'Cette clé porte une espace', 'deux.txt'],
      [[...A, '--fichier-cle', join(RACINE, 'secret-790.txt')], 'n’a pas été lu', 'secret-790'],
      [[...A, '--fichier-cle', 'lien.txt'], 'n’a pas été lu', 'lien.txt'],
      [[...A, '--cle', CLE], '--fichier-cle', CLE],
      [[...A, `--cle=${CLE}`], '--fichier-cle', CLE],
      [[...A, `--fichier-cle=${CLE}`], 'option est inconnue', CLE],
      [[...A, `--${CLE}`], 'option est inconnue', CLE],
      [[...A, CLE], 'de trop', CLE],
      [[...A, '--fichier-cle'], 'attend une valeur', ''],
    ] as const) {
      const avant = t.contenu();
      const r = await t.jouer('renseigner-copilote', ...args);
      expect([r.code, r.sortie], args.join(' ')).toEqual([2, '']);
      expect(r.erreur, args.join(' ')).toContain(dit);
      if (tu) expect(r.erreur).not.toContain(tu);
      expect(t.contenu()).toEqual(avant);
    }
    for (const nom of ['copilote', 'essayer-copilote', 'retirer-copilote']) expect(await t.jouer(nom, '--cle', CLE), nom).toMatchObject({ code: 2, erreur: expect.stringContaining('--fichier-cle') });
    expect(await t.jouer('essayer-copilote', '--valider', CLE)).toMatchObject({ code: 2 });
    expect(service.requetes).toEqual([]);
  });

  it('16 · un fichier, ou ce qui décrit l’instance, refusé : code 1 ; introuvable : code 2 ; ce qui ne peut pas s’écrire à côté : code 2', async () => {
    const t = await renseigne();
    const bon = readFileSync(cheminInstance(t.fichier), 'utf8');
    writeFileSync(cheminInstance(t.fichier), JSON.stringify({ ...JSON.parse(bon), version: 9999 }));
    for (const [nom, ...args] of [['copilote'], ['renseigner-copilote', '--modele', 'x'], ['essayer-copilote'], ['retirer-copilote']] as const) expect((await t.jouer(nom, ...args)).code, nom).toBe(1);
    writeFileSync(cheminInstance(t.fichier), bon);
    writeFileSync(t.fichier, 'pas un fichier');
    for (const [nom, ...args] of [['copilote'], ['renseigner-copilote', '--modele', 'x'], ['essayer-copilote'], ['retirer-copilote']] as const) expect((await t.jouer(nom, ...args)).code, nom).toBe(1);
    rmSync(t.fichier);
    for (const [nom, ...args] of [['copilote'], ['renseigner-copilote', '--modele', 'x'], ['essayer-copilote'], ['retirer-copilote']] as const) expect((await t.jouer(nom, ...args)).code, nom).toBe(2);
    expect(service.requetes).toEqual([]);
  });
});

/** Ce que l'essai proposé ne doit pas faire : une requête, une écriture. */
async function proposeSansRien(t: Terminal) {
  const avant = t.contenu();
  const p = await t.proposer();
  expect([service.requetes, t.contenu()]).toEqual([[], avant]);
  return p;
}

describe('[niveau 4] #790 · accepter et essayer', () => {
  it('6 à 9 · proposer ne fait rien partir ; valider garde l’accord, puis une seule requête, celle de l’écran, sans rien des données', async () => {
    const t = await renseigne();
    const octets = readFileSync(t.fichier);
    const p = await proposeSansRien(t);
    expect(p).toMatchObject({ sent: false, copilot: { calledAddress: `${service.adresse}/chat/completions`, model: 'm1', hasKey: true, accepted: false } });
    expect(p['warning']).toEqual(copilotWarning({ address: service.adresse, key: CLE }));
    expect(p['willDo']).toMatch(/donne votre accord.*Une seule requête.*sans aucune de vos données/);
    expect(p['text']).toMatch(/rien d’autre que l’essai/);
    let auDepart: string | undefined;
    service.repondre = (res, r) => {
      auDepart = t.reglage()?.['accepted'];
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { tool_calls: [{ function: { name: r.corps.tools[0]!.function.name } }] } }] }));
    };
    const r = await t.jouer('essayer-copilote', '--valider', p['proposal']);
    expect(r.code, r.erreur).toBe(0);
    expect(r.json()).toMatchObject({ sent: true, ready: true, outcome: 'ready', ...copilotTrialText({ outcome: 'ready' }), note: expect.stringMatching(/ne prouve pas que l’application/) });
    expect(auDepart).toBe(`${service.adresse}/chat/completions`);
    expect(readFileSync(t.fichier).equals(octets)).toBe(true);
    expect(service.requetes).toHaveLength(1);
    const [q] = service.requetes;
    expect(q).toMatchObject({ methode: 'POST', chemin: '/v1/chat/completions', entetes: { authorization: `Bearer ${CLE}` }, corps: { model: 'm1' } });
    expect(q!.entetes['cookie']).toBeUndefined();
    const i = t.instance();
    for (const s of [i.siteId, (i as unknown as { dataset: string }).dataset, 'budget', t.cwd, ...exampleLedger().accounts.map((a) => a.name)]) expect(JSON.stringify(q), s).not.toContain(s);
    // La même que celle de l'écran : le même corps, pour le même réglage.
    const envoi = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
    await tryCopilot({ address: service.adresse, model: 'm1', key: CLE, accepted: `${service.adresse}/chat/completions` }, { fetch: envoi as unknown as typeof fetch });
    expect(q!.texte).toBe(envoi.mock.calls[0]![1].body);
  });

  it('7 · une proposition ne sert qu’une fois, l’accord déjà donné compris ; ce qui a changé depuis la refuse, code 1, sans requête ni écriture', async () => {
    const t = await renseigne();
    await t.essayer();
    const p = (await t.proposer())['proposal'] as string;
    expect((await t.jouer('essayer-copilote', '--valider', p)).code).toBe(0);
    expect(service.requetes).toHaveLength(2);
    const perimee = async (jeton: string) => {
      const avant = t.contenu();
      const r = await t.jouer('essayer-copilote', '--valider', jeton);
      expect(r).toMatchObject({ code: 1, sortie: '', erreur: expect.stringMatching(/ne correspond plus.*Rien n’est parti/) });
      expect([service.requetes.length, t.contenu()]).toEqual([2, avant]);
    };
    await perimee(p);
    const q = (await t.proposer())['proposal'] as string;
    await t.jouer('renseigner-copilote', '--modele', 'm3');
    await perimee(q);
    const f = (await t.proposer())['proposal'] as string;
    const regle = (await t.jouer('regler', '--coussin', '4200')).json()['proposal'] as string;
    expect((await t.jouer('regler', '--coussin', '4200', '--valider', regle)).code).toBe(0);
    await perimee(f);
    // Un autre fichier à la place : une nouvelle instance l'ouvre, et garde le copilote (D103).
    const autre = await LedgerStore.create({ sqlJs });
    writeFileSync(t.fichier, autre.export());
    expect((await t.essayer()).code).toBe(0);
    expect(service.requetes).toHaveLength(3);
  });

  it('7 · l’accord qui ne peut pas s’écrire : rien ne part ; aucun copilote : code 1', async () => {
    const t = await terminal();
    expect(await t.jouer('essayer-copilote')).toMatchObject({ code: 1, erreur: expect.stringContaining('renseigner-copilote') });
    const u = await renseigne();
    const p = (await u.proposer())['proposal'] as string;
    // Un dossier à la place du fichier temporaire : l'écriture échoue, même pour l'administrateur.
    const tmp = `${cheminInstance(u.fichier)}.ecriture-${process.pid}`;
    symlinkSync(join(u.cwd, 'absent', 'x'), tmp);
    const r = await u.jouer('essayer-copilote', '--valider', p);
    expect(r).toMatchObject({ code: 2, erreur: expect.stringMatching(/ne s’écrit pas.*Rien n’est parti/s) });
    expect([service.requetes, u.reglage()?.['accepted']]).toEqual([[], undefined]);
  });

  it('8, 9, 13 et 16 · chaque résultat manqué : code 3, sur la sortie standard, la clé masquée, sans parler de navigateur ; l’accord reste', async () => {
    const autre = await new ServiceDEssai().demarrer();
    const t = await renseigne();
    const refuse = (code: number, corps: unknown, entetes = {}) => (res: ServerResponse) => void res.writeHead(code, entetes).end(typeof corps === 'string' ? corps : JSON.stringify(corps));
    for (const [repondre, attendu] of [
      [refuse(200, { choices: [{ message: { content: 'Bonjour' } }] }), { outcome: 'noCommands' }],
      [refuse(401, { error: { message: `clé ${CLE} refusée` } }), { outcome: 'keyRefused', status: 401, message: 'clé ••• refusée' }],
      [refuse(404, '<html>'), { outcome: 'notFound', status: 404 }],
      [refuse(500, 'x'.repeat(2000)), { outcome: 'refused', status: 500, message: `${'x'.repeat(300)}…` }],
      [refuse(307, '', { location: autre.adresse }), { outcome: 'redirected' }],
      [refuse(200, 'bonjour'), { outcome: 'otherLanguage' }],
      [(res: ServerResponse) => void res.destroy(), { outcome: 'unreadable' }],
    ] as Array<[ServiceDEssai['repondre'], CopilotTrial]>) {
      service.repondre = repondre!;
      const r = await t.essayer();
      expect(r, attendu.outcome).toMatchObject({ code: 3, erreur: '' });
      expect(r.json()).toMatchObject({ sent: true, ready: false, copilot: { accepted: true }, ...attendu, title: copilotTrialText(attendu).title });
      expect(r.json()).not.toHaveProperty('note');
      expect(r.sortie).not.toMatch(/navigateur|autorisez|permission/i);
    }
    expect([service.requetes.length, autre.requetes]).toEqual([7, []]);
    await autre.arreter();
  });

  it('10 · un service qui ne répond pas, ou ne finit pas : « Aucune réponse lisible », au bout du délai que l’aide dit', async () => {
    const t = await renseigne();
    for (const muet of [() => {}, (res: ServerResponse) => void res.writeHead(200).write('{')]) {
      service.requetes = [];
      const recue = new Promise<void>((ok) => {
        service.repondre = (res) => (muet(res), ok());
      });
      const p = (await t.proposer())['proposal'] as string;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const fini = vi.fn();
      const r = t.jouer('essayer-copilote', '--valider', p).finally(fini);
      await recue;
      vi.advanceTimersByTime(4 * 60_000 - 1);
      await new Promise((ok) => setImmediate(ok));
      expect(fini).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(await r).toMatchObject({ code: 3 });
      expect((await r).json()).toMatchObject({ outcome: 'unreadable', title: 'Aucune réponse lisible.' });
      vi.useRealTimers();
      expect(await t.copilote()).toMatchObject({ accepted: true });
    }
    expect(aide()).toMatch(/L’essai attend 4 minutes au plus/);
  });

  it('10 · le programme finit, même quand le service tient sa réponse ouverte ; interrompu, il ne laisse rien d’abîmé', async () => {
    const t = await renseigne();
    const programme = (args: string[]) => spawn(process.execPath, ['--experimental-transform-types', '--no-warnings', '--import', './bin/resolution-ts.mjs', 'bin/tirelire.ts', ...args], { cwd: resolve(import.meta.dirname, '..'), env: { ...process.env, INIT_CWD: t.cwd } });
    service.repondre = (res) => void res.writeHead(302, { location: '/ailleurs' }).write('jamais fini');
    let p = (await t.proposer())['proposal'] as string;
    const code = await new Promise((ok) => programme(['essayer-copilote', 'budget.sqlite', '--valider', p]).on('close', ok));
    expect(code).toBe(3);
    p = (await t.proposer())['proposal'] as string;
    const enCours = programme(['essayer-copilote', 'budget.sqlite', '--valider', p]);
    await new Promise<void>((ok) => (service.repondre = () => ok()));
    enCours.kill('SIGINT');
    await new Promise((ok) => enCours.on('close', ok));
    expect(readdirSync(t.cwd).sort()).toEqual(['budget.sqlite', 'budget.sqlite.instance.json', 'cle.txt']);
    expect(await t.copilote()).toMatchObject({ accepted: true, hasKey: true });
  }, 60_000);
});

describe('[niveau 4] #790 · retirer, et ce qui ne voyage pas', () => {
  it('11 · retirer n’en laisse rien à côté du fichier ; sans copilote, le dit et n’écrit rien', async () => {
    const t = await terminal();
    const vide = t.contenu();
    expect((await t.jouer('retirer-copilote')).json()).toMatchObject({ removed: false, text: expect.stringMatching(/Aucun/) });
    expect(t.contenu()).toEqual(vide);
    const u = await renseigne();
    await u.essayer();
    const octets = readFileSync(u.fichier);
    expect((await u.jouer('retirer-copilote')).json()).toMatchObject({ removed: true });
    const reste = readFileSync(cheminInstance(u.fichier), 'utf8');
    for (const s of ['copilote', 'sk-inventee', new URL(service.adresse).host, 'm1']) expect(reste).not.toContain(s);
    expect(readFileSync(u.fichier).equals(octets)).toBe(true);
    expect(await u.copilote()).toBeNull();
    // Un réglage qui ne se lit plus s'efface aussi.
    const g = JSON.parse(reste);
    g.instance.local.copilote = '{"key":"sk-inventee"';
    writeFileSync(cheminInstance(u.fichier), JSON.stringify(g));
    expect((await u.jouer('retirer-copilote')).json()).toMatchObject({ removed: true });
    expect(readFileSync(cheminInstance(u.fichier), 'utf8')).not.toContain('sk-inventee');
    expect(service.requetes).toHaveLength(1);
  });

  it('12 · remplacer-donnees : --par-rien le retire et le dit ; un fichier ou l’exemple le garde', async () => {
    const t = await renseigne();
    const source = await LedgerStore.create({ sqlJs });
    writeFileSync(join(t.cwd, 'source.sqlite'), source.export());
    for (const args of [['--par-exemple'], ['--par-fichier', 'source.sqlite'], ['--par-rien'], ['--par-rien']]) {
      const garde = args[0] !== '--par-rien';
      const avait = await t.copilote();
      const p = (await t.jouer('remplacer-donnees', ...args)).json();
      expect('copilotRemoved' in p, args.join(' ')).toBe(!garde && !!avait);
      const r = await t.jouer('remplacer-donnees', ...args, '--valider', p['proposal']);
      expect(r.code, r.erreur).toBe(0);
      expect(await t.copilote()).toEqual(garde ? avait : null);
    }
    expect(readFileSync(cheminInstance(t.fichier), 'utf8')).not.toMatch(/sk-inventee|copilote/);
  });

  it('14 · ni dans le fichier, ni dans une copie, un paquet ou une invitation ; à côté, lisible de l’utilisateur seul', async () => {
    const t = await renseigne();
    await t.essayer();
    expect((await t.jouer('inviter', '--sortie', 'i.txt')).code).toBe(0);
    expect((await t.jouer('faire-paquet', '--sortie', 'p.json')).code).toBe(0);
    const s = (await t.jouer('sauvegarder', '--sortie', 'copie.sqlite'));
    expect(s.code, s.erreur).toBe(0);
    rmSync(join(t.cwd, 'cle.txt'));
    const hote = new URL(service.adresse).host;
    for (const f of readdirSync(t.cwd).filter((f) => !f.endsWith('.instance.json'))) {
      const brut = readFileSync(join(t.cwd, f)).toString('latin1');
      const clair = f === 'i.txt' ? Buffer.from(brut.trim().split('=')[1]!, 'base64url').toString() : brut;
      for (const x of ['sk-inventee', hote]) expect(clair, f).not.toContain(x);
    }
    // Le paquet est chiffré : ce qu'il porte, c'est ce que la même instance exporte.
    const st = await LedgerStore.create({ sqlJs, bytes: new Uint8Array(readFileSync(t.fichier)), instance: t.instance() });
    expect(st.getLocal('copilote')).toContain(hote);
    for (const x of ['sk-inventee', hote]) expect(JSON.stringify(exportBundleFor(st, undefined))).not.toContain(x);
    expect(statSync(cheminInstance(t.fichier)).mode & 0o777).toBe(0o600);
  });
});

describe('[niveau 4] #790 · l’aide et la consigne', () => {
  it('15, 18 et 19 · hors de la portée du copilote ; ce qui sort, et ce qui se garde à côté', () => {
    const noms = ['copilote', 'renseigner-copilote', 'essayer-copilote', 'retirer-copilote'];
    for (const n of noms) expect(COMMANDES.find((c) => c.nom === n)?.portee, n).toHaveProperty('hors');
    const a = aide();
    expect(a).toMatch(/essayer-copilote, vers l’adresse du copilote renseigné, en clair et sans aucune donnée/);
    expect(a).toMatch(/le réglage du copilote et sa clé/);
    const consigne = readFileSync(join(import.meta.dirname, '../consigne-ligne-de-commande.txt'), 'utf8').replace(/\s+/g, ' ');
    for (const dit of [...noms, 'ne règlent pas l\'application', 'ne les choisis ni ne les devines', 'Tu ne lis ni n\'affiches jamais ce fichier', 'à chaque essai', 'la clé sera oubliée', '`localhost` y est le conteneur']) expect(consigne).toContain(dit);
    expect(consigne + a + readFileSync(join(RACINE, 'docs/synchronisation.md'), 'utf8')).not.toMatch(/seule (?:commande )?qui (?:en )?sor/);
  });
});
