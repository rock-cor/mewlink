import { describe, expect, it, vi } from 'vitest';
import type { Pulse } from './protocol';
import { PulseSender } from './useLiveTyping';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const signal = (keyboard: number, pointer = 0, clicks = 0) =>
  ({ keyboardSequence: keyboard, pointerSequence: pointer, pointerClickSequence: clicks, recentKind: 'none' as const });

/** A sender whose first pulse (what the pup is doing) has gone, at 1000. */
async function sender() {
  const sent: Array<Omit<Pulse, 'window'> & { at: number }> = [];
  const clock = { now: 1_000 };
  const channel = { canSend: true, send: async (pulse: Omit<Pulse, 'window'>) => { sent.push({ ...pulse, at: clock.now }); return true; } };
  const pulses = new PulseSender(channel, () => ({ activity: 'work', workVisual: 'code' }), () => clock.now);
  pulses.tick();
  await Promise.resolve();
  expect(sent).toHaveLength(1);
  return { sent, channel, clock, pulses };
}

describe('pulse sender', () => {
  it('sends a window on the timer, with what was typed in it, and nothing for an empty one', async () => {
    const { sent, clock, pulses } = await sender();
    clock.now = 1_100;
    pulses.input(signal(0), signal(3));
    clock.now = 1_200;
    pulses.input(signal(3), signal(5, 4));
    expect(sent).toHaveLength(1);
    clock.now = 1_250;
    pulses.tick();
    expect(sent[1]).toMatchObject({ keyboard: 5, pointer: 4, clicks: 0 });
    clock.now = 1_500;
    pulses.tick();
    expect(sent).toHaveLength(2);
  });

  it('sends a window that is over on the next input when the timer is slow (the pets are out of sight)', async () => {
    const { sent, clock, pulses } = await sender();
    // Input comes every 250 ms; the timer once a second, between two of them.
    for (let step = 1; step <= 8; step++) {
      clock.now += 250;
      pulses.input(signal(step - 1), signal(step));
      if (step % 4 === 0) { clock.now += 235; pulses.tick(); clock.now -= 235; }
    }
    expect(sent.slice(1).map(pulse => pulse.keyboard)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(sent.slice(1).map(pulse => pulse.at)).toEqual([1_250, 1_500, 1_750, 2_000, 2_250, 2_500, 2_750, 3_000]);
  });

  it('sends the first key after a quiet spell at once, and the rest of that window once, with the timer', async () => {
    const { sent, clock, pulses } = await sender();
    clock.now = 5_010;
    pulses.input(signal(0), signal(1));
    expect(sent[1]).toMatchObject({ keyboard: 1, at: 5_010 });
    clock.now = 5_026;
    pulses.input(signal(1), signal(3));
    // The timer comes 40 ms into the window, then 250 ms later.
    clock.now = 5_050;
    pulses.tick();
    expect(sent).toHaveLength(2);
    clock.now = 5_300;
    pulses.tick();
    expect(sent[2]).toMatchObject({ keyboard: 2, at: 5_300 });
    // A timer five milliseconds early is still that window's.
    clock.now = 5_420;
    pulses.input(signal(3), signal(4));
    clock.now = 5_545;
    pulses.tick();
    expect(sent[3]).toMatchObject({ keyboard: 1, at: 5_545 });
  });

  it('keeps nothing typed while the partner cannot receive it', async () => {
    const { sent, channel, clock, pulses } = await sender();
    channel.canSend = false;
    clock.now = 2_000;
    pulses.input(signal(0), signal(40));
    pulses.tick();
    channel.canSend = true;
    clock.now = 2_250;
    pulses.tick();
    pulses.input(signal(40), signal(41));
    expect(sent).toHaveLength(2);
    expect(sent[1].keyboard).toBe(1);
  });
});
