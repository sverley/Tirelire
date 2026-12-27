// Harnais d'audit de #612 : niveaux 0 et 1, cité en entier par le registre (I9, docs/gardes.md). L'archive de la ligne de
// commande, ouverte hors de tout clone et lancée par `node` seul, lit et écrit comme le clone, et son dossier ne reçoit
// aucune donnée (points 1, 4, 6 et 10). Tests du codeur retenus et complétés.
import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { DATE, NOM, RACINE, archive, commandesDe, donnees, duClone, ecrire, json, lancer, ouverte, preparer, rejouer, tmp } from './ligne-de-commande-612-outils.mjs';

preparer();

describe('[niveau 1] I9 · l’archive de la ligne de commande lit et écrit comme le clone, sans rien installer (#612)', () => {
  test('1 · un seul dossier, qui se lance par `node` seul, sans rien d’autre ni réseau', () => {
    assert.deepEqual(readdirSync(ouverte), [NOM]);
    const r = lancer(['soldes', '--exemple', '--date', DATE], { cwd: ouverte, programme: `${NOM}/tirelire.mjs` });
    assert.equal(r.code, 0, r.erreur);
    assert.equal(r.erreur, '');
  });

  test('I9 · chaque lecture de l’archive, sans rien installer, rend la même sortie et le même code que le clone (point 4)', () => {
    const lectures = commandesDe(lancer(['aide']).sortie).filter((c) => c.appel.includes('--exemple'));
    assert.ok(lectures.length > 20);
    const commandes = lectures.flatMap(({ nom, appel }) => ['--exemple', 'budget.sqlite'].map((s) => [nom, s, ...(appel.includes('--date') ? ['--date', DATE] : [])]));
    commandes.push(['verifier-fichier', 'budget.sqlite'], ['reglages', 'budget.sqlite'], ['plan', 'absent.sqlite'], ['verifier-fichier', 'releve.csv'], ['operation', 'budget.sqlite', '--operation', 'inconnue']);
    const lieu = (rs) => rs.map((r) => ({ ...r, erreur: r.erreur.replace(/ L’aide : .*/, '') }));
    const [a, c] = [lieu(rejouer(commandes)), lieu(rejouer(commandes, true))];
    for (const [i, r] of a.entries()) assert.deepEqual(r, c[i], commandes[i].join(' '));
    assert.ok(a.filter((r) => r.code === 0).length > 40);
  });

  test('4 · une écriture se propose puis se valide ; CSV, Excel et OFX s’importent ; un paquet se fait et se reçoit', () => {
    copyFileSync(path.join(donnees, 'budget.sqlite'), path.join(donnees, 'a.sqlite'));
    ecrire('ajouter-compte', 'a.sqlite', '--nom', 'Livret inventé', '--genre', 'epargne', '--solde', '10000');
    const principal = 'acc-principal';
    ecrire('importer', 'a.sqlite', '--releve', 'releve.csv', '--compte-cible', principal);
    ecrire('importer', 'a.sqlite', '--releve', 'releve.xlsx', '--compte-cible', principal);
    ecrire('importer', 'a.sqlite', '--releve', 'releve.ofx', '--comptes', JSON.stringify({ '000123': principal }));
    const args = ['operations', 'a.sqlite', '--date', DATE, '--filtre', 'all'];
    const lues = lancer(args);
    for (const l of ['LIBRAIRIE', 'FLEURISTE', 'MERCERIE', 'KIOSQUE']) assert.ok(lues.sortie.includes(l), `${l} n’est pas importée`);
    assert.deepEqual(lues, duClone(args));

    // Ce qu'elle propose d'écrire est ce que le clone propose, aux identifiants et à l'horloge près, que chacun tire. Le
    // classeur porte une date de type date et un montant en nombre (#826).
    const neutre = ({ code, sortie, erreur }) => ({ code, erreur, sortie: sortie.replace(/"(proposal|hlc|id)": "[^"]*"/g, '"$1": ""').replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/g, 'ID') });
    for (const [releve, ...reste] of [['releve.csv', '--compte-cible', principal], ['releve.xlsx', '--compte-cible', principal], ['releve.ofx', '--comptes', JSON.stringify({ '000123': principal })]]) {
      const demande = ['importer', 'budget.sqlite', '--releve', releve, ...reste];
      const [a, c] = [lancer(demande), duClone(demande)].map(neutre);
      assert.equal(a.code, 0, a.erreur);
      assert.deepEqual(a, c, releve);
    }

    // Le paquet : d'un fichier au même jeu, ouvert ailleurs et approuvé par le premier (#925).
    json(lancer(['inviter', 'a.sqlite', '--sortie', 'invitation.txt']));
    copyFileSync(path.join(donnees, 'budget.sqlite'), path.join(donnees, 'b.sqlite'));
    ecrire('rejoindre', 'b.sqlite', '--invitation', 'invitation.txt', '--sortie', 'demande.txt');
    ecrire('approuver', 'a.sqlite', '--demande', 'demande.txt', '--sortie', 'reponse.txt');
    ecrire('rejoindre', 'b.sqlite', '--reponse', 'reponse.txt');
    json(lancer(['faire-paquet', 'a.sqlite', '--sortie', 'paquet.json']));
    ecrire('recevoir-paquet', 'b.sqlite', '--paquet', 'paquet.json');
    assert.ok(lancer(['operations', 'b.sqlite', '--date', DATE, '--filtre', 'all']).sortie.includes('KIOSQUE'));
  });

  test('[niveau 0] 6 · le dossier de l’archive ne reçoit ni ne donne aucune donnée ; un dossier voisin, si', () => {
    const [dedans, dejaLa] = ['x', 'LISEZ-MOI.txt'].map((f) => path.join(archive, f));
    const avant = readdirSync(archive);
    const gestes = [
      ['remplacer-donnees', dedans, '--par-rien'],
      ['sauvegarder', 'budget.sqlite', '--sortie', dedans],
      ['faire-paquet', 'budget.sqlite', '--sortie', dedans],
      ['inviter', 'budget.sqlite', '--sortie', dedans],
      ['importer', 'budget.sqlite', '--releve', dejaLa],
      ['appliquer-budget', 'budget.sqlite', '--budget', dejaLa],
      ['rejoindre', dedans, '--invitation', 'invitation.txt'],
      ['rejoindre', 'budget.sqlite', '--invitation', dejaLa],
    ];
    for (const g of gestes) {
      const r = lancer(g);
      assert.equal(r.code, 2, `${g.join(' ')} : ${r.erreur}`);
      assert.match(r.erreur, /dans le dossier de l’archive : ce dossier se remplace à la mise à jour, et ce qui s’y trouve se perd\. .*hors du dossier de l’archive\.$/m);
      assert.equal(r.sortie, '');
    }
    assert.deepEqual(readdirSync(archive), avant);
    json(lancer(['sauvegarder', 'budget.sqlite', '--sortie', path.join(ouverte, 'voisin.sqlite')]));
    assert.ok(existsSync(path.join(ouverte, 'voisin.sqlite')));
  });

  test('[niveau 0] 10 · l’archive ne porte que ses six fichiers, et aucune trace de la machine qui la construit', () => {
    assert.deepEqual(readdirSync(archive).sort(), ['LICENCES.txt', 'LISEZ-MOI.txt', 'consigne.txt', 'format-budget-json.md', 'sql-wasm.wasm', 'tirelire.mjs']);
    for (const f of readdirSync(archive)) {
      const t = readFileSync(path.join(archive, f), 'latin1');
      for (const trace of [RACINE, tmp, process.env.HOME].filter((x) => x && x.length > 1)) assert.ok(!t.includes(trace), `${f} porte ${trace}`);
    }
  });

  test('témoin rouge · une archive sans son module SQLite ne lit plus un fichier', () => {
    const amputee = path.join(tmp, 'amputee');
    cpSync(archive, amputee, { recursive: true, filter: (f) => !f.endsWith('.wasm') });
    const r = lancer(['soldes', 'budget.sqlite', '--date', DATE], { programme: path.join(amputee, 'tirelire.mjs') });
    assert.notEqual(r.code, 0);
    assert.equal(r.sortie, '');
  });
});
