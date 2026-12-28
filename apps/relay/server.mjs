// Relais Tirelire : garde un temps des enveloppes chiffrées, par « salon », sans dépendance. Le contrat,
// le même que celui d'`apps/hebergement/serveur/relais.php`, est dans `docs/synchronisation.md` :
//   POST /r/:salon                 { site, envelope }  → 201 { id, generation }
//   GET  /r/:salon?site=X&after=N  → 200 { generation, oldest, latest, records: [{ id, envelope }] }
//   DELETE /r/:salon               → 200 { generation, latest } : plus aucun dépôt gardé
//   DELETE /r/:salon               { site, envelope }  → 200 { id, generation } : ce seul dépôt gardé, salon fermé
// Un salon fermé se lit, et refuse pour toujours, par 409, tout dépôt et tout effacement.
// Le salon est un secret partagé ; le contenu est chiffré côté client, et l'enveloppe se rend sans être lue.
//
// Rangement, dans le dossier des données, où tout finit par `.jsonl` (D37) :
//   <salon>.depots.jsonl  une ligne { generation, latest }, et `ferme` si le salon l'est, puis une ligne
//                         { id, at, site, envelope } par dépôt. Une ligne sans fin de ligne est un dépôt interrompu, qui n'a pas eu d'`id`.
//   <salon>.neuf.jsonl    le même, en cours de réécriture : il prend la place de l'autre d'un seul geste.
//   <salon>.jsonl         les dépôts du relais d'avant ce contrat : ils ne se rendent plus, ils s'effacent.
//   relais.etat.jsonl     { at } : le dernier passage sur tous les salons.
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const PORT = Number(process.env.PORT ?? 8787);
const DATA = process.env.TIRELIRE_RELAY_DATA ?? path.resolve('data');
const MAX_BODY = 20 * 1024 * 1024;
const ROOM = /^[A-Za-z0-9_-]{8,64}$/;
const JOUR = 24 * 60 * 60 * 1000;
/** La durée de garde d'un dépôt : la même sur tous les relais, sans réglage (I8 ; `RELAY_RETENTION_DAYS`). */
const GARDE = 90 * JOUR;
/** Les places, en octets : les mêmes sur tous les relais, sans réglage. Un salon ; le relais ; le relais, pour ouvrir un salon neuf. */
const PLACE_SALON = 100 * 1024 * 1024;
const PLACE_RELAIS = 2 * 1024 * 1024 * 1024;
const PLACE_SALON_NEUF = 1024 * 1024 * 1024;
const ETAT = path.join(DATA, 'relais.etat.jsonl');
const ENVELOPPE = ',"envelope":';
/** Les refus, avec leur code. */
const PLEIN = [507, { error: 'relais plein' }];
const FERME = [409, { error: 'salon fermé' }];

await mkdir(DATA, { recursive: true });

function json(res, status, body) {
  repondre(res, status, JSON.stringify(body));
}
function repondre(res, status, texte) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type',
  });
  res.end(texte);
}

/** Une seule opération à la fois sur les fichiers : deux dépôts envoyés ensemble n'ont pas le même numéro. */
let derniere = Promise.resolve();
function seul(f) {
  const r = derniere.then(f);
  derniere = r.catch(() => undefined);
  return r;
}

const fichier = (salon, sorte = '.depots') => path.join(DATA, `${salon}${sorte}.jsonl`);
const lireOuRien = (f) => readFile(f, 'utf8').catch((e) => (e.code === 'ENOENT' ? undefined : Promise.reject(e)));
const lu = (texte) => {
  try {
    return JSON.parse(texte);
  } catch {
    return undefined;
  }
};
const expire = (at) => !(Date.parse(at) >= Date.now() - GARDE);
/** Du plus ancien au plus récent : ce qui reste se suit sans trou. */
const sansLesExpires = (depots) => {
  const n = depots.findIndex((d) => !expire(d.at));
  return n < 0 ? [] : depots.slice(n);
};

/** Remplace un fichier d'un seul geste : un arrêt brutal laisse l'ancien ou le nouveau, entiers. */
async function remplacer(salon, sorte, texte) {
  const neuf = fichier(salon, '.neuf');
  const f = await open(neuf, 'w');
  try {
    await f.writeFile(texte);
    await f.sync();
  } finally {
    await f.close();
  }
  await rename(neuf, fichier(salon, sorte));
}

