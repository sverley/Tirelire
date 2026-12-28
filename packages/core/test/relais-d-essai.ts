/**
 * Un relais d'essai sur la machine, au contrat de `docs/synchronisation.md` (#673), pour les tests de la ligne de
 * commande (#562) : un vrai serveur HTTP, sur un port libre, qui retient chaque requête et peut manquer à la
 * demande. Les deux vrais relais sont joués dans `apps/hebergement`. Données inventées (D84).
 */
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Requete {
  methode: string;
  chemin: string;
  corps?: { site: string; envelope: Record<string, unknown> };
}

type Reponse = void | { code: number; entetes?: Record<string, string>; texte?: string };

export class RelaisDEssai {
  salons = new Map<string, { generation: string; latest: number; depots: Array<{ id: number; site: string; envelope: unknown }>; ferme?: boolean }>();
  /** Sait-il fermer un salon (#913) ? Sinon, il efface sans ranger l'annonce, que l'instance dépose alors. */
  sachantFermer = true;
  requetes: Requete[] = [];
  /** Appelé avant chaque réponse ; ce qu'il rend remplace la réponse : un code, avec ses en-têtes. */
  avant?: (r: Requete, n: number) => Reponse | Promise<Reponse>;
  private serveur = createServer((req, res) => void this.repondre(req, res));

  async demarrer(): Promise<this> {
    await new Promise<void>((pret) => this.serveur.listen(0, '127.0.0.1', pret));
    return this;
  }
  get adresse(): string {
    return `http://127.0.0.1:${(this.serveur.address() as AddressInfo).port}`;
  }
  arreter(): Promise<void> {
    this.serveur.closeAllConnections();
    return new Promise((fini) => this.serveur.close(() => fini()));
  }

  private async repondre(req: IncomingMessage, res: ServerResponse) {
    let texte = '';
    for await (const t of req.setEncoding('utf8')) texte += t;
    const url = new URL(req.url!, this.adresse);
    const requete: Requete = { methode: req.method!, chemin: req.url!, ...(texte ? { corps: JSON.parse(texte) as NonNullable<Requete['corps']> } : {}) };
    this.requetes.push(requete);
    const rendre = (code: number, corps: unknown, entetes = {}) => res.writeHead(code, { 'content-type': 'application/json', ...entetes }).end(typeof corps === 'string' ? corps : JSON.stringify(corps));
    const voulu = await this.avant?.(requete, this.requetes.length);
    if (voulu) return rendre(voulu.code, voulu.texte ?? '{}', voulu.entetes);
    const salon = this.salons.get(url.pathname);
    if (salon?.ferme && requete.methode !== 'GET') return rendre(409, { error: 'salon fermé' });
    const fermer = requete.methode === 'DELETE' && this.sachantFermer;
    if (requete.corps && (requete.methode === 'POST' || fermer)) {
      const s = salon ?? { generation: randomUUID(), latest: 0, depots: [] };
      this.salons.set(url.pathname, s);
      if (fermer) [s.depots, s.ferme] = [[], true];
      s.depots.push({ id: ++s.latest, ...requete.corps });
      return rendre(fermer ? 200 : 201, { id: s.latest, generation: s.generation });
    }
    if (requete.methode === 'DELETE') {
      if (salon) salon.depots = [];
      return rendre(200, salon ? { generation: salon.generation, latest: salon.latest } : { latest: 0 });
    }
    if (!salon) return rendre(200, { latest: 0, records: [] });
    const { generation, latest, depots } = salon;
    const records = depots.filter((d) => d.id > Number(url.searchParams.get('after')) && d.site !== url.searchParams.get('site')).map(({ id, envelope }) => ({ id, envelope }));
    rendre(200, { generation, latest, ...(depots[0] ? { oldest: depots[0].id } : {}), records });
  }
}
