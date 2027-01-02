// Harnais d'audit de #1092 · I7 : rien de privé n'entre au journal des échanges avec Enable Banking, et il reste à côté du fichier.
// Au registre (`docs/gardes.md`). Chaque réponse porte des valeurs privées inventées à toutes ses places : sous chaque champ dont la
// valeur peut se montrer, sous d'autres, et en nom de champ. Les autres règles : `banque-1092-regles-harnais.test.ts`. Tout y est inventé (D84).
import { describe, expect, it } from 'vitest';
import { bankLogText, etatLuDuProjet, exportBundleFor, instanceWithoutBanking, listBanks, openBankSession, readBanking, removeBank, requestBankAccess, type LedgerStore } from '../src/index.js';
import { accorder, BANQUE, decor, envoi, J, lire, LIRE, pendant } from './banque-1000-essai.js';
import { BanqueSimulee, CODE, op, RETOUR, type Appel } from './banque-simulee-1000.js';

const PRIVES = ['Mme Canari Zélie', 'canari.zelie@zzyx.qw', 'FR7630958217460395821746039', 'FR76 3095 8217 4603 9582 1746 039', '30958217460395821746', '-7319.46', '7319,46', '1987-06-05', 'CARTE 8264 BOULANGERIE ZZYX', 'h9f8e7d6c5b4a', 'https://zzyx.qw/?id=8264'];
const MONTRABLES = ['currency', 'cash_account_type', 'usage', 'psu_type', 'status', 'credit_debit_indicator', 'valid_until', 'maximum_consent_validity', 'error', 'country'];
const AUTRES = ['uid', 'name', 'message', 'details', 'amount', 'booking_date', 'session_id', 'continuation_key', 'url', 'iban', 'champ_inconnu'];
/** Une date ou un nombre est la forme attendue de ces deux champs, et d'eux seuls. */
const attendue = (champ: string, v: string) => (champ === 'valid_until' && /^\d{4}-\d\d-\d\d$/.test(v)) || (champ === 'maximum_consent_validity' && /^-?\d+([.,]\d+)?$/.test(v));

/** Un objet qui porte `v` partout. */
const porte = (v: string): Record<string, unknown> => ({
  ...Object.fromEntries([...MONTRABLES, ...AUTRES].filter((c) => !attendue(c, v)).map((c) => [c, v])),
  [v]: v,
  account_id: { iban: v, other: [{ identification: v, currency: v }] },
  transaction_amount: { amount: v, currency: v },
  remittance_information: [v],
});
function corps(a: Appel, secrets: string[]): Record<string, unknown> {
  const partout = [...PRIVES, ...secrets].map(porte);
  return { ...porte(`${PRIVES[0]} ${PRIVES[2]}`), accounts: partout, transactions: partout, aspsps: partout, detail: partout, autres: { booked: partout, seul: partout[0] }, aspsp: porte(PRIVES[0]!), echo: a.body ?? null };
}
/** Ni une valeur, ni un morceau : cinq caractères d'une donnée — un numéro tronqué en est un —, douze d'un secret, dont les mots d'une adresse. */
function rienDePrive(texte: string, valeurs: readonly string[], morceau = 5) {
  const bas = texte.toLowerCase();
  for (const v of valeurs.map((x) => x.toLowerCase())) {
    const n = Math.min(morceau, v.length);
    for (let i = 0; i + n <= v.length; i++) if (bas.includes(v.slice(i, i + n))) expect.fail(`« ${v.slice(i, i + n)} », de « ${v} », est au journal`);
  }
}

