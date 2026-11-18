import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActivityKind, WorkVisual } from '../domain/types';
import type { InputSignal } from '../platform/activity';
import type { LiveTicket } from '../services/relayTransport';
import { LiveChannel, type LivePhase } from './liveChannel';
import { nativeLive, type LivePort } from './native';
import { decodeActivity, decodeVisual, encodeActivity, encodeVisual, HandsPlayer, WINDOW_MS, WindowCounter, type Hands, type Pulse } from './protocol';

/** Partner pulses keep the live display for this long after the last one played. */
const LIVE_HOLD_MS = 3_000;
const restingHands: Hands = { keyboard: false, pointer: false, stressed: false };

export interface LiveTypingOptions {
  /** The preference; both partners must turn it on. */
  wanted: boolean;
  /** A verified relationship that live typing may use right now. */
  session?: { relationshipId: string; deviceId: string; partnerDeviceId: string };
  activity: ActivityKind;
  workVisual: WorkVisual;
  sendKey(): Promise<number>;
  sendOff(): Promise<void>;
  ticket(): Promise<LiveTicket>;
  syncNow(): void;
  native?: LivePort;
}

export interface LiveTyping {
  phase: LivePhase;
  /** True while partner pulses are playing. */
  active: boolean;
  hands: Hands;
  activity?: ActivityKind;
  workVisual?: WorkVisual;
  recordInput(previous: InputSignal, current: InputSignal): void;
  /** Asks the partner to fetch ratchet events now, e.g. right after sending a hug. */
  nudge(): void;
}

/** The 250 ms timer comes a little early as often as late: its turn counts from this much before the window's end. */
const TIMER_SLACK_MS = 50;

/**
 * This device's input as pulses: at most one for each 250 ms window, when it
 * had input, a changed activity, or a nudge. A window is sent by the timer
 * when it is over, or by the first input after that, whichever comes first.
 * While the pets' window is out of sight (another desktop, a full-screen app)
 * the system runs its timers once a second or less, and on the timer alone
 * the partner saw paws that moved in fits; input still arrives from the
 * native monitor as it happens. The first key after a quiet spell goes at
 * once, too.
 */
export class PulseSender {
  private readonly counter = new WindowCounter();
  private sentAt = Number.NEGATIVE_INFINITY;
  private sentActivity = -1;
  private sentVisual = -1;
  private nudgePending = false;

  constructor(
    private readonly channel: Pick<LiveChannel, 'canSend' | 'send'>,
    private readonly shown: () => { activity: ActivityKind; workVisual: WorkVisual },
    private readonly now: () => number = Date.now,
  ) {}

  input(previous: InputSignal, current: InputSignal) {
    if (!this.channel.canSend) return;
    this.counter.add(previous, current);
    if (this.now() - this.sentAt >= WINDOW_MS) this.flush();
  }

  nudge() { if (this.channel.canSend) this.nudgePending = true; }

  /** The timer's turn, every 250 ms when the system lets it. */
  tick() {
    if (this.now() - this.sentAt >= WINDOW_MS - TIMER_SLACK_MS) this.flush();
  }

  private flush() {
    const counts = this.counter.take();
    if (!this.channel.canSend) return;
    const { activity: kind, workVisual } = this.shown();
    const activity = encodeActivity(kind);
    const visual = encodeVisual(workVisual);
    const nudge = this.nudgePending;
    if (!counts.keyboard && !counts.pointer && !counts.clicks && !nudge && activity === this.sentActivity && visual === this.sentVisual) return;
    this.sentAt = this.now();
    this.nudgePending = false;
    void this.channel.send({ ...counts, activity, visual, nudge }).then(sent => {
      if (sent) { this.sentActivity = activity; this.sentVisual = visual; }
      else if (nudge) this.nudgePending = true;
    });
  }
}

export function useLiveTyping(options: LiveTypingOptions): LiveTyping {
  const [phase, setPhase] = useState<LivePhase>('off');
  const [hands, setHands] = useState<Hands>(restingHands);
  const [partner, setPartner] = useState<{ activity?: ActivityKind; workVisual?: WorkVisual }>({});
  const [active, setActive] = useState(false);
  const latest = useRef(options);
  latest.current = options;
  const sender = useRef<PulseSender | undefined>(undefined);

  const { wanted } = options;
  const relationshipId = options.session?.relationshipId;
  const deviceId = options.session?.deviceId;
  const partnerDeviceId = options.session?.partnerDeviceId;

  // Turning the switch off tells the partner to drop our key; losing the
  // connection or unpairing does not need to.
  const wasWanted = useRef(wanted);
  useEffect(() => {
    if (wasWanted.current && !wanted && relationshipId) void latest.current.sendOff().catch(() => undefined);
    wasWanted.current = wanted;
  }, [wanted, relationshipId]);

  useEffect(() => {
    if (!wanted || !relationshipId || !deviceId || !partnerDeviceId) return;
    const player = new HandsPlayer();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let current = restingHands;
    let lastPlayedAt = Number.NEGATIVE_INFINITY;
    const at = (when: number, run: () => void) => {
      const timer = setTimeout(() => { timers.delete(timer); run(); }, Math.max(0, when - Date.now()));
      timers.add(timer);
    };
    const show = (next: Partial<Hands>, when: number) => {
      current = { ...current, ...next, stressed: player.stressedAt(when) };
      setHands(current);
    };
    const live = new LiveChannel({
      relationshipId, deviceId, partnerDeviceId,
      native: latest.current.native ?? nativeLive,
      sendKey: () => latest.current.sendKey(),
      ticket: () => latest.current.ticket(),
      syncNow: () => latest.current.syncNow(),
      onPhase: setPhase,
      onPulse: (pulse: Pulse, playAt: number) => {
        at(playAt, () => {
          lastPlayedAt = Date.now();
          setActive(true);
          const activity = decodeActivity(pulse.activity);
          const workVisual = decodeVisual(pulse.visual);
          setPartner(previous => previous.activity === activity && previous.workVisual === workVisual ? previous : { activity, workVisual });
        });
        for (const step of player.steps(pulse, playAt)) {
          at(step.atMs, () => show({ ...(step.keyboard !== undefined ? { keyboard: step.keyboard } : {}), ...(step.pointer !== undefined ? { pointer: step.pointer } : {}) }, step.atMs));
        }
        if (player.stressedAt(playAt)) at(player.stressedUntilMs, () => show({}, Date.now()));
      },
    });
    const pulses = new PulseSender(live, () => latest.current);
    sender.current = pulses;
    void live.start();

    const tick = setInterval(() => {
      if (Date.now() - lastPlayedAt > LIVE_HOLD_MS) {
        setActive(false);
        if (current !== restingHands) { current = restingHands; setHands(restingHands); }
      }
      pulses.tick();
    }, WINDOW_MS);

    return () => {
      clearInterval(tick);
      for (const timer of timers) clearTimeout(timer);
      live.stop();
      sender.current = undefined;
      setActive(false);
      setHands(restingHands);
      setPartner({});
      setPhase('off');
    };
  }, [wanted, relationshipId, deviceId, partnerDeviceId]);

  const recordInput = useCallback((previous: InputSignal, current: InputSignal) => { sender.current?.input(previous, current); }, []);
  const nudge = useCallback(() => { sender.current?.nudge(); }, []);

  return { phase, active, hands, ...partner, recordInput, nudge };
}
