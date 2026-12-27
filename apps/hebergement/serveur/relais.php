<?php
/**
 * Relais Tirelire pour hébergement mutualisé (PHP ≥ 8.1, aucune dépendance) : garde un temps des
 * enveloppes chiffrées, par « salon ». Le contrat, le même que celui d'`apps/relay/server.mjs`, est dans
 * `docs/synchronisation.md` :
 *   POST /r/<salon>                 { site, envelope }  → 201 { id, generation }
 *   GET  /r/<salon>?site=X&after=N  → 200 { generation, oldest, latest, records: [{ id, envelope }] }
 *   DELETE /r/<salon>               → 200 { generation, latest } : plus aucun dépôt gardé
 *   DELETE /r/<salon>               { site, envelope }  → 200 { id, generation } : ce seul dépôt gardé, salon fermé
 * Un salon fermé se lit, et refuse pour toujours, par 409, tout dépôt et tout effacement.
 * Le salon est un secret partagé ; le contenu est chiffré côté client, et l'enveloppe se rend sans être lue.
 *
 * Rangement, dans le dossier `donnees`, que son `.htaccess` interdit au web. Tout y finit par `.jsonl` :
 * c'est ce que le dépôt du site laisse en place (D37).
 *   <salon>.depots.jsonl  une ligne { generation, latest }, et `ferme` si le salon l'est, puis une ligne
 *                         { id, at, site, envelope } par dépôt. Une ligne sans fin de ligne est un dépôt interrompu, qui n'a pas eu d'`id`.
 *   <salon>.neuf.jsonl    le même, en cours de réécriture : il prend la place de l'autre d'un seul geste.
 *   <salon>.jsonl         les dépôts du relais d'avant ce contrat : ils ne se rendent plus, ils s'effacent.
 *   relais.etat.jsonl     { at } : le dernier passage sur tous les salons. Son verrou (flock) est celui de
 *                         tout le dossier : une seule requête à la fois touche aux fichiers.
 */
declare(strict_types=1);

// Un avertissement de PHP dans la réponse la rendrait illisible.
ini_set('display_errors', '0');

const MAX_BODY = 20 * 1024 * 1024;
const SALON = '/^[A-Za-z0-9_-]{8,64}$/D';
const JOUR = 24 * 60 * 60;
/** La durée de garde d'un dépôt, en secondes : la même sur tous les relais, sans réglage (I8 ; `RELAY_RETENTION_DAYS`). */
const GARDE = 90 * JOUR;
/** Les places, en octets : les mêmes sur tous les relais, sans réglage. Un salon ; le relais ; le relais, pour ouvrir un salon neuf. */
const PLACE_SALON = 100 * 1024 * 1024;
const PLACE_RELAIS = 2 * 1024 * 1024 * 1024;
const PLACE_SALON_NEUF = 1024 * 1024 * 1024;
const ENVELOPPE = ',"envelope":';
/** Les refus, avec leur code. */
const PLEIN = [507, ['error' => 'relais plein']];
const FERME = [409, ['error' => 'salon fermé']];
const EN_JSON = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR;

$config = is_file(__DIR__ . '/relais.config.php') ? (require __DIR__ . '/relais.config.php') : [];
$dataDir = rtrim((string) (getenv('TIRELIRE_RELAIS_DONNEES') ?: ($config['donnees'] ?? (__DIR__ . '/donnees'))), '/');

set_exception_handler(function (Throwable $e): void {
    error_log((string) $e);
    if (!headers_sent()) {
        repondre(500, ['error' => 'le relais n’a pas pu répondre']);
    }
});

function entetes(int $status): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: content-type');
}

function repondre(int $status, array $body): never
{
    entetes($status);
    echo json_encode($body, EN_JSON);
    exit;
}

/** Le salon vient de la réécriture Apache (`?salon=`) ou, sans réécriture, du chemin. */
function salonDemande(): ?string
{
    if (is_string($_GET['salon'] ?? null)) {
        return $_GET['salon'];
    }
    $path = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    if (preg_match('#(?:^|/)r/([^/]+)/?$#', $path, $m)) {
        return rawurldecode($m[1]);
    }
    return null;
}

/** Un nom de fichier de rangement ; `$sorte` : `.depots`, `.neuf`, ou rien pour ceux d'avant ce contrat. */
function fichier(string $salon, string $sorte = '.depots'): string
{
    return "{$GLOBALS['dataDir']}/$salon$sorte.jsonl";
}

/** Une écriture entière, ou une erreur. */
function ecrire($h, string $texte): void
{
    if (fwrite($h, $texte) !== strlen($texte)) {
        throw new RuntimeException('écriture incomplète');
    }
}

