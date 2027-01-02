/**
 * Harnais d'audit de #561 : les réglages, la sauvegarde, son rappel et le remplacement des données, par le
 * cœur et par la ligne de commande. Les tests du codeur, retenus et complétés par l'auditeur ; hors
 * registre. Données inventées (D84).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JOUR_DE_L_EXEMPLE,
  LedgerStore,
  ecrireLeProjet,
  exampleLedger,
  makeBundleFile,
  instanceApresRemplacement,
  lireSauvegarde,
  lireSynchronisation,
  marqueDesDonnees,
  nomDeLaCopie,
  noterSauvegarde,
  noterSynchronisation,
  regler,
  type DemandeDeReglages,
} from '../src/index.js';
import { cheminInstance, executer } from '../bin/commandes.js';
import { TEMOINS_ROUGES, lancerSansSortie } from './sans-sortie-cli.js';
import { relie, relierLeFichier } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const RACINE = resolve(import.meta.dirname, '../../..');

const jour = (j: string) => vi.setSystemTime(new Date(`${j}T12:00:00`));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  jour('2026-11-10');
});
afterEach(() => void vi.useRealTimers());

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
async function ecrire(args: string[], cwd: string) {
  const p = await jouer(args, cwd);
  expect(p.code, p.erreur).toBe(0);
  const e = await jouer([...args, '--valider', p.json()['proposal']], cwd);
  expect(e.code, e.erreur).toBe(0);
  return p.json();
}
const lecture = async (cwd: string) => (await jouer(['reglages', 'budget.sqlite'], cwd)).json();
const contenu = (dossier: string) => Object.fromEntries(readdirSync(dossier).sort().map((f) => [f, readFileSync(join(dossier, f)).toString('base64')]));
const instanceDe = (d: string) => JSON.parse(readFileSync(cheminInstance(join(d, 'budget.sqlite')), 'utf8')).instance as Record<string, any>;

/** Un dossier où une application, qui a sauvegardé et synchronisé, a posé son export. */
async function export_() {
  const app = await relie({ sqlJs: SQL });
  for (const a of exampleLedger().accounts) app.upsert('accounts', a);
  noterSauvegarde(app, { date: '2026-11-01', marque: marqueDesDonnees(app) });
  noterSynchronisation(app, { date: '2026-11-02', moyen: 'relais' });
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-561-'));
  writeFileSync(join(dossier, 'budget.sqlite'), app.export());
  return { app, dossier };
}
async function ouvrir(chemin: string, siteId = 'aaaaaaaaaaaa') {
  return relie({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)), verifier: true, siteId });
}
/** Les lignes d'un dépôt, horloges à part. */
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).map(({ hlc: _h, ...r }) => r).sort((a, b) => (a.t + a.id < b.t + b.id ? -1 : 1));

describe('[niveau 1] #561 · 1 et 2. La lecture', () => {
  it('rend les réglages, « jamais » deux fois, le rappel et sa raison, sans créer d’instance', async () => {
    const { dossier } = await export_();
    const avant = contenu(dossier);
    expect(await lecture(dossier)).toEqual({
      source: { file: 'budget.sqlite' },
      today: '2026-11-10',
      settings: { periodStartDay: 1, principalCushion: 0, orderRounding: 1000 },
      lastBackup: 'jamais',
      lastSync: 'jamais',
      backupReminder: { remind: true, reason: 'jamais', text: 'Vous n’en avez encore enregistré aucune copie.' },
      beta: true,
      instance: null,
    });
    expect(contenu(dossier)).toEqual(avant);
  });
});

