import type { Currency } from "@/lib/money";

export type Season = "LOW" | "SHOULDER" | "HIGH";
export type MealPlan = "NO_MEALS" | "BB" | "HB" | "FB" | "FI";
export type PricingBasis = "PER_PERSON" | "PER_ROOM";
export type VehicleType = "VAN" | "JEEP_5PAX" | "JEEP_8PAX";
export type TrainClass = "FIRST" | "SECOND";
export type LodgeActivityPricingBasis = "PER_PERSON" | "PER_GROUP" | "FIXED_PRICE";
export type ActivityPricingBasis = "PER_PERSON" | "PER_GROUP";

export const SEASON_LABELS: Record<Season, string> = {
  LOW: "Low Season",
  SHOULDER: "Shoulder Season",
  HIGH: "High Season",
};

export const MEAL_PLAN_LABELS: Record<MealPlan, string> = {
  NO_MEALS: "No Meals",
  BB: "Bed & Breakfast",
  HB: "Half Board",
  FB: "Full Board",
  FI: "Fully Inclusive",
};

export const LODGE_ACTIVITY_PRICING_BASIS_LABELS: Record<LodgeActivityPricingBasis, string> = {
  PER_PERSON: "Per Person",
  PER_GROUP: "Per Group",
  FIXED_PRICE: "Fixed Price",
};

export const ACTIVITY_PRICING_BASIS_LABELS: Record<ActivityPricingBasis, string> = {
  PER_PERSON: "Per Person",
  PER_GROUP: "Per Group",
};

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  VAN: "Van",
  JEEP_5PAX: "Jeep – 5 pax",
  JEEP_8PAX: "Jeep – 8 pax",
};

/** One accommodation-specific child age bracket, with how many/which children in it. */
export interface ChildBracketSelection {
  bracketId: string;
  /** Frozen display label at the time of booking (e.g. "4–11 years"). */
  label: string;
  minAge: number;
  maxAge: number;
  priceCents: number;
  /** Exact ages of the children counted in this bracket. */
  ages: number[];
}

export interface AccommodationPerPersonData {
  pricingBasis: "PER_PERSON";
  adultsSharing: number;
  adultsSingle: number;
  childBrackets: ChildBracketSelection[];
  /** Ages that matched no configured bracket — only non-empty when a manual total override was used to proceed (see spec: "never silently guess"). */
  unmatchedChildAges: number[];
  rates: {
    adultSharingCents: number;
    singleCents: number | null;
  };
  /** Informational only — never multiplies the rate again. */
  totalRooms: number | null;
  singleRooms: number | null;
}

/**
 * Legacy shape for accommodation quotes saved before the exact-age /
 * accommodation-specific-bracket model. Never produced by new code — kept
 * only so old saved quotes remain readable. See README "Migrating existing
 * child-pricing data".
 */
export interface AccommodationPerPersonDataLegacy {
  pricingBasis: "PER_PERSON";
  legacy: true;
  adultsSharing: number;
  child5to12: number;
  childUnder5: number;
  adultsSingle: number;
  rates: {
    adultSharingCents: number;
    child5to12Cents: number | null;
    childUnder5Cents: number | null;
    singleCents: number | null;
  };
  totalRooms: number | null;
  singleRooms: number | null;
}

export interface AccommodationPerRoomData {
  pricingBasis: "PER_ROOM";
  totalRooms: number;
  singleRooms: number;
  standardRooms: number;
  rates: {
    standardRoomCents: number;
    singleRoomCents: number | null;
  };
}

/** A season date range frozen into a quote line item snapshot (see AccommodationLineData.seasonDateRange). */
export interface SeasonDateRangeSnapshot {
  startDate: string;
  endDate: string;
}

export interface AccommodationLineData {
  category: "ACCOMMODATION";
  accommodationId: string;
  accommodationName: string;
  location: string;
  roomTypeId: string;
  roomTypeName: string;
  /** Legacy fixed season code — present only on quotes saved before custom seasons existed; superseded by seasonId/seasonName below. */
  season?: Season;
  /** The accommodation's own custom season actually applied, by stable id. Absent on legacy quotes, which only have `season`. */
  seasonId?: string;
  /** Frozen season display name at the time this line item was saved — renaming or deleting the season later never changes this. */
  seasonName?: string;
  /** The specific date range (if any) that matched the stay date when this was saved; null if none matched or no dates were configured. */
  seasonDateRange?: SeasonDateRangeSnapshot | null;
  /** True if the season was chosen manually rather than auto-matched from the day's date. */
  isManualSeasonSelection?: boolean;
  mealPlan: MealPlan;
  currency: Currency;
  basis: AccommodationPerPersonData | AccommodationPerPersonDataLegacy | AccommodationPerRoomData;
}

