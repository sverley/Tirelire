/**
 * Tests du codeur de #648 : un ensemble joué sans des fichiers joués à part — harnais du besoin, tests
 * navigateur de l'issue — ne les dit pas verts (D83, « Les empreintes », « L'attestation »).
 *
 * Les décisions seules, sans git. Le parcours entier — livraison ou demande, puis `pnpm test 2` et la
 * CI au Ready — est dans le harnais du besoin, `fichiers-joues-a-part-harnais.test.mjs`.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { couvertureLocale, couvre, dejaVert, fichiersCouverts, fusionner, lireLAttestation, planifier, resume, TITRE, TOUS, VERSION } from './attestation.mjs';

// ─── La décision ────────────────────────────────────────────────────────────────────────────────

const EMPREINTES = Object.fromEntries(TOUS.map((id, i) => [id, String(i).repeat(64)]));
const H = 'packages/core/h.test.ts';
const AUTRE = 'packages/core/a.test.ts';
const vert = (ensemble, seuil, extra = {}) => ({ ensemble, empreinte: EMPREINTES[ensemble], seuil, par: 'pré-push', arbre: 'a'.repeat(40), date: '2026-12-22T00:00:00Z', ...extra });

describe('[niveau 4] #648 · la décision : le vert d’un ensemble ne vaut pas pour ce qui s’est joué à part', () => {
  const demande = { dossier: 'packages/core', seuil: 2, navigateur: false, cibles: [], nomme: false };
  const decide = (verts, d = demande) => {
    const c = couvertureLocale({ arbre: 'a'.repeat(40), empreintes: EMPREINTES, fichiers: { [H]: 'f'.repeat(64) }, verts, harnais: [H] });
    return { c, decisions: Object.fromEntries(fichiersCouverts(c, d, [H, AUTRE]).map((x) => [x.fichier, x.couvert])) };
  };

  test('points 1 et 5 · joué à part et non vert, le harnais se joue, le reste se saute ; vert, il se saute aussi', () => {
    const seul = decide([vert('coeur', 2, { sauf: [H] })]);
    assert.deepEqual(seul.decisions, { [H]: false, [AUTRE]: true });
    assert.equal(couvre(seul.c, { ...demande, arbre: seul.c.arbre }).couvert, false);
    assert.match(resume(seul.c).find((l) => l.startsWith('- cœur')), /se joue\(nt\), sans empreinte verte à ce seuil : packages\/core\/h\.test\.ts/);
    for (const deLui of [vert('harnais', 4), { ...vert('coeur', 4), fichier: H, empreinte: 'f'.repeat(64) }]) {
      const tout = decide([vert('coeur', 2, { sauf: [H] }), deLui]);
      assert.deepEqual(tout.decisions, { [H]: true, [AUTRE]: true });
      assert.equal(couvre(tout.c, { ...demande, arbre: tout.c.arbre }).couvert, true);
      assert.doesNotMatch(resume(tout.c).find((l) => l.startsWith('- cœur')), /se joue/);
    }
  });

  test('un ensemble trouvé vert sans un fichier ne se rejoue pas tant que ce fichier se joue à part ; sinon, il se joue', () => {
    const verts = [vert('coeur', 2, { sauf: [H] }), vert('navigateur', 2, { sauf: ['apps/web/test/navigateur/i.test.ts'] })];
    const joue = (extra) => Object.fromEntries(planifier({ empreintes: EMPREINTES, seuil: 2, verts, navigateur: true, ...extra }).map((p) => [p.id, p.jouer]));
    const aPart = joue({ harnais: [H], issue: ['apps/web/test/navigateur/i.test.ts'] });
    assert.deepEqual([aPart.coeur, aPart.navigateur, aPart.harnais], [false, false, true]);
    const sans = joue({});
    assert.deepEqual([sans.coeur, sans.navigateur], [true, true]);
  });

  test('deux verts de la même empreinte se gardent tous deux ; ce que l’un des deux couvre est couvert', () => {
    const verts = fusionner([vert('coeur', 2, { sauf: [H] })], [vert('coeur', 2)]);
    assert.equal(verts.length, 2);
    assert.ok(dejaVert({ id: 'coeur', empreinte: EMPREINTES.coeur, seuil: 2, verts }));
    assert.deepEqual(decide(verts).decisions, { [H]: true, [AUTRE]: true });
  });

  test('point 6 · d’une attestation d’avant, le vert d’un ensemble ne se retient pas ; ceux du harnais, d’un fichier et de la nuit, si', () => {
    const lus = (version) => {
      const verts = [vert('coeur', 2), vert('harnais', 4), vert('coeur', 2, { fichier: AUTRE }), vert('interface', 2, { par: 'la nuit' })];
      return lireLAttestation(`${TITRE} x\n\n${JSON.stringify({ version, branche: 'x', verts })}`).attestation.verts.map((v) => v.fichier ?? v.ensemble);
    };
    assert.deepEqual(lus(3), ['harnais', AUTRE, 'interface']);
    assert.deepEqual(lus(VERSION), ['coeur', 'harnais', AUTRE, 'interface']);
  });
});