const DEMANDES: Array<[dit: string, chemin: RegExp, faire: (s: LedgerStore, b: BanqueSimulee) => Promise<unknown>]> = [
  ['la liste des banques', /^\/aspsps$/, (s, b) => listBanks(s, 'FR', envoi(b))],
  ['la demande d’accord', /^\/auth$/, (s, b) => requestBankAccess(s, BANQUE, envoi(b))],
  ['la lecture des opérations', /^\/accounts\//, (s, b) => lire(s, b)],
  ['le retrait', /^\/sessions\/./, (s, b) => removeBank(s, BANQUE, envoi(b))],
  ['la fin de l’accord', /^\/sessions$/, async (s, b) => {
    await requestBankAccess(s, BANQUE, envoi(b));
    return openBankSession(s, s.load(), b.retour(), envoi(b));
  }],
];

async function rienNEntre(fuite = false) {
  for (const status of [200, 422])
    for (const [dit, chemin, faire] of DEMANDES) {
      const { banque: b, a } = await decor([]);
      await accorder(a, b);
      const s = readBanking(a)!;
      let secrets: string[] = [];
      let brut = '';
      b.interception = (x) => {
        if (!chemin.test(x.chemin)) return undefined;
        const uids = [...b.sessions.values()].flatMap((y) => [...y.uids.keys()]);
        secrets = [s.key.slice(0, 64), s.appId, s.banks[0]!.sessionId, CODE, RETOUR, 'h-courant', x.jeton, ...uids, ...(x.body?.state ? [x.body.state as string] : [])];
        brut = JSON.stringify(corps(x, secrets));
        return BanqueSimulee.json(JSON.parse(brut), status);
      };
      await faire(a, b).catch(() => undefined);
      // Le témoin rouge : un journal qui garderait la réponse.
      if (fuite) {
        const [dernier, ...suite] = JSON.parse(a.getLocal('banque-journal')!) as Array<{ shape: string[] }>;
        a.setLocal('banque-journal', JSON.stringify([{ ...dernier, shape: [brut] }, ...suite]));
      }
      const note = bankLogText(a).split('\n\n').find((n) => n.includes(`· ${dit}\n`))!;
      expect(note, dit).toContain(`code ${status}`);
      expect(note.split('\n').length, dit).toBeGreaterThan(5);
      for (const texte of [bankLogText(a), a.getLocal('banque-journal')!]) {
        rienDePrive(texte, PRIVES);
        rienDePrive(texte, secrets, 12);
      }
    }
}

describe('[niveau 0] I7 · #1092 · le journal de la banque ne dit rien de privé, et reste à côté du fichier', () => {
  it('3, 4, 5, 6 · quoi que réponde le service, à chaque demande, ni donnée privée, ni opération, ni secret n’y entre', () => rienNEntre());
  it.fails('témoin rouge · une réponse gardée telle quelle au journal', () => rienNEntre(true));

  it('6 · un secret tout en lettres, redit sous un champ montrable, reste caché ; un texte libre ne dit que sa longueur', async () => {
    const { banque: b, a } = await decor([]);
    await accorder(a, b);
    await requestBankAccess(a, BANQUE, envoi(b));
    b.interception = () => BanqueSimulee.json({ error: 'ZZYX_SECRET', status: 'ZZYX_SECRET', ZZYX_SECRET: 1 }, 422);
    await openBankSession(a, a.load(), b.retour('code=ZZYX_SECRET'), envoi(b)).catch(() => undefined);
    b.interception = () => new Response('<p>Mme Canari Zélie</p>', { status: 502 });
    await listBanks(a, 'FR', envoi(b)).catch(() => undefined);
    expect(bankLogText(a)).toContain('code 502');
    rienDePrive(bankLogText(a), ['ZZYX_SECRET', 'Mme Canari Zélie']);
  });

  it('7 · hors du fichier, d’un paquet et d’un budget JSON ; « Tout effacer » et retirer tout l’emportent, même si une réponse arrive après', async () => {
    const { banque: b, a } = await decor([op(J(1), '-1.00', 'PAIN')]);
    await accorder(a, b);
    expect(a.getLocal('banque-journal')).toContain('aspsps');
    for (const sortie of [Buffer.from(a.export()).toString('latin1'), JSON.stringify(exportBundleFor(a, undefined, 'X')), JSON.stringify(etatLuDuProjet(a.load()))]) for (const x of ['banque-journal', 'la liste des banques', 'aspsps']) expect(sortie).not.toContain(x);
    expect(JSON.stringify(instanceWithoutBanking(a.instanceState()))).not.toContain('banque-journal');
    pendant(b, LIRE, () => removeBank(a, 'all', envoi(b)));
    await lire(a, b).catch(() => undefined);
    expect(readBanking(a)).toBeUndefined();
    expect([bankLogText(a), a.getLocal('banque-journal')]).toEqual(['', undefined]);
  });
});
