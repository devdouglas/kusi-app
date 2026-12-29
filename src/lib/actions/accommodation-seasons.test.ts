import { describe, it, expect, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { updateExchangeRate } from "@/lib/settings";
import { createAccommodation, updateAccommodation, getAccommodation } from "@/lib/actions/rate-library";
import { createQuote, addAccommodationLineItem, getQuote } from "@/lib/actions/quotes";
import { matchDateToSeasons } from "@/lib/calc/accommodation-seasons";
import { amountToCents } from "@/lib/money";
import type { AccommodationLineData } from "@/types/line-items";

const createdQuoteIds: string[] = [];
const createdAccommodationIds: string[] = [];

afterAll(async () => {
  await prisma.quote.deleteMany({ where: { id: { in: createdQuoteIds } } });
  await prisma.accommodation.deleteMany({ where: { id: { in: createdAccommodationIds } } });
});

describe("Custom accommodation seasons (integration)", () => {
  it("creates multiple custom-named seasons on one accommodation, each with its own date ranges", async () => {
    const acc = await createAccommodation({
      name: "Multi Season Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [
        { name: "Green Season", dateRanges: [{ startDate: new Date("2027-04-01"), endDate: new Date("2027-05-31") }] },
        { name: "Festive Season", dateRanges: [{ startDate: new Date("2027-12-20"), endDate: new Date("2028-01-05") }] },
      ],
      rates: [],
    });
    if (!acc) throw new Error("not created");
    createdAccommodationIds.push(acc.id);

    expect(acc.seasons.map((s) => s.name).sort()).toEqual(["Festive Season", "Green Season"]);
    const festive = acc.seasons.find((s) => s.name === "Festive Season")!;
    expect(festive.dateRanges).toHaveLength(1);
    // Crosses a calendar year — stored and read back intact.
    expect(festive.dateRanges[0].startDate.toISOString().slice(0, 10)).toBe("2027-12-20");
    expect(festive.dateRanges[0].endDate.toISOString().slice(0, 10)).toBe("2028-01-05");
  });

  it("adds multiple non-consecutive date ranges to a single season", async () => {
    const acc = await createAccommodation({
      name: "Non-Consecutive Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [
        {
          name: "Low Season",
          dateRanges: [
            { startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") },
            { startDate: new Date("2027-08-05"), endDate: new Date("2027-08-19") },
          ],
        },
      ],
      rates: [],
    });
    if (!acc) throw new Error("not created");
    createdAccommodationIds.push(acc.id);

    expect(acc.seasons[0].dateRanges).toHaveLength(2);
  });

  it("keeps two accommodations' seasons completely independent (names, counts and dates never leak across)", async () => {
    const lodgeA = await createAccommodation({
      name: "Independent Lodge A",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [{ name: "Low Season", dateRanges: [{ startDate: new Date("2027-01-01"), endDate: new Date("2027-03-31") }] }],
      rates: [],
    });
    const lodgeB = await createAccommodation({
      name: "Independent Lodge B",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [
        { name: "Green Season", dateRanges: [{ startDate: new Date("2027-04-01"), endDate: new Date("2027-04-30") }] },
        { name: "Peak Season", dateRanges: [{ startDate: new Date("2027-07-01"), endDate: new Date("2027-09-30") }] },
      ],
      rates: [],
    });
    if (!lodgeA || !lodgeB) throw new Error("not created");
    createdAccommodationIds.push(lodgeA.id, lodgeB.id);

    expect(lodgeA.seasons).toHaveLength(1);
    expect(lodgeB.seasons).toHaveLength(2);
    expect(lodgeA.seasons.map((s) => s.name)).toEqual(["Low Season"]);
    expect(lodgeB.seasons.map((s) => s.name).sort()).toEqual(["Green Season", "Peak Season"]);
  });

  it("rejects overlapping date ranges across different seasons on the same accommodation, naming the conflict", async () => {
    await expect(
      createAccommodation({
        name: "Overlap Lodge",
        location: "Test Town",
        currency: "USD",
        pricingBasis: "PER_PERSON",
        roomTypes: [{ name: "Standard" }],
        childAgeBrackets: [],
        seasons: [
          { name: "Low Season", dateRanges: [{ startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") }] },
          { name: "High Season", dateRanges: [{ startDate: new Date("2027-01-10"), endDate: new Date("2027-01-31") }] },
        ],
        rates: [],
      })
    ).rejects.toThrow(/overlaps/);
  });

  it("renaming a season keeps its id (and therefore its rates) intact", async () => {
    const acc = await createAccommodation({
      name: "Rename Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [{ name: "Low Season" }],
      rates: [{ roomTypeId: "Standard", seasonId: "Low Season", mealPlan: "FB", adultSharing: 150 }],
    });
    if (!acc) throw new Error("not created");
    createdAccommodationIds.push(acc.id);
    const seasonId = acc.seasons[0].id;

    const renamed = await updateAccommodation(acc.id, {
      name: "Rename Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ id: acc.roomTypes[0].id, name: "Standard" }],
      childAgeBrackets: [],
      seasons: [{ id: seasonId, name: "Green Season" }],
      rates: [
        {
          id: acc.rates[0].id,
          roomTypeId: acc.roomTypes[0].id,
          seasonId,
          mealPlan: "FB",
          adultSharing: 150,
        },
      ],
    });
    if (!renamed) throw new Error("not updated");

    expect(renamed.seasons[0].id).toBe(seasonId); // same id, new name
    expect(renamed.seasons[0].name).toBe("Green Season");
    expect(renamed.rates[0].seasonId).toBe(seasonId); // the rate never lost its link
    expect(renamed.rates[0].adultSharingCents).toBe(amountToCents(150));
  });

  it("deleting a season cascades to its date ranges and rates", async () => {
    const acc = await createAccommodation({
      name: "Delete Season Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [{ name: "Low Season", dateRanges: [{ startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") }] }],
      rates: [{ roomTypeId: "Standard", seasonId: "Low Season", mealPlan: "FB", adultSharing: 150 }],
    });
    if (!acc) throw new Error("not created");
    createdAccommodationIds.push(acc.id);
    const seasonId = acc.seasons[0].id;

    const updated = await updateAccommodation(acc.id, {
      name: "Delete Season Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ id: acc.roomTypes[0].id, name: "Standard" }],
      childAgeBrackets: [],
      seasons: [], // season removed entirely
      rates: [],
    });
    if (!updated) throw new Error("not updated");

    expect(updated.seasons).toHaveLength(0);
    expect(updated.rates).toHaveLength(0);
    expect(await prisma.accommodationSeasonDateRange.findMany({ where: { seasonId } })).toHaveLength(0);
  });

  it("matches the correct season for an overnight stay and freezes its name/date-range/manual-flag into the quote snapshot", async () => {
    await updateExchangeRate(130);
    const acc = await createAccommodation({
      name: "Snapshot Season Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [
        { name: "Low Season", dateRanges: [{ startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") }] },
        { name: "High Season", dateRanges: [{ startDate: new Date("2027-01-16"), endDate: new Date("2027-03-31") }] },
      ],
      rates: [
        { roomTypeId: "Standard", seasonId: "Low Season", mealPlan: "FB", adultSharing: 150 },
        { roomTypeId: "Standard", seasonId: "High Season", mealPlan: "FB", adultSharing: 220 },
      ],
    });
    if (!acc) throw new Error("not created");
    createdAccommodationIds.push(acc.id);

    const quote = await createQuote({
      clientName: "Season Match Test",
      tripTitle: "Season Match Trip",
      startDate: new Date("2027-01-10"),
      endDate: new Date("2027-01-10"),
      adults: 2,
      children: [],
    });
    createdQuoteIds.push(quote.id);
    const day = await prisma.quoteDay.findFirstOrThrow({ where: { quoteId: quote.id } });

    // Mirrors what the Quote Builder's own client-side auto-matching does:
    // the correct season for 10 Jan 2027 is "Low Season", not "High Season".
    const lowSeason = acc.seasons.find((s) => s.name === "Low Season")!;
    const autoMatched = matchDateToSeasons(day.date, acc.seasons)[0];
    expect(autoMatched.season.id).toBe(lowSeason.id);

    await addAccommodationLineItem({
      dayId: day.id,
      accommodationId: acc.id,
      roomTypeId: acc.roomTypes[0].id,
      seasonId: lowSeason.id,
      mealPlan: "FB",
      adultsSharing: 2,
      adultsSingle: 0,
    });

    const saved = await getQuote(quote.id);
    const lineData = JSON.parse(saved!.days[0].lineItems[0].data) as AccommodationLineData;
    expect(lineData.seasonName).toBe("Low Season");
    expect(lineData.seasonDateRange).toEqual({ startDate: "2027-01-01", endDate: "2027-01-15" });
    expect(lineData.isManualSeasonSelection).toBe(false);

    // Renaming the season and changing its dates afterwards must NOT alter
    // the already-saved quote (spec: snapshot principle).
    await updateAccommodation(acc.id, {
      name: "Snapshot Season Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ id: acc.roomTypes[0].id, name: "Standard" }],
      childAgeBrackets: [],
      seasons: acc.seasons.map((s) =>
        s.id === lowSeason.id
          ? { id: s.id, name: "Renamed Low Season", dateRanges: [{ startDate: new Date("2027-04-01"), endDate: new Date("2027-04-10") }] }
          : { id: s.id, name: s.name, dateRanges: s.dateRanges.map((r) => ({ startDate: r.startDate, endDate: r.endDate })) }
      ),
      rates: acc.rates.map((r) => ({
        id: r.id,
        roomTypeId: acc.roomTypes[0].id,
        seasonId: r.seasonId,
        mealPlan: r.mealPlan,
        adultSharing: r.adultSharingCents != null ? r.adultSharingCents / 100 : undefined,
      })),
    });

    const reloaded = await getQuote(quote.id);
    const reloadedData = JSON.parse(reloaded!.days[0].lineItems[0].data) as AccommodationLineData;
    expect(reloadedData.seasonName).toBe("Low Season"); // unchanged, despite the rename
    expect(reloadedData.seasonDateRange).toEqual({ startDate: "2027-01-01", endDate: "2027-01-15" }); // unchanged
  });

  it("records a manually-selected season (one that doesn't match the stay date) as such in the snapshot", async () => {
    const acc = await createAccommodation({
      name: "Manual Select Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [
        { name: "Low Season", dateRanges: [{ startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") }] },
        { name: "Special Negotiated Rate" }, // no dates configured — manual-only
      ],
      rates: [
        { roomTypeId: "Standard", seasonId: "Low Season", mealPlan: "FB", adultSharing: 150 },
        { roomTypeId: "Standard", seasonId: "Special Negotiated Rate", mealPlan: "FB", adultSharing: 99 },
      ],
    });
    if (!acc) throw new Error("not created");
    createdAccommodationIds.push(acc.id);

    const quote = await createQuote({
      clientName: "Manual Select Test",
      tripTitle: "Manual Select Trip",
      // This date falls inside "Low Season", but the consultant manually
      // picks the negotiated-rate season instead (e.g. a special deal).
      startDate: new Date("2027-01-10"),
      endDate: new Date("2027-01-10"),
      adults: 1,
      children: [],
    });
    createdQuoteIds.push(quote.id);
    const day = await prisma.quoteDay.findFirstOrThrow({ where: { quoteId: quote.id } });
    const specialSeason = acc.seasons.find((s) => s.name === "Special Negotiated Rate")!;

    await addAccommodationLineItem({
      dayId: day.id,
      accommodationId: acc.id,
      roomTypeId: acc.roomTypes[0].id,
      seasonId: specialSeason.id,
      isManualSeasonSelection: true,
      mealPlan: "FB",
      adultsSharing: 1,
      adultsSingle: 0,
    });

    const saved = await getQuote(quote.id);
    const lineData = JSON.parse(saved!.days[0].lineItems[0].data) as AccommodationLineData;
    expect(lineData.seasonName).toBe("Special Negotiated Rate");
    expect(lineData.isManualSeasonSelection).toBe(true);
    expect(lineData.seasonDateRange).toBeNull(); // this season has no dates configured
  });

  it("prices two overnight stays on the same accommodation under two different seasons, each correctly matched to its own date", async () => {
    await updateExchangeRate(130);
    const acc = await createAccommodation({
      name: "Crossing Seasons Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [
        { name: "Low Season", dateRanges: [{ startDate: new Date("2027-03-01"), endDate: new Date("2027-03-01") }] },
        { name: "High Season", dateRanges: [{ startDate: new Date("2027-03-02"), endDate: new Date("2027-03-05") }] },
      ],
      rates: [
        { roomTypeId: "Standard", seasonId: "Low Season", mealPlan: "FB", adultSharing: 100 },
        { roomTypeId: "Standard", seasonId: "High Season", mealPlan: "FB", adultSharing: 200 },
      ],
    });
    if (!acc) throw new Error("not created");
    createdAccommodationIds.push(acc.id);

    // A 2-night stay spanning the Low Season's last day and the High
    // Season's first day — each night must use its own season's rate.
    const quote = await createQuote({
      clientName: "Crossing Seasons Test",
      tripTitle: "Crossing Seasons Trip",
      startDate: new Date("2027-03-01"),
      endDate: new Date("2027-03-03"),
      adults: 1,
      children: [],
    });
    createdQuoteIds.push(quote.id);
    const days = await prisma.quoteDay.findMany({ where: { quoteId: quote.id }, orderBy: { dayNumber: "asc" } });
    const lowSeason = acc.seasons.find((s) => s.name === "Low Season")!;
    const highSeason = acc.seasons.find((s) => s.name === "High Season")!;

    await addAccommodationLineItem({
      dayId: days[0].id, // 1 March — Low Season
      accommodationId: acc.id,
      roomTypeId: acc.roomTypes[0].id,
      seasonId: lowSeason.id,
      mealPlan: "FB",
      adultsSharing: 1,
      adultsSingle: 0,
    });
    await addAccommodationLineItem({
      dayId: days[1].id, // 2 March — High Season
      accommodationId: acc.id,
      roomTypeId: acc.roomTypes[0].id,
      seasonId: highSeason.id,
      mealPlan: "FB",
      adultsSharing: 1,
      adultsSingle: 0,
    });

    const saved = await getQuote(quote.id);
    const night1 = JSON.parse(saved!.days[0].lineItems[0].data) as AccommodationLineData;
    const night2 = JSON.parse(saved!.days[1].lineItems[0].data) as AccommodationLineData;
    expect(night1.seasonName).toBe("Low Season");
    expect(saved!.days[0].lineItems[0].originalTotalCents).toBe(amountToCents(100));
    expect(night2.seasonName).toBe("High Season");
    expect(saved!.days[1].lineItems[0].originalTotalCents).toBe(amountToCents(200));
  });

  it("throws a clear error when adding an accommodation line item for a season/room/meal-plan combination with no stored rate", async () => {
    const acc = await createAccommodation({
      name: "Missing Rate Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [{ name: "Low Season", dateRanges: [{ startDate: new Date("2027-01-01"), endDate: new Date("2027-01-15") }] }],
      rates: [], // no rate ever entered for this season
    });
    if (!acc) throw new Error("not created");
    createdAccommodationIds.push(acc.id);

    const quote = await createQuote({
      clientName: "Missing Rate Test",
      tripTitle: "Missing Rate Trip",
      startDate: new Date("2027-01-10"),
      endDate: new Date("2027-01-10"),
      adults: 1,
      children: [],
    });
    createdQuoteIds.push(quote.id);
    const day = await prisma.quoteDay.findFirstOrThrow({ where: { quoteId: quote.id } });

    await expect(
      addAccommodationLineItem({
        dayId: day.id,
        accommodationId: acc.id,
        roomTypeId: acc.roomTypes[0].id,
        seasonId: acc.seasons[0].id,
        mealPlan: "FB",
        adultsSharing: 1,
        adultsSingle: 0,
      })
    ).rejects.toThrow(/No rate is stored/);
  });

  it("migrated/legacy seasons (no date ranges yet) remain available and usable for manual selection", async () => {
    // Simulates what the add_custom_accommodation_seasons migration leaves
    // behind for pre-existing accommodations: a season with a name but no
    // configured dates, still fully usable.
    const acc = await createAccommodation({
      name: "Legacy Shaped Lodge",
      location: "Test Town",
      currency: "USD",
      pricingBasis: "PER_PERSON",
      roomTypes: [{ name: "Standard" }],
      childAgeBrackets: [],
      seasons: [{ name: "Low Season" }], // no dateRanges — exactly like a migrated season
      rates: [{ roomTypeId: "Standard", seasonId: "Low Season", mealPlan: "FB", adultSharing: 150 }],
    });
    if (!acc) throw new Error("not created");
    createdAccommodationIds.push(acc.id);

    const fetched = await getAccommodation(acc.id);
    expect(fetched!.seasons[0].dateRanges).toEqual([]);
    expect(matchDateToSeasons(new Date("2027-06-01"), fetched!.seasons)).toEqual([]); // never auto-matches without dates

    const quote = await createQuote({
      clientName: "Legacy Season Test",
      tripTitle: "Legacy Season Trip",
      startDate: new Date("2027-06-01"),
      endDate: new Date("2027-06-01"),
      adults: 1,
      children: [],
    });
    createdQuoteIds.push(quote.id);
    const day = await prisma.quoteDay.findFirstOrThrow({ where: { quoteId: quote.id } });

    // Still perfectly usable via manual selection.
    await addAccommodationLineItem({
      dayId: day.id,
      accommodationId: acc.id,
      roomTypeId: acc.roomTypes[0].id,
      seasonId: fetched!.seasons[0].id,
      isManualSeasonSelection: true,
      mealPlan: "FB",
      adultsSharing: 1,
      adultsSingle: 0,
    });

    const saved = await getQuote(quote.id);
    expect(saved!.days[0].lineItems).toHaveLength(1);
  });

  it("rejects two rate rows for the same room type, season and meal plan with a clear message, not a raw database error", async () => {
    // Regression test: adding a second rate row that collides with an
    // existing one (e.g. via "+ Add rate row" defaulting to an
    // already-used combination) used to surface as an opaque "Minified
    // React error" — the underlying Prisma unique-constraint violation
    // must come back as a friendly, catchable Error instead.
    try {
      await expect(
        createAccommodation({
          name: "Duplicate Rate Combo Lodge",
          location: "Test Town",
          currency: "USD",
          pricingBasis: "PER_PERSON",
          roomTypes: [{ name: "Standard" }],
          childAgeBrackets: [],
          seasons: [{ name: "Low Season" }],
          rates: [
            { roomTypeId: "Standard", seasonId: "Low Season", mealPlan: "BB", adultSharing: 100 },
            { roomTypeId: "Standard", seasonId: "Low Season", mealPlan: "BB", adultSharing: 999 },
          ],
        })
      ).rejects.toThrow(/same room type, season and meal plan/);
    } finally {
      // The accommodation/season are created before the duplicate rate
      // rows are written and the error is thrown, so they still need cleanup.
      const orphan = await prisma.accommodation.findFirst({ where: { name: "Duplicate Rate Combo Lodge" } });
      if (orphan) createdAccommodationIds.push(orphan.id);
    }
  });
});
