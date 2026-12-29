/**
 * Le retour du téléphone ou du navigateur, dans l'application web (#658) : il fait ce que fait le retour de
 * l'application, puis sort depuis l'écran où elle s'ouvre.
 *
 * L'historique du navigateur porte autant d'entrées, au-dessus de celle par laquelle la page est entrée, que
 * l'écran affiché a de retours à faire (`profondeur`). Chacune porte son rang ; l'adresse ne change pas. Elles
 * s'ajoutent quand l'écran avance, à la suite d'un clic — Chrome saute au retour celles qu'une page ajoute sans
 * geste —, jamais en réponse à un retour ; un retour fait dans l'application les reprend.
 *
 * Verrouillée, la page ne suit aucun écran (#906) : un retour est rendu, par l'entrée suivante, qui est toujours là, et
 * l'écran que l'on retrouvera n'a pas bougé.
 *
 * Une adresse qui porte un budget ou une invitation reste en place tant qu'aucun jeu de données ne sert à la
 * lire (#785) : l'historique n'est alors pas déplacé. Seule la dernière donnée se lit, une fois.
 */
import { adressePorteUnBudget } from './importBudget';
import { adressePorteUneInvitation } from './invitation';
import { veille } from './veille.svelte';

const CLE = 'tirelire';
/** Le numéro, pour cet onglet, qui périme les adresses des entrées plus anciennes ; il survit au rechargement. */
const DERNIERE = 'tirelire.adresses';

/** La partie après « # » est-elle de celles que Tirelire lit ? */
const porteUneAdresse = (): boolean => adressePorteUnBudget(window.location.hash) || adressePorteUneInvitation(window.location.hash);

const derniere = (): number => Number(window.sessionStorage.getItem(DERNIERE)) || 0;

/** Les adresses déjà données sont périmées : une nouvelle vient d'arriver, ou la dernière vient d'être lue. */
export function perimerLesAdresses(): number {
  const n = derniere() + 1;
  window.sessionStorage.setItem(DERNIERE, String(n));
  return n;
}

export interface Navigation {
  /** À appeler quand le nombre de retours à faire change. */
  suivre(): void;
  /** Cesse d'écouter. */
  arreter(): void;
}

const nombreDe = (etat: unknown, cle: string): number | undefined => {
  const n = (etat as Record<string, unknown> | null)?.[cle];
  return typeof n === 'number' ? n : undefined;
};
const rangDe = (etat: unknown): number | undefined => nombreDe(etat, CLE);

/** L'entrée d'une adresse donnée : son rang, et le numéro sous lequel elle l'a été. */
const etatDe = (rang: number): Record<string, number> => ({ [CLE]: rang, ...(porteUneAdresse() ? { adresse: perimerLesAdresses() } : {}) });

/** Une entrée dont l'adresse est périmée la perd, avant que rien ne la lise. */
function oublierLAdressePerimee(etat: unknown): void {
  const numero = nombreDe(etat, 'adresse');
  if (numero !== undefined && numero < derniere() && porteUneAdresse()) window.history.replaceState(etat, '', window.location.pathname + window.location.search);
}

export function relierAuNavigateur(profondeur: () => number, retour: () => void): Navigation {
  const { history } = window;
  // Après un rechargement, le rang de l'entrée courante est gardé : l'application s'ouvre à sa racine, sans
  // retour à faire, et le premier `suivre` revient à l'entrée d'entrée.
  let position = rangDe(history.state) ?? 0;
  if (rangDe(history.state) === undefined) history.replaceState(etatDe(position), '');
  else oublierLAdressePerimee(history.state);
  // Chaque écran se rouvre comme au retour de l'application, sans que le navigateur y remette un défilement.
  history.scrollRestoration = 'manual';
  /** Un `history.go` demandé ici n'est pas encore arrivé : rien d'autre ne se demande avant. */
  let enRoute = false;

  const suivre = (): void => {
    // Une adresse attend d'être lue : revenir en arrière l'effacerait.
    if (enRoute || veille.ferme || porteUneAdresse()) return;
    const voulue = profondeur();
    while (position < voulue) history.pushState({ [CLE]: ++position }, '');
    if (position > voulue) {
      enRoute = true;
      history.go(voulue - position);
    }
  };

  const auRetour = (e: PopStateEvent): void => {
    const rang = rangDe(e.state);
    if (rang === undefined) {
      // Pas un retour : l'entrée que le navigateur ajoute pour une adresse qui ne change qu'après « # » (un
      // budget porté par l'adresse). Elle prend le rang suivant, puis suit l'écran une fois l'adresse lue.
      history.replaceState(etatDe(++position), '');
      setTimeout(suivre);
      return;
    }
    // Une entrée déjà connue n'est pas une adresse qu'on donne : la sienne a pu être lue ou remplacée depuis.
    oublierLAdressePerimee(e.state);
    const demande = enRoute;
    enRoute = false;
    if (veille.ferme) {
      if (rang !== position) {
        enRoute = true;
        history.go(position - rang);
      }
      return;
    }
    // Un retour de l'utilisateur, un écran par entrée remontée. « Page suivante » ne change pas l'écran : `suivre` en revient.
    if (!demande) for (let n = position - rang; n > 0 && profondeur() > 0; n--) retour();
    position = rang;
    suivre();
  };

  window.addEventListener('popstate', auRetour);
  return { suivre, arreter: () => window.removeEventListener('popstate', auRetour) };
}
