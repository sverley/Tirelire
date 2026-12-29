// @vitest-environment jsdom
/** #1011, point 5 : tant qu'Android dit l'application à l'arrière-plan, rien ne part, même si la page se montre. Tout y est inventé (D84). */
import { describe, expect, it } from 'vitest';
import { pause } from './ecran';
import { accepte, androidDit, applicationNeuve, arrive, avancer, lus, revenir } from './banque-1011-essai';

applicationNeuve();

describe('La banque à l’ouverture, à l’arrière-plan', () => {
  it('5. Android dit l’arrière-plan, puis la page se cache et se montre : rien ne part [niveau 4]', async () => {
    await accepte();
    arrive();
    await androidDit(false);
    avancer(24);
    const avant = lus();
    await revenir();
    await pause(60);
    expect(lus()).toBe(avant);
  });
});
