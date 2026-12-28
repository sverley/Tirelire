/**
 * Harnais d'audit de #615, second fichier, hors registre (D81) : la portée, la liste, l'aide et les refus que la
 * table donne au copilote, et les documents donnés par leur contenu.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { aide, APPEL, COMMANDES } from '../bin/commandes.js';
import { aideDeLaCommande, appeler, listeDesCommandes } from '../bin/copilote.js';
import { cli, etat, HORS, instanceRendue, jouer, JOUR, page, PORTEE, porteesManquantes, reussi, SQL } from './copilote-615.js';

describe('[niveau 2] #615 · la portée, la liste, l’aide et les refus', () => {
  it('1 · chaque commande dit sa portée, ou sa raison ; une commande qui ne la dit pas est nommée', () => {
    expect(porteesManquantes(COMMANDES)).toEqual([]);
    const { portee: _, ...sans } = COMMANDES[1]!;
    expect(porteesManquantes([sans, { ...COMMANDES[2]!, portee: { hors: ' ' } }])).toEqual([COMMANDES[1]!.nom, COMMANDES[2]!.nom]);
    expect(COMMANDES.filter((c) => c.portee && 'hors' in c.portee).map((c) => c.nom).sort()).toEqual([...HORS].sort());
  });

  it('4 · la liste : chaque commande de la portée, si elle propose une écriture, une ligne d’au plus 120 caractères', () => {
    const liste = listeDesCommandes();
    expect(liste.map((c) => c.commande)).toEqual(PORTEE.map((c) => c.nom));
    for (const c of liste) {
      expect(c.dit.length, c.commande).toBeLessThanOrEqual(120);
      expect(c.dit).not.toContain('\n');
      expect(c.propose).toBe(!!COMMANDES.find((x) => x.nom === c.commande)!.ecrit);
    }
  });

  it('4 · l’aide d’une commande : ce qu’elle rend et ses arguments, sans ceux qui ne sont pas offerts, un contenu là où il en faut un', () => {
    for (const c of PORTEE) {
      const a = aideDeLaCommande(c.nom);
      if (!a.ok) throw new Error(a.message);
      // Là où l'aide commune renvoie à un document ou au clone, la table dit autrement au copilote ce que la commande rend (#616).
      const rend = (c.portee && 'dit' in c.portee && c.portee.rend) || c.rend;
      expect(a.aide).toContain(rend);
      const args = a.aide.slice(a.aide.indexOf('Rend ') + rend.length);
      expect(args, c.nom).not.toMatch(/--valider|--exemple|--date |\.sqlite|\.json>|pnpm|clone/);
      for (const x of c.arguments) if (/\.json>/.test(x.forme)) expect(x.copilote?.dit, `${c.nom} ${x.forme}`).toMatch(/contenu/);
    }
    for (const n of HORS) expect(aideDeLaCommande(n).ok).toBe(false);
  });

  it('5 · un refus est court : ni l’aide, ni la façon d’appeler la ligne de commande ; hors de portée, avec la raison de la table', async () => {
    const s = await page();
    const avant = etat(s);
    const long = 'x'.repeat(5000);
    const cas: Array<[string, unknown[]]> = [
      ['plan', [`--${long}`]], ['plan', [long]], ['plan', ['--periode', long]], ['operation', ['--operation', long]],
      ['inconnue', []], ['constructor', []], ...HORS.map((n): [string, unknown[]] => [n, []]),
      ['plan', ['--inconnue']], ['plan', ['--periode']], ['plan', ['--periode', 'demain']], ['operation', ['--operation', 'absente']], ['ventiler', []],
      ['ajouter-compte', ['--nom', '']], ['appliquer-budget', []], ['appliquer-budget', ['--budget', '/etc/hostname']], ['rapport', ['--patron-fichier', '/etc/hostname']], ['catalogue-rapport', ['x']],
    ];
    for (const [commande, args] of cas) {
      const r = await jouer(s, commande, args);
      if (r.ok) throw new Error(`${commande} ${args.join(' ')} : pas de refus`);
      expect(r.message.length, commande).toBeGreaterThan(10);
      expect(r.message.length, r.message).toBeLessThan(600);
      expect(r.message).not.toContain(APPEL);
      expect(r.message).not.toMatch(/pnpm|L’aide :|ENOENT/);
      expect(instanceRendue(r, s)).toEqual([]);
      const c = COMMANDES.find((x) => x.nom === commande);
      if (c?.portee && 'hors' in c.portee) expect(r.message).toContain(c.portee.hors);
    }
    for (const appel of [undefined, null, {}, { commande: 'plan', arguments: 'x' }, { commande: 3 }]) expect((await appeler(appel as never, () => ({ store: s, asOf: JOUR, sqlJs: SQL }))).ok).toBe(false);
    expect(etat(s)).toBe(avant);
  });

  it('3 · un patron, une composition, un budget et sa lecture se donnent par leur contenu, en texte ou en objet', async () => {
    const s = await page();
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-615-'));
    writeFileSync(join(dossier, 'b.sqlite'), s.export());
    const general = reussi(await jouer(s, 'patrons-rapport')).rendu.patterns.find((p: any) => p.id === 'general');
    const patron = { id: 'x', name: 'Essai', ...general.composition };
    writeFileSync(join(dossier, 'p.json'), JSON.stringify(patron));
    const { source: _s, ...attendu } = (await cli(['rapport', 'b.sqlite', '--date', JOUR, '--patron-fichier', 'p.json'], dossier)).json();
    expect(reussi(await jouer(s, 'rapport', ['--patron-fichier', patron])).rendu).toEqual(attendu);
    expect(reussi(await jouer(s, 'rapport', ['--patron-fichier', JSON.stringify(patron)])).rendu).toEqual(attendu);

    const composition = { ...general.composition, blocks: general.composition.blocks.slice(0, 2) };
    writeFileSync(join(dossier, 'c.json'), JSON.stringify(composition));
    const cree = (await cli(['creer-patron-rapport', 'b.sqlite', '--nom', 'Essai', '--composition', 'c.json'], dossier)).json();
    expect(reussi(await jouer(s, 'creer-patron-rapport', ['--nom', 'Essai', '--composition', composition])).rendu.pattern.composition).toEqual(cree['pattern'].composition);

    // Un chemin qui se lirait, d'un document valable : il n'est pas lu.
    for (const [c, args] of [['rapport', ['--patron-fichier', join(dossier, 'p.json')]], ['creer-patron-rapport', ['--nom', 'Essai', '--composition', join(dossier, 'c.json')]], ['appliquer-budget', ['--budget', join(dossier, 'budget.json')]]] as const) {
      writeFileSync(join(dossier, 'budget.json'), JSON.stringify(reussi(await jouer(s, 'budget')).rendu.budget));
      expect((await jouer(s, c, args)).ok, c).toBe(false);
    }

    // Le budget lu, puis changé des deux côtés : la lecture dit le conflit, comme à la ligne de commande.
    const lecture = reussi(await jouer(s, 'budget')).rendu;
    const budget = structuredClone(lecture.budget);
    budget.settings.periodStartDay = 9;
    s.setSetting('principalCushion', 4242);
    writeFileSync(join(dossier, 'b.sqlite'), s.export());
    writeFileSync(join(dossier, 'budget.json'), JSON.stringify(budget));
    writeFileSync(join(dossier, 'lecture.json'), JSON.stringify(lecture));
    const applique = await cli(['appliquer-budget', 'b.sqlite', '--date', JOUR, '--budget', 'budget.json', '--lecture', 'lecture.json'], dossier);
    const propose = reussi(await jouer(s, 'appliquer-budget', ['--budget', budget, '--lecture', lecture])).rendu;
    expect(applique.code, applique.erreur).toBe(0);
    expect(propose.summary).toEqual(applique.json()['summary']);
    expect(propose.changes.map((c: any) => [c.id, c.columns])).toEqual(applique.json()['changes'].map((c: any) => [c.id, c.columns]));
    expect(propose.changes.map((c: any) => c.id)).toEqual(['periodStartDay']);
  });

  it('[niveau 4] 11 · l’aide de la ligne de commande ne parle du copilote que pour les commandes qui le règlent, l’essaient ou le retirent (#790)', () => {
    // Celles de #790 règlent et essaient le copilote de la ligne de commande, et « Tout effacer » le retire : elles le nomment.
    const autres = COMMANDES.filter((c) => c.nom !== 'remplacer-donnees' && !/copilote$/.test(c.nom));
    expect(autres).toHaveLength(COMMANDES.length - 5);
    expect(aide(autres).split('Les commandes :')[1]).not.toMatch(/copilote/i);
  });
});
