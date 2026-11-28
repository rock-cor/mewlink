import { describe, expect, it } from 'vitest';
import { WORKOUT_LONGEST_MINUTES, workingOut } from './workout';

// Minutes since the epoch at a UTC time of day.
const at = (hours: number, minutes = 0) => Math.floor(Date.parse('2026-11-04T00:00:00Z') / 60_000) + hours * 60 + minutes;

describe('a workout, away for a while in the daytime', () => {
  it('works out in the morning and afternoon, and not at night', () => {
    for (const [hours, minutes] of [[10, 0], [14, 0], [16, 45], [17, 15]]) expect(workingOut(at(hours, minutes), 0, at(hours, minutes) - 15)).toBe(true);
    for (const [hours, minutes] of [[6, 30], [20, 0], [23, 30], [3, 0]]) expect(workingOut(at(hours, minutes), 0, at(hours, minutes) - 15)).toBe(false);
  });

  it('eats at a mealtime instead', () => {
    for (const [hours, minutes] of [[8, 30], [12, 0], [17, 45]]) expect(workingOut(at(hours, minutes), 0, at(hours, minutes) - 15)).toBe(false);
    // Lunch is over at half past one: back to the mat if it is still away.
    expect(workingOut(at(13, 30), 0, at(13, 0))).toBe(true);
  });

  it('goes by the pup’s own time zone', () => {
    // 02:00 UTC is 10:00 in UTC+8 and 19:00 the evening before in UTC-7.
    expect(workingOut(at(2), 480, at(2) - 15)).toBe(true);
    expect(workingOut(at(2), -420, at(2) - 15)).toBe(false);
  });

  it('rests after all when it has been away longer than a workout', () => {
    expect(workingOut(at(15), 0, at(15) - WORKOUT_LONGEST_MINUTES)).toBe(true);
    expect(workingOut(at(15), 0, at(15) - WORKOUT_LONGEST_MINUTES - 1)).toBe(false);
    // Away since last night: at ten in the morning it is still asleep.
    expect(workingOut(at(10), 0, at(1))).toBe(false);
    expect(workingOut(at(10), 0, undefined)).toBe(false);
  });
});