describe('[niveau 1] #561 · 4 et 5. Régler', () => {
  it('par la commande et par la fonction de l’écran : les mêmes lignes, les mêmes valeurs ; le jour ramené', async () => {
    const cas: Array<[string[], DemandeDeReglages, unknown[]]> = [
      [['--jour', '45'], { periodStartDay: 45 }, [{ setting: 'periodStartDay', before: 1, after: 31 }]],
      [['--coussin', '60000'], { principalCushion: 60000 }, [{ setting: 'principalCushion', before: 0, after: 60000 }]],
      [['--arrondi', '0', '--jour', '1'], { orderRounding: 0, periodStartDay: 1 }, [{ setting: 'orderRounding', before: 1000, after: 0 }]],
    ];
    for (const [args, demande, settings] of cas) {
      const { app, dossier } = await export_();
      const p = await ecrire(['regler', 'budget.sqlite', ...args], dossier);
      expect(p['settings']).toEqual(settings);
      expect(p['changes']).toHaveLength(1);
      expect(regler({ settings: app.readSettings(), setSetting: (k, v) => app.setSetting(k, v) }, demande).ok).toBe(true);
      expect(lignes(await ouvrir(join(dossier, 'budget.sqlite')))).toEqual(lignes(app));
    }
    const { dossier } = await export_();
    expect((await ecrire(['regler', 'budget.sqlite', '--jour', '12'], dossier))['settings'][0].after).toBe(12);
    expect((await ecrire(['regler', 'budget.sqlite', '--jour', '0'], dossier))['settings'][0].after).toBe(1);
  });

  it('[niveau 2] refuse, code 1, rien écrit, même à côté d’une valeur bonne ; rien à changer, code 1 ; sans réglage, code 2', async () => {
    const { dossier } = await export_();
    const avant = contenu(dossier);
    for (const [args, message] of [
      [['--jour', '3,5'], 'nombre entier'],
      [['--jour', 'x'], 'nombre entier'],
      [['--jour', '3', '--coussin', '12,50'], 'Montant invalide.'],
      [['--jour', '3', '--coussin', '-1'], 'Le minimum à garder ne peut pas être négatif.'],
      [['--arrondi', '-1'], 'Montant invalide.'],
      [['--jour', '1', '--coussin', '0'], 'ne change rien'],
    ] as const) {
      const r = await jouer(['regler', 'budget.sqlite', ...args], dossier);
      expect(r.code, args.join(' ')).toBe(1);
      expect(r.erreur).toContain(message);
    }
    expect((await jouer(['regler', 'budget.sqlite'], dossier)).code).toBe(2);
    expect(contenu(dossier)).toEqual(avant);
  });
});

