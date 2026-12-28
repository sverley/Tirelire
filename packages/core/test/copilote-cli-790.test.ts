/**
 * Tests du codeur de #790, à la reprise de `main` : ce que la protection (#940), les groupes (#941) et les LLM autorisés (#926)
 * demandent aux commandes du copilote. Clés, codes et données inventés (D84).
 */
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cheminInstance } from '../bin/commandes.js';
import { newRescueCode, sha256Hex } from '../src/index.js';
import { CLE, renseigne, service, serviceNeuf, terminal } from './copilote-cli-790-essai.js';
import { hote, nommer, type Poste } from './groupe-941-essai.js';

serviceNeuf();

/** Les fichiers de ce dossier qui portent la clé du copilote ou l'adresse du service, en clair ou en base64url. */
function portent(cwd: string): string[] {
  const cherches = ['sk-inventee', new URL(service.adresse).host];
  return readdirSync(cwd).filter((f) => {
    const brut = readFileSync(join(cwd, f)).toString('latin1');
    // Chaque suite de base64url se décode : le même mot s'y écrit de trois façons, selon sa place.
    const textes = [brut, ...(brut.match(/[\w-]{16,}/g) ?? []).map((t) => Buffer.from(t, 'base64url').toString('latin1'))];
    return cherches.some((c) => textes.some((t) => t.includes(c)));
  });
}

async function renseignerIci(p: Poste): Promise<void> {
  writeFileSync(p.chemin('cle.txt'), CLE);
  await p.bien('renseigner-copilote', '--adresse', service.adresse, '--modele', 'm1', '--fichier-cle', 'cle.txt');
}

describe('[niveau 4] #790 · 4 et 13. un code de secours n’est pas une clé (#940)', () => {
  it('posé dans le fichier de la clé, il est refusé, code 2, sans être redit ni gardé', async () => {
    const t = await terminal();
    const code = newRescueCode();
    const args = t.cle(`${code.toLowerCase().replace(/-/g, ' ')}\n`);
    const avant = t.contenu();
    const r = await t.jouer('renseigner-copilote', '--adresse', service.adresse, ...args);
    expect(r).toMatchObject({ code: 2, sortie: '', erreur: expect.stringMatching(/code de secours/) });
    expect(r.erreur.toUpperCase()).not.toContain(code.slice(0, 4));
    expect(t.contenu()).toEqual(avant);
    expect(service.requetes).toEqual([]);
  });
});

describe('[niveau 4] #790 · 7, 10 et 11. après une écriture tuée entre le fichier et ce qui décrit l’instance (#941)', () => {
  async function tuee() {
    const t = await renseigne();
    const instance = cheminInstance(t.fichier);
    const avant = readFileSync(instance, 'utf8');
    const p = (await t.jouer('regler', '--coussin', '4200')).json()['proposal'] as string;
    expect((await t.jouer('regler', '--coussin', '4200', '--valider', p)).code).toBe(0);
    renameSync(instance, `${instance}.ecriture-${sha256Hex(avant).slice(0, 16)}-1`);
    writeFileSync(instance, avant);
    return t;
  }
  it('retirer ne laisse rien, l’état d’attente compris', async () => {
    const t = await tuee();
    expect((await t.jouer('retirer-copilote')).json()).toMatchObject({ removed: true });
    expect(portent(t.cwd)).toEqual(['cle.txt']);
  });
  it('l’essai proposé se valide', async () => {
    const t = await tuee();
    const r = await t.essayer();
    expect(r.code, r.erreur).toBe(0);
    expect(service.requetes).toHaveLength(1);
    expect(readdirSync(t.cwd).filter((f) => f.includes('.ecriture-'))).toEqual([]);
  });
});

describe('[niveau 4] #790 · 13 à 15. dans un groupe, avec un LLM autorisé (#926)', () => {
  it('ni l’invitation, ni la réponse, ni un paquet, ni l’annonce d’une clé ne portent le copilote ; le LLM n’en reçoit rien, et n’essaie que le sien', async () => {
    const h = await hote('Salon');
    await renseignerIci(h);
    const n = await nommer('LLM');
    const { invitation } = await h.fait('inviter', '--llm', '--sans-relais');
    const d = await n.fait('rejoindre', '--invitation', invitation as string);
    const a = await h.fait('approuver', '--demande', d['request'] as string);
    expect(await n.fait('rejoindre', '--reponse', a['reply'] as string)).toMatchObject({ accepted: true });
    await n.fait('recevoir-paquet', '--paquet', (await h.bien('faire-paquet', '--sortie', h.chemin('paquet.json')))['bundle'] as string);
    await h.fait('changer-cle');
    await h.bien('annoncer-cle');
    expect(portent(h.cwd)).toEqual(['budget.sqlite.instance.json', 'cle.txt']);
    expect(portent(n.cwd)).toEqual([]);
    expect((await n.bien('copilote'))['copilot']).toBeNull();
    expect(await n.jouer('essayer-copilote')).toMatchObject({ code: 1 });

    // Le sien ne change ni les données, ni le groupe, et ne revient pas à l'appareil.
    const [octets, membres] = [readFileSync(n.fichier), n.membres()];
    await renseignerIci(n);
    expect(await n.bien('essayer-copilote')).toMatchObject({ sent: false });
    await n.bien('retirer-copilote');
    expect(readFileSync(n.fichier).equals(octets)).toBe(true);
    expect(n.membres()).toEqual(membres);
    expect(portent(n.cwd)).toEqual(['cle.txt']);
    expect(service.requetes).toEqual([]);
  });
});
