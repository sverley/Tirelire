/**
 * Une seule page à la fois se sert d'une instance (D58, #593).
 *
 * Deux pages du même navigateur — onglet, fenêtre, application installée — partagent les mêmes données,
 * que chacune garde entières en mémoire : la seconde qui enregistre écraserait la première. Une page
 * tient donc la main, un verrou du navigateur (Web Locks) qu'il rend de lui-même quand elle se ferme,
 * se recharge ou plante ; les autres attendent, et ne la prennent que sur un geste de l'utilisateur.
 *
 * Prendre la main la demande d'abord à la page active, qui enregistre ce qu'elle venait de recevoir puis
 * la rend. Une page qui ne répond pas — figée, occupée, une boîte de dialogue ouverte — la perd d'office
 * après `patience.cession`. Une page que le navigateur fige n'entreprend plus rien avant son réveil :
 * une écriture commencée figée resterait ouverte, et bloquerait celles de la page qui prend la main.
 *
 * Le verrou manque dans un navigateur qui ne l'offre pas, ou hors d'une adresse sûre : la page s'ouvre
 * alors sans lui, et `db.ts` refuse seul d'écraser un état plus récent (C2).
 *
 * Le nom désigne l'instance, pas le navigateur : deux jeux de données ont deux noms, et deux pages s'en servent
 * en même temps (D88, #299 ; `jeux.ts`).
 */

/** Ce que l'application emploie de `navigator.locks`. */
export interface Verrous {
  request(nom: string, options: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }, tenir: (verrou: unknown) => Promise<void> | undefined): Promise<unknown>;
}

/** Ce que l'application emploie de `BroadcastChannel`. */
export interface Canal {
  postMessage(message: unknown): void;
  onmessage: ((e: MessageEvent) => void) | null;
  close?(): void;
}

/** `ouverture` : une page s'ouvre et cherche la page active. `active` : la page active répond. `cession` : une page demande la main. */
type Message = 'ouverture' | 'active' | 'cession';

export interface Navigateur {
  verrous?: Verrous | undefined;
  canal?: ((nom: string) => Canal) | undefined;
  /** Dit quand le navigateur fige la page (`freeze`) et la réveille (`resume`). */
  page?: EventTarget | undefined;
}

function navigateurCourant(): Navigateur {
  return {
    verrous: typeof navigator === 'undefined' ? undefined : (navigator.locks as unknown as Verrous | undefined),
    canal: typeof BroadcastChannel === 'undefined' ? undefined : (nom) => new BroadcastChannel(nom),
    page: typeof document === 'undefined' ? undefined : document,
  };
}

export const PATIENCE = {
  /** À l'ouverture : le temps que la page qu'on vient de recharger ou de fermer ait rendu le verrou. */
  ouverture: 1000,
  /** Au geste : le temps laissé à la page active pour enregistrer et rendre la main. */
  cession: 3000,
  /** L'écart entre deux demandes, pour une page qui vient juste de prendre la main. */
  rappel: 250,
};

export class UneSeulePage {
  /** Enregistre et arrête la page, qui rend ensuite la main ; appelée aussi quand la main lui est retirée. */
  surPerte: () => Promise<void> = async () => undefined;

  private rendre: (() => void) | undefined;
  private canal: Canal | undefined;
  private activeTrouvee: (() => void) | undefined;
  private figee = false;

  constructor(
    readonly nom: string,
    private readonly navigateur: Navigateur = navigateurCourant(),
    private readonly patience = PATIENCE,
  ) {
    navigateur.page?.addEventListener('freeze', () => (this.figee = true));
    navigateur.page?.addEventListener('resume', () => (this.figee = false));
  }

  /** Prend la main si personne ne la tient. Faux : une autre page est active. */
  async ouvrir(): Promise<boolean> {
    this.ecouter();
    const libre = await this.demander({ ifAvailable: true });
    if (libre !== false) return true;
    // Tenue : par une page active, qui répond aussitôt, ou pour un instant encore par la page que
    // celle-ci remplace dans son onglet. Une page figée ne répond pas : on conclut au délai.
    const arret = new AbortController();
    this.activeTrouvee = () => arret.abort();
    const delai = setTimeout(() => arret.abort(), this.patience.ouverture);
    this.dire('ouverture');
    const rendue = await this.demander({ signal: arret.signal });
    clearTimeout(delai);
    this.activeTrouvee = undefined;
    return rendue !== false;
  }

  /**
   * Prend la main sur le geste de l'utilisateur. Vrai si elle a été retirée à une page qui ne l'a pas
   * rendue : ce que cette page écrirait encore doit alors être refusé (`scellerLEtat`, `db.ts`).
   */
  async prendre(): Promise<boolean> {
    if (await this.obtenir(this.patience.cession)) return false;
    await this.demander({ steal: true });
    return true;
  }

  /** Demande la main à la page qui la tient, sans la lui retirer. Faux si elle ne l'a pas rendue au bout de `attente`. */
  async obtenir(attente: number): Promise<boolean> {
    this.ecouter();
    const arret = new AbortController();
    const delai = setTimeout(() => arret.abort(), attente);
    const rappel = setInterval(() => this.dire('cession'), this.patience.rappel);
    this.dire('cession');
    const rendue = await this.demander({ signal: arret.signal });
    clearTimeout(delai);
    clearInterval(rappel);
    return rendue !== false;
  }

  /** Rend la main, si cette page la tient. */
  lacher(): void {
    this.rendre?.();
    this.rendre = undefined;
  }

  /** Rend la main et n'écoute plus : la page se sert d'un autre jeu. */
  quitter(): void {
    this.lacher();
    this.canal?.close?.();
    this.canal = undefined;
  }

  /** Demande le verrou, et le tient jusqu'à `lacher`. `undefined` : le navigateur n'en offre pas. */
  private demander(options: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }): Promise<boolean | undefined> {
    const { verrous } = this.navigateur;
    if (!verrous) return Promise.resolve(undefined);
    return new Promise((fin) => {
      let rendre: (() => void) | undefined;
      const refus = () => {
        // Obtenu puis rejeté : une autre page l'a retiré à celle-ci.
        if (rendre && this.rendre === rendre) {
          this.rendre = undefined;
          if (this.figee) this.navigateur.page?.addEventListener('resume', () => void this.surPerte(), { once: true });
          else void this.surPerte();
        }
        // Pas obtenu : le délai est passé, ou le navigateur refuse le verrou à cette page.
        fin(options.signal?.aborted ? false : undefined);
      };
      try {
        verrous
          .request(this.nom, options, (verrou) => {
            if (!verrou) {
              fin(false);
              return undefined;
            }
            const tenu = new Promise<void>((r) => (rendre = r));
            this.rendre = rendre;
            fin(true);
            return tenu;
          })
          .catch(refus);
      } catch {
        fin(undefined);
      }
    });
  }

  private dire(message: Message): void {
    this.canal?.postMessage(message);
  }

  private ecouter(): void {
    if (this.canal || !this.navigateur.verrous || !this.navigateur.canal) return;
    try {
      this.canal = this.navigateur.canal(this.nom);
    } catch {
      return;
    }
    this.canal.onmessage = (e) => {
      const message = e.data as Message;
      if (message === 'active') this.activeTrouvee?.();
      if (!this.rendre) return;
      if (message === 'ouverture') this.dire('active');
      if (message === 'cession' && !this.figee) void this.surPerte().finally(() => this.lacher());
    };
  }
}
