/**
 * Le rappel de sauvegarde (C5, #41). Sans serveur, rien ne garde de copie des données hors des
 * appareils : l'application rappelle d'en enregistrer une, au rythme de la période budgétaire (D02),
 * celui de l'usage projeté — un import par mois.
 *
 * Une synchronisation n'en dispense pas : elle se date à part, et n'entre pas ici.
 */
import { CLE_ATTENTE } from './banque-attente.js';
import { addDays, diffDays, minDate } from './dates.js';
import { uuidv7 } from './ids.js';
import type { ISODate, Ledger, Settings } from './model.js';
import { budgetPeriodContaining, nextPeriod } from './periods.js';
import { EXTRA_ROWS_TABLE, HLC_COLUMN, LEDGER_KEYS, TABLES } from './schema.js';
import type { InstanceState, LedgerStore } from './store.js';

/**
 * Une marque de l'état des données : elle change à chaque écriture qui touche le fichier, locale ou
 * reçue d'une autre instance, et deux états identiques ont la même. Chaque écriture date sa ligne
 * d'une horloge qui n'a jamais servi (D58) : l'ensemble des couples (ligne, horloge) dit l'état sans
 * lire les valeurs. Vide tant que personne n'a rien écrit — le compte principal par défaut n'a pas
 * d'horloge (D40). Elle ne lit que le fichier : rien de l'instance n'y entre.
 */
export function marqueDesDonnees(store: LedgerStore): string {
  // Le même ordre pour toutes les versions : celle qui range à part ce qu'elle ne comprend pas (D100) a la même marque.
  const lignes: string[] = [];
  const lire = (table: string, cle: string, depuis: string) => {
    for (const r of store.query(`SELECT ${table} AS t, ${cle} AS c, ${HLC_COLUMN} AS h FROM ${depuis} WHERE ${HLC_COLUMN} <> ''`)) lignes.push(`${String(r['t'])}\u0000${String(r['c'])}\u0000${String(r['h'])}\u0001`);
  };
  for (const t of Object.values(TABLES)) lire(`'${t.name}'`, 'id', t.name);
  lire(`'settings'`, 'key', 'settings');
  lire('"table"', 'id', EXTRA_ROWS_TABLE);
  lignes.sort();
  const n = lignes.length;
  let a = 0x811c9dc5;
  let b = 0x9747b28c;
  for (const s of lignes)
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
    }
  return n ? `${n}.${a.toString(16)}.${b.toString(16)}` : '';
}

/** La dernière sauvegarde de cette instance : son jour, et la marque des données qu'elle portait. */
export interface DerniereSauvegarde {
  date: ISODate;
  /** `marqueDesDonnees` au moment de l'enregistrement. */
  marque: string;
}

/**
 * Le même jour, une période budgétaire plus tard : la même place dans la période suivante, ou son
 * dernier jour si elle est plus courte. `debutPeriode = 1` redonne le mois calendaire.
 */
export function unePeriodeApres(date: ISODate, debutPeriode: number): ISODate {
  const p = budgetPeriodContaining(date, debutPeriode);
  const n = nextPeriod(p, debutPeriode);
  return minDate(addDays(n.start, diffDays(p.start, date)), n.end);
}

/**
 * Faut-il rappeler d'enregistrer une copie ? Jamais sauvegardé : dès qu'il y a des données. Après une
 * sauvegarde : quand les données ont changé depuis, et qu'elle date de plus d'une période budgétaire.
 *
 * `marque` est celle des données d'aujourd'hui, vide tant que rien n'a été saisi.
 */
export function sauvegardeARappeler(o: { derniere: DerniereSauvegarde | undefined; marque: string; aujourdhui: ISODate; debutPeriode: number }): boolean {
  if (!o.marque) return false;
  if (!o.derniere) return true;
  if (o.derniere.marque === o.marque) return false;
  return o.aujourdhui > unePeriodeApres(o.derniere.date, o.debutPeriode);
}

/** Pourquoi rappeler d'enregistrer une copie : aucune n'a encore été faite, ou les données ont changé depuis une copie trop ancienne. */
export type RaisonDuRappel = 'jamais' | 'changees';

