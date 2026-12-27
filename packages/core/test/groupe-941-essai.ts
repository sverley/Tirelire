/**
 * Ce que partagent les tests de #941 : des postes, chacun un dossier avec un fichier et l'instance de sa ligne de commande.
 * Aucune commande ne s'y joue sans qu'on cherche dans sa sortie et ses erreurs une clé, un secret ou un texte à remettre, ni sans qu'on vérifie qu'aucune requête ne part
 * hors d'une validation de `synchroniser`, d'`inviter` ou d'`arreter-relais --effacer`. Données et clés inventées (D84).
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, vi } from 'vitest';
import { cheminInstance, executer } from '../bin/commandes.js';
import { beginGroup, LedgerStore, setDeviceName, setRelayAddress, sha256Hex, FORMAT_VERSION, type Member } from '../src/index.js';
import { SQL } from './membres-932-essai.js';

/** Une proposition porte une empreinte ; tout autre mot de 43 lettres serait une clé, un secret ou un salon. */
const sansProposition = (t: string) => t.replace(/\d{13}\.[0-9a-f]{12}\.[0-9a-f]{64}/g, '');

export interface Rendu {
  code: number;
  erreur: string;
  json: Record<string, any>;
}

export class Poste {
  readonly cwd = mkdtempSync(join(tmpdir(), 'groupe-941-'));
  readonly fichier = join(this.cwd, 'budget.sqlite');
  constructor(readonly nom: string) {}

  chemin = (f: string) => join(this.cwd, f);
  lire = (f: string) => readFileSync(this.chemin(f), 'utf8');
  /** Tout ce que porte le dossier. */
  contenu = () => Object.fromEntries(readdirSync(this.cwd).sort().map((f) => [f, readFileSync(this.chemin(f)).toString('base64')]));
  droits = (f: string) => (statSync(this.chemin(f)).mode & 0o777).toString(8);
  instance = () => (JSON.parse(readFileSync(cheminInstance(this.fichier), 'utf8')) as { instance: any }).instance as { siteId: string; local: Record<string, string> };

