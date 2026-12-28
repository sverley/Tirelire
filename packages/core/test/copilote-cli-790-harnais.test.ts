/**
 * Harnais d'audit de #790 : niveau 0, cité en entier par le registre (I7, docs/gardes.md). Le copilote par la ligne de
 * commande : points 3, 6 à 8 et 11 à 14. Hors registre : `copilote-cli-790-gestes-harnais.test.ts`. Tests du codeur retenus et complétés.
 */
import { readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { cheminInstance, COMMANDES, type Commande } from '../bin/commandes.js';
import { copilotAddressProblem, copilotTrialText, copilotWarning, exampleLedger, exportBundleFor, HLC, LedgerStore, tryCopilot, type CopilotTrial } from '../src/index.js';
import { CLE, RACINE, renseigne, service, serviceNeuf, sqlJs, terminal, type Terminal } from './copilote-cli-790-essai.js';
import { ServiceDEssai } from './service-d-essai.js';

serviceNeuf();

/** Ce que l'essai proposé ne doit pas faire : une requête, une écriture. */
async function proposeSansRien(t: Terminal) {
  const avant = t.contenu();
  const p = await t.proposer();
  expect([service.requetes, t.contenu()]).toEqual([[], avant]);
  return p;
}

describe('[niveau 0] I7 · #790 · 6 à 8. rien ne part sans validation, ni ailleurs, ni avec une donnée', () => {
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

  it('7 · ce qui change pendant la validation, une fois lu, la refuse aussi : rien ne part, et rien ne s’écrit par-dessus', async () => {
    const t = await renseigne();
    const instance = cheminInstance(t.fichier);
    for (const [chemin, change] of [
      [instance, () => readFileSync(instance, 'utf8').replace('"m1"', '"m2"').replace('\\"m1\\"', '\\"m2\\"')],
      [t.fichier, () => Buffer.concat([readFileSync(t.fichier), Buffer.alloc(1)])],
    ] as const) {
      const p = (await t.proposer())['proposal'] as string;
      // L'horloge de l'instance avance après la dernière lecture, juste avant que l'accord s'écrive.
      const tick = HLC.prototype.tick;
      let apres: ReturnType<Terminal['contenu']> | undefined;
      const espion = vi.spyOn(HLC.prototype, 'tick').mockImplementation(function (this: HLC) {
        if (!apres) {
          writeFileSync(chemin, change());
          apres = t.contenu();
        }
        return tick.call(this);
      });
      const r = await t.jouer('essayer-copilote', '--valider', p);
      espion.mockRestore();
      expect(r).toMatchObject({ code: 1, sortie: '', erreur: expect.stringMatching(/ne correspond plus.*Rien n’est parti/) });
      expect(apres).toBeDefined();
      expect([service.requetes, t.contenu()]).toEqual([[], apres]);
    }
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

  // Une commande qui interroge le service dès la proposition : la requête est partie sans validation.
  it.fails('témoin rouge · un essai parti avant d’être validé', async () => {
    const vraie = COMMANDES.find((c) => c.nom === 'essayer-copilote')!;
    const casse: Commande = {
      ...vraie,
      async lancer(args, io) {
        if (!args.includes('--valider')) await fetch(`${service.adresse}/chat/completions`, { method: 'POST', body: JSON.stringify({ tools: [{ function: { name: 'x' } }] }) });
        return vraie.lancer(args, io);
      },
    };
    await proposeSansRien(await renseigne(COMMANDES.map((c) => (c === vraie ? casse : c))));
  });
});

describe('[niveau 0] I7 · #790 · 3, 4 et 13. la clé ne va pas à un autre service, et ne paraît dans aucune sortie', () => {
  it('3 · une autre adresse appelée n’a ni l’accord, ni l’ancienne clé : l’essai y part sans elle, une fois validé', async () => {
    const t = await renseigne();
    await t.essayer();
    const autre = await new ServiceDEssai().demarrer();
    onTestFinished(() => autre.arreter());
    expect((await t.jouer('renseigner-copilote', '--adresse', autre.adresse)).json()).toMatchObject({ addressChanged: true, copilot: { hasKey: false, accepted: false } });
    expect(t.reglage()).toEqual({ address: autre.adresse, model: 'm1' });
    expect(readFileSync(cheminInstance(t.fichier), 'utf8')).not.toContain('sk-inventee');
    const p = await t.proposer();
    expect(p).toMatchObject({ copilot: { hasKey: false, accepted: false } });
    expect(autre.requetes).toEqual([]);
    await t.jouer('essayer-copilote', '--valider', p['proposal']);
    expect([service.requetes.length, autre.requetes.length, autre.requetes[0]!.entetes['authorization']]).toEqual([1, 1, undefined]);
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
});

describe('[niveau 0] I7 · #790 · 11, 12 et 14. le réglage ne voyage pas, et le retirer n’en laisse rien', () => {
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
