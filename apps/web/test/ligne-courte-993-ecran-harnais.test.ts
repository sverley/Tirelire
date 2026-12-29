// @vitest-environment jsdom
/**
 * Harnais d'audit de #993 à l'écran, sans navigateur : points 1 à 3 et 5, sur l'exemple (D108). Niveau 2 (où le geste
 * s'offre, décision du porteur) et 3 (ce que la ligne garde). Les mesures sont dans `navigateur/ligne-courte-993-harnais`.
 */
import { describe, expect, it } from 'vitest';
import { allerA, app, cliquer, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { exampleLedger } from '@tirelire/core';

const LOYER = 'VIR LOYER DU LOCATAIRE';
const RESTO = 'CARTE RESTAURANT EN FAMILLE';
const EPICERIE = 'CARTE EPICERIE DU QUARTIER';
const GESTE = 'Rapprocher d’une opération prévue';

const ligne = (libelle: string) => tous('main [data-operation]').find((r) => t(r.querySelector('button.label strong')) === libelle)!;
const boutons = (libelle: string) => tous('button', ligne(libelle)).map(t);
const gestes = () => tous('main button.reprendre-occurrence').length;
const cocher = (libelle: string) => presser(ligne(libelle).querySelector<HTMLElement>('label.cocher input')!);

async function ouvrir(): Promise<void> {
  fixerLeJour('2026-09-06');
  await ouvrirLApplication();
  await app.replaceWith(exampleLedger());
  await rendu();
  await allerA('Opérations');
}

describe('[niveau 2] #993 · la ligne d’opération courte', () => {
  it('points 1 à 3 — le geste de la ligne cochée seule, et lui seul ; rien ne s’écrit', async () => {
    await ouvrir();
    const avant = JSON.stringify(app.ledger);
    expect(gestes(), 'au repos').toBe(0);
    for (const l of [LOYER, RESTO, EPICERIE]) {
      expect(boutons(l).some((b) => /Virement interne vers|Supprimer|Déverrouiller|Tout remettre à zéro/.test(b))).toBe(false);
    }
    expect(t(ligne(LOYER))).toContain('Proposition : rapprocher de');
    await cocher(RESTO);
    expect(gestes()).toBe(1);
    await presser(ligne(RESTO).querySelector<HTMLElement>('button.reprendre-occurrence')!);
    expect(t(ligne(RESTO).querySelector('form.reprise-ligne .titre-panneau'))).toBe(`${GESTE} — ${RESTO}`);
    await cocher(EPICERIE);
    expect(gestes(), 'deux cochées').toBe(0);
    expect(document.querySelector('main form.reprise-ligne')).toBeNull();
    await cocher(EPICERIE);
    expect(gestes()).toBe(1);
    expect(document.querySelector('main form.reprise-ligne'), 'le panneau ne se rouvre pas seul').toBeNull();
    await presser(ligne(RESTO).querySelector<HTMLElement>('button.reprendre-occurrence')!);
    await cocher(RESTO);
    expect(gestes()).toBe(0);
    expect(document.querySelector('main form.reprise-ligne'), 'décochée, le panneau se referme').toBeNull();
    // Cochée seule dans la liste, mais une autre l'est hors d'elle.
    await cocher(RESTO);
    await cliquer('Tout cocher');
    expect(gestes()).toBe(0);
    expect(JSON.stringify(app.ledger)).toBe(avant);
  });

  it('points 2 et 5 — l’opération ouverte montre le libellé en entier et la section du rapprochement', async () => {
    await ouvrir();
    await presser(ligne(RESTO).querySelector<HTMLElement>('button.label')!);
    expect(t(ligne(RESTO).querySelector('form.edit .libelle-entier'))).toBe(RESTO);
    expect(tous('h3', ligne(RESTO)).map(t)).toContain(GESTE);
  });
});
