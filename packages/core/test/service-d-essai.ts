/**
 * Un service d'essai sur la machine, compatible OpenAI (#790) : un vrai serveur HTTP, sur un port libre, qui retient
 * chaque requête, et appelle par défaut la commande qu'on lui propose. Données inventées (D84).
 */
import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RequeteAuService {
  methode: string;
  chemin: string;
  entetes: IncomingHttpHeaders;
  texte: string;
  corps: { model?: string; messages: unknown[]; tools: Array<{ function: { name: string } }> };
}

export class ServiceDEssai {
  requetes: RequeteAuService[] = [];
  /** Répond à la place du service, s'il est donné ; il peut aussi ne rien répondre. */
  repondre?: (res: ServerResponse, r: RequeteAuService) => void;
  private serveur = createServer(async (req, res) => {
    let texte = '';
    for await (const t of req.setEncoding('utf8')) texte += t;
    const r: RequeteAuService = { methode: req.method!, chemin: req.url!, entetes: req.headers, texte, corps: JSON.parse(texte || '{}') };
    this.requetes.push(r);
    if (this.repondre) return this.repondre(res, r);
    const appel = { id: '1', type: 'function', function: { name: r.corps.tools[0]!.function.name, arguments: '{"mot":"bonjour"}' } };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [appel] } }] }));
  });

  async demarrer(): Promise<this> {
    await new Promise<void>((pret) => this.serveur.listen(0, '127.0.0.1', pret));
    return this;
  }
  /** L'adresse à renseigner. */
  get adresse(): string {
    return `http://127.0.0.1:${(this.serveur.address() as AddressInfo).port}/v1`;
  }
  arreter(): Promise<void> {
    this.serveur.closeAllConnections();
    return new Promise((fini) => this.serveur.close(() => fini()));
  }
}
