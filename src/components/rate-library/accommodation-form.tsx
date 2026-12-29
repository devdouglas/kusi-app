"use client";

import { useState } from "react";
import { createAccommodation, updateAccommodation } from "@/lib/actions/rate-library";
import { validateBracketSet } from "@/lib/calc/child-brackets";
import { validateAccommodationSeasonDateRanges, duplicateSeasonDraft, type NamedDateRange } from "@/lib/calc/accommodation-seasons";
import { centsToAmount, type Currency } from "@/lib/money";
import { MEAL_PLAN_LABELS, type MealPlan, type PricingBasis } from "@/types/line-items";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { LodgeActivitiesSection, type AccommodationActivityRecord } from "@/components/rate-library/lodge-activities-section";

export interface AccommodationRecord {
  id: string;
  name: string;
  location: string;
  notes: string | null;
  currency: Currency;
  pricingBasis: PricingBasis;
  archived: boolean;
  roomTypes: { id: string; name: string; sortOrder: number }[];
  childAgeBrackets: { id: string; minAge: number; maxAge: number; label: string | null; sortOrder: number }[];
  seasons: {
    id: string;
    name: string;
    archived: boolean;
    sortOrder: number;
    dateRanges: { id: string; startDate: Date; endDate: Date }[];
  }[];
  rates: {
    id: string;
    roomTypeId: string;
    seasonId: string;
    mealPlan: MealPlan;
    adultSharingCents: number | null;
    singleCents: number | null;
    standardRoomCents: number | null;
    singleRoomCents: number | null;
    childRates: { bracketId: string; priceCents: number }[];
  }[];
  activities: AccommodationActivityRecord[];
}

interface RoomTypeRow {
  key: string;
  name: string;
}

interface BracketRow {
  key: string;
  minAge: string;
  maxAge: string;
  label: string;
}

interface DateRangeRow {
  key: string;
  startDate: string;
  endDate: string;
}

interface SeasonRow {
  key: string;
  name: string;
  archived: boolean;
  dateRanges: DateRangeRow[];
}

interface RateRow {
  key: string;
  roomTypeKey: string;
  seasonKey: string;
  mealPlan: MealPlan;
  adultSharing: string;
  single: string;
  /** bracket local key -> price string */
  childPrices: Record<string, string>;
  standardRoom: string;
  singleRoom: string;
}

const MEAL_PLANS: MealPlan[] = ["NO_MEALS", "BB", "HB", "FB", "FI"];

let tempKeyCounter = 0;
function tempKey() {
  tempKeyCounter += 1;
  return `new-${Date.now()}-${tempKeyCounter}`;
}

/** "2027-01-15" for an <input type="date">. */
function toDateInputValue(d: Date): string {
  return new Date(d).toISOString().slice(0, 10);
}

function toRoomTypeRows(initial: AccommodationRecord | null): RoomTypeRow[] {
  if (!initial) return [{ key: tempKey(), name: "" }];
  return initial.roomTypes.map((rt) => ({ key: rt.id, name: rt.name }));
}

function toBracketRows(initial: AccommodationRecord | null): BracketRow[] {
  if (!initial) return [];
  return initial.childAgeBrackets.map((b) => ({
    key: b.id,
    minAge: String(b.minAge),
    maxAge: String(b.maxAge),
    label: b.label ?? "",
  }));
}

function toSeasonRows(initial: AccommodationRecord | null): SeasonRow[] {
  if (!initial) return [];
  return initial.seasons.map((s) => ({
    key: s.id,
    name: s.name,
    archived: s.archived,
    dateRanges: s.dateRanges.map((r) => ({ key: r.id, startDate: toDateInputValue(r.startDate), endDate: toDateInputValue(r.endDate) })),
  }));
}

function toRateRows(initial: AccommodationRecord | null): RateRow[] {
  if (!initial) return [];
  return initial.rates.map((r) => ({
    key: r.id,
    roomTypeKey: r.roomTypeId,
    seasonKey: r.seasonId,
    mealPlan: r.mealPlan,
    adultSharing: r.adultSharingCents != null ? String(centsToAmount(r.adultSharingCents)) : "",
    single: r.singleCents != null ? String(centsToAmount(r.singleCents)) : "",
    childPrices: Object.fromEntries(r.childRates.map((cr) => [cr.bracketId, String(centsToAmount(cr.priceCents))])),
    standardRoom: r.standardRoomCents != null ? String(centsToAmount(r.standardRoomCents)) : "",
    singleRoom: r.singleRoomCents != null ? String(centsToAmount(r.singleRoomCents)) : "",
  }));
}

