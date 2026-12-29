import { describe, it, expect } from "vitest";
import {
  dateWithinRange,
  matchDateToSeasons,
  validateDateRange,
  validateAccommodationSeasonDateRanges,
  formatDateDDMMYYYY,
  duplicateSeasonDraft,
  type SeasonWithDateRanges,
} from "./accommodation-seasons";

function season(id: string, name: string, ranges: { start: string; end: string }[]): SeasonWithDateRanges {
  return {
    id,
    name,
    dateRanges: ranges.map((r) => ({ startDate: new Date(r.start), endDate: new Date(r.end) })),
  };
}

describe("dateWithinRange", () => {
  it("is inclusive on both the first and last day of the range", () => {
    const range = { startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") };
    expect(dateWithinRange(new Date("2027-01-01"), range)).toBe(true);
    expect(dateWithinRange(new Date("2027-01-15"), range)).toBe(true);
  });

  it("excludes the day immediately before/after the range", () => {
    const range = { startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") };
    expect(dateWithinRange(new Date("2026-12-31"), range)).toBe(false);
    expect(dateWithinRange(new Date("2027-01-16"), range)).toBe(false);
  });

  it("supports a range that crosses a calendar year", () => {
    const range = { startDate: new Date("2027-12-20"), endDate: new Date("2028-01-05") };
    expect(dateWithinRange(new Date("2027-12-31"), range)).toBe(true);
    expect(dateWithinRange(new Date("2028-01-01"), range)).toBe(true);
    expect(dateWithinRange(new Date("2028-01-05"), range)).toBe(true);
    expect(dateWithinRange(new Date("2028-01-06"), range)).toBe(false);
  });
});

describe("matchDateToSeasons", () => {
  it("auto-matches exactly one season when the date falls in one of its (possibly several) date ranges", () => {
    const low = season("s-low", "Low Season", [
      { start: "2027-01-01", end: "2027-01-15" },
      { start: "2027-08-05", end: "2027-08-19" },
    ]);
    const high = season("s-high", "High Season", [{ start: "2027-01-16", end: "2027-03-31" }]);

    expect(matchDateToSeasons(new Date("2027-08-10"), [low, high]).map((m) => m.season.id)).toEqual(["s-low"]);
    expect(matchDateToSeasons(new Date("2027-02-01"), [low, high]).map((m) => m.season.id)).toEqual(["s-high"]);
  });

  it("matches on the first and last day of a date range", () => {
    const low = season("s-low", "Low Season", [{ start: "2027-01-01", end: "2027-01-15" }]);
    expect(matchDateToSeasons(new Date("2027-01-01"), [low])).toHaveLength(1);
    expect(matchDateToSeasons(new Date("2027-01-15"), [low])).toHaveLength(1);
  });

  it("returns no match when no configured season covers the date", () => {
    const low = season("s-low", "Low Season", [{ start: "2027-01-01", end: "2027-01-15" }]);
    expect(matchDateToSeasons(new Date("2027-08-20"), [low])).toEqual([]);
  });

  it("returns no match for a season with no date ranges configured yet", () => {
    const undated = season("s-undated", "New Season", []);
    expect(matchDateToSeasons(new Date("2027-05-01"), [undated])).toEqual([]);
  });

  it("each accommodation's seasons are matched independently — the same calendar date can resolve differently", () => {
    const lodgeASeasons = [season("a-low", "Low Season", [{ start: "2027-08-01", end: "2027-08-31" }])];
    const lodgeBSeasons = [season("b-high", "High Season", [{ start: "2027-08-01", end: "2027-08-31" }])];

    const date = new Date("2027-08-15");
    expect(matchDateToSeasons(date, lodgeASeasons)[0].season.name).toBe("Low Season");
    expect(matchDateToSeasons(date, lodgeBSeasons)[0].season.name).toBe("High Season");
  });
});

describe("validateDateRange", () => {
  it("rejects a missing start or end date", () => {
    expect(validateDateRange(null, new Date("2027-01-01"))).toMatch(/required/);
    expect(validateDateRange(new Date("2027-01-01"), undefined)).toMatch(/required/);
  });

  it("rejects an end date before the start date", () => {
    expect(validateDateRange(new Date("2027-01-15"), new Date("2027-01-01"))).toMatch(/before start date/);
  });

  it("accepts a valid range, including a single-day range", () => {
    expect(validateDateRange(new Date("2027-01-01"), new Date("2027-01-15"))).toBeNull();
    expect(validateDateRange(new Date("2027-01-01"), new Date("2027-01-01"))).toBeNull();
  });
});

describe("validateAccommodationSeasonDateRanges", () => {
  it("accepts non-overlapping ranges across different seasons", () => {
    const err = validateAccommodationSeasonDateRanges([
      { seasonName: "Low Season", startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") },
      { seasonName: "High Season", startDate: new Date("2027-01-16"), endDate: new Date("2027-03-31") },
    ]);
    expect(err).toBeNull();
  });

  it("rejects two ranges in different seasons that overlap, naming both seasons and dates", () => {
    const err = validateAccommodationSeasonDateRanges([
      { seasonName: "Low Season", startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") },
      { seasonName: "High Season", startDate: new Date("2027-01-10"), endDate: new Date("2027-01-31") },
    ]);
    expect(err).toContain("Low Season");
    expect(err).toContain("High Season");
    expect(err).toContain("01/01/2027");
  });

  it("rejects duplicate date ranges within the same season (a special case of overlap)", () => {
    const err = validateAccommodationSeasonDateRanges([
      { seasonName: "Festive Season", startDate: new Date("2027-12-20"), endDate: new Date("2028-01-05") },
      { seasonName: "Festive Season", startDate: new Date("2027-12-20"), endDate: new Date("2028-01-05") },
    ]);
    expect(err).toContain("Festive Season");
  });

  it("allows two non-consecutive ranges belonging to the SAME season", () => {
    const err = validateAccommodationSeasonDateRanges([
      { seasonName: "Low Season", startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") },
      { seasonName: "Low Season", startDate: new Date("2027-08-05"), endDate: new Date("2027-08-19") },
    ]);
    expect(err).toBeNull();
  });

  it("supports a date range crossing a calendar year without flagging a false overlap", () => {
    const err = validateAccommodationSeasonDateRanges([
      { seasonName: "Low Season", startDate: new Date("2027-01-16"), endDate: new Date("2027-12-19") },
      { seasonName: "Festive Season", startDate: new Date("2027-12-20"), endDate: new Date("2028-01-05") },
    ]);
    expect(err).toBeNull();
  });

  it("an empty set (no seasons/ranges configured yet) is valid", () => {
    expect(validateAccommodationSeasonDateRanges([])).toBeNull();
  });
});

describe("formatDateDDMMYYYY", () => {
  it("formats as DD/MM/YYYY with zero-padding", () => {
    expect(formatDateDDMMYYYY(new Date("2027-01-05"))).toBe("05/01/2027");
    expect(formatDateDDMMYYYY(new Date("2027-12-31"))).toBe("31/12/2027");
  });
});

describe("duplicateSeasonDraft", () => {
  interface Range {
    key: string;
    startDate: string;
    endDate: string;
  }
  interface SeasonRow {
    key: string;
    name: string;
    dateRanges: Range[];
  }
  interface RateRow {
    key: string;
    seasonKey: string;
    roomTypeKey: string;
    price: string;
  }

  function makeKeySequence() {
    let n = 0;
    return () => `new-${++n}`;
  }

  it("gives the duplicate a new key and a '(Copy)' suffixed name, leaving the source untouched", () => {
    const source: SeasonRow = { key: "s1", name: "Low Season", dateRanges: [{ key: "r1", startDate: "2027-01-01", endDate: "2027-01-15" }] };
    const { season: copy } = duplicateSeasonDraft(source, [] as RateRow[], makeKeySequence());

    expect(copy.key).not.toBe(source.key);
    expect(copy.name).toBe("Low Season (Copy)");
    expect(source.name).toBe("Low Season"); // source untouched
  });

  it("clones date ranges with new keys but the exact same dates — never shifting or repeating them", () => {
    const source: SeasonRow = {
      key: "s1",
      name: "Low Season",
      dateRanges: [
        { key: "r1", startDate: "2027-01-01", endDate: "2027-01-15" },
        { key: "r2", startDate: "2027-08-05", endDate: "2027-08-19" },
      ],
    };
    const { season: copy } = duplicateSeasonDraft(source, [] as RateRow[], makeKeySequence());

    expect(copy.dateRanges).toHaveLength(2);
    expect(copy.dateRanges.map((r) => r.key)).not.toEqual(source.dateRanges.map((r) => r.key));
    expect(copy.dateRanges.map((r) => ({ start: r.startDate, end: r.endDate }))).toEqual([
      { start: "2027-01-01", end: "2027-01-15" },
      { start: "2027-08-05", end: "2027-08-19" },
    ]);
  });

  it("carries over only the rates that belonged to the duplicated season, re-pointed at the new season key", () => {
    const source: SeasonRow = { key: "s1", name: "Low Season", dateRanges: [] };
    const rates: RateRow[] = [
      { key: "rate1", seasonKey: "s1", roomTypeKey: "rt1", price: "150" },
      { key: "rate2", seasonKey: "s1", roomTypeKey: "rt2", price: "200" },
      { key: "rate3", seasonKey: "s2", roomTypeKey: "rt1", price: "999" }, // different season — untouched
    ];
    const { season: copy, rates: newRates } = duplicateSeasonDraft(source, rates, makeKeySequence());

    expect(newRates).toHaveLength(2);
    expect(newRates.every((r) => r.seasonKey === copy.key)).toBe(true);
    expect(newRates.map((r) => r.price).sort()).toEqual(["150", "200"]);
    expect(newRates.map((r) => r.key)).not.toContain("rate1");
    expect(newRates.map((r) => r.key)).not.toContain("rate2");
    // The original rates array is never mutated.
    expect(rates).toHaveLength(3);
    expect(rates[0].seasonKey).toBe("s1");
  });
});
