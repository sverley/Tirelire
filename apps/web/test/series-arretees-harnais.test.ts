// @vitest-environment jsdom
/**
 * Harnais d'audit de #532 — les séries arrêtées sur le bloc « Séries repérées » du Bilan, l'application
 * montée sous jsdom (`ecran.ts`), sur un projet sans budget ni tirelire (U4, I3). Composé par l'auditeur
 * à partir des tests du codeur, complétés : « Modifier » n'écrit rien avant le bouton primaire (point 4,
 * I10) ; au second tour, le test du codeur sur « La série continue » (point 3). Chaque titre dit le point du « Fait quand » qu'il tranche et son niveau (D83) : niveau 1 quand
 * il vérifie I3, I4 ou I10 tels qu'ils sont écrits, niveau 2 sinon.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, shortDate, type Ledger, type Operation } from '@tirelire/core';
import { allerA, allerAuBilan, app, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const CC = 'acc-principal';
const SALLE = 'PRLV SEPA SALLE DE SPORT';
const LOYER = 'PRLV SEPA LOYER IMMO';

let n = 0;
function op(date: string, label: string, amount: number): Operation {
  return { id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' };
}
function mensuel(de: [number, number], a: [number, number], jour = 5): string[] {
  const out: string[] = [];
  for (let [y, m] = de; y * 12 + m <= a[0] * 12 + a[1]; m === 12 ? ((m = 1), y++) : m++) out.push(`${y}-${String(m).padStart(2, '0')}-${String(jour).padStart(2, '0')}`);
  return out;
}

/** La salle de sport du constat (janvier 2021 à juin 2022), et, si `loyer`, un loyer qui court jusqu'en novembre 2026. */
function historique(loyer = true): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  for (const d of mensuel([2021, 1], [2022, 6])) l.operations.push(op(d, SALLE, -euros(29)));
  if (loyer) for (const d of mensuel([2026, 3], [2026, 11])) l.operations.push(op(d, LOYER, -euros(700)));
  l.operations.push(op('2026-11-30', 'CB BOULANGERIE DU COIN', -euros(4)));
  return l;
}

async function bilanSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerAuBilan('À ajuster');
}

const bloc = () => document.querySelector<HTMLElement>('.series-reperees')!;
const bouton = (dans: ParentNode, texte: string) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).startsWith(texte));
const arretees = () => tous<HTMLElement>('.series-reperees .liste-series-arretees .serie');
const enCours = () => tous<HTMLElement>('.series-reperees .liste-series .serie');
const panneau = () => document.querySelector<HTMLElement>('.panneau-flux');
const ecrit = () => JSON.stringify(projet());

describe('#532 · 2 — le bloc ne compte que les séries en cours ; les arrêtées s’ouvrent à la demande', () => {
  it('[niveau 1] I3, I4 · le compte et « Voir les séries (1) » ignorent la série arrêtée ; sa liste, fermée, s’ouvre par son bouton', async () => {
    await bilanSur(historique());
    expect(t(bloc())).toContain('1 série proposée');
    expect(t(bouton(bloc(), 'Voir les séries (')!)).toBe('Voir les séries (1)');
    expect(t(bouton(bloc(), 'Voir les séries arrêtées')!)).toBe('Voir les séries arrêtées (1)');
    expect(arretees()).toHaveLength(0);
    await presser(bouton(bloc(), 'Voir les séries (')!);
    expect(enCours().map((s) => t(s.querySelector('.label')))).toEqual([expect.stringContaining('LOYER')]);
    expect(t(enCours()[0]!)).toContain('prochaine le');
    await presser(bouton(bloc(), 'Voir les séries arrêtées')!);
    expect(arretees()).toHaveLength(1);
    const ligne = t(arretees()[0]!);
    expect(ligne).toContain(`arrêtée · 18 opérations · dernière le ${shortDate('2022-06-05')}`);
    expect(ligne).not.toContain('prochaine');
    expect(ligne).not.toMatch(/202[3-6]/);
    for (const g of ['Garder', 'Modifier', 'Ses opérations (18)', 'Écarter']) expect(bouton(arretees()[0]!, g)).toBeTruthy();
  });

  it('[niveau 1] I10 · écartée, une série arrêtée compte dans « Remettre les séries écartées » et son bouton disparaît', async () => {
    await bilanSur(historique());
    await presser(bouton(bloc(), 'Voir les séries arrêtées')!);
    const avant = ecrit();
    await presser(bouton(arretees()[0]!, 'Écarter')!);
    expect(bouton(bloc(), 'Voir les séries arrêtées')).toBeUndefined();
    expect(t(bouton(bloc(), 'Remettre les séries écartées')!)).toBe('Remettre les séries écartées (1)');
    expect(t(bloc())).toContain('1 série proposée · 1 écartée');
    expect(ecrit()).toBe(avant);
    await presser(bouton(bloc(), 'Remettre les séries écartées')!);
    // La liste était ouverte : elle se rouvre avec la série remise.
    expect(arretees()).toHaveLength(1);
    expect(t(bouton(bloc(), 'Masquer les séries arrêtées')!)).toBe('Masquer les séries arrêtées');
  });

  it('[niveau 2] toutes arrêtées : « Aucune série proposée », et le bouton des séries arrêtées', async () => {
    await bilanSur(historique(false));
    expect(t(bloc())).toContain('Aucune série proposée');
    expect(bouton(bloc(), 'Voir les séries (')).toBeUndefined();
    expect(t(bouton(bloc(), 'Voir les séries arrêtées')!)).toBe('Voir les séries arrêtées (1)');
  });
});

