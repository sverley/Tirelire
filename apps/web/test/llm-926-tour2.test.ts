// @vitest-environment jsdom
/** #926, second tour : la nature d'une invitation de LLM, annulée, ne passe pas à la suivante. Données inventées (D84). */
import { describe, expect, it, vi } from 'vitest';
import { currentInvitation } from '@tirelire/core';
import { app, attendre } from './ecran';
import { inviterPar, montree, ouvrir, presser } from './groupeDEssai';
import { autoriser } from './llmDEssai';
import { RELAIS } from './salonDEssai';

vi.setConfig({ testTimeout: 60_000 });

describe('[niveau 4] #926 · une invitation de LLM annulée', () => {
  it('2, 3 · « Synchroniser en direct, sans le relais » invite ensuite un appareil', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await presser('Annuler l’invitation');
    await autoriser();
    expect(currentInvitation(app.store)).toMatchObject({ kind: 'assistant' });
    await presser('Annuler l’invitation');
    await presser('Synchroniser en direct, sans le relais');
    await attendre(() => !!montree(), 'l’invitation');
    expect(currentInvitation(app.store)).toMatchObject({ status: 'waiting', kind: 'appareil' });
    // Le QR code se fait ensuite : sans l'attendre, il se dessinerait une fois le test fini.
    await attendre(() => !!document.querySelector('img[alt="QR code de l\'invitation"]'), 'le QR code');
  });
});
