/**
 * Custom accommodation seasons: matching an overnight stay's date against an
 * accommodation's own season date ranges, and validating those date ranges.
 * Dates are treated as calendar days at UTC midnight throughout (never
 * local time) so a date-only value never shifts across a timezone boundary
 * — same convention as src/lib/calc/trip-dates.ts.
 */

export interface SeasonDateRangeInput {
  startDate: Date;
  endDate: Date;
}

function toMidnightUTC(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Inclusive: `date` counts as inside the range on its start and end day. */
export function dateWithinRange(date: Date, range: SeasonDateRangeInput): boolean {
  const d = toMidnightUTC(date);
  return d >= toMidnightUTC(range.startDate) && d <= toMidnightUTC(range.endDate);
}

export interface SeasonWithDateRanges {
  id: string;
  name: string;
  dateRanges: SeasonDateRangeInput[];
}

export interface SeasonMatch<T extends SeasonWithDateRanges> {
  season: T;
  dateRange: SeasonDateRangeInput;
}

/**
 * Every season whose date ranges contain `date`. Normally at most one
 * (overlap validation prevents two seasons on the same accommodation ever
 * both matching a date), but this never assumes that — it's for the caller
 * to decide what to do if more than one comes back.
 */
export function matchDateToSeasons<T extends SeasonWithDateRanges>(date: Date, seasons: T[]): SeasonMatch<T>[] {
  const matches: SeasonMatch<T>[] = [];
  for (const season of seasons) {
    const range = season.dateRanges.find((r) => dateWithinRange(date, r));
    if (range) matches.push({ season, dateRange: range });
  }
  return matches;
}

/** Range validity for a single date range: both bounds present, start <= end. */
export function validateDateRange(startDate: Date | null | undefined, endDate: Date | null | undefined): string | null {
  if (!startDate || !endDate || Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return "Both a start date and an end date are required.";
  }
  if (toMidnightUTC(endDate) < toMidnightUTC(startDate)) {
    return "End date cannot be before start date.";
  }
  return null;
}

/** "15/01/2027" — the DD/MM/YYYY format used throughout the Seasons UI and its validation messages. */
export function formatDateDDMMYYYY(date: Date): string {
  const d = String(date.getUTCDate()).padStart(2, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const y = date.getUTCFullYear();
  return `${d}/${m}/${y}`;
}

export interface NamedDateRange extends SeasonDateRangeInput {
  seasonName: string;
}

/** Two ranges overlap (or are exact duplicates) when neither ends before the other starts. */
function rangesOverlap(a: SeasonDateRangeInput, b: SeasonDateRangeInput): boolean {
  return toMidnightUTC(a.startDate) <= toMidnightUTC(b.endDate) && toMidnightUTC(b.startDate) <= toMidnightUTC(a.endDate);
}

/**
 * Validates every date range belonging to one accommodation, across all of
 * its seasons: each range must be individually valid, and no two ranges —
 * whether in the same season or different ones — may overlap (duplicates
 * are just a special case of overlap). Ranges on different accommodations
 * are never compared (pass only one accommodation's ranges in). Returns a
 * friendly message naming the first conflict found, or null if the whole
 * set is valid.
 */
export function validateAccommodationSeasonDateRanges(ranges: NamedDateRange[]): string | null {
  for (const r of ranges) {
    const err = validateDateRange(r.startDate, r.endDate);
    if (err) return err;
  }
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i + 1; j < ranges.length; j++) {
      const a = ranges[i];
      const b = ranges[j];
      if (rangesOverlap(a, b)) {
        return `${a.seasonName} (${formatDateDDMMYYYY(a.startDate)}–${formatDateDDMMYYYY(a.endDate)}) overlaps with ${b.seasonName} (${formatDateDDMMYYYY(b.startDate)}–${formatDateDDMMYYYY(b.endDate)}).`;
      }
    }
  }
  return null;
}

/**
 * Duplicates one season draft row — a new identity (key/name), its date
 * ranges cloned with their own new keys but the SAME dates (spec: "do not
 * automatically repeat or shift dates into another year" — the user edits
 * them afterwards), plus every rate row that referenced the original
 * season, re-pointed at the new one so prices don't need re-entering. The
 * source season/rates arrays are never mutated; rates for every other
 * season are left out of the result entirely (the caller appends it).
 */
export function duplicateSeasonDraft<
  Season extends { key: string; name: string; dateRanges: { key: string }[] },
  Rate extends { key: string; seasonKey: string },
>(season: Season, rates: Rate[], makeKey: () => string): { season: Season; rates: Rate[] } {
  const newSeasonKey = makeKey();
  const newDateRanges = season.dateRanges.map((r) => ({ ...r, key: makeKey() }));
  const newSeason: Season = { ...season, key: newSeasonKey, name: `${season.name} (Copy)`, dateRanges: newDateRanges };
  const newRates = rates.filter((r) => r.seasonKey === season.key).map((r) => ({ ...r, key: makeKey(), seasonKey: newSeasonKey }));
  return { season: newSeason, rates: newRates };
}