describe('[niveau 0] #561 · 6 et 7. Sauvegarder', () => {
  it('la copie identique, sous le nom de l’application ; le rappel disparaît, puis revient une période après un changement', async () => {
    const { dossier } = await export_();
    const fichier = readFileSync(join(dossier, 'budget.sqlite'));
    const r = (await jouer(['sauvegarder', 'budget.sqlite'], dossier)).json();
    expect(r).toMatchObject({ copy: join(dossier, nomDeLaCopie('2026-11-10')), backupDate: '2026-11-10' });
    expect(readFileSync(r['copy']).equals(fichier)).toBe(true);
    expect(readFileSync(join(dossier, 'budget.sqlite')).equals(fichier)).toBe(true);
    expect(await lecture(dossier)).toMatchObject({ lastBackup: '2026-11-10', backupReminder: { remind: false }, instance: r['instance'] });
    await ecrire(['regler', 'budget.sqlite', '--coussin', '100'], dossier);
    expect((await lecture(dossier))['backupReminder']).toEqual({ remind: false });
    jour('2026-12-11');
    expect((await lecture(dossier))['backupReminder']).toMatchObject({ remind: true, reason: 'changees' });
  });

  it('sans chemin donné, ne remplace aucun fichier ; au chemin donné, jamais le clone, le fichier ni l’instance, même par un lien', async () => {
    const { dossier } = await export_();
    writeFileSync(join(dossier, nomDeLaCopie('2026-11-10')), 'un autre fichier');
    const r = (await jouer(['sauvegarder', 'budget.sqlite'], dossier)).json();
    expect(r['copy']).toBe(join(dossier, 'tirelire-2026-11-10 (1).sqlite'));
    expect(readFileSync(join(dossier, nomDeLaCopie('2026-11-10')), 'utf8')).toBe('un autre fichier');
    symlinkSync(join(dossier, 'budget.sqlite'), join(dossier, 'lien.sqlite'));
    const avant = contenu(dossier);
    for (const c of [join(RACINE, 'copie-561.sqlite'), 'budget.sqlite', 'budget.sqlite.instance.json', 'lien.sqlite', 'absent/copie.sqlite'])
      expect((await jouer(['sauvegarder', 'budget.sqlite', '--sortie', c], dossier)).code, c).toBe(2);
    expect(contenu(dossier)).toEqual(avant);
    expect(existsSync(join(RACINE, 'copie-561.sqlite'))).toBe(false);
    expect((await jouer(['sauvegarder', 'budget.sqlite', '--sortie', 'ma-copie.sqlite'], dossier)).code).toBe(0);
    writeFileSync(join(dossier, 'casse.sqlite'), 'pas une base');
    expect((await jouer(['sauvegarder', 'casse.sqlite', '--sortie', 'c.sqlite'], dossier)).code).toBe(1);
    expect(readdirSync(dossier)).not.toContain('c.sqlite');
  });

  it('[niveau 2] un fichier fabriqué, aux lignes sans horloge : sa copie se reconnaît d’un appel à l’autre', async () => {
    const { dossier } = await export_();
    const chemin = join(dossier, 'budget.sqlite');
    const db = new SQL.Database(readFileSync(chemin));
    db.run(`UPDATE accounts SET hlc = ''`);
    writeFileSync(chemin, db.export());
    db.close();
    expect((await lecture(dossier))['backupReminder']['remind']).toBe(true);
    expect((await jouer(['sauvegarder', 'budget.sqlite'], dossier)).code).toBe(0);
    jour('2027-03-01');
    expect((await lecture(dossier))['backupReminder']).toEqual({ remind: false });
    expect((await jouer(['remplacer-donnees', 'budget.sqlite', '--par-rien'], dossier)).json()['currentData']).toEqual({ empty: false, backedUp: true });
  });
});