describe('#532 · 3 — garder une série arrêtée donne un flux clos', () => {
  it('[niveau 1] I10 · Garder : le panneau dit « jusqu’au 5 juin 2022 » avant tout enregistrement ; le flux enregistré porte cette fin et reprend les 18 opérations', async () => {
    await bilanSur(historique());
    await presser(bouton(bloc(), 'Voir les séries arrêtées')!);
    const avant = ecrit();
    await presser(bouton(arretees()[0]!, 'Garder')!);
    expect(t(panneau())).toContain('jusqu’au 5 juin 2022');
    expect(ecrit()).toBe(avant);
    await presser(bouton(panneau()!, 'Enregistrer ce flux prévu')!);
    expect(t(bloc().querySelector('.enregistre'))).toContain('il rapproche 18 opérations');
    const flux = projet().plannedFlows.filter((f) => !f.deletedAt);
    expect(flux).toHaveLength(1);
    expect(flux[0]!.activeTo).toBe('2022-06-05');
    expect(bouton(bloc(), 'Voir les séries arrêtées')).toBeUndefined();
  });

  it('[niveau 1] I10 · Modifier : le panneau, ouvert en correction, dit aussi « jusqu’au 5 juin 2022 », et le flux se clôt à cette date', async () => {
    await bilanSur(historique());
    await presser(bouton(bloc(), 'Voir les séries arrêtées')!);
    const avant = ecrit();
    await presser(bouton(arretees()[0]!, 'Modifier')!);
    expect(t(panneau())).toContain('jusqu’au 5 juin 2022');
    expect(ecrit()).toBe(avant);
    await presser(bouton(panneau()!, 'Enregistrer ce flux prévu')!);
    expect(projet().plannedFlows.find((f) => !f.deletedAt)!.activeTo).toBe('2022-06-05');
  });

  for (const geste of ['Garder', 'Modifier'] as const) {
    it(`[niveau 1] I10 · ${geste} : « La série continue » retire la fin sans rien écrire ; on revient à F ; enregistré, le flux n’a pas de date de fin`, async () => {
      await bilanSur(historique());
      await presser(bouton(bloc(), 'Voir les séries arrêtées')!);
      await presser(bouton(arretees()[0]!, geste)!);
      const avant = ecrit();
      await presser(bouton(panneau()!, 'La série continue')!);
      expect(t(panneau())).not.toContain('jusqu’au');
      expect(bouton(panneau()!, 'La série continue')).toBeUndefined();
      expect(ecrit()).toBe(avant);
      await presser(bouton(panneau()!, 'Revenir à la fin du 5 juin 2022')!);
      expect(t(panneau())).toContain('jusqu’au 5 juin 2022');
      expect(ecrit()).toBe(avant);
      await presser(bouton(panneau()!, 'La série continue')!);
      await presser(bouton(panneau()!, 'Enregistrer ce flux prévu')!);
      expect(t(bloc().querySelector('.enregistre'))).toContain('il rapproche 18 opérations');
      const flux = projet().plannedFlows.filter((f) => !f.deletedAt);
      expect(flux).toHaveLength(1);
      expect(flux[0]!.activeTo).toBeUndefined();
    });
  }

  it('[niveau 2] une série en cours gardée donne un flux sans date de fin, et son panneau ne dit pas « jusqu’au »', async () => {
    await bilanSur(historique());
    await presser(bouton(bloc(), 'Voir les séries (')!);
    await presser(bouton(enCours()[0]!, 'Garder')!);
    expect(t(panneau())).not.toContain('jusqu’au');
    await presser(bouton(panneau()!, 'Enregistrer ce flux prévu')!);
    expect(projet().plannedFlows.find((f) => !f.deletedAt)!.activeTo).toBeUndefined();
  });
});
