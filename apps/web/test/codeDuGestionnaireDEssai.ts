/**
 * Le code que le gestionnaire de mots de passe garde et remplit (#1072), pour les tests sans navigateur : les champs du code neuf, et celui
 * où il se donne. Données inventées (D84).
 */
import { expect } from 'vitest';
import { app, pause, rendu, t } from './ecran';
import { bouton, page } from './jeuxDEssai';
import { h1, leCode } from './protectionDEssai';

export const SEUL = 'Protéger par un code seul';
export const DEJA = 'J’ai déjà un code de secours';
/** Les deux champs du code neuf : l'identifiant, puis le mot de passe. */
export const neuf = () => [document.querySelector<HTMLInputElement>('main input[name="username"]')!, document.querySelector<HTMLInputElement>('main input[name="password"]')!] as const;
export const valeurs = () => neuf().map((c) => c.value);
/** Le champ où l'on donne son code. */
export const champ = () => document.querySelector<HTMLInputElement>('main input[autocomplete="current-password"]')!;

/** Point 3 : deux champs étiquetés, remplis, modifiables, dans le formulaire du bouton, sans double caché ; leur taille se mesure dans le navigateur. Partagée avec le témoin rouge. */
export function verifierLeFormulaire(): void {
  const [nom, mdp] = neuf();
  const f = nom.form!;
  expect([...f.elements].filter((e) => e instanceof HTMLInputElement)).toEqual([nom, mdp]);
  expect([nom, mdp].map((c) => [t(c.labels![0]), c.type, c.autocomplete, c.readOnly, c.disabled, c.tabIndex, c.getAttribute('aria-hidden')])).toEqual([
    ['Identifiant', 'text', 'username', false, false, 0, null],
    ['Mot de passe', 'password', 'new-password', false, false, 0, null],
  ]);
  expect(nom.value).toMatch(/^Tirelire · /);
  expect(mdp.value).toBe(leCode());
  expect(t(f.querySelector('button[type="submit"]'))).toBe('J’ai gardé ce code');
  expect(!!bouton('Copier le code')).toBe(true);
  for (const dit of ['rien à y taper', 'copiez-le et créez-y une entrée', 'écrit sur un papier rangé ailleurs', 'est perdu, sauf sur un autre appareil relié']) expect(page()).toContain(dit);
}

/** Point 6 : le champ se reconnaît ; un outil y pose le code sans l'annoncer, rien ne part, puis valider l'envoie. */
export async function remplirEtValider(code: string): Promise<void> {
  const c = champ();
  expect([c.type, c.readOnly, c.disabled, t(c.labels![0])]).toEqual(['password', false, false, 'Code de secours']);
  const avant = h1();
  c.value = code;
  await pause(60);
  await rendu();
  expect([h1(), champ() === c, app.verrou.occupe]).toEqual([avant, true, '']);
  c.form!.requestSubmit();
  await rendu();
}