function assurer($h): void
{
    if (!fflush($h) || !fsync($h)) {
        throw new RuntimeException('écriture non assurée');
    }
}

/**
 * Remplace un fichier d'un seul geste : un arrêt brutal laisse l'ancien ou le nouveau, entiers. Le nouveau
 * commence par `$tete`, puis reprend l'ancien (`$h`) de `$debut` à `$fin`.
 */
function remplacer(string $salon, string $sorte, string $tete, $h = null, int $debut = 0, int $fin = 0): void
{
    $neuf = fichier($salon, '.neuf');
    $n = fopen($neuf, 'w');
    if ($n === false) {
        throw new RuntimeException('fichier impossible à créer');
    }
    ecrire($n, $tete);
    if ($fin > $debut && stream_copy_to_stream($h, $n, $fin - $debut, $debut) !== $fin - $debut) {
        throw new RuntimeException('copie incomplète');
    }
    assurer($n);
    fclose($n);
    if (!rename($neuf, fichier($salon, $sorte))) {
        throw new RuntimeException('remplacement impossible');
    }
}

function tete(string $generation, int $latest, bool $ferme = false): string
{
    return json_encode(['generation' => $generation, 'latest' => $latest, ...($ferme ? ['ferme' => true] : [])], EN_JSON) . "\n";
}

function expire(mixed $at): bool
{
    $t = is_string($at) ? strtotime($at) : false;
    return $t === false || $t < time() - GARDE;
}

/**
 * Le salon, ses dépôts expirés effacés ; rien si rien n'y a jamais été déposé, ou si son compteur est perdu.
 * Une enveloppe reste sur le disque : seule sa place est retenue.
 */
function lireSalon(string $salon): ?array
{
    if (is_file(fichier($salon, '.neuf'))) {
        unlink(fichier($salon, '.neuf'));
    }
    effacerDAvant($salon);
    $h = is_file(fichier($salon)) ? fopen(fichier($salon), 'r') : false;
    $t = $h ? json_decode((string) fgets($h), true) : null;
    if (!is_string($t['generation'] ?? null) || !is_int($t['latest'] ?? null)) {
        return null;
    }
    ['generation' => $generation, 'latest' => $latest] = $t;
    $ferme = ($t['ferme'] ?? false) === true;
    if ($ferme) {
        // Fermer s'est arrêté avant d'ôter ce qu'avait rangé le relais d'avant ce contrat.
        oter(fichier($salon, ''));
    }
    $depots = [];
    $fin = $apresLaTete = ftell($h);
    // Du plus ancien au plus récent : ce qui reste se suit sans trou.
    $garde = null;
    while (($ligne = fgets($h)) !== false && str_ends_with($ligne, "\n")) {
        $debut = $fin;
        $fin = ftell($h);
        $i = strpos($ligne, ENVELOPPE);
        $d = $i === false ? null : json_decode(substr($ligne, 0, $i) . '}', true);
        if (!is_int($d['id'] ?? null)) {
            continue;
        }
        $latest = max($latest, $d['id']);
        if ($garde === null && expire($d['at'] ?? null)) {
            continue;
        }
        $garde ??= $debut;
        $place = $i + strlen(ENVELOPPE);
        $depots[] = ['id' => $d['id'], 'site' => $d['site'] ?? '', 'debut' => $debut + $place, 'taille' => strlen($ligne) - $place - 2];
    }
    if (($garde ?? $fin) > $apresLaTete) {
        remplacer($salon, '.depots', tete($generation, $latest, $ferme), $h, $garde ?? $fin, $fin);
        fclose($h);
        return lireSalon($salon);
    }
    return ['h' => $h, 'generation' => $generation, 'latest' => $latest, 'ferme' => $ferme, 'depots' => $depots, 'fin' => $fin];
}

/** Efface les dépôts expirés rangés par le relais d'avant ce contrat. */
function effacerDAvant(string $salon): void
{
    $h = is_file(fichier($salon, '')) ? fopen(fichier($salon, ''), 'r') : false;
    if (!$h) {
        return;
    }
    $debut = 0;
    while (($ligne = fgets($h)) !== false && expire(json_decode($ligne, true)['at'] ?? null)) {
        $debut = ftell($h);
    }
    if ($ligne === false) {
        unlink(fichier($salon, ''));
    } elseif ($debut > 0) {
        remplacer($salon, '', '', $h, $debut, fstat($h)['size']);
    }
    fclose($h);
}

function octets(string $f): int
{
    return is_file($f) ? (int) filesize($f) : 0;
}

