/**
 * Quand la page se verrouille d'elle-même, et ce qui attend qu'on l'ouvre de nouveau (D107, #906).
 *
 * Le délai court depuis le dernier geste fait dans cette page. Aucune minuterie ne fait foi : le navigateur les ralentit
 * ou les arrête page cachée, figée, ou appareil en veille (C6). Chaque retour, chaque geste et la minuterie comparent donc
 * le temps passé, à l'heure de l'appareil et à l'horloge de la page, qui ne recule pas : le plus long des deux vaut, et une
 * heure reculée se voit à leur écart. Le geste qui trouve le délai écoulé verrouille, et ne fait rien d'autre.
 *
 * Verrouiller, montrer l'écran et ouvrir sont à l'application (`state.svelte.ts`) ; ici, `ferme` dit où l'on en est.
 */
import { tick } from 'svelte';

/** Pourquoi la page s'est verrouillée. */
export type Raison = { quoi: 'delai'; minutes: number } | { quoi: 'demande' } | { quoi: 'horloge' };

const MINUTE = 60_000;
/** Un geste que l'on empêche d'aboutir, et ceux qui sont seulement vus : le navigateur les a déjà faits. */
const GESTES = ['pointerdown', 'pointermove', 'mousedown', 'mousemove', 'click', 'keydown'] as const;
const VUS = ['wheel', 'touchstart', 'touchmove', 'scroll', 'input'] as const;
/** La suite d'un appui qui a réveillé la page. */
const SUITES = ['pointerup', 'mouseup', 'touchend'] as const;
/** Ce qui dit qu'on revient à la page. */
const RETOURS = ['visibilitychange', 'resume', 'pageshow', 'focus'] as const;
/** Un appui qui suit de si près le retour à la fenêtre est celui qui l'y ramène. */
const MEME_GESTE = 80;

const estUnFichier = (e: Event): e is Event & { target: HTMLInputElement } => e.target instanceof HTMLInputElement && e.target.type === 'file';

export class Veille {
  /** La page est verrouillée : elle avait ouvert un profil, et ne le montre plus. */
  ferme = $state(false);

  /** Le délai en minutes ; 0 : jamais d'elle-même. */
  private minutes = 0;
  private dernier = Date.now();
  private monotone = performance.now();
  private minuterie: ReturnType<typeof setTimeout> | undefined;
  /** Les fenêtres de passkey ouvertes : la page attend le système, pas l'utilisateur. */
  private fenetres = 0;
  /** L'appui en cours est celui qui a réveillé la page. */
  private avale = false;
  /** Quand un retour à la page l'a verrouillée. */
  private revenueA = -Infinity;
  private attendent: Array<() => void> = [];
  private fichiers: HTMLInputElement[] = [];

  /** Ce que fait l'application quand le délai est écoulé. */
  verrouiller: (raison: Raison) => void = () => undefined;

  /** Écoute la page. À appeler avant toute autre écoute : un geste qui la réveille ne va pas plus loin. */
  ecouter(): void {
    const capte = (noms: readonly string[], passive: boolean, faire: (e: Event) => void) => {
      for (const n of noms) window.addEventListener(n, faire, { capture: true, passive });
    };
    capte(GESTES, false, (e) => (this.estAvale(e) || this.verifier() ? this.avaler(e) : this.geste()));
    capte(VUS, true, () => void (this.verifier() || this.geste()));
    capte(SUITES, false, (e) => this.avale && this.avaler(e));
    capte(RETOURS, true, () => this.verifier() && void (this.revenueA = performance.now()));
    // La fenêtre du système rend un fichier : verrouillée entre-temps, la page le garde pour après.
    capte(['change'], true, (e) => {
      if (!estUnFichier(e)) return;
      this.verifier();
      if (!this.ferme) return;
      e.stopImmediatePropagation();
      this.fichiers.push(e.target);
    });
  }

  /** Ce geste est-il encore celui qui a réveillé la page ? Un clic sans appui (le clavier, un lecteur d'écran) n'en est jamais la suite. */
  private estAvale(e: Event): boolean {
    if (!this.ferme) return (this.avale = false);
    if (e.type === 'pointerdown') this.avale = performance.now() - this.revenueA < MEME_GESTE;
    return this.avale && (e.type === 'pointerdown' || e.type === 'mousedown' || (e.type === 'click' && (e as MouseEvent).detail > 0));
  }

  private avaler(e: Event): void {
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
    if (e.type === 'pointerdown' || e.type === 'mousedown') this.avale = true;
    if (e.type === 'click') this.avale = false;
  }

  private geste(): void {
    this.dernier = Date.now();
    this.monotone = performance.now();
  }

  /** Le délai change : il compte depuis le dernier geste. 0 : la page ne se verrouille plus d'elle-même. */
  regler(minutes: number): void {
    this.minutes = minutes;
    this.armer();
  }

  /** Verrouille si le délai est écoulé, ou si l'heure a reculé ; vrai si c'est fait. */
  verifier(): boolean {
    const raison = this.raison();
    if (raison) this.verrouiller(raison);
    return !!raison && this.ferme;
  }

  private raison(): Raison | undefined {
    if (!this.minutes || this.ferme || this.fenetres) return undefined;
    const heure = Date.now() - this.dernier;
    const horloge = performance.now() - this.monotone;
    if (Math.max(heure, horloge) >= this.minutes * MINUTE) return { quoi: 'delai', minutes: this.minutes };
    return horloge - heure >= MINUTE ? { quoi: 'horloge' } : undefined;
  }

  private armer(): void {
    clearTimeout(this.minuterie);
    if (!this.minutes || this.ferme || this.fenetres) return;
    const reste = this.minutes * MINUTE - Math.max(Date.now() - this.dernier, performance.now() - this.monotone);
    this.minuterie = setTimeout(() => this.verifier() || this.armer(), Math.max(20, reste));
  }

  /** Une fenêtre de passkey : la page ne se verrouille pas derrière elle, et le délai repart quand elle se ferme. */
  async pendantLaFenetre<T>(demander: () => Promise<T>): Promise<T> {
    this.fenetres++;
    try {
      return await demander();
    } finally {
      this.fenetres--;
      this.geste();
      this.armer();
    }
  }

  // ── Verrouillée ─────────────────────────────────────────────────────────────────────────────

  fermer(): void {
    this.ferme = true;
    clearTimeout(this.minuterie);
  }

  /** Ouverte de nouveau, la page reprend ce qui l'attendait. */
  ouvrir(): void {
    this.ferme = false;
    this.geste();
    this.armer();
    const attendaient = this.attendent;
    this.attendent = [];
    for (const suite of attendaient) suite();
    const fichiers = this.fichiers;
    this.fichiers = [];
    // Une fois l'écran revenu. Le champ a encore le fichier : son chemin ordinaire le prend.
    void tick().then(() => fichiers.forEach((f) => f.isConnected && f.dispatchEvent(new Event('change', { bubbles: true }))));
  }

  /** Rien de ce qui attendait ne se fera : la page n'a plus ce profil. */
  oublier(): void {
    this.attendent = [];
    this.fichiers = [];
    this.minutes = 0;
    this.ouvrir();
  }

  /** À attendre avant de montrer ou de demander quelque chose, au bout d'un geste qui a pu durer. */
  quandOuvert(): Promise<void> {
    return this.ferme ? new Promise((suite) => this.attendent.push(suite)) : Promise.resolve();
  }
}

/** Celle de cette page. */
export const veille = new Veille();
