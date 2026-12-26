/**
 * Un relais en mémoire, au contrat de `docs/synchronisation.md` (#673), le même que tiennent les deux vrais
 * (`apps/hebergement/contrat-relais-673-harnais.test.mjs`) : rien ne sort de la machine. `brancher` le met à la place du
 * réseau ; un test navigateur lui passe les requêtes de la page par `traiter`.
 */
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';

export interface Depot {
  id: number;
  site: string;
  /** En millisecondes : un test peut le vieillir. */
  at: number;
  envelope: Record<string, unknown>;
}
export interface Salon {
  generation: string;
  latest: number;
  depots: Depot[];
  /** Fermé (#913) : il se lit, et refuse tout dépôt et tout effacement. */
  ferme?: boolean;
}

const GARDE = 90 * 24 * 60 * 60 * 1000;

export class RelaisEnMemoire {
  /** Les salons, par leur adresse sans ce qui suit « ? ». */
  readonly salons = new Map<string, Salon>();
  requetes: Array<{ methode: string; url: URL; corps: Record<string, unknown> | undefined }> = [];
  /** Le réseau est coupé. */
  muet = false;
  /** Combien de dépôts il accepte encore ; au-delà, il répond 500. */
  accepte = Infinity;
  /** Ce qu'il répond à un dépôt au-delà : 507 s'il est plein (#913). */
  refus = 500;
  /** Sait-il effacer à la demande (#913) ? Un relais d'avant, non. */
  efface = true;
  /** Sait-il fermer un salon (#913) ? Sinon, il efface sans ranger l'annonce, que l'instance dépose alors. */
  sachantFermer = false;

  /** Tous les dépôts gardés, salon après salon. */
  get depots(): Depot[] {
    return [...this.salons.values()].flatMap((s) => s.depots);
  }

  /** Les dépôts gardés dans un salon, par son nom ou son adresse. */
  salon(nom: string): Salon | undefined {
    return [...this.salons].find(([url]) => url === nom || url.endsWith(`/r/${nom}`))?.[1];
  }

  /** Range un dépôt sans passer par une instance. */
  ranger(url: string, site: string, envelope: unknown): Depot {
    const adresse = new URL(url).href;
    const salon = this.salons.get(adresse) ?? { generation: randomUUID(), latest: 0, depots: [] };
    this.salons.set(adresse, salon);
    const depot = { id: ++salon.latest, site, at: Date.now(), envelope: envelope as Record<string, unknown> };
    salon.depots.push(depot);
    return depot;
  }

  traiter(methode: string, url: URL, corps: string | undefined): { statut: number; reponse: Record<string, unknown> } {
    const lu = corps === undefined ? undefined : (JSON.parse(corps) as Record<string, unknown>);
    this.requetes.push({ methode, url, corps: lu });
    const adresse = url.origin + url.pathname;
    if (methode !== 'GET' && this.salons.get(adresse)?.ferme) return { statut: 409, reponse: { error: 'salon fermé' } };
    if (methode === 'POST') {
      if (typeof lu?.['site'] !== 'string' || !lu['envelope'] || typeof lu['envelope'] !== 'object') return { statut: 400, reponse: { error: 'dépôt invalide' } };
      if (this.accepte-- <= 0) return { statut: this.refus, reponse: { error: 'dépôt refusé' } };
      const { id } = this.ranger(adresse, lu['site'], lu['envelope']);
      return { statut: 201, reponse: { id, generation: this.salons.get(adresse)!.generation } };
    }
    const salon = this.salons.get(adresse);
    if (methode === 'DELETE') {
      if (!this.efface) return { statut: 405, reponse: { error: 'méthode' } };
      if (salon) salon.depots = [];
      if (lu && this.sachantFermer) {
        const { id } = this.ranger(adresse, lu['site'] as string, lu['envelope']);
        const ferme = this.salons.get(adresse)!;
        ferme.ferme = true;
        return { statut: 200, reponse: { id, generation: ferme.generation } };
      }
      return { statut: 200, reponse: salon ? { generation: salon.generation, latest: salon.latest } : { latest: 0 } };
    }
    if (!salon) return { statut: 200, reponse: { latest: 0, records: [] } };
    while (salon.depots[0] && salon.depots[0].at < Date.now() - GARDE) salon.depots.shift();
    const { generation, latest, depots } = salon;
    const [site, after] = [url.searchParams.get('site'), Number(url.searchParams.get('after'))];
    const records = depots.filter((d) => d.id > after && d.site !== site).map(({ id, envelope }) => ({ id, envelope }));
    return { statut: 200, reponse: { generation, ...(depots[0] ? { oldest: depots[0].id } : {}), latest, records } };
  }

  /** Le met à la place de `fetch`. */
  brancher(): this {
    vi.stubGlobal('fetch', this.fetch);
    return this;
  }

  readonly fetch = async (entree: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (this.muet) throw new TypeError('réseau coupé');
    const url = new URL(entree instanceof Request ? entree.url : entree);
    const { statut, reponse } = this.traiter((init?.method ?? 'GET').toUpperCase(), url, init?.body ? String(init.body) : undefined);
    return new Response(JSON.stringify(reponse), { status: statut, headers: { 'content-type': 'application/json' } });
  };
}
