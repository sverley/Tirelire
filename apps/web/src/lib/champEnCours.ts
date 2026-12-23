/**
 * Le champ qu'on n'a pas quitté (#675). Un champ qui s'enregistre quand on le quitte le fait à son événement
 * `change`, que le navigateur n'envoie pas à une page qui se ferme. Fermer le quitte donc d'abord : le champ
 * suit alors son chemin ordinaire, mêmes contrôles, même destination — le projet, le brouillon de l'assistant,
 * ou un formulaire qui attend toujours « Enregistrer ».
 */
type Champ = HTMLInputElement | HTMLTextAreaElement;

/** Le champ où l'on a tapé depuis son dernier `change`, et ce qu'il disait alors. */
let champ: { el: Champ; avant: string | undefined; tape: boolean } | undefined;

const champDe = (e: Event): Champ | undefined => (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement ? e.target : undefined);

/** Suit le champ où l'on tape. Les écoutes sont sur `window` : aucun écran n'a à s'en occuper. */
export function suivreLeChamp(): void {
  window.addEventListener('focusin', (e) => {
    const el = champDe(e);
    if (el && champ?.el !== el) champ = { el, avant: el.value, tape: false };
  }, true);
  window.addEventListener('input', (e) => {
    const el = champDe(e);
    if (!el) return;
    if (champ?.el === el) champ.tape = true;
    else champ = { el, avant: undefined, tape: true };
  }, true);
  window.addEventListener('change', (e) => {
    const el = champDe(e);
    if (el && champ?.el === el) champ = { el, avant: el.value, tape: false };
  }, true);
}

/** Quitte le champ où l'on tape encore, comme l'utilisateur le ferait. */
export function quitterLeChamp(): void {
  const enCours = () => !!champ?.tape && champ.el.isConnected && champ.el.value !== champ.avant;
  if (!enCours()) return;
  const { el } = champ!;
  el.blur();
  // Un navigateur peut n'en rien dire quand la page n'a déjà plus le focus.
  if (enCours()) el.dispatchEvent(new Event('change', { bubbles: true }));
}
