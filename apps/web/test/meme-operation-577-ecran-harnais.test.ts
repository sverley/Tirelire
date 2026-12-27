// @vitest-environment jsdom
/**
 * Harnais d'audit de #577 à l'écran, sans navigateur : la case « même opération » de l'étape des doublons, les nombres, ce que
 * dit l'écran Opérations des deux côtés, et défaire. Relevés inventés (D84). Tests du codeur, retenus.
 */
import { describe, expect, it } from 'vitest';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

const OFX = ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', '', '<OFX>', '<BANKMSGSRSV1>', '<STMTTRNRS>', '<STMTRS>', '<BANKACCTFROM>', '<ACCTID>0001', '</BANKACCTFROM>', '<BANKTRANLIST>',
  ...[['0903', 'CB EPICERIE EXEMPLE 0209'], ['0904', 'PAIEMENT EPICERIE EXEMPLE']].flatMap(([d, n]) => ['<STMTTRN>', '<TRNTYPE>OTHER', `<DTPOSTED>2026${d}`, '<TRNAMT>-54.20', `<NAME>${n}`, '</STMTTRN>']),
  '</BANKTRANLIST>', '</STMTRS>', '</STMTTRNRS>', '</BANKMSGSRSV1>', '</OFX>'].join('\r\n');
const main = () => t(document.querySelector('main'));

describe('[niveau 2] #577 · l’écran Import et l’écran Opérations', () => {
  it('la case, une seule à la fois ; les nombres ; les deux côtés se disent ; défaire', async () => {
    await ouvrirLApplication();
    expect(await cliquer('Charger l\'exemple')).toBe(true);
    await attendre(() => app.ledger.accounts.some((a) => a.name === 'Livret A'), 'l’exemple');
    app.store.upsert('accounts', { ...app.ledger.accounts.find((a) => a.id === 'acc-principal')!, accountNumber: '0001' });
    app.store.upsert('operations', { id: 'la', accountId: 'acc-principal', origin: 'imported', date: '2026-09-02', label: 'Epicerie Exemple', normalizedLabel: 'EPICERIE EXEMPLE', amount: -5420, state: 'locked' });
    app.reload();
    await allerA('Import');
    const champ = document.querySelector('main input[type=file]') as HTMLInputElement;
    Object.defineProperty(champ, 'files', { configurable: true, value: [{ name: 'r.ofx', arrayBuffer: async () => new TextEncoder().encode(OFX).slice().buffer }] });
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    await attendre(() => tous('main button').some((b) => t(b).includes('Vérifier les doublons')), 'le relevé lu');
    expect(await cliquer('Vérifier les doublons')).toBe(true);
    const cases = () => tous<HTMLInputElement>('main input[type=checkbox]');
    const memes = () => t(document.querySelector('[data-memes-operations] .v'));
    expect([cases().map((c) => c.checked), memes()]).toEqual([[false, false], '0']);
    for (const i of [0, 1, 0]) {
      cases()[i]!.click();
      await rendu();
      expect([cases().map((c) => c.checked), memes()]).toEqual([[i === 0, i === 1], '1']);
    }
    expect(main()).toContain('Même opération');
    // Le compteur « Opérations ignorées » (#837) reste à zéro ; rien d'autre ne parle d'écarter.
    expect(main()).toMatch(/0\s*Opérations ignorées/);
    expect(main().replace('Opérations ignorées', '')).not.toMatch(/ne s’importe pas|ignorée|écartée/);
    expect(await cliquer('Importer 2')).toBe(true);
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    expect(t(document.querySelector('[data-rapprochees]'))).toMatch(/déjà là\s*1$/);

    const ligne = projet().operations.find((o) => o.label === 'CB EPICERIE EXEMPLE 0209')!;
    expect(ligne).toMatchObject({ resumedOperationId: 'la', state: 'locked' });
    await allerA('Opérations');
    await rendu();
    const filtre = tous<HTMLSelectElement>('main select').find((x) => [...x.options].some((o) => o.value === 'all'))!;
    await saisir(filtre, 'all');
    filtre.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(main()).toContain('rapprochée de l’opération importée « Epicerie Exemple » du');
    expect(main()).toMatch(/écart nul/);
    expect(main()).toMatch(/rapprochée de « CB EPICERIE EXEMPLE 0209 » du [^,]*, ne compte plus/);
    const ouvrir = tous('main button').find((b) => t(b).includes('CB EPICERIE EXEMPLE 0209') && t(b).includes('rapprochée de'))!;
    await presser(ouvrir);
    expect(await cliquer('Défaire le rapprochement')).toBe(true);
    await rendu();
    expect(projet().operations.find((o) => o.id === ligne.id)!.resumedOperationId).toBeUndefined();
    expect(projet().operations.find((o) => o.id === 'la')!.state).toBe('locked');
    expect(main()).not.toContain('rapprochée de l’opération importée');
  });
});