/** La raison du rappel, telle que le signal de l'accueil et la ligne de commande la disent. */
export const TEXTE_DU_RAPPEL: Record<RaisonDuRappel, string> = {
  jamais: 'Vous n’en avez encore enregistré aucune copie.',
  changees: 'Elles ont changé depuis votre dernière copie, qui date de plus d’une période budgétaire.',
};

/** La raison de rappeler, ou rien s'il n'y a rien à rappeler (`sauvegardeARappeler`). */
export function raisonDuRappel(o: Parameters<typeof sauvegardeARappeler>[0]): RaisonDuRappel | undefined {
  if (!sauvegardeARappeler(o)) return undefined;
  return o.derniere ? 'changees' : 'jamais';
}

/**
 * Le nom du fichier d'une copie, à la date de lecture de qui la fait : `tirelire-<AAAA-MM-JJ>.sqlite`. Quand
 * l'application tient plusieurs jeux de données, celui du jeu (`jeu`) s'y ajoute, sans ce qu'un nom de fichier
 * n'admet pas (#299) : `tirelire-<jeu>-<AAAA-MM-JJ>.sqlite`.
 */
export function nomDeLaCopie(asOf: ISODate, jeu = ''): string {
  // Ce que Windows, macOS, Linux ou Android refuse, et ce qui ne se voit pas.
  const net = [...jeu.replace(/[<>:"/\\|?*\p{C}]+/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, 50).join('').replace(/^[. ]+|[. ]+$/g, '');
  return `tirelire-${net ? `${net}-` : ''}${asOf}.sqlite`;
}

// ---------------------------------------------------------------------------
// Les dates de la dernière sauvegarde et de la dernière synchronisation (C5, #41, #561)
// ---------------------------------------------------------------------------
//
// Elles décrivent une instance, pas les données : elles restent à côté du fichier, avec son identité et
// ses curseurs de relais, et ne voyagent ni par la synchronisation ni dans le fichier (D58). Un fichier
// sauvegardé puis ouvert ailleurs y donne « jamais » pour les deux.
//
// Seul un essai qui aboutit se date : une sauvegarde est un fichier des données remis à l'utilisateur ;
// une synchronisation, un échange avec une autre instance qui a abouti — pour le relais, un aller-retour
// dont le dépôt a été accepté ; pour un paquet, sa réception.

/** Clés, dans l'état de l'instance, de ses deux dates. */
const CLE_SAUVEGARDE = 'derniere_sauvegarde';
const CLE_SYNCHRONISATION = 'derniere_synchronisation';
/** Clé, dans l'état de l'instance, du dernier dépôt retiré du relais. */
export const CLE_RELAIS_RETIRE = 'relay_pulled_after';
/** Clé, dans l'état de l'instance, de ce que ses dépôts ont déjà porté au relais. */
export const CLE_RELAIS_DEPOSE = 'relay_pushed';
/** Clé, dans l'état de l'instance, de la demande qu'elle a à déposer ou dont elle attend la réponse (#741, `depots.ts`). */
export const CLE_RELAIS_DEMANDE = 'relay_request';
/** Clé, dans l'état de l'instance, des demandes lues des autres et auxquelles elle doit répondre (#741). */
export const CLE_RELAIS_A_REPONDRE = 'relay_to_answer';
/** Clé, dans l'état de l'instance, du salon où valent les quatre clés ci-dessus et les deux qui suivent : son adresse (#673, `salons.ts`). */
export const CLE_RELAIS_SALON = 'relay_room';
/** Clé, dans l'état de l'instance, de la génération de ce salon (#673). */
export const CLE_RELAIS_GENERATION = 'relay_generation';
/** Clé, dans l'état de l'instance, du plus grand numéro qu'elle connaît de ce salon, ses dépôts compris (#673). */
export const CLE_RELAIS_DERNIER = 'relay_latest';
/** Clé, dans l'état de l'instance, de ce qu'elle retient des autres salons où elle est allée (#673). */
export const CLE_RELAIS_AUTRES = 'relay_other_rooms';
/** Clé, dans l'état de l'instance, de la liste des membres que porte ce salon : ce qui y a été lu et déposé (#932). */
export const CLE_RELAIS_MEMBRES = 'relay_members';
/** Clé, dans l'état de l'instance, de ce que ce salon porte déjà des copies d'avant (#924) : ce qui y a été lu et déposé. */
export const CLE_RELAIS_COPIES = 'relay_copies';
/** Tout ce que l'instance retient de ses échanges par le relais. */
export const CLES_DU_RELAIS: readonly string[] = [
  CLE_RELAIS_RETIRE, CLE_RELAIS_DEPOSE, CLE_RELAIS_DEMANDE, CLE_RELAIS_A_REPONDRE, CLE_RELAIS_SALON, CLE_RELAIS_GENERATION, CLE_RELAIS_DERNIER, CLE_RELAIS_AUTRES, CLE_RELAIS_MEMBRES, CLE_RELAIS_COPIES,
];
/** La valeur de `CLE_RELAIS_DEMANDE` d'une instance qui doit demander et ne l'a pas encore fait. */
export const DEMANDE_A_FAIRE = JSON.stringify({ wanted: true });
/** Clé, dans l'état de l'instance, de l'adresse du relais dont le jeu se sert (#740). */
export const CLE_RELAIS_ADRESSE = 'relay_address';
/** Clé, dans l'état de l'instance, du choix de relier ce jeu sans relais (#31). */
export const CLE_SANS_RELAIS = 'relay_declined';
/** Clé, dans l'état de l'instance, de la clé de chiffrement du jeu de données (D100, #740). */
export const CLE_DU_JEU = 'dataset_key';
/** Clé, dans l'état de l'instance, des empreintes des clés du jeu dont elle sait qu'elles ont été remplacées (#742). */
export const CLE_CLES_REMPLACEES = 'replaced_keys';
/** Clé, dans l'état de l'instance, des anciens salons à qui elle doit encore dire que la clé a été remplacée (#742). */
export const CLE_SALONS_A_PREVENIR = 'rooms_to_notify';

/** Clé, dans l'état de l'instance, des clés que le jeu a eues avant celle d'aujourd'hui (#923, `radier.ts`) : un appareil d'un groupe les garde. */
export const CLE_CLES_GARDEES = 'former_keys';
/** Clé, dans l'état de l'instance, de ce qui la tient hors du groupe : radiée, ignorée d'une annonce, ou devant un salon fermé sans rien dire (#923). */
export const CLE_SORT_DU_GROUPE = 'group_standing';
/** Clé, dans l'état de l'instance, des membres qu'elle a fait entrer, qu'une annonce ignorait, et à qui elle doit remettre la clé (#923). */
export const CLE_REMISES = 'key_handovers';

/** Clé, dans l'état de l'instance, du secret d'où dérive son identité pour ce jeu (#932, `identite.ts`) : il ne la quitte pas. */
export const CLE_SECRET_IDENTITE = 'identity_secret';
/** Clé, dans l'état de l'instance, de la liste des membres du groupe (#932, `membres.ts`). */
export const CLE_MEMBRES = 'members';
/** Clé, dans l'état de l'instance, des auteurs inconnus dont un dépôt au relais a été passé (#932). */
export const CLE_AUTEURS_INCONNUS = 'unknown_authors';
/** Clé, dans l'état de l'instance, du dernier passage connu de chaque membre (#941). */
export const CLE_PASSAGES = 'last_seen';

/** Clé, dans l'état de l'instance, des versions qu'un assistant a remplacées (#924, `retour.ts`) : un appareil les garde 90 jours. */
export const CLE_COPIE = 'replaced_versions';
/** Clé, dans l'état de l'instance, de ce qui manque ici pour lire ce que des assistants ont écrit (#924). */
export const CLE_ASSISTANTS_EN_ATTENTE = 'waiting_assistants';

/** Clé, dans l'état de l'instance, de l'invitation en cours qu'elle a faite, et de la précédente (#933, `entree.ts`). */
export const CLE_INVITATION = 'entry_invitation';
/** Clé, dans l'état de l'instance, des réponses données à qui demandait à entrer, et pas encore remises (#933). */
export const CLE_REPONSES_A_REMETTRE = 'entry_replies';
/** Clé, dans l'état de l'instance, de la demande par laquelle elle attend d'entrer dans un groupe (#933). */
export const CLE_DEMANDE_ENTREE = 'entry_request';
/** Clé, dans l'état de l'instance, du secret de l'identité neuve avec laquelle elle demande à entrer : la sienne à l'accueil, pas avant (#933). */
export const CLE_SECRET_DEMANDE = 'requested_identity_secret';
/** Clé, dans l'état de l'instance, de l'`id` sous lequel elle se sait radiée, par un refus (#933). */
export const CLE_IDENTITE_RADIEE = 'removed_identity';
/** Clé, dans l'état de l'instance, du jeu qui était ouvert quand une demande d'entrer a ajouté celui-ci à l'application : refusée ou annulée, il se rouvre, et celui-ci s'en va (#925). */
export const CLE_JEU_D_AVANT = 'dataset_before_entry';
/** Clé, dans l'état de l'instance, de l'entrée par une passkey qu'elle a commencée (#944, `entree-passkey.ts`) : interrompue, elle se reprend sous la même identité. */
export const CLE_ENTREE_PASSKEY = 'passkey_entry';
/** Clé, dans l'état de l'instance, du secret de l'identité neuve avec laquelle elle entre par une passkey : pas celui de la passkey (#944). */
export const CLE_SECRET_ENTREE_PASSKEY = 'passkey_entry_identity_secret';
/** Ce qui ne vaut que pour cette instance et cette fois : une invitation, une demande d'entrée, leurs réponses (#933), une entrée par une passkey (#944). */
export const CLES_DE_L_ENTREE: readonly string[] = [CLE_INVITATION, CLE_REPONSES_A_REMETTRE, CLE_DEMANDE_ENTREE, CLE_SECRET_DEMANDE, CLE_JEU_D_AVANT, CLE_ENTREE_PASSKEY, CLE_SECRET_ENTREE_PASSKEY];

/** Clé, dans l'état de l'instance, du trousseau de chaque passkey tel qu'elle le garde (#944, `trousseau.ts`) : fermé, avec le salon où le redéposer. */
export const CLE_TROUSSEAU = 'passkey_keyrings';

/** Clé, dans l'état de l'instance, des `id` qu'ont dans ce jeu les passkeys qui ont ouvert l'application ici, chacun sous la marque de sa protection (#927). */
export const CLE_PASSKEYS_D_ICI = 'own_passkeys';
/** Clé, dans l'état de l'instance, des membres du groupe dont l'arrivée n'est plus à dire ici (#927, `annonces.ts`). */
export const CLE_ARRIVEES_VUES = 'seen_arrivals';

/** Clé, dans l'état de l'instance, de ce que l'application a encore à dire d'une reprise (#818, `format-11.ts`). */
export const CLE_REPRISE = 'taken_over';

/** Par où la synchronisation s'est faite. */
export type Moyen = 'direct' | 'relais' | 'paquet';

export interface DerniereSynchronisation {
  date: ISODate;
  moyen: Moyen;
}

const MOYENS: Moyen[] = ['direct', 'relais', 'paquet'];

/** Ce qui rend ce qu'une instance garde à côté du fichier : son dépôt ouvert, ou l'état gardé d'un jeu fermé (#299). */
export type EtatLocal = Pick<LedgerStore, 'getLocal'>;

function lireLocal(store: EtatLocal, cle: string): Record<string, unknown> | undefined {
  try {
    const v = JSON.parse(store.getLocal(cle) ?? '') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

const estJour = (v: unknown): v is ISODate => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** La dernière sauvegarde de cette instance ; rien : jamais. */
export function lireSauvegarde(store: EtatLocal): DerniereSauvegarde | undefined {
  const v = lireLocal(store, CLE_SAUVEGARDE);
  return v && estJour(v['date']) && typeof v['marque'] === 'string' ? { date: v['date'], marque: v['marque'] } : undefined;
}

/** La dernière synchronisation de cette instance ; rien : jamais. */
export function lireSynchronisation(store: EtatLocal): DerniereSynchronisation | undefined {
  const v = lireLocal(store, CLE_SYNCHRONISATION);
  return v && estJour(v['date']) && MOYENS.includes(v['moyen'] as Moyen) ? { date: v['date'], moyen: v['moyen'] as Moyen } : undefined;
}

export function noterSauvegarde(store: LedgerStore, s: DerniereSauvegarde): void {
  store.setLocal(CLE_SAUVEGARDE, JSON.stringify(s));
}

export function noterSynchronisation(store: LedgerStore, s: DerniereSynchronisation): void {
  store.setLocal(CLE_SYNCHRONISATION, JSON.stringify(s));
}

// ---------------------------------------------------------------------------
// Remplacer les données (D58, #561)
// ---------------------------------------------------------------------------

/** L'identité d'une instance neuve : 12 hexadécimaux tirés au sort. */
export function newSiteId(): string {
  return uuidv7().slice(-12);
}

/**
 * L'instance qui prend la suite quand les données sont remplacées, une restauration comprise (D58, #741) :
 * une nouvelle, d'identité `siteId`. Sous l'ancienne, elle passerait, dès sa première écriture, pour avoir
 * tout ce que l'ancienne a écrit, même ce que le fichier restauré n'a pas. Ce qu'elle sait se déduit
 * des lignes à l'ouverture ; ses écritures suivent toutes celles que cet appareil a faites (`lastHlc`).
 *
 * De l'ancienne, elle garde ce qui vaut encore : le nom de l'appareil, sa dernière synchronisation, la clé
 * du jeu (#740), l'identité et la liste du groupe (#932), l'adresse du relais et les instances rencontrées. Le relais se relit et se redépose depuis
 * le début, et ce que le fichier restauré n'a pas s'y demande. La dernière sauvegarde ne valait que pour
 * l'état qu'elle a copié : elle redevient « jamais » ; l'invitation et la demande d'entrée en cours s'oublient (#933) ; ce qu'une reprise avait à dire (#818), que pour les données
 * remplacées, comme ce que la banque annonçait pour leurs comptes (#1099). L'état nomme encore son jeu de données : ouvert sur un
 * autre, le dépôt en oublie le reste des échanges (D100, #671).
 */
export function instanceApresRemplacement(instance: InstanceState, siteId: string = newSiteId()): InstanceState {
  const { [CLE_SAUVEGARDE]: _copie, [CLE_REPRISE]: _reprise, [CLE_ATTENTE]: _attente, ...local } = instance.local ?? {};
  for (const cle of [...CLES_DU_RELAIS, ...CLES_DE_L_ENTREE]) delete local[cle];
  if (local[CLE_DU_JEU]) local[CLE_RELAIS_DEMANDE] = DEMANDE_A_FAIRE;
  return {
    siteId,
    ...(instance.dataset ? { dataset: instance.dataset } : {}),
    ...(instance.lastHlc ? { lastHlc: instance.lastHlc } : {}),
    ...(instance.peers ? { peers: instance.peers } : {}),
    local,
  };
}

/**
 * Écrit un projet complet — l'exemple — dans un dépôt neuf.
 *
 * Les tables sont parcourues depuis `LEDGER_KEYS`, jamais énumérées à la main : la liste écrite à la main
 * avait oublié les besoins (D28), et charger l'exemple donnait des tirelires vides, donc un plan sans une
 * seule ligne. Une table ajoutée au modèle est reprise ici d'office. Les réglages suivent le même principe,
 * à une exception près : `siteId` désigne l'instance (D58) et n'appartient pas au projet recopié.
 */
export function ecrireLeProjet(store: LedgerStore, l: Ledger): void {
  for (const key of LEDGER_KEYS) for (const row of l[key]) store.upsert(key, row as never);
  for (const key of Object.keys(l.settings) as Array<keyof Settings>) if (key !== 'siteId') store.setSetting(key, l.settings[key]);
}

/**
 * Tirelire est en bêta tant que sa version est `v0.x` (#277) : le format du fichier peut changer à
 * la version suivante, qui ouvre le fichier de celle d'avant (#818) ; une version plus lointaine peut le refuser, en
 * le disant (D30, D91). L'application et la
 * ligne de commande le disent. `v1`, qui fige le format, fera tomber ce drapeau.
 */
export const BETA = true;
