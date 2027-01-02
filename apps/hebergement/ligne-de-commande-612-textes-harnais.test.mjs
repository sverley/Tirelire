// Harnais d'audit de #612, second fichier, hors registre : niveau 2. Ce que l'archive de la ligne de commande dit d'elle, sa
// version, son aide, sa consigne et le format du budget JSON, sa construction et sa livraison par la CI, et le clone,
// inchangé (points 2 à 5, 7 à 9, 11 et 14 à 17). Tests du codeur retenus et complétés.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { consigneAvecLesMots } from '../../packages/core/mots-de-l-ecran.ts';
import { commande, jouer as jouerLaCI } from '../../packages/gardes/workflow-a-blanc.mjs';
import { COEUR, DATE, NOM, RACINE, archive, assembler, commandesDe, donnees, duClone, json, lancer, lire, ouverte, preparer, requis, tmp } from './ligne-de-commande-612-outils.mjs';

preparer();

describe('[niveau 2] #612 · ce que dit l’archive de la ligne de commande, et sa livraison', () => {
  test('2 · un seul texte à lire en premier, et tout chemin qu’il donne, ou que donne l’aide, existe', () => {
    const premiers = readdirSync(archive).filter((f) => !f.endsWith('.mjs') && !f.endsWith('.wasm') && /premier/i.test(lire(archive, f).split('\n')[0]));
    assert.deepEqual(premiers, ['LISEZ-MOI.txt']);
    const texte = lire(archive, 'LISEZ-MOI.txt');
    assert.doesNotMatch(texte, /\{\{|undefined/);
    assert.match(texte, /Node 22 ou plus récent/);
    const { sortie: aide } = lancer(['aide']);
    for (const t of [texte, aide]) {
      assert.ok(t.includes('Version : Tirelire, version de développement : main, commit a1b2c3d.'));
      assert.match(t, /node tirelire-ligne-de-commande\/tirelire\.mjs aide/);
      assert.match(t, /consigne\.txt/);
      for (const [chemin] of t.matchAll(/(?<![\w<>./-])[\w/-]+\.(?:txt|md|mjs|wasm)\b/g))
        assert.ok(existsSync(path.join(chemin.startsWith(NOM) ? ouverte : archive, chemin)), `${chemin} n’est pas dans l’archive`);
    }
  });

  test('3 · la version est celle de l’application : le tag, la version forcée', async () => {
    const { texteVersion, versionConstruite } = await import('../web/src/lib/version.ts');
    for (const env of [{ GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/tags/v0.3' }, { GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/main', TIRELIRE_VERSION: 'v0.3-8f3df4a' }]) {
      const sortie = path.join(tmp, 'version');
      assembler(sortie, env);
      const attendue = `Version : ${texteVersion(versionConstruite(env))}.`;
      assert.match(attendue, /v0\.3/);
      assert.ok(lire(sortie, NOM, 'LISEZ-MOI.txt').includes(attendue));
      assert.ok(lancer(['aide'], { programme: path.join(sortie, NOM, 'tirelire.mjs') }).sortie.includes(attendue));
    }
  });

  test('4 · les mêmes commandes et la même aide que le clone, au lieu près', () => {
    const [a, c] = [lancer(['aide']).sortie, duClone(['aide']).sortie];
    assert.deepEqual(commandesDe(a), commandesDe(c));
    assert.ok(commandesDe(a).length > 60);
    // Au lieu près : les deux aides ne diffèrent que par ce qui nomme le clone ou l'archive.
    const neutre = (t) => t.slice(t.indexOf('Les lectures rendent'))
      .replaceAll(/hors du clone( du dépôt)?( \(D84\))?|hors du dossier de l’archive/g, 'hors du lieu')
      .replaceAll(/dans le clone du dépôt|dans le dossier de l’archive/g, 'dans le lieu')
      .replaceAll(/que celui de ce clone|que celui de cette archive/g, 'que le sien')
      .replaceAll(/que lit le clone|que lit cette archive/g, 'lu')
      .replaceAll(/docs\/format-budget-json\.md|tirelire-ligne-de-commande\/format-budget-json\.md/g, 'le format');
    assert.equal(neutre(a), neutre(c));
  });

  test('5 · un chemin relatif se lit depuis le dossier d’appel, même sous un pnpm ou un npm lancé ailleurs', () => {
    const r = lancer(['soldes', 'budget.sqlite', '--date', DATE], { env: { INIT_CWD: tmp } });
    assert.equal(r.code, 0, r.erreur);
  });

  test('7 · ni l’aide ni les textes ne parlent du clone ; un format d’une autre version dit quoi mettre à jour', async () => {
    const textes = { aide: lancer(['aide']).sortie, ...Object.fromEntries(readdirSync(archive).filter((f) => /\.(txt|md)$/.test(f) && f !== 'LICENCES.txt').map((f) => [f, lire(archive, f)])) };
    for (const [nom, t] of Object.entries(textes)) assert.deepEqual(t.match(/\bclones?\b|dépôt git|\bpnpm\b|\bskills?\b|docs\/|packages\/|apps\/|github|du dépôt\b(?! du relais)/gi), null, nom);
    assert.deepEqual(lire(archive, 'tirelire.mjs').match(/clone du dépôt|pnpm --silent|docs\/format/g), null);

    const recente = /prenez une archive plus récente de la ligne de commande/;
    const dit = (args) => {
      const r = lancer(args);
      assert.equal(r.code, 1, r.erreur);
      return r.erreur;
    };
    // Un fichier, l'état d'une instance, un paquet et un budget JSON d'une version à venir.
    const SQL = await requis('sql.js')();
    const base = new SQL.Database(readFileSync(path.join(donnees, 'budget.sqlite')));
    base.run("UPDATE meta SET value = '9999' WHERE key LIKE 'format_%'");
    writeFileSync(path.join(donnees, 'futur.sqlite'), base.export());
    assert.match(dit(['soldes', 'futur.sqlite']), recente);
    copyFileSync(path.join(donnees, 'budget.sqlite'), path.join(donnees, 'c.sqlite'));
    json(lancer(['appareil', 'c.sqlite', '--nom', 'essai']));
    json(lancer(['inviter', 'c.sqlite', '--sortie', 'invitation.txt']));
    json(lancer(['faire-paquet', 'c.sqlite', '--sortie', 'paquet.json']));
    for (const f of ['.sqlite', '.sqlite.instance.json']) copyFileSync(path.join(donnees, `c${f}`), path.join(donnees, `d${f}`));
    const etat = path.join(donnees, 'c.sqlite.instance.json');
    writeFileSync(etat, JSON.stringify({ ...JSON.parse(readFileSync(etat, 'utf8')), version: 9999 }));
    assert.match(dit(['appareil', 'c.sqlite', '--nom', 'autre']), recente);
    writeFileSync(path.join(donnees, 'futur.json'), JSON.stringify({ ...JSON.parse(lire(donnees, 'paquet.json')), v: 9999, blob: 'AAAA' }));
    assert.match(dit(['recevoir-paquet', 'd.sqlite', '--paquet', 'futur.json']), recente);
    writeFileSync(path.join(donnees, 'futur-budget.json'), JSON.stringify({ format: 'tirelire-budget', version: 9999 }));
    assert.match(dit(['appliquer-budget', 'budget.sqlite', '--budget', 'futur-budget.json']), recente);
  });

  test('8, 9, 11 et 14 · le format, les licences, une seule source de consigne, que le copilote ne reçoit pas en entier', () => {
    assert.equal(lire(archive, 'format-budget-json.md'), lire(RACINE, 'docs/format-budget-json.md'));
    const licences = lire(archive, 'LICENCES.txt');
    for (const nom of ['sql.js', '@e965/xlsx', '@noble/hashes']) assert.match(licences, new RegExp(`^${nom} [\\d.]+ — `, 'm'));
    assert.match(licences, /Apache License/);

    const [commune, seconde] = ['consigne-llm.txt', 'consigne-ligne-de-commande.txt'].map((f) => lire(COEUR, f));
    // #1077 : le tableau du glossaire à sa place, tiré à la construction.
    assert.equal(lire(archive, 'consigne.txt'), `${consigneAvecLesMots(commune, lire(RACINE, 'docs/glossaire.md'))}\n${seconde}`);
    assert.match(lire(archive, 'consigne.txt'), /^\| Besoin \(d'une tirelire\) \| objectif \|$/m);
    const skill = lire(RACINE, '.claude/skills/lire-ecrire-fichier/SKILL.md');
    const corps = skill.slice(skill.indexOf('\n# '));
    for (const f of ['consigne-llm.txt', 'consigne-ligne-de-commande.txt']) assert.ok(corps.includes(`packages/core/${f}`));
    const phrases = (t) => t.replace(/\s+/g, ' ').split(/(?<=[.:;]) /).filter((p) => p.length > 40);
    const plat = corps.replace(/\s+/g, ' ');
    assert.deepEqual(phrases(seconde).filter((p) => plat.includes(p)), []);
    // Le copilote n'embarque que la première.
    assert.ok(!lire(RACINE, 'apps/web/src/lib/copilote.ts').includes('consigne-ligne-de-commande'));
  });

  test('15 et 16 · construite à chaque push sur main sans rien publier, jointe à la release, qui l’attend', () => {
    const yaml = lire(RACINE, '.github/workflows/ci.yml');
    const evenement = (ref, inputs = {}) => ({ github: { event_name: 'push', ref, event: {} }, vars: {}, secrets: {}, inputs });
    const joués = (ref, inputs, échoue = () => false) => jouerLaCI(yaml, evenement(ref, inputs), échoue);
    const construit = (é) => commande(é).includes('@tirelire/ligne-de-commande assembler');
    const publie = (jobs) => jobs.flatMap((j) => j.joués).filter((é) => /action-gh-release/.test(é.texte));
    const main = joués('refs/heads/main');
    assert.equal(main.flatMap((j) => j.joués).filter(construit).length, 1);
    assert.equal(publie(main).length, 0);
    const job = main.find((j) => j.joués.some(construit));
    assert.ok(!job.joués.some((é) => /upload-artifact/.test(é.texte)));
    for (const [ref, inputs] of [['refs/tags/v0.3'], ['refs/heads/main', { version_forcee: true }]]) {
      const jobs = joués(ref, inputs);
      assert.equal(jobs.flatMap((j) => j.joués).filter(construit).length, 1);
      assert.ok(publie(jobs).some((é) => é.texte.includes(`${NOM}.zip`) && é.texte.includes('tirelire-hebergement.zip')));
      // Si elle ne se construit pas, la release ne sort pas.
      assert.equal(publie(joués(ref, inputs, construit)).length, 0);
      // Ni sans le seuil 3 vert.
      const seuil3 = (é) => /pnpm test 3/.test(commande(é));
      assert.ok(jobs.flatMap((j) => j.joués).some(seuil3));
      assert.equal(publie(joués(ref, inputs, seuil3)).length, 0);
    }
  });

  test('17 · depuis le clone, le même appel et les mêmes refus', () => {
    assert.ok(duClone(['aide']).sortie.includes('Appel, depuis la racine d’un clone du dépôt : pnpm --silent --dir packages/core run tirelire <commande> [arguments]\nCette aide : pnpm --silent --dir packages/core run tirelire aide\n\nLes lectures'));
    const p = path.join(RACINE, 'x.sqlite');
    assert.equal(duClone(['remplacer-donnees', p, '--par-rien']).erreur, `${p} est dans le clone du dépôt : aucun fichier de données ne s’y pose (D84). Rien n’a été écrit ; donnez un chemin hors du clone.\n`);
    const paquet = duClone(['sauvegarder', 'budget.sqlite', '--sortie', p]);
    assert.deepEqual([paquet.code, paquet.erreur], [2, `${p} est dans le clone du dépôt : une copie porte les données en clair, et ne se pose jamais dans le dépôt (D84). Rien n’a été écrit ; donnez un chemin hors du clone.\n`]);
  });
});
