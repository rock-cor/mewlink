import { describe, expect, it, vi } from 'vitest';
import type { Pulse } from './protocol';
import { PulseSender } from './useLiveTyping';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const signal = (keyboard: number, pointer = 0, clicks = 0) =>
  ({ keyboardSequence: keyboard, pointerSequence: pointer, pointerClickSequence: clicks, recentKind: 'none' as const });

/** A sender whose first pulse (what the pup is doing) has gone. */
async function sender() {
  const sent: Array<Omit<Pulse, 'window'>> = [];
  const channel = { canSend: true, send: async (pulse: Omit<Pulse, 'window'>) => { sent.push(pulse); return true; } };
  const pulses = new PulseSender(channel, () => ({ activity: 'work', workVisual: 'code' }));
  pulses.tick();
  await Promise.resolve();
  expect(sent).toHaveLength(1);
  return { sent, channel, pulses };
}

describe('pulse sender', () => {
  it('sends on the timer what was typed since its last turn, and nothing for a quiet turn', async () => {
    const { sent, pulses } = await sender();
    pulses.input(signal(0), signal(3));
    pulses.input(signal(3), signal(5, 4));
    pulses.tick();
    expect(sent[1]).toMatchObject({ keyboard: 5, pointer: 4, clicks: 0 });
    pulses.tick();
    expect(sent).toHaveLength(2);
  });

  it('never sends because of a key press: when a pulse leaves must not say when a key was pressed', async () => {
    const { sent, pulses } = await sender();
    for (let key = 0; key < 20; key++) pulses.input(signal(key), signal(key + 1));
    expect(sent).toHaveLength(1);
    pulses.tick();
    expect(sent[1].keyboard).toBe(20);
  });

  it('keeps nothing typed while the partner cannot receive it', async () => {
    const { sent, channel, pulses } = await sender();
    channel.canSend = false;
    pulses.input(signal(0), signal(40));
    pulses.tick();
    channel.canSend = true;
    pulses.tick();
    pulses.input(signal(40), signal(41));
    pulses.tick();
    expect(sent.map(pulse => pulse.keyboard)).toEqual([0, 1]);
  });
});
