import { describe, expect, it } from 'vitest';
import { decodeActivity, decodeVisual, encodeActivity, encodeVisual, HandsPlayer, Playout, WINDOW_MS, WindowCounter } from './protocol';

const signal = (keyboard: number, pointer: number, clicks: number) =>
  ({ keyboardSequence: keyboard, pointerSequence: pointer, pointerClickSequence: clicks, recentKind: 'none' as const });

describe('live typing protocol', () => {
  it('counts input per window and ignores counter resets', () => {
    const counter = new WindowCounter();
    counter.add(signal(10, 5, 1), signal(13, 9, 2));
    counter.add(signal(13, 9, 2), signal(14, 9, 2));
    expect(counter.take()).toEqual({ keyboard: 4, pointer: 4, clicks: 1 });
    expect(counter.take()).toEqual({ keyboard: 0, pointer: 0, clicks: 0 });
    counter.add(signal(900, 900, 900), signal(2, 2, 2)); // the app restarted
    expect(counter.take()).toEqual({ keyboard: 0, pointer: 0, clicks: 0 });
  });

  it('round-trips activity and visual codes that fit the 4-bit native fields', () => {
    expect(decodeActivity(encodeActivity('meeting'))).toBe('meeting');
    expect(decodeVisual(encodeVisual('ai'))).toBe('ai');
    expect(decodeActivity(15)).toBeUndefined();
  });

  it('plays windows in order a steady buffer after arrival and drops replays', () => {
    const playout = new Playout();
    const first = playout.accept(1, WINDOW_MS + 40)!;
    expect(first - (WINDOW_MS + 40)).toBe(400);
    const second = playout.accept(2, 2 * WINDOW_MS + 45)!;
    expect(second - first).toBe(WINDOW_MS);
    expect(playout.accept(2, 2 * WINDOW_MS + 46)).toBeUndefined();
    expect(playout.accept(1, 3 * WINDOW_MS)).toBeUndefined();
  });

  it('plays a pulse that just missed its place at once, not never', () => {
    const playout = new Playout();
    for (let window = 1; window <= 60; window++) playout.accept(window, window * WINDOW_MS + 30);
    // 400 ms slower than the rest, 150 ms past its place.
    const late = 61 * WINDOW_MS + 430;
    expect(playout.accept(61, late)).toBe(late);
    // The next is on time again, and plays after it.
    expect(playout.accept(62, 62 * WINDOW_MS + 30)).toBeGreaterThanOrEqual(late);
  });

  it('starts over from a pulse far past its place, so those after it play too', () => {
    const playout = new Playout();
    for (let window = 1; window <= 60; window++) playout.accept(window, window * WINDOW_MS + 30);
    // The sender's count and this clock moved five seconds apart, for good.
    const arrivals = [61, 62, 63, 64].map(window => window * WINDOW_MS + 5_030);
    const plays = arrivals.map((arrival, index) => playout.accept(61 + index, arrival)!);
    expect(plays[0] - arrivals[0]).toBe(400);
    expect(plays.slice(1).map((playAt, index) => playAt - plays[index])).toEqual([WINDOW_MS, WINDOW_MS, WINDOW_MS]);
  });

  it('lets go of a buffer far deeper than it needs, so pulses do not play seconds late', () => {
    const playout = new Playout();
    let arrival = 0;
    for (let window = 1; window <= 20; window++) playout.accept(window, arrival = window * WINDOW_MS + 5_030);
    // The sender's count jumps five seconds ahead: its pulses now come that much sooner for their window.
    const waits = [41, 42, 43].map(window => playout.accept(window, arrival += WINDOW_MS)! - arrival);
    expect(Math.max(...waits)).toBeLessThanOrEqual(1_000);
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(250);
  });

  it('does not hold pulses back when this clock is set back', () => {
    const playout = new Playout();
    for (let window = 1; window <= 20; window++) playout.accept(window, window * WINDOW_MS + 5_030);
    const waits = [21, 22, 23].map(window => playout.accept(window, window * WINDOW_MS + 30)! - (window * WINDOW_MS + 30));
    expect(Math.max(...waits)).toBeLessThanOrEqual(1_000);
  });

  it('plays the pulses of an older app that counts a window a pulse after its new key', () => {
    const playout = new Playout();
    let window = 28_800; // two hours of windows before the new key
    let now = 0;
    let played = 0;
    const waits: number[] = [];
    // Ten minutes of use: three seconds of typing, four of reading.
    for (let burst = 0; burst < 85; burst++) {
      for (let pulse = 0; pulse < 12; pulse++, now += WINDOW_MS) {
        const arrival = now + 40;
        const playAt = playout.accept(++window, arrival);
        if (playAt !== undefined) { played++; waits.push(playAt - arrival); }
      }
      now += 4_000;
    }
    expect(played).toBe(85 * 12);
    expect(Math.max(...waits)).toBeLessThanOrEqual(400);
  });

  it('shrinks the buffer toward the 250 ms floor on a steady network', () => {
    const playout = new Playout();
    let playAt = 0;
    for (let window = 1; window <= 60; window++) playAt = playout.accept(window, window * WINDOW_MS + 30)!;
    expect(playAt - (60 * WINDOW_MS + 30)).toBe(250);
  });

  it('spreads key presses across the window and releases the paw between them', () => {
    const player = new HandsPlayer();
    const steps = player.steps({ keyboard: 2, pointer: 0, clicks: 0 }, 1_000);
    expect(steps).toEqual([
      { atMs: 1_000, keyboard: true }, { atMs: 1_110, keyboard: false },
      { atMs: 1_125, keyboard: true }, { atMs: 1_235, keyboard: false },
    ]);
    expect(player.steps({ keyboard: 0, pointer: 0, clicks: 0 }, 1_250)).toEqual([]);
  });

  it('animates the mouse paw every four pointer events or on a click', () => {
    const player = new HandsPlayer();
    expect(player.steps({ keyboard: 0, pointer: 3, clicks: 0 }, 0)).toEqual([]);
    expect(player.steps({ keyboard: 0, pointer: 1, clicks: 0 }, 250)).toEqual([{ atMs: 250, pointer: true }, { atMs: 360, pointer: false }]);
    expect(player.steps({ keyboard: 0, pointer: 0, clicks: 1 }, 500)).toHaveLength(2);
  });

  it('shows the tense face after a burst of typing, for 1.8 s after it', () => {
    const player = new HandsPlayer();
    for (let window = 0; window < 4; window++) player.steps({ keyboard: 5, pointer: 0, clicks: 0 }, window * WINDOW_MS);
    expect(player.stressedAt(750)).toBe(true);
    expect(player.stressedUntilMs).toBe(750 + 1_800);
    expect(player.stressedAt(750 + 1_800)).toBe(false);
  });
});
