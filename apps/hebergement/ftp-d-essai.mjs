// Le serveur FTP local (pyftpdlib) contre lequel se jouent les tests du dépôt : `deposer.test.mjs`,
// `apercu.test.mjs`, `racine-recette.test.mjs`. Il prend un port libre et le dit (#668).
import { demarrerServeur } from '../../packages/gardes/serveur-d-essai.mjs';

const CODE = `
import sys
from pyftpdlib.authorizers import DummyAuthorizer
from pyftpdlib.handlers import FTPHandler
from pyftpdlib.servers import FTPServer
a = DummyAuthorizer()
a.add_user('simon', 'secret', sys.argv[1], perm='elradfmwMT')
h = FTPHandler
h.authorizer = a
s = FTPServer(('127.0.0.1', 0), h)
print('port en écoute : %d' % s.address[1], flush=True)
s.serve_forever()
`;

/** Lance le serveur sur ce dossier ; rend `{ port, arreter }`. */
export const demarrerServeurFtp = (racine) =>
  demarrerServeur('python3', ['-c', CODE, racine], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, annonce: /^port en écoute : (\d+)$/m });
