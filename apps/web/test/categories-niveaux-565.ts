/**
 * Le projet des tests de #565 : l'exemple, plus deux chaînes de quatre niveaux aux noms de 20 caractères,
 * une de chaque nature, créées de la plus profonde à la principale ; et une boucle de deux
 * catégories ; un prélèvement mensuel que rien ne prévoit. Données inventées (D84).
 */
import { euros, exampleLedger, normalizeLabel, type Category, type Ledger } from '@tirelire/core';

/** De la catégorie principale à celle de quatrième niveau. */
export const CHAINE = ['Maison et habitation', 'Énergies du logement', 'Électricité du foyer', 'Chauffage électrique'];
export const CHAINE_REVENUS = ['Revenus du foyer net', 'Salaires avec primes', 'Primes de la société', 'Prime de fin d’année'];
export const BOUCLE = ['Boucle deux', 'Boucle un'];
/** Le libellé d'un prélèvement mensuel que rien ne prévoit : une opération et une série d'où créer un flux. */
export const SERIE = 'PRLV SEPA CLUB DE SPORT INVENTE';

const chaine = (noms: string[], prefixe: string, nature: Category['nature']): Category[] =>
  noms.map((name, i) => ({ id: `${prefixe}${i + 1}`, name, nature, ...(i ? { parentId: `${prefixe}${i}` } : {}) })).reverse();

export function projetANiveaux(): Ledger {
  const l = exampleLedger();
  l.categories.push(
    ...chaine(CHAINE, 'd', 'expense'),
    ...chaine(CHAINE_REVENUS, 'r', 'income'),
    { id: 'boucle-b', name: BOUCLE[0]!, nature: 'expense', parentId: 'boucle-a' },
    { id: 'boucle-a', name: BOUCLE[1]!, nature: 'expense', parentId: 'boucle-b' },
  );
  for (let mois = 3; mois <= 8; mois++)
    l.operations.push({ id: `sport-${mois}`, accountId: 'acc-principal', origin: 'imported', date: `2026-0${mois}-07`, label: SERIE, normalizedLabel: normalizeLabel(SERIE), amount: -euros(35), state: 'untreated' });
  return l;
}
