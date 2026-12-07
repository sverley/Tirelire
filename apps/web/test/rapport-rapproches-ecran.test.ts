// @vitest-environment jsdom
/**
 * Tests de #510 : sur l'écran Import, à l'étape « Import terminé », le bouton « Détails » de la ligne des flux
 * rapprochés d'office et la liste qu'il montre. Relevés inventés (D84).
 */
import { describe, expect, it } from 'vitest';
import { alive } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, t, tous } from './ecran';

const NUMERO = '00011111111';

function ofx(ops: string[][]): string {
  const lignes = ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', 'SECURITY:NONE', 'ENCODING:USASCII', 'CHARSET:1252', 'COMPRESSION:NONE', 'OLDFILEUID:NONE', 'NEWFILEUID:NONE', '', '<OFX>', '<BANKMSGSRSV1>', '<STMTTRNRS>', '<STMTRS>', '<BANKACCTFROM>', `<ACCTID>${NUMERO}`, '</BANKACCTFROM>', '<BANKTRANLIST>'];
  for (const [date, montant, nom] of ops) lignes.push('<STMTTRN>', '<TRNTYPE>OTHER', `<DTPOSTED>${date}`, `<TRNAMT>${montant}`, `<FITID>F${date}${montant}`, `<NAME>${nom}`, '</STMTTRN>');
  lignes.push('</BANKTRANLIST>', '</STMTRS>', '</STMTTRNRS>', '</BANKMSGSRSV1>', '</OFX>');
  return lignes.join('\r\n');
}

async function importer(contenu: string, nb: number) {
  await allerA('Import');
  const champ = document.querySelector('main input[type="file"]') as HTMLInputElement;
  const octets = new TextEncoder().encode(contenu);
  Object.defineProperty(champ, 'files', { configurable: true, value: [{ name: 'releve.ofx', arrayBuffer: async () => octets.buffer.slice(octets.byteOffset, octets.byteOffset + octets.byteLength) }] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => tous('main button').some((b) => /Vérifier les doublons/.test(t(b))), 'la lecture du fichier');
  await cliquer('Vérifier les doublons');
  await cliquer(`Importer ${nb} opération${nb > 1 ? 's' : ''}`);
  await attendre(() => t(document.querySelector('main')).includes('Import terminé'), '« Import terminé »');
}

const ligne = () => tous('main .row').find((r) => t(r).includes('rapprochés automatiquement'))!;
const bouton = () => ligne().querySelector<HTMLButtonElement>('button');
const liste = () => document.querySelector('main [data-liste-rapproches]');

describe('#510 · le rapport d’import et « Détails »', () => {
  it('[niveau 4] points 1 à 3 : bouton si un rapprochement d’office, liste repliée d’abord, ouverte puis masquée, une entrée par opération', async () => {
    await ouvrirLApplication();
    expect(await cliquer('Charger l\'exemple')).toBe(true);
    await attendre(() => alive(app.ledger.accounts).some((a) => a.name === 'Livret A'), 'l’exemple');
    const principal = alive(app.ledger.accounts).find((a) => a.id === 'acc-principal')!;
    app.store.upsert('accounts', { ...principal, accountNumber: NUMERO });
    app.store.upsert('plannedFlows', {
      id: 'flux-streaming', name: 'Abonnement streaming', kind: 'fixedCharge', accountId: 'acc-principal', amount: -1500, dateWindowDays: 5,
      periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-05' }, labelPattern: 'STREAMING',
    });
    app.reload();

    await importer(ofx([['20261006000000', '-15.00', 'PRLV STREAMING VIDEO'], ['20261007000000', '-24.90', 'CARTE LIBRAIRIE']]), 2);
    expect(t(ligne())).toContain('1');
    expect(bouton(), 'un rapprochement d’office : un bouton').toBeTruthy();
    expect(t(bouton())).toBe('Détails');
    expect(liste(), 'repliée d’abord').toBeNull();
    expect(t(document.querySelector('main'))).not.toContain('PRLV STREAMING VIDEO');
    bouton()!.click();
    await attendre(() => !!liste(), 'la liste');
    const entrees = tous('li', liste()!);
    expect(entrees).toHaveLength(1);
    const texte = t(entrees[0]);
    expect(texte).toContain('PRLV STREAMING VIDEO');
    expect(texte).toContain('Abonnement streaming');
    expect(texte).toMatch(/15,00/);
    expect(texte).toMatch(/6 oct|06\/10|6\/10/i);
    expect(texte).toMatch(/5 oct|05\/10|5\/10/i);
    bouton()!.click();
    await attendre(() => !liste(), 'la liste masquée');

    await cliquer('Importer un autre fichier');
    await importer(ofx([['20261009000000', '-10.00', 'CARTE KIOSQUE']]), 1);
    expect(t(ligne())).toContain('0');
    expect(bouton(), 'aucun rapprochement : pas de bouton').toBeNull();
  });
});
