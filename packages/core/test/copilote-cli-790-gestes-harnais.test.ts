/**
 * Harnais d'audit de #790, second fichier, hors registre : niveaux 2 et 3 (points 1 à 5, 9, 10, 15, 16, 18 et 19).
 * Le premier, au registre : `copilote-cli-790-harnais.test.ts`. Tests du codeur retenus.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { aide, cheminInstance, COMMANDES } from '../bin/commandes.js';
import { copilotWarning } from '../src/index.js';
import { CLE, RACINE, renseigne, service, serviceNeuf, terminal } from './copilote-cli-790-essai.js';

serviceNeuf();

describe('[niveau 2] #790 · 1 à 5, 10 et 16. lire, renseigner, et un essai qui finit toujours', () => {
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

describe('[niveau 3] #790 · 15, 18 et 19. l’aide et la consigne', () => {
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
