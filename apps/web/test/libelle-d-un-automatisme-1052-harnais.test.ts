/**
 * Harnais d'audit de #1052, composé parmi les tests du codeur : le libellé qu'un automatisme donne, dit par les écrans (point 7) : l'`action` d'une ligne changée, celle de la
 * différence d'un budget JSON, et les opérations qu'un geste renomme, avant et après (I10). L'exemple (D108).
 */
import { describe, expect, it } from 'vitest';
import { ecrireBudgetJson, exampleLedger, importerBudgetJson, removeAutomation, type Automation } from '@tirelire/core';
import { direDifference, direReclassees, nommerDans } from '../src/lib/differenceAssistant';
import { nomsDuProjet, valeurEnMots } from '../src/lib/enMots';

const EPICERIE = 'CARTE EPICERIE DU QUARTIER';
const exemple = exampleLedger();
const REGLE: Automation = { id: 'auto-epicerie', rank: 'a', selection: { labelPattern: EPICERIE }, action: { userLabel: 'Épicerie', state: 'none' } };
const nommee = exemple.operations.find((o) => o.label === EPICERIE && o.state !== 'locked')!;
const avec = { ...exemple, automations: [...exemple.automations, REGLE], operations: exemple.operations.map((o) => (o.id === nommee.id ? { ...o, userLabel: 'Épicerie' } : o)) };

describe('[niveau 2] #1052 · 7. les écrans disent le libellé qu’un automatisme donne', () => {
  it('la valeur d’une action, dans un conflit ou une ligne changée', () => {
    expect(valeurEnMots('automations', 'action', JSON.stringify(REGLE.action), nomsDuProjet(avec))).toMatch(/^libellé « Épicerie » ; état : /);
  });

  it('la différence d’un budget JSON', () => {
    const r = importerBudgetJson(ecrireBudgetJson(avec), { ...avec, automations: [...exemple.automations, { ...REGLE, action: { userLabel: 'Quartier', state: 'none' } }] });
    if (!r.ok) throw new Error(r.message);
    const { parties } = direDifference(r.difference, [], nommerDans(avec));
    expect(JSON.stringify(parties)).toMatch(/libellé « Quartier ».*libellé « Épicerie »/);
  });

  it('au retrait, l’opération renommée se lit avec son libellé d’avant et d’après', () => {
    const r = removeAutomation(avec, REGLE.id);
    if (!r.ok) throw new Error(r.message);
    const dite = direReclassees(r.changes, nommerDans(avec)).find((o) => o.id === nommee.id)!;
    expect(dite.avant).toContain('libellé « Épicerie »');
    expect(dite.apres).toContain(`libellé « ${EPICERIE} »`);
  });
});
