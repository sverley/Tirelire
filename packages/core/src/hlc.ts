/**
 * Horloge logique hybride : heure murale + compteur + identifiant d'appareil.
 * Donne un ordre total entre tous les changements de tous les appareils et
 * tolère une montre en avance ou en retard : tant qu'une horloge reçue est dans le futur, seul le
 * compteur avance ; à sa limite (`ffff`), la milliseconde avance d'une et il repart de 0 (#604).
 *
 * Format texte (ordre lexicographique = ordre temporel) :
 *   `AAAAAAAAAAAAA:CCCC:site`  (ms sur 13 chiffres, compteur hexadécimal sur 4).
 */
export interface Timestamp {
  wall: number;
  counter: number;
  site: string;
}

export function formatTimestamp(t: Timestamp): string {
  return `${String(t.wall).padStart(13, '0')}:${t.counter.toString(16).padStart(4, '0')}:${t.site}`;
}

export function parseTimestamp(s: string): Timestamp {
  const m = /^(\d{13}):([0-9a-f]{4}):(.+)$/.exec(s);
  if (!m) throw new Error(`Horodatage logique invalide : ${s}`);
  return { wall: Number(m[1]), counter: parseInt(m[2]!, 16), site: m[3]! };
}

/** La plus grande valeur du compteur : quatre chiffres hexadécimaux. */
const COMPTEUR_MAX = 0xffff;

export class HLC {
  private wall = 0;
  private counter = 0;

  constructor(
    readonly site: string,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Restaure l'état depuis le dernier horodatage émis ou reçu. */
  restore(last: string | undefined): void {
    if (!last) return;
    const t = parseTimestamp(last);
    this.wall = t.wall;
    this.counter = t.counter;
  }

  /** L'état de l'horloge, que `restore` rétablit. */
  etat(): string {
    return formatTimestamp({ wall: this.wall, counter: this.counter, site: this.site });
  }

  /** Nouvel horodatage pour un changement local, plus grand que tout horodatage émis ou reçu avant lui. */
  tick(): string {
    const now = this.now();
    if (now > this.wall) {
      this.wall = now;
      this.counter = 0;
    } else if (this.counter >= COMPTEUR_MAX) {
      this.wall++;
      this.counter = 0;
    } else {
      this.counter++;
    }
    return formatTimestamp({ wall: this.wall, counter: this.counter, site: this.site });
  }

  /**
   * Prend en compte un horodatage reçu d'un autre appareil : le prochain `tick` le dépassera. Un
   * horodatage déjà dépassé ne change rien (#604).
   */
  receive(remote: string): void {
    const r = parseTimestamp(remote);
    if (r.wall > this.wall || (r.wall === this.wall && r.counter > this.counter)) {
      this.wall = r.wall;
      this.counter = r.counter;
    }
  }
}
