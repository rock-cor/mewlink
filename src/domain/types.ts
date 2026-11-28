export const activityKinds = ['work', 'meeting', 'leisure', 'idle', 'rest'] as const;
export type ActivityKind = (typeof activityKinds)[number];
/** Names older versions sent for an activity. Events are checked on arrival (crypto/events.ts), so nothing else gets here. */
export function normalizeActivity(category: string): ActivityKind {
  if (category === 'coding' || category === 'reading' || category === 'browsing') return 'work';
  if (category === 'video') return 'leisure';
  return (activityKinds as readonly string[]).includes(category) ? category as ActivityKind : 'rest';
}
/**
 * What a pup's sprite shows: its activity, or, resting at a mealtime of its own
 * clock, a meal (pet/meal.ts); away for a while in the daytime between meals, a workout (pet/workout.ts).
 */
export type ShownActivity = ActivityKind | 'meal' | 'workout';
export const workVisuals = ['code', 'document', 'web', 'ai', 'mewlink'] as const;
export type WorkVisual = (typeof workVisuals)[number];
export const interactionKinds = ['water', 'hug'] as const;
export type InteractionKind = (typeof interactionKinds)[number];
export const cupStyles = ['ceramic', 'tumbler', 'bottle'] as const;
export type CupStyle = (typeof cupStyles)[number];
export const blanketStyles = ['blush', 'night', 'mint'] as const;
export type BlanketStyle = (typeof blanketStyles)[number];
export const petSkins = ['cream', 'peach', 'mint', 'sky', 'lavender', 'luka', 'sixtySix', 'shell'] as const;
export type PetSkin = (typeof petSkins)[number];
export const statisticsVisibilities = ['private', 'partner'] as const;
export type StatisticsVisibility = (typeof statisticsVisibilities)[number];

export interface ActivitySegment {
  category: ActivityKind; startedAt: string; endedAt: string; workVisual?: WorkVisual;
  /** Today's busyness, 0..1 in 0.05 steps (see statistics/growth); older versions omit it. */
  growth?: number;
  /** A running pomodoro (see pomodoro/pomodoro); absent when none. */
  pomodoro?: { id: string; startedAt: string; durationMs: number };
  /** A video or music playing: the speaker on the desk bounces. Absent when quiet (and from older versions). */
  audio?: boolean;
  /** Resting at a mealtime of the sender's own clock: its pup eats (pet/meal.ts). Absent otherwise. */
  meal?: boolean;
  /** Away for a while in the daytime of the sender's own clock, between meals: its pup works out (pet/workout.ts). Absent otherwise (and from older versions). */
  workout?: boolean;
}
// Relative milliseconds, key presses, pointer events, clicks, activity, work screen.
// Counts and categories only: never key values, titles, URLs or coordinates.
export type OperationPoint = [number, number, number, number, number, number];
export interface OperationBatch { format: 1; startedAt: string; points: OperationPoint[] }
export interface InteractionPayload { action: InteractionKind; cupStyle?: CupStyle; blanketStyle?: BlanketStyle; phraseId?: string }
export interface PetSkinPayload { skin: PetSkin }
export interface CupConsumedPayload { cupEventId: string }
export interface StatisticsSnapshot {
  input: { keyboard: number; pointer: number };
  workVisual: Record<WorkVisual, number>;
  activity: { work: number; meeting: number; idle: number };
  bars: Array<{ label: string; keyboard: number; pointer: number }>;
  /** Pomodoros run to the end; older versions omit it. */
  pomodoros?: number;
}
export interface StatisticsPayload {
  visibility: StatisticsVisibility;
  generatedAt: string;
  snapshots?: { day: StatisticsSnapshot; week: StatisticsSnapshot; month: StatisticsSnapshot };
}
export interface PlainEvent {
  id: string; version: 1; relationshipId: string; senderDeviceId: string; createdAt: string;
  senderUtcOffsetMinutes?: number;
  kind: 'activity.segment' | 'interaction' | 'profile.skin' | 'statistics.snapshot' | 'cup.consumed' | 'operation.batch';
  payload: ActivitySegment | InteractionPayload | PetSkinPayload | StatisticsPayload | CupConsumedPayload | OperationBatch;
}
export interface EncryptedEnvelope {
  protocolVersion: 1 | 2; relationshipId: string; senderDeviceId: string; recipientDeviceId: string;
  keyId: string; sequence: number; nonce: string; ciphertext: string;
}
export interface StoredEvent { event: PlainEvent; direction: 'in' | 'out'; status: 'queued' | 'cached' | 'delivered'; receivedAt: string; ratchetReceipt?: string }