/** Tout ce que range le relais, en octets : la taille des fichiers, sans les ouvrir. */
function octetsDuRelais(): int
{
    clearstatcache();
    $total = 0;
    foreach (scandir($GLOBALS['dataDir']) ?: [] as $f) {
        $total += str_ends_with($f, '.jsonl') ? octets("{$GLOBALS['dataDir']}/$f") : 0;
    }
    return $total;
}

function oter(string $f): void
{
    if (is_file($f) && !unlink($f)) {
        throw new RuntimeException('effacement impossible');
    }
}

/** Le début de la ligne d'un dépôt, jusqu'à son enveloppe. */
function debutDeLigne(int $id, string $site): string
{
    return substr(json_encode(['id' => $id, 'at' => gmdate('Y-m-d\TH:i:s\Z'), 'site' => $site], EN_JSON), 0, -1) . ENVELOPPE;
}

/** Efface tous les dépôts d'un salon ; il garde sa génération et son compteur, s'il en a. Rend le code et la réponse. */
function effacer(string $salon): array
{
    $s = lireSalon($salon);
    if ($s['ferme'] ?? false) {
        return FERME;
    }
    oter(fichier($salon, ''));
    if ($s === null) {
        oter(fichier($salon));
        return [200, ['latest' => 0]];
    }
    remplacer($salon, '.depots', tete($s['generation'], $s['latest']));
    fclose($s['h']);
    return [200, ['generation' => $s['generation'], 'latest' => $s['latest']]];
}

/**
 * Ferme un salon, d'un seul geste : ce dépôt y reste seul, à la suite des numéros, et il n'en prend ni n'en efface
 * plus aucun. Ce qui libère de la place ne se refuse pas. Rend le code et la réponse.
 */
function fermer(string $salon, string $site, string $envelope): array
{
    $s = lireSalon($salon);
    if ($s['ferme'] ?? false) {
        return FERME;
    }
    $generation = $s['generation'] ?? bin2hex(random_bytes(16));
    $id = ($s['latest'] ?? 0) + 1;
    $texte = tete($generation, $id, true) . debutDeLigne($id, $site) . "$envelope}\n";
    $total = octetsDuRelais();
    $gagne = strlen($texte) - octets(fichier($salon)) - octets(fichier($salon, ''));
    if ($gagne > 0 && $total + $gagne > ($s === null ? PLACE_SALON_NEUF : PLACE_RELAIS)) {
        return PLEIN;
    }
    remplacer($salon, '.depots', $texte);
    oter(fichier($salon, ''));
    return [200, ['id' => $id, 'generation' => $generation]];
}

/** Range un dépôt : il est sur le disque, ou rien n'a changé. Rend le code et la réponse. */
function deposer(string $salon, string $site, string $envelope): array
{
    $s = lireSalon($salon);
    if ($s['ferme'] ?? false) {
        return FERME;
    }
    $generation = $s['generation'] ?? bin2hex(random_bytes(16));
    $id = ($s['latest'] ?? 0) + 1;
    $debut = debutDeLigne($id, $site);
    $neuf = $s === null ? tete($generation, 0) : '';
    $taille = ($s['fin'] ?? 0) + strlen($neuf) + strlen($debut) + strlen($envelope) + 2;
    $total = octetsDuRelais() - octets(fichier($salon)) + $taille;
    if ($taille + octets(fichier($salon, '')) > PLACE_SALON || $total > ($s === null ? PLACE_SALON_NEUF : PLACE_RELAIS)) {
        return PLEIN;
    }
    if ($s === null) {
        remplacer($salon, '.depots', $neuf . "$debut$envelope}\n");
    } else {
        $h = fopen(fichier($salon), 'r+');
        if ($h === false || !ftruncate($h, $s['fin']) || fseek($h, $s['fin']) !== 0) {
            throw new RuntimeException('salon impossible à écrire');
        }
        try {
            ecrire($h, $debut);
            ecrire($h, $envelope);
            ecrire($h, "}\n");
            assurer($h);
        } catch (Throwable $e) {
            ftruncate($h, $s['fin']);
            throw $e;
        }
        fclose($h);
    }
    return [201, ['id' => $id, 'generation' => $generation]];
}

/** Le dépôt que porte la requête, son site et son enveloppe ; rien si elle n'a pas de corps. Un autre corps se refuse. */
function depotRecu(): ?array
{
    if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > MAX_BODY) {
        repondre(413, ['error' => 'trop gros']);
    }
    $raw = file_get_contents('php://input', false, null, 0, MAX_BODY + 1);
    if ($raw === false || strlen($raw) > MAX_BODY) {
        repondre(413, ['error' => 'trop gros']);
    }
    if ($raw === '') {
        return null;
    }
    $body = json_decode($raw);
    unset($raw);
    $site = $body->site ?? null;
    $envelope = $body->envelope ?? null;
    if (!$body instanceof stdClass || !is_string($site) || !$envelope instanceof stdClass) {
        repondre(400, ['error' => 'dépôt invalide']);
    }
    unset($body);
    return [$site, json_encode($envelope, EN_JSON)];
}

