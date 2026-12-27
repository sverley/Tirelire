/** L'écran Synchronisation d'un groupe (#925), sans navigateur : ses gestes, et le code qui confirme. Données inventées (D84). */
import { vi } from 'vitest';
import { memberList } from '@tirelire/core';
import { app, attendre, codeDeSecours, ouvrirLApplication, rendu, saisir, t, tous } from './ecran';
import { neuf } from './salonDEssai';

export const page = () => t(document.body);
export const bouton = (nom: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === nom || b.getAttribute('aria-label') === nom);
export const champ = (libelle: string) => tous<HTMLLabelElement>('label').find((l) => t(l).startsWith(libelle))?.querySelector<HTMLTextAreaElement>('input, textarea');
export const valeur = (libelle: string) => champ(libelle)?.value;
/** L'invitation que montre l'écran. */
export const montree = () => valeur('Invitation (texte)');
/** Le nombre que montre l'écran, sans son espace. */
export const nombre = () => t(document.querySelector('.nombre')).replace(/\D/g, '');
export async function presser(nom: string) {
  await attendre(() => !!bouton(nom) && !bouton(nom)!.disabled, `« ${nom} »`);
  bouton(nom)!.click();
  await rendu();
}
export async function remplir(libelle: string, texte: string) {
  await attendre(() => !!champ(libelle), `le champ « ${libelle} »`);
  await saisir(champ(libelle)! as unknown as HTMLInputElement, texte);
}
export const lire = (texte: string) => attendre(() => page().includes(texte), `« ${texte} »`);

/** Ouvre l'application, avec une ligne à elle, sur l'écran Synchronisation. */
export async function ouvrir(avecDonnees = true) {
  await ouvrirLApplication();
  if (avecDonnees) app.upsert('categories', { id: 'ici', name: 'Courses d’ici', nature: 'expense' });
  app.go('sync');
  await rendu();
}
/** « Inviter un autre appareil », par ce relais saisi à la main ; rend le texte de l'invitation. */
export async function inviterPar(url: string): Promise<string> {
  await presser('Inviter un autre appareil');
  await presser('Utiliser une autre adresse');
  await remplir('Adresse du relais', url);
  await presser('Utiliser ce relais');
  await attendre(() => !!montree(), 'l’invitation');
  return montree()!;
}
/** « Relier sans relais » : l'invitation, à donner par texte ou en direct. */
export async function inviterSansRelais(): Promise<string> {
  await presser('Inviter un autre appareil');
  if (bouton('Relier sans relais')) await presser('Relier sans relais');
  await attendre(() => !!montree(), 'l’invitation');
  return montree()!;
}
/** Confirme par le code de l'appareil des tests. L'horloge des tests est fixe : elle avance ici, comme elle le ferait. */
export async function confirmer(code = codeDeSecours) {
  vi.setSystemTime(Date.now() + 1000);
  await attendre(() => !!document.querySelector('[aria-label="Confirmer"] input[autocomplete="current-password"]'), 'la confirmation');
  await saisir(document.querySelector<HTMLInputElement>('[aria-label="Confirmer"] input[autocomplete="current-password"]')!, code);
  await presser('Confirmer avec le code');
}
/** « Approuver » qui demande, une fois montré, en confirmant. */
export async function approuverIci() {
  await vienne('demande à entrer');
  await presser('Approuver');
  await confirmer();
}
/** Attend un texte que l'écran ne dira qu'à une lecture suivante du relais. */
export async function vienne(texte: string, delai = 12_000) {
  const fin = performance.now() + delai;
  while (!page().includes(texte)) {
    if (performance.now() > fin) throw new Error(`« ${texte} » n’est pas venu : ${page()}`);
    await new Promise((r) => setTimeout(r, 20));
    await rendu();
  }
}
export const membres = () => memberList(app.store)?.members.map((m) => m.name).sort();
export { neuf };
