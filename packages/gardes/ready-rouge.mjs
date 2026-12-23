/**
 * Ce que dit un Ready rouge (#726, D83) : pour chaque job qui n'a pas fini vert, son étape en échec, et
 * le chemin de chaque fichier de test rouge. `apercu.yml`, lu sur `main`, l'ajoute au commentaire que la
 * PR reçoit.
 *
 *   node ready-rouge.mjs <dossier>
 *       `<dossier>/jobs-*.json` : les jobs de chaque exécution rouge, tels que l'API les rend ;
 *       `<dossier>/bilans/` : les bilans du lanceur (`--bilan`), que les jobs rouges de `ci.yml` déposent
 *       en artefacts (`bilan-*`). Écrit les lignes du commentaire sur la sortie standard.
 *
 * Tout ce qui est lu vient de la PR : ce sont des données. Un chemin n'est retenu que s'il a la forme
 * d'un fichier de test du dépôt, et un nom de job ou d'étape perd ce qui n'est pas du texte simple ; ni
 * l'un ni l'autre ne peut mentionner quelqu'un, ouvrir un lien ou sortir de sa ligne.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHEMIN = /^(?:apps|packages)\/[\p{L}\p{N}_./-]{1,200}\.test\.[cm]?[jt]sx?$/u;
/** Au-delà, le commentaire renvoie à l'exécution : GitHub refuse un commentaire de plus de 65 536 caractères. */
export const FICHIERS_MAX = 200;
const VERTS = new Set(['success', 'skipped', 'neutral']);
const texteSimple = (t) => String(t ?? '').normalize('NFC').replace(/[^\p{L}\p{N} ,;:.'’()/·-]/gu, ' ').replace(/\/{2,}|\.(?=\S)/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'sans nom';

/** Les fichiers de test rouges de ces bilans du lanceur (`{ fichiers: [{ fichier, etat }] }`), triés, sans doublon. */
export function fichiersRougesDesBilans(bilans) {
  const rouges = new Set();
  for (const b of bilans) {
    for (const f of Array.isArray(b?.fichiers) ? b.fichiers : []) {
      if (f?.etat === 'rouge' && typeof f.fichier === 'string' && CHEMIN.test(f.fichier) && !f.fichier.includes('..')) rouges.add(f.fichier);
    }
  }
  return [...rouges].sort();
}

/** Les jobs qui n'ont pas fini verts, et leurs étapes en échec : une ligne par job. */
export function lignesDesJobs(jobs) {
  return (Array.isArray(jobs) ? jobs : [])
    .filter((j) => j?.conclusion && !VERTS.has(j.conclusion))
    .map((j) => {
      const etapes = (Array.isArray(j.steps) ? j.steps : []).filter((e) => e?.conclusion === 'failure').map((e) => `« ${texteSimple(e.name)} »`);
      return `- job « ${texteSimple(j.name)} » : ${etapes.length ? `rouge à l'étape ${etapes.join(', ')}` : texteSimple(j.conclusion)}`;
    });
}

/** Les lignes du commentaire : les jobs rouges, puis les fichiers de test rouges, s'il y en a. */
export function lignesDuReadyRouge({ jobs = [], bilans = [] }) {
  const rouges = fichiersRougesDesBilans(bilans);
  const reste = rouges.length - FICHIERS_MAX;
  return [
    ...lignesDesJobs(jobs),
    ...(rouges.length ? ['', 'Fichiers de test rouges :', ...rouges.slice(0, FICHIERS_MAX).map((f) => `- \`${f}\``)] : []),
    ...(reste > 0 ? [`- et ${reste} autre(s), dans le journal de l'exécution`] : []),
  ];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dossier = process.argv[2];
  if (!dossier) {
    console.error('usage : node ready-rouge.mjs <dossier>');
    process.exit(2);
  }
  const lire = (f) => {
    try {
      return JSON.parse(readFileSync(f, 'utf8'));
    } catch {
      return null;
    }
  };
  const dans = (d, options) => {
    try {
      return readdirSync(d, options);
    } catch {
      return [];
    }
  };
  const jobs = dans(dossier).filter((f) => /^jobs-.*\.json$/.test(f)).sort().flatMap((f) => lire(join(dossier, f))?.jobs ?? []);
  const bilans = dans(join(dossier, 'bilans'), { recursive: true }).filter((f) => f.endsWith('.bilan')).map((f) => lire(join(dossier, 'bilans', f)));
  const lignes = lignesDuReadyRouge({ jobs, bilans });
  if (lignes.length) console.log(lignes.join('\n'));
}