/** Le salon, ses dépôts expirés effacés ; rien si rien n'y a jamais été déposé, ou si son compteur est perdu. */
async function lireSalon(salon) {
  await rm(fichier(salon, '.neuf'), { force: true });
  await effacerDAvant(salon);
  const texte = await lireOuRien(fichier(salon));
  const lignes = (texte ?? '').split('\n');
  const fin = Buffer.byteLength(texte ?? '') - Buffer.byteLength(lignes.pop());
  const tete = lu(lignes[0]);
  if (typeof tete?.generation !== 'string' || !Number.isInteger(tete.latest)) return undefined;
  const ferme = tete.ferme === true;
  // Fermer s'est arrêté avant d'ôter ce qu'avait rangé le relais d'avant ce contrat.
  if (ferme) await rm(fichier(salon, ''), { force: true });
  const tous = lignes.slice(1).flatMap((ligne) => {
    const i = ligne.indexOf(ENVELOPPE);
    const d = i < 0 ? undefined : lu(`${ligne.slice(0, i)}}`);
    return Number.isInteger(d?.id) ? [{ ...d, ligne, envelope: ligne.slice(i + ENVELOPPE.length, -1) }] : [];
  });
  const latest = Math.max(tete.latest, ...tous.slice(-1).map((d) => d.id));
  const depots = sansLesExpires(tous);
  if (depots.length === tous.length) return { generation: tete.generation, latest, ferme, depots, fin };
  const reste = enSalon(tete.generation, latest, depots.map((d) => d.ligne), ferme);
  await remplacer(salon, '.depots', reste);
  return { generation: tete.generation, latest, ferme, depots, fin: Buffer.byteLength(reste) };
}
const enSalon = (generation, latest, lignes, ferme = false) => [JSON.stringify({ generation, latest, ...(ferme ? { ferme } : {}) }), ...lignes, ''].join('\n');
/** La ligne d'un dépôt. */
const enLigne = (id, site, envelope) => `${JSON.stringify({ id, at: new Date().toISOString(), site }).slice(0, -1)}${ENVELOPPE}${JSON.stringify(envelope)}}`;

/** Efface les dépôts expirés rangés par le relais d'avant ce contrat. */
async function effacerDAvant(salon) {
  const texte = await lireOuRien(fichier(salon, ''));
  if (texte === undefined) return;
  const tous = texte.split('\n').filter(Boolean).map((ligne) => ({ ligne, at: lu(ligne)?.at }));
  const reste = sansLesExpires(tous);
  if (!reste.length) await rm(fichier(salon, ''), { force: true });
  else if (reste.length < tous.length) await remplacer(salon, '', reste.map((d) => `${d.ligne}\n`).join(''));
}

const octets = (f) => stat(f).then((s) => s.size, (e) => (e.code === 'ENOENT' ? 0 : Promise.reject(e)));
/** Tout ce que range le relais, en octets : la taille des fichiers, sans les ouvrir. */
async function octetsDuRelais() {
  let total = 0;
  for (const f of await readdir(DATA)) if (f.endsWith('.jsonl')) total += await octets(path.join(DATA, f));
  return total;
}

/** Efface tous les dépôts d'un salon ; il garde sa génération et son compteur, s'il en a. Rend le code et la réponse. */
async function effacer(salon) {
  const s = await lireSalon(salon);
  if (s?.ferme) return FERME;
  await rm(fichier(salon, ''), { force: true });
  if (!s) {
    await rm(fichier(salon), { force: true });
    return [200, { latest: 0 }];
  }
  await remplacer(salon, '.depots', enSalon(s.generation, s.latest, []));
  return [200, { generation: s.generation, latest: s.latest }];
}

const salonNeuf = () => ({ generation: randomBytes(16).toString('hex'), latest: 0 });

/**
 * Ferme un salon, d'un seul geste : ce dépôt y reste seul, à la suite des numéros, et il n'en prend ni n'en efface
 * plus aucun. Ce qui libère de la place ne se refuse pas. Rend le code et la réponse.
 */
async function fermer(salon, site, envelope) {
  const s = await lireSalon(salon);
  if (s?.ferme) return FERME;
  const { generation, latest } = s ?? salonNeuf();
  const id = latest + 1;
  const texte = enSalon(generation, id, [enLigne(id, site, envelope)], true);
  const gagne = Buffer.byteLength(texte) - (await octets(fichier(salon))) - (await octets(fichier(salon, '')));
  if (gagne > 0 && (await octetsDuRelais()) + gagne > (s ? PLACE_RELAIS : PLACE_SALON_NEUF)) return PLEIN;
  await remplacer(salon, '.depots', texte);
  await rm(fichier(salon, ''), { force: true });
  return [200, { id, generation }];
}

