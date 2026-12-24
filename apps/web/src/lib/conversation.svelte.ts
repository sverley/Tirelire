/**
 * La conversation avec le copilote (D103, #616) : ce que l'utilisateur écrit, ce que le copilote lit et répond, et
 * ce qu'il propose. Elle vit en mémoire le temps de la page, et n'est gardée nulle part (I7).
 *
 * Un seul geste fait partir un échange : envoyer un message (`envoyer`, `renvoyer`, `continuer`). Un seul geste
 * écrit : `valider`, sur la proposition montrée (I10). Le copilote, lui, n'a que l'aide et les commandes de sa
 * portée ; tout le reste lui revient comme un refus.
 */
import { askCopilot, copilotCalledAddress, type CopilotCall, type CopilotFailure, type CopilotMessage, type CopilotSettings, type ISODate, type Ledger } from '@tirelire/core';
import type { Proposition } from '@tirelire/core/copilote';
import { accesMachineRefuse } from './accesMachine';
import { direLaProposition, type LigneDite, type LigneProposee } from './enMots';

/** Au plus autant d'échanges par message envoyé (point 9). */
export const ECHANGES_MAX = 20;

/** Ce que « Continuer » envoie : un message ordinaire, visible dans la conversation. */
export const MESSAGE_CONTINUER = 'J’ai répondu à votre proposition. Quelle est la suite ?';

/** Ce dont la conversation a besoin de l'application, lu au moment où elle s'en sert. */
export interface Page {
  readonly copilote: CopilotSettings | undefined;
  readonly copilotePret: boolean;
  readonly asOf: ISODate;
  readonly ledger: Ledger;
  /** Change dès que les données changent. */
  readonly marqueDonnees: string;
  /** S'arrête quand la page perd la main (#593). */
  readonly arret: AbortSignal;
}

/** Une commande que le copilote a appelée : ce qu'elle fait, ce qu'il lui a donné, et ce qu'elle a rendu, tel quel. */
export interface Lecture {
  commande: string;
  /** Ce qu'elle fait, la ligne de la table ; rien pour un appel qui ne nomme aucune commande de la portée. */
  dit?: string;
  arguments: string;
  /** La date de lecture de l'écran au moment de l'appel. */
  date: ISODate;
  /** Ce que la commande a rendu ; ou son refus. */
  rendu?: unknown;
  refus?: string;
  /** Elle a rendu une proposition, montrée à part. */
  propose?: boolean;
}

/** Une proposition montrée à l'utilisateur, et ce qu'il en est. */
export class PropositionMontree {
  readonly commande: string;
  readonly lignes: readonly LigneDite[];
  /** Ce que la commande rend en plus des lignes ; rien s'il n'y a rien. */
  readonly reste: Record<string, unknown> | undefined;
  etat = $state<'attente' | 'ecrite' | 'nonEcrite' | 'refusee' | 'remplacee'>('attente');
  /** Pourquoi elle n'a pas été écrite. */
  raison = $state('');
  /** Les ordres permanents que son écriture a fait cesser de garder tels quels (#205). */
  ordres = $state.raw<readonly string[]>([]);
  /** Le copilote sait-il ce que l'utilisateur en a fait ? */
  dite = $state(false);
  readonly #proposition: Proposition;

  constructor(commande: string, rendu: { changes: LigneProposee[] }, proposition: Proposition, ledger: Ledger) {
    const { changes, written: _written, ...reste } = rendu as { changes: LigneProposee[]; written?: unknown };
    this.commande = commande;
    this.lignes = direLaProposition(changes, ledger);
    this.reste = Object.keys(reste).length ? reste : undefined;
    this.#proposition = proposition;
  }

  get repondue(): boolean {
    return this.etat === 'ecrite' || this.etat === 'nonEcrite' || this.etat === 'refusee';
  }

