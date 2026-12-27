// Deux tests du codeur (#611, points 1 et 15), hors harnais.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { NOM, RACINE, assembler, lancer } from './ligne-de-commande-612-outils.mjs';

const EXEMPLE = path.join(RACINE, 'apps/ligne-de-commande/exemple-u9');
const RELEVES = ['releve-janvier.csv', 'releve-fevrier.csv'];

describe('[niveau 4] U9 · l’exemple, et la liste que l’archive rend (#611)', () => {
  let tmp, programme;
  before(() => {
    tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'exemple-u9-')));
    assembler(path.join(tmp, 'construite'), {});
    const z = spawnSync('unzip', ['-q', path.join(tmp, 'construite', `${NOM}.zip`), '-d', path.join(tmp, 'ouverte')], { encoding: 'utf8' });
    assert.equal(z.status, 0, z.stderr);
    programme = path.join(tmp, 'ouverte', NOM, 'tirelire.mjs');
  });
  after(() => rmSync(tmp, { recursive: true, force: true }));

  test('la fiche et les deux relevés sont dans le dépôt, et la fiche ne nomme aucune commande', () => {
    assert.deepEqual(readdirSync(EXEMPLE).sort(), ['fiche.md', ...RELEVES].sort());
    assert.doesNotMatch(readFileSync(path.join(EXEMPLE, 'fiche.md'), 'utf8'), /tirelire\.mjs|--[a-z]|\b(ajouter|corriger|enregistrer|importer)-/);
  });

  test('la liste de l’archive tient en 20 000 caractères', () => {
    const r = lancer(['aide'], { cwd: tmp, programme });
    assert.equal(r.code, 0, r.erreur);
    assert.ok(r.sortie.length <= 20000, `${r.sortie.length} caractères`);
  });
});