  async jouer(...args: string[]): Promise<Rendu> {
    let sortie = '';
    let erreur = '';
    const [commande, ...reste] = args as [string, ...string[]];
    const requetes = vi.spyOn(globalThis, 'fetch');
    const code = await executer([commande, 'budget.sqlite', ...reste], { cwd: this.cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    const parties = requetes.mock.calls.length;
    requetes.mockRestore();
    if (!args.includes('--valider') || !['synchroniser', 'inviter', 'arreter-relais'].includes(commande)) expect(parties, `${args.join(' ')} : une requête est partie`).toBe(0);
    for (const s of secretsDe(this)) expect((sortie + erreur).includes(s), `${commande} : un secret`).toBe(false);
    expect(sansProposition(sortie + erreur), commande).not.toMatch(/[\w-]{43}|#(rejoindre|entree|accueil|cle)=/);
    return { code, erreur, json: code === 0 || sortie ? (JSON.parse(sortie) as Record<string, any>) : {} };
  }
  /** Joue, et exige que cela aboutisse. */
  async bien(...args: string[]): Promise<Record<string, any>> {
    const r = await this.jouer(...args);
    expect(r.code, `${this.nom} : ${args.join(' ')} : ${r.erreur}`).toBe(0);
    return r.json;
  }
  /** Propose, puis valide. */
  async valider(...args: string[]): Promise<Rendu> {
    const { proposal } = await this.bien(...args);
    expect(proposal, args[0]).toBeTypeOf('string');
    return this.jouer(...args, '--valider', proposal as string);
  }
  async fait(...args: string[]): Promise<Record<string, any>> {
    const r = await this.valider(...args);
    expect(r.code, `${this.nom} : ${args.join(' ')} : ${r.erreur}`).toBe(0);
    return r.json;
  }
  synchro = () => this.fait('synchroniser');

  async ouvrir(now?: () => number): Promise<LedgerStore> {
    return LedgerStore.create({ sqlJs: SQL, ...(existsSync(this.fichier) ? { bytes: new Uint8Array(readFileSync(this.fichier)), instance: this.instance() as never } : {}), ...(now ? { now } : {}) });
  }
  /** Pose ce fichier et cette instance dans le dossier. */
  poser(s: LedgerStore): void {
    const octets = s.export();
    writeFileSync(this.fichier, octets);
    writeFileSync(cheminInstance(this.fichier), JSON.stringify({ format: 'tirelire-instance', version: FORMAT_VERSION, fichier: sha256Hex(octets), instance: s.instanceState() }, null, 2));
  }
  /** Change le fichier et l'instance par le cœur, comme une commande qui aurait tout écrit. */
  async parLeCoeur(geste: (s: LedgerStore) => void, now?: () => number): Promise<void> {
    const s = await this.ouvrir(now);
    geste(s);
    this.poser(s);
    s.close();
  }
  ecrire = (id: string) => this.parLeCoeur((s) => s.upsert('categories', { id, name: id, nature: 'expense' }));
  async lignes(): Promise<string[]> {
    const s = await this.ouvrir();
    const l = s.load().categories.map((c) => c.id).sort();
    s.close();
    return l;
  }
  membres = () => (JSON.parse(this.instance().local['members']!) as { members: Member[] }).members;
  id = (nom: string) => this.membres().find((m) => m.name === nom)!.id;
  cle = () => this.instance().local['dataset_key'];
}

/** Ce que l'instance d'un poste tient de secret : la clé du jeu et celles d'avant, son identité, et ce qui sert à entrer. */
export function secretsDe(p: Poste): string[] {
  if (!existsSync(cheminInstance(p.fichier))) return [];
  const { local } = p.instance();
  const entree = ['entry_invitation', 'entry_replies', 'entry_request'].flatMap((c) => [...(local[c] ?? '').matchAll(/"secret":"([^"]+)"/g)].map((m) => m[1]!));
  return [local['dataset_key'], local['identity_secret'], ...((local['former_keys'] ?? '').match(/[\w-]{43}/g) ?? []), ...entree].filter((x): x is string => !!x);
}

/** Un poste qui a commencé son groupe, avec une ligne à lui ; `relais` : son adresse retenue. */
export async function hote(nom: string, relais?: string): Promise<Poste> {
  const p = new Poste(nom);
  await p.parLeCoeur((s) => {
    setDeviceName(s, nom);
    s.upsert('categories', { id: `de ${nom}`, name: nom, nature: 'expense' });
    if (relais) setRelayAddress(s, relais);
    beginGroup(s, { name: nom });
    s.setLocal('rooms_to_notify', undefined);
  });
  return p;
}

/** `n` demande à entrer chez `h`, par le relais ; rend le nombre. */
export async function demanderParRelais(h: Poste, n: Poste): Promise<string> {
  const { invitation } = await h.fait('inviter');
  writeFileSync(n.chemin('i.txt'), readFileSync(invitation as string));
  const { number } = await n.fait('rejoindre', '--invitation', 'i.txt');
  expect((await n.synchro())['entry']).toMatchObject({ status: 'waiting', number });
  return number as string;
}
/** `n` entre dans le groupe de `h` par le relais. */
export async function entrerParRelais(h: Poste, n: Poste): Promise<void> {
  const number = await demanderParRelais(h, n);
  expect((await h.synchro())['askingToEnter']).toMatchObject([{ number, kind: 'appareil' }]);
  await h.fait('approuver');
  await h.synchro();
  expect((await n.synchro())['entry']).toMatchObject({ status: 'approved' });
}
/** `n` entre dans le groupe de `h` par des fichiers, sans l'échange des paquets. */
export async function entrerParFichier(h: Poste, n: Poste): Promise<void> {
  const { invitation } = await h.bien('inviter', '--sans-relais');
  const d = await n.fait('rejoindre', '--invitation', invitation as string);
  const a = await h.fait('approuver', '--demande', d['request'] as string);
  expect(a['asking'].number).toBe(d['number']);
  expect(await n.fait('rejoindre', '--reponse', a['reply'] as string)).toMatchObject({ accepted: true });
}
export async function paquet(de: Poste, vers: Poste): Promise<Record<string, any>> {
  const { bundle } = await de.bien('faire-paquet', '--sortie', de.chemin('paquet.json'));
  return vers.fait('recevoir-paquet', '--paquet', bundle as string);
}
export async function nommer(nom: string): Promise<Poste> {
  const p = new Poste(nom);
  await p.parLeCoeur((s) => setDeviceName(s, nom));
  return p;
}