/** Crée au besoin le dossier des données, fermé au web. */
function preparerLeDossier(): void
{
    $dataDir = $GLOBALS['dataDir'];
    if (!is_dir($dataDir) && !@mkdir($dataDir, 0750, true) && !is_dir($dataDir)) {
        repondre(500, ['error' => 'dossier de données inaccessible']);
    }
    if (!is_file("$dataDir/.htaccess")) {
        @file_put_contents("$dataDir/.htaccess", "Require all denied\n");
    }
}

/** Une fois par jour, à une requête : ce qui a expiré quitte aussi les salons que plus personne n'ouvre. */
function passerPartout($etat): void
{
    $at = json_decode((string) stream_get_contents($etat, null, 0), true)['at'] ?? null;
    $depuis = is_string($at) ? time() - (int) strtotime($at) : JOUR;
    if ($depuis >= 0 && $depuis < JOUR) {
        return;
    }
    $salons = [];
    foreach (scandir($GLOBALS['dataDir']) ?: [] as $f) {
        if (preg_match('/^([A-Za-z0-9_-]{8,64})(?:\.depots|\.neuf)?\.jsonl$/D', $f, $m)) {
            $salons["$m[1] "] = $m[1];
        }
    }
    foreach ($salons as $salon) {
        try {
            lireSalon($salon);
        } catch (Throwable $e) {
            error_log("$salon : $e");
        }
    }
    ftruncate($etat, 0);
    rewind($etat);
    fwrite($etat, json_encode(['at' => gmdate('Y-m-d\TH:i:s\Z')]) . "\n");
    fflush($etat);
}

/** Fait `$f` sous le verrou du dossier, après le passage du jour. */
function seul(callable $f): mixed
{
    $etat = fopen("{$GLOBALS['dataDir']}/relais.etat.jsonl", 'c+');
    if ($etat === false || !flock($etat, LOCK_EX)) {
        throw new RuntimeException('verrou impossible');
    }
    try {
        passerPartout($etat);
        return $f();
    } finally {
        flock($etat, LOCK_UN);
        fclose($etat);
    }
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'OPTIONS') {
    repondre(204, []);
}

$salon = salonDemande();
if ($salon === null) {
    repondre(404, ['error' => 'introuvable']);
}
if (!preg_match(SALON, $salon)) {
    repondre(400, ['error' => 'salon invalide']);
}

// Ni lire ni effacer sans fermer ne crée rien : sans aucun dépôt rangé, il n'y a ni verrou à prendre, ni salon à passer.
$range = fn(): bool => is_dir($dataDir) && glob("$dataDir/*.jsonl");

if ($method === 'DELETE') {
    $depot = depotRecu();
    if ($depot === null) {
        repondre(...($range() ? seul(fn() => effacer($salon)) : [200, ['latest' => 0]]));
    }
    preparerLeDossier();
    repondre(...seul(fn() => fermer($salon, ...$depot)));
}

if ($method === 'GET') {
    $site = is_string($_GET['site'] ?? null) ? $_GET['site'] : '';
    $after = preg_match('/^\d+$/D', (string) ($_GET['after'] ?? '')) ? (int) $_GET['after'] : 0;
    $s = $range() ? seul(fn() => lireSalon($salon)) : null;
    if ($s === null) {
        repondre(200, ['latest' => 0, 'records' => []]);
    }
    // Le verrou est rendu : le fichier ouvert reste celui qui a été lu, même si un autre prend sa place.
    entetes(200);
    $oldest = $s['depots'] ? ['oldest' => $s['depots'][0]['id']] : [];
    echo substr(json_encode(['generation' => $s['generation'], ...$oldest, 'latest' => $s['latest']], EN_JSON), 0, -1), ',"records":[';
    $virgule = '';
    foreach ($s['depots'] as $d) {
        if ($d['id'] > $after && $d['site'] !== $site) {
            echo $virgule, '{"id":', $d['id'], ENVELOPPE;
            echo stream_get_contents($s['h'], $d['taille'], $d['debut']);
            echo '}';
            $virgule = ',';
        }
    }
    echo ']}';
    exit;
}

if ($method === 'POST') {
    $depot = depotRecu() ?? repondre(400, ['error' => 'dépôt invalide']);
    preparerLeDossier();
    repondre(...seul(fn() => deposer($salon, ...$depot)));
}

repondre(405, ['error' => 'méthode']);
