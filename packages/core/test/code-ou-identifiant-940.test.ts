/** #940, point 15 : un code de secours se refuse en argument, et un identifiant qui suit son option ne passe pas pour un code. */
import { expect, it } from 'vitest';
import { executer, type Commande } from '../bin/commandes.js';

const jouer = async (...args: string[]) => {
  let dit = '';
  const temoin = { nom: 'temoin', rend: '', arguments: [], sorties: { 0: '' }, fait: [], lancer: () => 0 } as unknown as Commande;
  await executer(['temoin', ...args], { sortie: (t: string) => void (dit += t), erreur: (t: string) => void (dit += t) } as never, [temoin]);
  return /Un code de secours ne sert pas ici/.test(dit);
};

it('[niveau 4] 15 · « --membres » et un identifiant de 21 caractères ne font pas un code ; un code en morceaux, si', async () => {
  // « MEMBRES » et les 21 caractères de cet identifiant, son tiret ôté, font 28 caractères de l'alphabet d'un code.
  expect(await jouer('--membres', 'WUJGn-MwqBpH9MAwaWyYwA')).toBe(false);
  expect(await jouer('--membres', 'ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456')).toBe(true);
  expect(await jouer('--membres', 'ABCD', 'EFGH', 'JKMN', 'PQRS', 'TUVW', 'XYZ2', '3456')).toBe(true);
  expect(await jouer('--membres=ABCD', 'EFGH', 'JKMN', 'PQRS', 'TUVW', 'XYZ2', '3456')).toBe(true);
});