export function AccommodationForm({
  initial,
  rateMicros,
  onClose,
  onSaved,
}: {
  initial: AccommodationRecord | null;
  rateMicros: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [currency, setCurrency] = useState<Currency>(initial?.currency ?? "USD");
  const [pricingBasis, setPricingBasis] = useState<PricingBasis>(initial?.pricingBasis ?? "PER_PERSON");
  const [roomTypes, setRoomTypes] = useState<RoomTypeRow[]>(() => toRoomTypeRows(initial));
  const [brackets, setBrackets] = useState<BracketRow[]>(() => toBracketRows(initial));
  const [seasons, setSeasons] = useState<SeasonRow[]>(() => toSeasonRows(initial));
  const [rates, setRates] = useState<RateRow[]>(() => toRateRows(initial));
  const [activities, setActivities] = useState<AccommodationActivityRecord[]>(() => initial?.activities ?? []);
  const [openSeasons, setOpenSeasons] = useState<Set<string>>(() => new Set(toSeasonRows(initial).map((s) => s.key)));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function addRoomType() {
    setRoomTypes((rows) => [...rows, { key: tempKey(), name: "" }]);
  }
  function removeRoomType(key: string) {
    setRoomTypes((rows) => rows.filter((r) => r.key !== key));
    setRates((rows) => rows.filter((r) => r.roomTypeKey !== key));
  }
  function renameRoomType(key: string, name: string) {
    setRoomTypes((rows) => rows.map((r) => (r.key === key ? { ...r, name } : r)));
  }

  function addBracket() {
    setBrackets((rows) => [...rows, { key: tempKey(), minAge: "", maxAge: "", label: "" }]);
  }
  function updateBracket(key: string, patch: Partial<BracketRow>) {
    setBrackets((rows) => rows.map((b) => (b.key === key ? { ...b, ...patch } : b)));
  }
  function removeBracket(key: string) {
    setBrackets((rows) => rows.filter((b) => b.key !== key));
    setRates((rows) =>
      rows.map((r) => ({
        ...r,
        childPrices: Object.fromEntries(Object.entries(r.childPrices).filter(([bracketKey]) => bracketKey !== key)),
      }))
    );
  }

  function addSeason() {
    const key = tempKey();
    setSeasons((rows) => [...rows, { key, name: "", archived: false, dateRanges: [{ key: tempKey(), startDate: "", endDate: "" }] }]);
    setOpenSeasons((open) => new Set(open).add(key));
  }
  function updateSeason(key: string, patch: Partial<Omit<SeasonRow, "dateRanges">>) {
    setSeasons((rows) => rows.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }
  function removeSeason(key: string) {
    setSeasons((rows) => rows.filter((s) => s.key !== key));
    setRates((rows) => rows.filter((r) => r.seasonKey !== key));
  }
  function duplicateSeason(key: string) {
    const source = seasons.find((s) => s.key === key);
    if (!source) return;
    const { season: newSeason, rates: newRates } = duplicateSeasonDraft(source, rates, tempKey);
    setSeasons((rows) => [...rows, { ...newSeason, archived: false }]);
    // Carry over every rate already entered for this season, so prices
    // don't need to be re-typed for the new period/year — only the dates
    // (and, if needed, the prices) need updating afterwards.
    setRates((rows) => [...rows, ...newRates]);
    setOpenSeasons((open) => new Set(open).add(newSeason.key));
  }
  function toggleSeasonOpen(key: string) {
    setOpenSeasons((open) => {
      const next = new Set(open);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function addDateRange(seasonKey: string) {
    setSeasons((rows) =>
      rows.map((s) => (s.key === seasonKey ? { ...s, dateRanges: [...s.dateRanges, { key: tempKey(), startDate: "", endDate: "" }] } : s))
    );
  }
  function updateDateRange(seasonKey: string, rangeKey: string, patch: Partial<DateRangeRow>) {
    setSeasons((rows) =>
      rows.map((s) =>
        s.key === seasonKey
          ? { ...s, dateRanges: s.dateRanges.map((r) => (r.key === rangeKey ? { ...r, ...patch } : r)) }
          : s
      )
    );
  }
  function removeDateRange(seasonKey: string, rangeKey: string) {
    setSeasons((rows) =>
      rows.map((s) => (s.key === seasonKey ? { ...s, dateRanges: s.dateRanges.filter((r) => r.key !== rangeKey) } : s))
    );
  }

  function addRateRow() {
    setRates((rows) => [
      ...rows,
      {
        key: tempKey(),
        roomTypeKey: roomTypes[0]?.key ?? "",
        seasonKey: seasons[0]?.key ?? "",
        mealPlan: "BB",
        adultSharing: "",
        single: "",
        childPrices: {},
        standardRoom: "",
        singleRoom: "",
      },
    ]);
  }
  function updateRateRow(key: string, patch: Partial<RateRow>) {
    setRates((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }
  function updateRateChildPrice(rowKey: string, bracketKey: string, price: string) {
    setRates((rows) => rows.map((r) => (r.key === rowKey ? { ...r, childPrices: { ...r.childPrices, [bracketKey]: price } } : r)));
  }
  function removeRateRow(key: string) {
    setRates((rows) => rows.filter((r) => r.key !== key));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (roomTypes.some((r) => !r.name.trim())) {
      setError("Every room type needs a name.");
      return;
    }
    if (seasons.some((s) => !s.name.trim())) {
      setError("Every season needs a name.");
      return;
    }

    const seasonByKey = new Map(seasons.map((s) => [s.key, s.name.trim() || "(unnamed)"]));
    const roomTypeByKey = new Map(roomTypes.map((rt) => [rt.key, rt.name.trim() || "(unnamed)"]));
    const seenCombos = new Map<string, RateRow>();
    for (const r of rates) {
      const comboKey = `${r.roomTypeKey}__${r.seasonKey}__${r.mealPlan}`;
      const existing = seenCombos.get(comboKey);
      if (existing) {
        setError(
          `Two rate rows have the same room type, season and meal plan (${roomTypeByKey.get(r.roomTypeKey)} · ${seasonByKey.get(r.seasonKey)} · ${MEAL_PLAN_LABELS[r.mealPlan]}) — each combination can only have one price. Remove or change one of them.`
        );
        return;
      }
      seenCombos.set(comboKey, r);
    }

    const parsedBrackets = brackets.map((b) => ({
      id: b.key,
      minAge: Number(b.minAge),
      maxAge: Number(b.maxAge),
      label: b.label,
    }));
    if (pricingBasis === "PER_PERSON") {
      const bracketError = validateBracketSet(parsedBrackets);
      if (bracketError) {
        setError(bracketError);
        return;
      }
    }

    const namedRanges: NamedDateRange[] = seasons.flatMap((s) =>
      s.dateRanges.map((r) => ({ seasonName: s.name.trim(), startDate: new Date(r.startDate), endDate: new Date(r.endDate) }))
    );
    const rangeError = validateAccommodationSeasonDateRanges(namedRanges);
    if (rangeError) {
      setError(rangeError);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name,
        location,
        notes,
        currency,
        pricingBasis,
        roomTypes: roomTypes.map((rt) => ({ id: rt.key, name: rt.name.trim() })),
        childAgeBrackets: pricingBasis === "PER_PERSON" ? parsedBrackets : [],
        seasons: seasons.map((s) => ({
          id: s.key,
          name: s.name.trim(),
          archived: s.archived,
          dateRanges: s.dateRanges.map((r) => ({ id: r.key, startDate: new Date(r.startDate), endDate: new Date(r.endDate) })),
        })),
        rates: rates.map((r) => ({
          roomTypeId: r.roomTypeKey,
          seasonId: r.seasonKey,
          mealPlan: r.mealPlan,
          adultSharing: pricingBasis === "PER_PERSON" && r.adultSharing !== "" ? Number(r.adultSharing) : undefined,
          single: pricingBasis === "PER_PERSON" && r.single !== "" ? Number(r.single) : undefined,
          childPrices:
            pricingBasis === "PER_PERSON"
              ? Object.entries(r.childPrices)
                  .filter(([, v]) => v !== "")
                  .map(([bracketId, v]) => ({ bracketId, price: Number(v) }))
              : undefined,
          standardRoom: pricingBasis === "PER_ROOM" && r.standardRoom !== "" ? Number(r.standardRoom) : undefined,
          singleRoom: pricingBasis === "PER_ROOM" && r.singleRoom !== "" ? Number(r.singleRoom) : undefined,
        })),
      };
      if (initial) {
        await updateAccommodation(initial.id, payload);
      } else {
        await createAccommodation(payload);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  }

  // Archived seasons stay selectable on whichever rate rows already use
  // them (so existing data keeps working), but are hidden from the "pick a
  // season" options everywhere else — same pattern as archived Lodge
  // Activities.
  function seasonOptionsFor(currentSeasonKey: string) {
    return seasons.filter((s) => !s.archived || s.key === currentSeasonKey);
  }

  return (
    <Modal open title={initial ? "Edit accommodation" : "Add accommodation"} onClose={onClose} width="max-w-[95vw]">
      <div className="space-y-6">
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="name">Accommodation name</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="location">Town / location</Label>
              <Input id="location" value={location} onChange={(e) => setLocation(e.target.value)} required />
            </div>
            <div>
              <Label htmlFor="currency">Currency</Label>
              <Select id="currency" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                <option value="USD">USD</option>
                <option value="KES">KES</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="basis">Pricing basis</Label>
              <Select id="basis" value={pricingBasis} onChange={(e) => setPricingBasis(e.target.value as PricingBasis)}>
                <option value="PER_PERSON">Per Person</option>
                <option value="PER_ROOM">Per Room</option>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="notes">Notes</Label>
            <Textarea id="notes" value={notes ?? ""} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <CollapsibleSection
            title="Room types"
            summary={`${roomTypes.length} room type${roomTypes.length === 1 ? "" : "s"}`}
            headerActions={
              <Button type="button" size="sm" variant="secondary" onClick={addRoomType}>
                + Add room type
              </Button>
            }
          >
            <div className="space-y-2">
              {roomTypes.map((rt) => (
                <div key={rt.key} className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <Input
                      value={rt.name}
                      onChange={(e) => renameRoomType(rt.key, e.target.value)}
                      placeholder="e.g. Family Safari Tent with Two Bedrooms and Private Veranda"
                      maxLength={300}
                      title={rt.name}
                    />
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => removeRoomType(rt.key)}>
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          </CollapsibleSection>

          {pricingBasis === "PER_PERSON" ? (
            <CollapsibleSection
              title="Child age brackets"
              summary={`${brackets.length} bracket${brackets.length === 1 ? "" : "s"}`}
              headerActions={
                <Button type="button" size="sm" variant="secondary" onClick={addBracket}>
                  + Add age bracket
                </Button>
              }
            >
              {brackets.length === 0 ? (
                <p className="text-[13px] text-muted">
                  No child age brackets yet — this accommodation will only price adults until you add one.
                </p>
              ) : (
                <div className="space-y-2">
                  {brackets.map((b) => (
                    <div key={b.key} className="flex items-center gap-2">
                      <Input
                        type="number"
                        min={0}
                        max={15}
                        placeholder="Min age"
                        value={b.minAge}
                        onChange={(e) => updateBracket(b.key, { minAge: e.target.value })}
                        className="w-24"
                      />
                      <span className="text-muted">–</span>
                      <Input
                        type="number"
                        min={0}
                        max={15}
                        placeholder="Max age"
                        value={b.maxAge}
                        onChange={(e) => updateBracket(b.key, { maxAge: e.target.value })}
                        className="w-24"
                      />
                      <div className="min-w-0 flex-1">
                        <Input
                          placeholder="Display label (optional)"
                          value={b.label}
                          onChange={(e) => updateBracket(b.key, { label: e.target.value })}
                        />
                      </div>
                      <Button type="button" size="sm" variant="ghost" onClick={() => removeBracket(b.key)}>
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CollapsibleSection>
          ) : (
            <p className="text-[13px] text-muted">
              Child age brackets aren&apos;t used with Per Room pricing — switch the pricing basis above to Per Person
              to price children separately from adults.
            </p>
          )}

          <CollapsibleSection
            title="Seasons & Date Ranges"
            summary={`${seasons.length} season${seasons.length === 1 ? "" : "s"}`}
            headerActions={
              <Button type="button" size="sm" variant="secondary" onClick={addSeason}>
                + Add Season
              </Button>
            }
          >
            {seasons.length === 0 ? (
              <p className="text-[13px] text-muted">
                No seasons yet — add one for every distinct rate period this accommodation uses (e.g. &ldquo;Low
                Season&rdquo;, &ldquo;Green Season&rdquo;, &ldquo;Festive Season&rdquo;). Names and travel periods are
                entirely up to you.
              </p>
            ) : (
              <div className="space-y-3">
                {seasons.map((s) => {
                  const open = openSeasons.has(s.key);
                  return (
                    <div key={s.key} className="rounded-xl border border-border">
                      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-sage-50 px-3 py-2">
                        <button
                          type="button"
                          onClick={() => toggleSeasonOpen(s.key)}
                          aria-expanded={open}
                          aria-label={open ? "Collapse season" : "Expand season"}
                          className="shrink-0 text-muted"
                        >
                          <svg
                            viewBox="0 0 20 20"
                            fill="none"
                            className={"h-4 w-4 transition-transform " + (open ? "rotate-90" : "")}
                            aria-hidden="true"
                          >
                            <path d="M7 5l6 5-6 5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                        <div className="min-w-0 flex-1">
                          <Input
                            value={s.name}
                            onChange={(e) => updateSeason(s.key, { name: e.target.value })}
                            placeholder="Season name, e.g. Green Season"
                            className="bg-white"
                          />
                        </div>
                        <span className="shrink-0 text-[12px] text-muted">
                          {s.dateRanges.length} date range{s.dateRanges.length === 1 ? "" : "s"}
                          {s.archived ? " · Archived" : ""}
                        </span>
                        <Button type="button" size="sm" variant="ghost" onClick={() => duplicateSeason(s.key)}>
                          Duplicate
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => updateSeason(s.key, { archived: !s.archived })}>
                          {s.archived ? "Unarchive" : "Archive"}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => removeSeason(s.key)}>
                          Remove
                        </Button>
                      </div>
                      {open && (
                        <div className="space-y-2 p-3">
                          {s.dateRanges.length === 0 ? (
                            <p className="text-[13px] text-muted">
                              No date ranges yet — this season will remain available to select manually in the Quote
                              Builder, but won&apos;t be chosen automatically until you add one.
                            </p>
                          ) : (
                            <div className="space-y-2">
                              {s.dateRanges.map((r) => (
                                <div key={r.key} className="flex items-center gap-2">
                                  <Input
                                    type="date"
                                    value={r.startDate}
                                    onChange={(e) => updateDateRange(s.key, r.key, { startDate: e.target.value })}
                                    className="w-40"
                                  />
                                  <span className="text-muted">–</span>
                                  <Input
                                    type="date"
                                    value={r.endDate}
                                    onChange={(e) => updateDateRange(s.key, r.key, { endDate: e.target.value })}
                                    className="w-40"
                                  />
                                  <Button type="button" size="sm" variant="ghost" onClick={() => removeDateRange(s.key, r.key)}>
                                    Remove
                                  </Button>
                                </div>
                              ))}
                            </div>
                          )}
                          <Button type="button" size="sm" variant="secondary" onClick={() => addDateRange(s.key)}>
                            + Add Date Range
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CollapsibleSection>

          <CollapsibleSection
            title={`Rates (${currency})`}
            summary={`${rates.length} row${rates.length === 1 ? "" : "s"}`}
            headerActions={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={addRateRow}
                disabled={roomTypes.length === 0 || seasons.length === 0}
              >
                + Add rate row
              </Button>
            }
          >
            {seasons.length === 0 ? (
              <p className="text-[13px] text-muted">Add at least one season above before entering rates.</p>
            ) : rates.length === 0 ? (
              <p className="text-[13px] text-muted">
                No rates yet — add a row for each room type / season / meal plan combination you have a price for.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-border bg-sage-50 text-left text-[11px] font-medium uppercase tracking-wide text-muted">
                      <th className="px-3 py-2">Room</th>
                      <th className="px-3 py-2">Season</th>
                      <th className="px-3 py-2">Meal Plan</th>
                      {pricingBasis === "PER_PERSON" ? (
                        <>
                          <th className="px-3 py-2">Adult Sharing</th>
                          {brackets.map((b) => (
                            <th key={b.key} className="px-3 py-2">
                              Child {b.label || `${b.minAge || "?"}–${b.maxAge || "?"}`}
                            </th>
                          ))}
                          <th className="px-3 py-2">Single</th>
                        </>
                      ) : (
                        <>
                          <th className="px-3 py-2">Standard Room</th>
                          <th className="px-3 py-2">Single Room</th>
                        </>
                      )}
                      <th className="px-3 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rates.map((row) => (
                      <tr key={row.key}>
                        <td className="px-3 py-2">
                          <Select
                            value={row.roomTypeKey}
                            onChange={(e) => updateRateRow(row.key, { roomTypeKey: e.target.value })}
                            className="min-w-48 max-w-72 py-1.5"
                            title={roomTypes.find((rt) => rt.key === row.roomTypeKey)?.name}
                          >
                            {roomTypes.map((rt) => (
                              <option key={rt.key} value={rt.key}>
                                {rt.name || "(unnamed)"}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="px-3 py-2">
                          <Select
                            value={row.seasonKey}
                            onChange={(e) => updateRateRow(row.key, { seasonKey: e.target.value })}
                            className="min-w-32 py-1.5"
                          >
                            {seasonOptionsFor(row.seasonKey).map((s) => (
                              <option key={s.key} value={s.key}>
                                {s.name || "(unnamed)"}
                                {s.archived ? " (archived)" : ""}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="px-3 py-2">
                          <Select
                            value={row.mealPlan}
                            onChange={(e) => updateRateRow(row.key, { mealPlan: e.target.value as MealPlan })}
                            className="min-w-36 py-1.5"
                          >
                            {MEAL_PLANS.map((m) => (
                              <option key={m} value={m}>
                                {MEAL_PLAN_LABELS[m]}
                              </option>
                            ))}
                          </Select>
                        </td>
                        {pricingBasis === "PER_PERSON" ? (
                          <>
                            <td className="px-3 py-2">
                              <Input
                                type="number"
                                min={0}
                                step="0.01"
                                value={row.adultSharing}
                                onChange={(e) => updateRateRow(row.key, { adultSharing: e.target.value })}
                                className="w-24 py-1.5 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                              />
                            </td>
                            {brackets.map((b) => (
                              <td key={b.key} className="px-3 py-2">
                                <Input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={row.childPrices[b.key] ?? ""}
                                  onChange={(e) => updateRateChildPrice(row.key, b.key, e.target.value)}
                                  className="w-24 py-1.5 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                />
                              </td>
                            ))}
                            <td className="px-3 py-2">
                              <Input
                                type="number"
                                min={0}
                                step="0.01"
                                value={row.single}
                                onChange={(e) => updateRateRow(row.key, { single: e.target.value })}
                                className="w-24 py-1.5 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                              />
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-3 py-2">
                              <Input
                                type="number"
                                min={0}
                                step="0.01"
                                value={row.standardRoom}
                                onChange={(e) => updateRateRow(row.key, { standardRoom: e.target.value })}
                                className="w-24 py-1.5 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <Input
                                type="number"
                                min={0}
                                step="0.01"
                                value={row.singleRoom}
                                onChange={(e) => updateRateRow(row.key, { singleRoom: e.target.value })}
                                className="w-24 py-1.5 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                              />
                            </td>
                          </>
                        )}
                        <td className="px-3 py-2">
                          <Button type="button" size="sm" variant="ghost" onClick={() => removeRateRow(row.key)}>
                            Remove
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CollapsibleSection>

          {error && <p className="text-[13px] text-red-600">{error}</p>}
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>

        {/* Deliberately outside the <form> above: Lodge Activities save via
            their own server actions, not this form's Save button, and — since
            Modal portals content to document.body — nesting a second <form>
            inside this one would have its submit events bubble through the
            React tree to this form's onSubmit too, saving-and-closing the
            whole accommodation modal every time an activity was added. */}
        <div className="border-t border-border pt-6">
          {initial ? (
            <LodgeActivitiesSection
              accommodationId={initial.id}
              activities={activities}
              rateMicros={rateMicros}
              onChange={setActivities}
            />
          ) : (
            <div>
              <Label>Lodge Activities</Label>
              <p className="text-[13px] text-muted">Save this accommodation first, then add its Lodge Activities.</p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