/** Range un dépôt : il est sur le disque, ou rien n'a changé. Rend le code et la réponse. */
async function deposer(salon, site, envelope) {
  const s = await lireSalon(salon);
  if (s?.ferme) return FERME;
  const { generation, latest } = s ?? salonNeuf();
  const id = latest + 1;
  const ligne = enLigne(id, site, envelope);
  const neuf = s ? '' : enSalon(generation, 0, [ligne]);
  const taille = s ? s.fin + Buffer.byteLength(ligne) + 1 : Buffer.byteLength(neuf);
  const total = (await octetsDuRelais()) - (await octets(fichier(salon))) + taille;
  if (taille + (await octets(fichier(salon, ''))) > PLACE_SALON || total > (s ? PLACE_RELAIS : PLACE_SALON_NEUF)) return PLEIN;
  if (!s) await remplacer(salon, '.depots', neuf);
  else {
    const f = await open(fichier(salon), 'r+');
    try {
      await f.truncate(s.fin);
      try {
        await f.write(`${ligne}\n`, s.fin);
        await f.sync();
      } catch (err) {
        await f.truncate(s.fin);
        throw err;
      }
    } finally {
      await f.close();
    }
  }
  return [201, { id, generation }];
}

/** Une fois par jour, à une requête : ce qui a expiré quitte aussi les salons que plus personne n'ouvre. */
async function passerPartout() {
  const depuis = Date.now() - Date.parse(lu(await lireOuRien(ETAT))?.at);
  if (depuis >= 0 && depuis < JOUR) return;
  const salons = new Set((await readdir(DATA)).flatMap((f) => /^([A-Za-z0-9_-]{8,64})(?:\.depots|\.neuf)?\.jsonl$/.exec(f)?.[1] ?? []));
  if (!salons.size) return;
  for (const salon of salons) await lireSalon(salon).catch((err) => console.error(`${salon} :`, err.message));
  await writeFile(ETAT, `${JSON.stringify({ at: new Date().toISOString() })}\n`);
}

/** Le corps d'une requête, ou rien s'il est trop gros : il se lit alors jusqu'au bout, pour que la réponse parvienne. */
async function corpsDe(req) {
  let taille = 0;
  let morceaux = [];
  for await (const c of req) {
    taille += c.length;
    if (taille > MAX_BODY) morceaux = [];
    else morceaux.push(c);
  }
  return taille > MAX_BODY ? undefined : Buffer.concat(morceaux);
}
const estUnObjet = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
function depotLu(corps) {
  try {
    const d = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(corps));
    return estUnObjet(d) && typeof d.site === 'string' && estUnObjet(d.envelope) ? d : undefined;
  } catch {
    return undefined;
  }
}
function salonDemande(chemin) {
  try {
    return decodeURIComponent(chemin);
  } catch {
    return '';
  }
}

createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') return json(res, 204, {});
    const url = new URL(req.url ?? '/', 'http://localhost');
    const m = /^\/r\/([^/]+)$/.exec(url.pathname);
    if (!m) return json(res, 404, { error: 'introuvable' });
    const salon = salonDemande(m[1]);
    if (!ROOM.test(salon)) return json(res, 400, { error: 'salon invalide' });

    if (req.method === 'GET') {
      const site = url.searchParams.get('site') ?? '';
      const after = Number(/^\d+$/.exec(url.searchParams.get('after') ?? '')?.[0] ?? 0);
      const s = await seul(async () => {
        await passerPartout();
        return lireSalon(salon);
      });
      if (!s) return json(res, 200, { latest: 0, records: [] });
      const { generation, latest, depots } = s;
      const tete = JSON.stringify({ generation, oldest: depots[0]?.id, latest });
      const records = depots.filter((d) => d.id > after && d.site !== site).map((d) => `{"id":${d.id}${ENVELOPPE}${d.envelope}}`);
      return repondre(res, 200, `${tete.slice(0, -1)},"records":[${records.join(',')}]}`);
    }
    if (req.method === 'POST' || req.method === 'DELETE') {
      const corps = await corpsDe(req);
      if (!corps) return json(res, 413, { error: 'trop gros' });
      // Effacer va sans corps ; avec un dépôt, il ferme.
      const effacement = req.method === 'DELETE' && !corps.length;
      const depot = effacement ? undefined : depotLu(corps);
      if (!effacement && !depot) return json(res, 400, { error: 'dépôt invalide' });
      const [statut, reponse] = await seul(async () => {
        await passerPartout();
        if (effacement) return effacer(salon);
        return (req.method === 'DELETE' ? fermer : deposer)(salon, depot.site, depot.envelope);
      });
      return json(res, statut, reponse);
    }
    return json(res, 405, { error: 'méthode' });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) json(res, 500, { error: 'le relais n’a pas pu répondre' });
  }
}).listen(PORT, () => console.log(`Relais Tirelire sur http://0.0.0.0:${PORT} (données : ${DATA})`));
