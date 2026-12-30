/**
 * Ce que l'application enregistre d'un jeu de données ou d'un budget sort chiffré, dans l'enveloppe `.tirelire` du cœur
 * (D107, #905) ; en clair, tel quel, si cette page est sans chiffrement parce que l'utilisateur l'a choisi (#983). C'est la seule
 * voie. Sous un profil, `saveFile` (`platform.ts`) ne reçoit d'elle que l'enveloppe, et sans clé rien ne sort ; une seule
 * exception, le fichier des automatismes, une fois l'utilisateur averti (#1014).
 * Un paquet entre appareils, déjà chiffré, n'y passe pas. Ouvrir ce que l'utilisateur donne est dans `fichierDonne.svelte.ts`.
 */
import { automationsBudget, automationsFileName, fileKeyFromSecret, profileOpeners, sealFile, type FileKey, type ISODate, type Ledger, type ProfileOpener, type ProfileSecrets } from '@tirelire/core';
import { saveFile } from './platform';
import { clesDeFichier, profilOuvert, sansChiffrement, type CleDeFichier } from './profil';

const enCle = ({ par, cle }: CleDeFichier): FileKey => (par === 'code' ? { code: cle } : { passkey: cle });

/** Les clés de fichier du profil ouvert ; aucune si elles ne se lisent pas : un fichier se ferme et s'ouvre alors par celles qui restent. */
function duProfil(): CleDeFichier[] {
  const profil = profilOuvert();
  try {
    return profil ? clesDeFichier(profil) : [];
  } catch {
    return [];
  }
}

/** Toutes celles que le profil a gardées : un fichier d'avant peut n'en connaître qu'une ancienne. */
export const clesDuProfilPourOuvrir = (): FileKey[] => duProfil().map(enCle);

/** Celle de chaque moyen qui ouvre le profil aujourd'hui, la première gardée de sa sorte : le code et, s'il en a une, la passkey. */
export function clesDuProfilPourFermer(): FileKey[] {
  const gardees = duProfil();
  if (!gardees.length) return [];
  return moyensDuProfil().flatMap((par) => gardees.find((c) => c.par === par) ?? []).map(enCle);
}

/**
 * Par quoi le profil s'ouvre aujourd'hui. Sa protection abîmée ne le dit plus (#906) : l'ordre de ses clés de
 * fichier le dit, celle du code d'aujourd'hui en tête, et juste après celle de sa passkey, s'il en a une.
 */
function moyensDuProfil(): ProfileOpener[] {
  try {
    return profileOpeners(profilOuvert()!.fermee);
  } catch {
    const [premiere, seconde] = duProfil();
    return seconde?.par === 'passkey' ? ['code', 'passkey'] : premiere ? [premiere.par] : [];
  }
}

/** Celles que donnent un code et une passkey qui n'ont encore rien protégé. */
export const clesDesSecrets = ({ code, passkey }: ProfileSecrets): FileKey[] => [
  ...(code === undefined ? [] : [{ code: fileKeyFromSecret({ code }) }]),
  ...(passkey === undefined ? [] : [{ passkey: fileKeyFromSecret({ passkey }) }]),
];

/** Remet à l'utilisateur ce fichier, chiffré : `nom`, terminé par `.tirelire`. Refuse (`SealedFileRefused`), sans rien remettre, si aucune clé ne peut le fermer. */
export async function enregistrerChiffre(nom: string, octets: Uint8Array, cles: readonly FileKey[]): Promise<void> {
  const ferme = await sealFile(octets, cles);
  // Un type que rien ne connaît : un autre ferait changer la fin du nom sur un téléphone.
  await saveFile(nomChiffre(nom), new TextEncoder().encode(ferme), 'application/octet-stream');
}

/** Remet à l'utilisateur ce fichier tel quel, si l'appareil est sans chiffrement par choix (#983) ; lève sinon : une clé qui manque ne fait jamais sortir un fichier en clair. */
export async function enregistrerEnClair(nom: string, octets: Uint8Array): Promise<void> {
  if (!sansChiffrement()) throw new Error('Cet appareil n’est pas sans chiffrement : rien n’est enregistré en clair.');
  await saveFile(nom, octets, nom.endsWith('.json') ? 'application/json' : 'application/x-sqlite3');
}

/**
 * Remet les automatismes de ce projet en clair, même d'un appareil protégé si l'utilisateur vient de confirmer l'avertissement
 * (`averti`), et rend le nom du fichier. Elle compose elle-même ce qu'elle remet : rien d'autre ne sort par cette exception (D107, #1014).
 */
export async function enregistrerLesAutomatismes(projet: Ledger, jour: ISODate, averti: boolean): Promise<string> {
  if (!averti && !sansChiffrement()) throw new Error('Cet appareil est protégé : ce fichier ne sort en clair qu’une fois l’avertissement confirmé.');
  const nom = automationsFileName(jour);
  await saveFile(nom, new TextEncoder().encode(JSON.stringify(automationsBudget(projet), null, 2) + '\n'), 'application/json');
  return nom;
}

/** Le nom de ce fichier, une fois chiffré. */
export const nomChiffre = (nom: string): string => nom.replace(/\.(?:sqlite|json)$/, '') + '.tirelire';
