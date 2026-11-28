// Away for a while in the daytime, outside mealtimes, a pup is working out
// (art: rig/workout.py) instead of asleep on its cushion. Like a meal
// (pet/meal.ts), each app decides for its own pup by its own clock and says
// so with its heartbeat (ActivitySegment.workout), so TA's pup works out in
// TA's daytime.
//
// "A while": the pup goes from "back soon" to its cushion after the rest
// minutes of the settings (10 by default), or at once when the screen is
// locked; that is when the workout starts. Away longer than a workout takes,
// it rests after all. A meal comes first.

import { eating } from './meal';

/** The daytime, in minutes of the pup's own day: eight in the morning to six in the evening. */
export const DAYTIME: readonly [number, number] = [8 * 60, 18 * 60];
/** Away for longer than this, it is not working out (it went out, or it is resting). */
export const WORKOUT_LONGEST_MINUTES = 90;

/**
 * Whether a resting pup is working out at `minute` (minutes since the epoch):
 * its own clock (`utcOffsetMinutes`) is in the daytime and not at a meal, and
 * it left the computer (`leftAt`, its last input, in minutes since the epoch)
 * a workout's length ago at most.
 */
export function workingOut(minute: number, utcOffsetMinutes: number, leftAt: number | undefined) {
  if (leftAt === undefined || minute - leftAt > WORKOUT_LONGEST_MINUTES) return false;
  if (eating(minute, utcOffsetMinutes, leftAt)) return false;
  const time = ((minute + utcOffsetMinutes) % 1440 + 1440) % 1440;
  return time >= DAYTIME[0] && time < DAYTIME[1];
}
