// @vitest-environment jsdom
// Harnais d'audit de #515 — T11 sur le banc, niveau 2 (D83, point 14).
/**
 * #515 — T11, sur le banc inventé : la phrase du Bilan se décide à l'écran (D89), qui compare la
 * moyenne dépensée au budget (`Review.svelte`). Le projet est celui des comptes faits sur le banc
 * (`faireLesComptes`) : le budget JSON, puis les vingt-six mois du compte principal importés, les
 * achats par carte du suivi restant à classer.
 *
 * Le test de défaut tourne à chaque lancement (`it.fails`) : tant que #534 n'est pas fait, son échec
 * est le résultat attendu ; le préalable, ordinaire, vérifie que le Bilan montre bien ces lignes et
 * que des dépenses de la période restent à classer (point 13).
 */
import { describe, expect, it } from 'vitest';
import { alive, formatCents, readPeriods, type Ledger } from '@tirelire/core';
import { bancInvente, DEBUT_SUIVI, FIN, GRAINE } from '../../../packages/core/test/banc-invente';
import { faireLesComptes } from '../../../packages/core/test/banc-invente-comptes';
import { allerA, app, attendre, fixerLeJour, ouvrirLApplication, rendu, t, tous } from './ecran';

const fmt = (c: number) => formatCents(c).replace(/[\s  ]+/g, ' ');
const comptes = await faireLesComptes(bancInvente(GRAINE));

/** Le texte de la ligne « Budget « nom » » du Bilan. */
const ligne = (nom: string) => t(tous('main .card > div').find((d) => t(d).startsWith(`Budget « ${nom} »`)));

async function bilanDuBanc(): Promise<void> {
  fixerLeJour(FIN);
  await ouvrirLApplication();
  await app.replaceWith(structuredClone(comptes.ledger) as Ledger);
  await rendu();
  await allerA('Bilan');
  await attendre(() => ligne('Alimentation') !== '', 'la ligne « Budget « Alimentation » »');
}

describe('[niveau 2] #515 · T11, sur le banc', () => {
  it('[niveau 2] T11 préalable : le Bilan montre « Alimentation » et « Essence » avec leur cible, et des achats de la période restent à classer', async () => {
    await bilanDuBanc();
    for (const nom of ['Alimentation', 'Essence']) expect(ligne(nom), nom).toContain('cible');
    const periode = readPeriods(comptes.ledger, { today: FIN })[0]!;
    const classees = new Set(alive(comptes.ledger.subOperations).map((s) => s.operationId));
    const aClasser = alive(comptes.ledger.operations).filter((o) => o.date >= periode.start && o.date <= periode.end && o.amount < 0 && !o.transferAccountId && !classees.has(o.id));
    expect(aClasser.length).toBeGreaterThan(20);
    // Ajouté par l'auditeur : aucune dépense du suivi n'est classée dans « Alimentation » ni dans « Essence ».
    const tirelires = new Set(['env-alim', 'env-essence']);
    const categories = new Set(comptes.ledger.categories.filter((c) => c.tirelireId && tirelires.has(c.tirelireId)).map((c) => c.id));
    const duSuivi = new Set(alive(comptes.ledger.operations).filter((o) => o.date >= DEBUT_SUIVI && o.date <= FIN).map((o) => o.id));
    const classeesIci = alive(comptes.ledger.subOperations).filter((s) => duSuivi.has(s.operationId) && ((s.tirelireId && tirelires.has(s.tirelireId)) || (s.categoryId && categories.has(s.categoryId))));
    expect(classeesIci).toEqual([]);
  });

  it.fails('[niveau 2] T11 · attendu en échec · #534 — le Bilan ne dit, pour « Alimentation » et « Essence », ni « 0 € dépensé » ni « sous le budget », tant qu’aucune de leurs dépenses n’est classée et que des dépenses de la période restent à classer', async () => {
    await bilanDuBanc();
    const dit = ['Alimentation', 'Essence'].flatMap((nom) => {
      const l = ligne(nom);
      return [...(l.includes('sous le budget') ? [`${nom} : « sous le budget »`] : []), ...(l.includes(`moy. ${fmt(0)}`) ? [`${nom} : « moy. ${fmt(0)} »`] : [])];
    });
    expect(dit).toEqual([]);
  });
});