  /** L'écriture de cette proposition, par la façon de valider qu'on lui donne ; elle seule la tient. */
  ecrire(valider: (p: Proposition) => { ok: true; ordres?: string[] } | { ok: false; message: string }): void {
    let r: ReturnType<typeof valider>;
    try {
      r = valider(this.#proposition);
    } catch (err) {
      r = { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
    if (r.ok) {
      this.ordres = r.ordres ?? [];
      this.etat = 'ecrite';
    } else {
      this.raison = r.message;
      this.etat = 'nonEcrite';
    }
  }
}

/** Un échange qui n'a pas abouti : ce qu'a dit le service, une réponse vide, ou l'application qui n'a pas pu se préparer. */
export type Echec = { quoi: 'service'; failure: CopilotFailure } | { quoi: 'vide' } | { quoi: 'application'; message: string };

/** Un message de l'utilisateur, et tout ce qui en est venu. */
export class Tour {
  readonly message: string;
  /** Ce que l'application a joint au message, et qui est parti avec lui. */
  notes = $state.raw<readonly string[]>([]);
  textes = $state.raw<readonly string[]>([]);
  lectures = $state.raw<readonly Lecture[]>([]);
  /** Les sujets dont le copilote a lu l'aide. */
  aides = $state.raw<readonly string[]>([]);
  propositions = $state.raw<readonly PropositionMontree[]>([]);
  etat = $state<'enCours' | 'fini' | 'arrete' | 'limite' | 'echec'>('enCours');
  echec = $state.raw<Echec | undefined>(undefined);
  /** Le service a coupé la réponse avant sa fin. */
  coupee = $state(false);

  constructor(message: string) {
    this.message = message;
  }

  /** Le moteur a-t-il rendu quelque chose pour ce message ? */
  get lu(): boolean {
    return this.lectures.some((l) => !l.refus && !l.propose);
  }
}

/** Ce qui revient au copilote d'un appel que l'arrêt a devancé. */
const ARRETE = { refus: 'L’utilisateur a arrêté la réponse : cet appel n’a pas été joué.' };

const enTexte = (a: unknown): string => (typeof a === 'string' ? a : (JSON.stringify(a) ?? ''));

export class Conversation {
  tours = $state.raw<readonly Tour[]>([]);
  /** Ce que l'utilisateur est en train d'écrire : gardé d'un écran à l'autre, avec la conversation. */
  saisie = $state('');
  enCours = $state.raw<AbortController | undefined>(undefined);

  /** Ce qui est parti et revenu, dans le langage du service, sans la consigne. Un appel n'y entre qu'avec son résultat. */
  #messages: CopilotMessage[] = [];
  /** L'état des données à chaque lecture que le copilote n'a pas encore été prié de refaire. */
  #lues = new Set<string>();
  /** L'adresse appelée à laquelle cette conversation a parlé : à une autre, elle s'efface. */
  #adresse: string | undefined;
  #dateDite: ISODate | undefined;
  #appels = 0;
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
    page.arret.addEventListener('abort', () => this.interrompre());
  }

  /** La proposition qui attend une réponse : une seule à la fois. */
  get enAttente(): PropositionMontree | undefined {
    return this.tours.flatMap((t) => t.propositions).find((p) => p.etat === 'attente');
  }

  /** L'utilisateur a répondu à une proposition, et le copilote ne le sait pas encore : « Continuer » le lui dit. */
  aContinuer = $derived(!this.enCours && this.tours.some((t) => t.propositions.some((p) => p.repondue && !p.dite)));

  // ── Les gestes ────────────────────────────────────────────────────────────────────────────

  /** Envoie ce que l'utilisateur a écrit ; rien si c'est vide, ou si le message précédent n'a pas sa réponse. */
  async envoyer(texte = this.saisie): Promise<void> {
    const message = texte.trim();
    if (!message || this.enCours || !this.#page.copilotePret) return;
    if (texte === this.saisie) this.saisie = '';
    const tour = new Tour(message);
    this.tours = [...this.tours, tour];
    this.#joindre(message, tour);
    await this.#repondre(tour);
  }

  /** Renvoie le message dont la réponse a échoué ; ce qui a déjà été lu pour lui n'est pas relu. */
  async renvoyer(): Promise<void> {
    const tour = this.tours.at(-1);
    if (tour?.etat !== 'echec' || this.enCours || !this.#page.copilotePret) return;
    tour.echec = undefined;
    tour.etat = 'enCours';
    this.#joindre('', tour);
    await this.#repondre(tour);
  }

  /** « Continuer » : un message ordinaire, qui demande la suite. */
  async continuer(): Promise<void> {
    await this.envoyer(MESSAGE_CONTINUER);
  }

  /** Arrête la réponse en cours : plus aucun échange ne part, et une réponse tardive ne change rien. */
  interrompre(): void {
    const arret = this.enCours;
    if (!arret) return;
    this.enCours = undefined;
    const tour = this.tours.at(-1);
    if (tour?.etat === 'enCours') tour.etat = 'arrete';
    arret.abort();
  }

  /** « Valider » : écrit exactement la proposition montrée, ou rien. */
  async valider(p: PropositionMontree): Promise<void> {
    if (this.enCours || p.etat !== 'attente') return;
    const { valider } = await import('./copilote');
    if (this.enCours || p !== this.enAttente) return;
    p.ecrire(valider);
  }

  /** « Refuser » : n'écrit rien. */
  refuser(p: PropositionMontree): void {
    if (this.enCours || p.etat !== 'attente') return;
    p.etat = 'refusee';
  }

  /** « Nouvelle conversation » : tout s'efface, proposition en attente comprise, et rien ne s'écrit. */
  effacer(): void {
    this.interrompre();
    this.tours = [];
    this.saisie = '';
    this.#messages = [];
    this.#lues.clear();
    this.#dateDite = undefined;
  }

  /** Le réglage vient d'être relu : retiré, ou à une autre adresse, la conversation s'efface ; un autre modèle ou une autre clé la garde. */
  suivreLeReglage(): void {
    const s = this.#page.copilotePret ? this.#page.copilote : undefined;
    const adresse = s && copilotCalledAddress(s.address);
    if (adresse === this.#adresse) return;
    this.#adresse = adresse;
    this.effacer();
  }

  // ── Ce qui part ───────────────────────────────────────────────────────────────────────────

  /** Ce que le copilote doit savoir avec ce message : la date de lecture, ce que l'utilisateur a fait des propositions, et s'il doit relire. */
  #notes(renvoi: boolean): string[] {
    const { asOf, marqueDonnees } = this.#page;
    const notes: string[] = [];
    if (!renvoi || this.#dateDite !== asOf) notes.push(`Date de lecture de l’écran : ${asOf}.`);
    this.#dateDite = asOf;
    for (const p of this.tours.flatMap((t) => t.propositions)) {
      const quoi = `La proposition de la commande ${p.commande} (${p.lignes.length} ligne${p.lignes.length > 1 ? 's' : ''})`;
      if (p.etat === 'attente' && !renvoi) notes.push(`${quoi} n’a pas encore de réponse de l’utilisateur : rien n’est écrit.`);
      if (!p.repondue || p.dite) continue;
      p.dite = true;
      if (p.etat === 'ecrite') notes.push(`${quoi} est validée par l’utilisateur, et écrite dans ses données.`);
      if (p.etat === 'refusee') notes.push(`${quoi} est refusée par l’utilisateur : rien n’est écrit.`);
      if (p.etat === 'nonEcrite') notes.push(`${quoi} n’a pas pu s’écrire : ${p.raison}`);
    }
    if ([...this.#lues].some((m) => m !== marqueDonnees)) {
      notes.push('Les données ont changé depuis tes lectures : relis avant de citer une valeur ou de proposer.');
      this.#lues.clear();
    }
    return notes;
  }

  /** Ajoute au fil le message de l'utilisateur et les notes de l'application, dans un seul message quand le dernier est déjà de lui. */
  #joindre(message: string, tour: Tour): void {
    const notes = this.#notes(!message);
    tour.notes = [...tour.notes, ...notes];
    const texte = [...(message ? [message] : []), ...(notes.length ? [`[Note de l’application, que l’utilisateur n’a pas écrite]\n${notes.join('\n')}`] : [])].join('\n\n');
    if (!texte) return;
    const dernier = this.#messages.at(-1);
    if (dernier?.role === 'user') this.#messages = [...this.#messages.slice(0, -1), { role: 'user', content: `${dernier.content}\n\n${texte}` }];
    else this.#messages = [...this.#messages, { role: 'user', content: texte }];
  }

  /** Échange avec le service jusqu'à sa réponse, au plus `ECHANGES_MAX` fois. */
  async #repondre(tour: Tour): Promise<void> {
    const arret = (this.enCours = new AbortController());
    const interrompu = () => arret.signal.aborted;
    const finir = (etat: Tour['etat'], echec?: Echec) => {
      tour.echec = echec;
      tour.etat = etat;
      this.enCours = undefined;
    };
    try {
      const offert = await import('./copilote');
      if (interrompu()) return;
      const consigne: CopilotMessage = { role: 'system', content: offert.consigneEtListe() };
      for (let i = 0; i < ECHANGES_MAX; i++) {
        const r = await askCopilot(this.#page.copilote!, { messages: [consigne, ...this.#messages], tools: offert.OUTILS }, { signal: arret.signal, machineRefusee: accesMachineRefuse });
        if (interrompu()) return;
        if (!r.ok) return finir('echec', { quoi: 'service', failure: r.failure });
        if (r.text) tour.textes = [...tour.textes, r.text];
        tour.coupee = r.cut;
        if (!r.calls.length) {
          // Un copilote qui a proposé, ou déjà écrit, peut n'avoir rien à ajouter ; sinon, sa réponse est vide, et cela se dit.
          if (!tour.textes.length && !tour.propositions.length) return finir('echec', { quoi: 'vide' });
          if (r.text) this.#messages = [...this.#messages, { role: 'assistant', content: r.text }];
          return finir('fini');
        }
        // Un appel et son résultat entrent ensemble dans le fil : un échange interrompu ne le laisse pas boiteux.
        const demandes: NonNullable<CopilotMessage['tool_calls']> = [];
        const resultats: CopilotMessage[] = [];
        for (const appel of r.calls) {
          const resultat = interrompu() ? ARRETE : await this.#jouer(appel, tour, offert, interrompu);
          // L'identifiant d'un appel est celui de l'application : certains services n'en donnent pas, ou donnent deux fois le même.
          const id = `appel-${++this.#appels}`;
          demandes.push({ id, type: 'function', function: { name: appel.name ?? 'inconnu', arguments: JSON.stringify(appel.arguments ?? {}) } });
          resultats.push({ role: 'tool', tool_call_id: id, content: JSON.stringify(resultat) });
        }
        // Effacée pendant ce temps, la conversation ne reprend rien ; seulement arrêtée, elle garde ce qui a été lu.
        if (this.tours.at(-1) !== tour) return;
        this.#messages = [...this.#messages, { role: 'assistant', content: r.text || null, tool_calls: demandes }, ...resultats];
        if (interrompu()) return;
      }
      finir('limite');
    } catch (err) {
      if (!interrompu()) finir('echec', { quoi: 'application', message: err instanceof Error ? err.message : String(err) });
    }
  }

  /** Joue un appel du copilote, et rend ce qui lui revient : l'aide, ce qu'une commande de sa portée rend, ou un refus. */
  async #jouer(appel: CopilotCall, tour: Tour, offert: typeof import('./copilote'), interrompu: () => boolean): Promise<unknown> {
    const date = this.#page.asOf;
    const noter = (l: Omit<Lecture, 'date'>) => {
      if (!interrompu()) tour.lectures = [...tour.lectures, { ...l, date }];
    };
    const donnes = appel.arguments;
    const refuser = (commande: string, args: unknown, refus: string, dit?: string) => {
      noter({ commande, ...(dit ? { dit } : {}), arguments: Array.isArray(args) ? args.map(enTexte).join(' ') : args === undefined ? '' : enTexte(args), refus });
      return { refus };
    };
    if (appel.name === 'aide') {
      const sujet = typeof donnes?.['sujet'] === 'string' ? donnes['sujet'] : '';
      const r = offert.aide(sujet);
      if (!r.ok) return refuser(`aide ${sujet}`.trim(), undefined, r.message);
      if (!interrompu() && !tour.aides.includes(sujet)) tour.aides = [...tour.aides, sujet];
      return { aide: r.aide };
    }
    if (appel.name !== 'commande') return refuser(appel.name ?? 'appel sans nom', donnes, 'Cet outil n’existe pas : seuls « aide » et « commande » sont offerts.');
    if (!donnes || typeof donnes['commande'] !== 'string') return refuser('commande', donnes, 'Appel mal formé : il faut un objet JSON avec « commande », le nom d’une commande de la liste, et « arguments », une liste de textes.');
    const commande = donnes['commande'];
    const args = donnes['arguments'] ?? [];
    const offerte = offert.listeDesCommandes().find((c) => c.commande === commande);
    if (offerte?.propose && tour.propositions.some((p) => p.etat === 'attente'))
      return refuser(commande, args, 'Une proposition de cette réponse attend déjà l’utilisateur : une seule à la fois. Termine ta réponse, et attends la sienne avant d’en faire une autre.', offerte.dit);
    const marque = this.#page.marqueDonnees;
    const r = await offert.appeler({ commande, arguments: args as readonly unknown[] });
    if (!r.ok) return refuser(commande, args, r.message, offerte?.dit);
    if (interrompu()) return ARRETE; // ce que l'écran n'a pas montré ne part pas
    this.#lues.add(marque);
    const lignes = r.proposition ? ((r.rendu as { changes?: LigneProposee[] }).changes ?? []) : [];
    noter({ commande, ...(offerte ? { dit: offerte.dit } : {}), arguments: (args as unknown[]).map(enTexte).join(' '), rendu: r.rendu, ...(lignes.length ? { propose: true } : {}) });
    // Une commande qui n'aurait rien à écrire n'a rien à faire valider : elle se lit comme une lecture.
    if (r.proposition && lignes.length) {
      const ancienne = this.enAttente;
      if (ancienne) ancienne.etat = 'remplacee';
      tour.propositions = [...tour.propositions, new PropositionMontree(commande, r.rendu as { changes: LigneProposee[] }, r.proposition, this.#page.ledger)];
    }
    return r.rendu;
  }
}