/** "Green Season" etc. — the season label to display for a line item, whichever shape it was saved in. */
export function accommodationSeasonLabel(data: Pick<AccommodationLineData, "season" | "seasonName">): string {
  if (data.seasonName) return data.seasonName;
  if (data.season) return SEASON_LABELS[data.season];
  return "—";
}

export function isLegacyPerPersonBasis(
  basis: AccommodationPerPersonData | AccommodationPerPersonDataLegacy | AccommodationPerRoomData
): basis is AccommodationPerPersonDataLegacy {
  return basis.pricingBasis === "PER_PERSON" && "legacy" in basis && basis.legacy === true;
}

export interface TransportLineData {
  category: "PRIVATE_TRANSPORT";
  vehicleType: VehicleType;
  vehicles: number;
  priceCentsPerVehicle: number;
  currency: Currency;
}

export interface TrainLineData {
  category: "TRAIN";
  journeyId: string | null;
  route: string;
  trainClass: TrainClass;
  passengers: number;
  priceCentsPerPassenger: number;
  currency: Currency;
}

export interface TransferLineData {
  category: "TAXI_TRANSFER";
  transferId: string | null;
  route: string;
  isManual: boolean;
  vehicles: number;
  priceCentsPerVehicle: number;
  currency: Currency;
}

export interface ActivityLineData {
  category: "ACTIVITY";
  activityId: string | null;
  activityName: string;
  location: string;
  /** Pricing basis at the time of booking — undefined on quotes saved before this existed, which all meant PER_PERSON. */
  pricingBasis?: ActivityPricingBasis;
  /** Number of participants (PER_PERSON) or number of group bookings (PER_GROUP). */
  participants: number;
  priceCentsPerParticipant: number;
  currency: Currency;
}

/** Park Entrance Fees: adults at the flat adult fee, children matched to the park's own age brackets. */
export interface ParkEntranceFeeLineData {
  category: "PARK_ENTRANCE_FEE";
  parkId: string;
  parkName: string;
  currency: Currency;
  adultFeeCents: number;
  /** Adult quantity actually applied to this visit — may be reduced from the trip's full adult count. */
  adults: number;
  childBrackets: ChildBracketSelection[];
  /** Ages that matched no configured bracket — only non-empty when a manual total override was used to proceed. */
  unmatchedChildAges: number[];
}

export interface FlightLineData {
  category: "DOMESTIC_FLIGHT";
  flightId: string | null;
  route: string;
  isManual: boolean;
  passengers: number;
  priceCentsPerPassenger: number;
  currency: Currency;
}

export interface VillaLineData {
  category: "VILLA";
  villaName: string;
  location: string;
  nights: number;
  quantity: number;
  nightlyRateCents: number;
  currency: Currency;
}

export interface MiscLineData {
  category: "MISC";
  itemName: string;
  quantity: number;
  unitPriceCents: number;
  currency: Currency;
}

/**
 * A Lodge Activity: an activity specific to one accommodation (e.g. a
 * guided bush walk only available to guests staying there), never a
 * standalone general Activity. `quantity` means participants (PER_PERSON),
 * number of group bookings (PER_GROUP), or is always 1 (FIXED_PRICE).
 */
export interface LodgeActivityLineData {
  category: "LODGE_ACTIVITY";
  accommodationId: string;
  accommodationName: string;
  activityId: string;
  activityName: string;
  pricingBasis: LodgeActivityPricingBasis;
  quantity: number;
  unitPriceCents: number;
  currency: Currency;
  notes: string | null;
}

export type LineItemData =
  | AccommodationLineData
  | TransportLineData
  | TrainLineData
  | TransferLineData
  | ActivityLineData
  | ParkEntranceFeeLineData
  | FlightLineData
  | VillaLineData
  | MiscLineData
  | LodgeActivityLineData;

export type LineItemCategory = LineItemData["category"];

export const CATEGORY_LABELS: Record<LineItemCategory, string> = {
  ACCOMMODATION: "Accommodation",
  PRIVATE_TRANSPORT: "Private Transport & Guide",
  TRAIN: "Train",
  TAXI_TRANSFER: "Taxi Transfer",
  ACTIVITY: "Activity",
  PARK_ENTRANCE_FEE: "Park Entrance Fee",
  DOMESTIC_FLIGHT: "Domestic Flight",
  VILLA: "Villa",
  MISC: "Misc",
  LODGE_ACTIVITY: "Lodge Activity",
};

export function parseLineItemData(json: string): LineItemData {
  return JSON.parse(json) as LineItemData;
}

export function serializeLineItemData(data: LineItemData): string {
  return JSON.stringify(data);
}