describe('[niveau 0] #561 · 8 à 12. Remplacer les données', () => {
  it('[niveau 1] par l’exemple, un fichier ou rien : les lignes que l’application écrit ; crée le fichier absent', async () => {
    const { app, dossier } = await export_();
    writeFileSync(join(dossier, 'source.sqlite'), app.export());
    const exemple = await relie({ sqlJs: SQL });
    ecrireLeProjet(exemple, exampleLedger());
    const vide = await relie({ sqlJs: SQL });
    for (const [args, attendu] of [[['--par-exemple'], exemple], [['--par-fichier', 'source.sqlite'], app], [['--par-rien'], vide]] as const) {
      for (const cible of ['budget.sqlite', `neuf${args[0]}.sqlite`]) {
        const p = await ecrire(['remplacer-donnees', cible, ...args], dossier);
        const s = await ouvrir(join(dossier, cible));
        expect((await jouer(['verifier-fichier', cible], dossier)).code).toBe(0);
        expect(lignes(s)).toEqual(lignes(attendu));
        expect(s.load().accounts).toEqual(attendu.load().accounts);
        expect(p['tables'].find((t: any) => t.table === 'accounts')).toEqual({ table: 'accounts', before: cible === 'budget.sqlite' ? expect.any(Number) : 0, after: attendu.load().accounts.length });
        expect(p['readingDate']).toBe(args[0] === '--par-exemple' ? JOUR_DE_L_EXEMPLE : undefined);
      }
    }
    expect(marqueDesDonnees(await ouvrir(join(dossier, 'neuf--par-rien.sqlite')))).toBe('');
  });

  it('la proposition dit les lignes ôtées, et si les données ont une copie', async () => {
    const { app, dossier } = await export_();
    const args = ['remplacer-donnees', 'budget.sqlite', '--par-rien'];
    const p = (await jouer(args, dossier)).json();
    expect(p['currentData']).toEqual({ empty: false, backedUp: false });
    expect(p['replacedBy']).toEqual({ empty: true });
    expect(p['changes'].filter((c: any) => c.change === 'removed')).toHaveLength(app.load().accounts.length - 1);
    await jouer(['sauvegarder', 'budget.sqlite'], dossier);
    expect((await jouer(args, dossier)).json()['currentData']).toEqual({ empty: false, backedUp: true });
  });

  it('refuse une source absente, double, illisible ou refusée, et un dossier absent : rien ne change', async () => {
    const { dossier } = await export_();
    await jouer(['sauvegarder', 'budget.sqlite'], dossier);
    writeFileSync(join(dossier, 'casse.sqlite'), 'pas une base');
    const avant = contenu(dossier);
    for (const [args, code] of [
      [['budget.sqlite'], 2],
      [['budget.sqlite', '--par-rien', '--par-exemple'], 2],
      [['budget.sqlite', '--par-fichier', 'absent.sqlite'], 2],
      [['budget.sqlite', '--par-fichier', 'casse.sqlite'], 1],
      [['absent/neuf.sqlite', '--par-rien'], 2],
    ] as const)
      expect((await jouer(['remplacer-donnees', ...args], dossier)).code, args.join(' ')).toBe(code);
    expect((await jouer(['verifier-fichier', 'casse.sqlite'], dossier)).sortie + (await jouer(['verifier-fichier', 'casse.sqlite'], dossier)).erreur).toContain((await jouer(['remplacer-donnees', 'budget.sqlite', '--par-fichier', 'casse.sqlite'], dossier)).erreur.trim());
    expect(contenu(dossier)).toEqual(avant);
  });

  it('[niveau 0] un fichier dans le clone n’y est ni créé ni remplacé, même par un lien', async () => {
    const { dossier } = await export_();
    symlinkSync(RACINE, join(dossier, 'clone'));
    for (const args of [['--par-rien'], ['--par-exemple'], ['--par-fichier', join(dossier, 'budget.sqlite')]])
      for (const cible of [join(RACINE, 'neuf-561.sqlite'), 'clone/neuf-561.sqlite']) expect((await jouer(['remplacer-donnees', cible, ...args], dossier)).code, cible).toBe(2);
    expect(existsSync(join(RACINE, 'neuf-561.sqlite'))).toBe(false);
  });

  it('une nouvelle instance garde l’horloge et la synchronisation, oublie la sauvegarde (#741) ; de même si le fichier a changé hors d’elle', async () => {
    const { app, dossier } = await export_();
    await relierLeFichier(join(dossier, 'budget.sqlite'), [app]);
    writeFileSync(join(dossier, 'p.json'), (await makeBundleFile(app, undefined, 'Téléphone')).text);
    const recevoir = ['recevoir-paquet', 'budget.sqlite', '--paquet', 'p.json'];
    await jouer(recevoir, dossier);
    await jouer(['faire-paquet', 'budget.sqlite'], dossier);
    expect((await lecture(dossier))['lastSync']).toBe('jamais');
    await ecrire(recevoir, dossier);
    await ecrire(['regler', 'budget.sqlite', '--jour', '5'], dossier);
    await jouer(['sauvegarder', 'budget.sqlite'], dossier);
    const avant = instanceDe(dossier);
    jour('2026-11-01'); // l'horloge de la machine recule : la sienne, non
    await ecrire(['remplacer-donnees', 'budget.sqlite', '--par-rien'], dossier);
    expect(await lecture(dossier)).toMatchObject({ lastBackup: 'jamais', lastSync: { date: '2026-11-10', means: 'paquet' }, instance: instanceDe(dossier)['siteId'], backupReminder: { remind: false } });
    const vide = instanceDe(dossier)['siteId'];
    expect(vide).not.toBe(avant['siteId']);
    expect(instanceDe(dossier)['knowledge']).toEqual({});
    const p = await ecrire(['regler', 'budget.sqlite', '--jour', '6'], dossier);
    expect(p['changes'][0].hlc > avant['lastHlc']).toBe(true);
    await jouer(['sauvegarder', 'budget.sqlite'], dossier);
    writeFileSync(join(dossier, 'budget.sqlite'), app.export());
    // Rien n'est encore écrit : la nouvelle instance n'existe pas.
    expect(await lecture(dossier)).toMatchObject({ lastBackup: 'jamais', lastSync: { date: '2026-11-10', means: 'paquet' }, instance: null });
    // Un fichier disparu, ou sans instance : elle naît neuve.
    rmSync(join(dossier, 'budget.sqlite'));
    mkdirSync(join(dossier, 'd'));
    for (const f of ['budget.sqlite', 'd/budget.sqlite']) expect([avant['siteId'], vide]).not.toContain((await ecrire(['remplacer-donnees', f, '--par-exemple'], dossier))['instance']);
    expect(instanceDe(dossier)['lastHlc'] > avant['lastHlc']).toBe(true);
  });

  it('la règle du cœur : une nouvelle identité, les curseurs du relais et la sauvegarde oubliés, le reste gardé (#741)', async () => {
    const s = await relie({ sqlJs: SQL });
    s.setSetting('periodStartDay', 3);
    noterSauvegarde(s, { date: '2026-11-01', marque: 'm' });
    noterSynchronisation(s, { date: '2026-11-02', moyen: 'direct' });
    s.setLocal('relay_pulled_after', '12');
    s.setLocal('relay_pushed', 'x');
    const { siteId, lastHlc } = s.instanceState();
    const apres = await relie({ sqlJs: SQL, instance: instanceApresRemplacement(s.instanceState()) });
    expect(apres.instanceState()).toMatchObject({ lastHlc, knowledge: {}, peers: {} });
    expect(apres.siteId).not.toBe(siteId);
    // Un autre jeu de données : ce qui en a été déposé au relais ne vaut plus rien (D100, #671).
    expect([lireSauvegarde(apres), lireSynchronisation(apres), apres.getLocal('relay_pulled_after'), apres.getLocal('relay_pushed')]).toEqual([undefined, { date: '2026-11-02', moyen: 'direct' }, undefined, undefined]);
    const restaure = await relie({ sqlJs: SQL, bytes: s.export(), verifier: true, instance: instanceApresRemplacement(s.instanceState()) });
    expect([restaure.getLocal('relay_pulled_after'), restaure.getLocal('relay_pushed'), lireSynchronisation(restaure)?.moyen]).toEqual([undefined, undefined, 'direct']);
  });
});

describe('[niveau 0] #561 · 14. Rien ne sort (I7)', () => {
  it('lire et sauvegarder aboutissent toute connexion hors de la machine refusée, et n’en tentent aucune ; rien ne s’écrit que la copie et l’instance', async () => {
    const { dossier } = await export_();
    const rejeu = await lancerSansSortie(['reglages', 'budget.sqlite'], dossier, [{ nom: 'sauvegarder', args: ['budget.sqlite'], cwd: dossier }]);
    expect(rejeu.manques, rejeu.stderr).toEqual([]);
    expect(rejeu.etapes.map((e) => [e.nom, e.code, e.erreur, Object.keys(e.dossier).length])).toEqual([["point d'entrée", 0, '', 1], ['sauvegarder', 0, '', 3]]);
    // Témoins : une connexion tentée fait rougir en nommant la commande, erreur interceptée ou non.
    expect(rejeu.temoins, rejeu.stderr).toEqual(TEMOINS_ROUGES);
  }, 60_000);
});
