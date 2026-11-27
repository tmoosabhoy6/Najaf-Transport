/** Shared between the Worker and the web app. All times are Najaf local time (Asia/Baghdad, UTC+3). */

export type Kind = 'arrival' | 'departure' | 'toKarbala' | 'fromKarbala' | 'atraf1' | 'atraf2';
export const KINDS: Kind[] = ['arrival', 'departure', 'toKarbala', 'fromKarbala', 'atraf1', 'atraf2'];

export const KIND_LABEL: Record<Kind, string> = {
  arrival: 'Arrival',
  departure: 'Departure',
  toKarbala: 'To Karbala',
  fromKarbala: 'From Karbala',
  atraf1: 'Atraf 1',
  atraf2: 'Atraf 2',
};

/** Movements that carry luggage use the vehicle's luggage seat count; ziyarat outings use every seat. */
export const LUGGAGE_KINDS: Kind[] = ['arrival', 'departure', 'toKarbala', 'fromKarbala'];

export type Choice = 'general' | 'private' | 'none';
export const CHOICE_LABEL: Record<Choice, string> = { general: 'General', private: 'Private', none: 'Not going' };

/** One tour's movement on one day (one row on the Board). */
export interface Leg {
  key: string;          // stable: kind|date|tourId|n
  kind: Kind;
  date: string;         // YYYY-MM-DD
  time: string;         // HH:MM local, as NKERP has it
  tourId: number;
  ref: string;          // NKERP/TOUR/2026/3556
  short: string;        // 3556
  office: string;
  group: string;        // Barnamaj short name: "FH TANZANIA", "Al Anwar", "Shahi"
  leader: string;
  pax: number;
  place: string;        // Baghdad Airport / Najaf Airport / Saffan / Karbala / Hannanah, Kumail, Kufa
  flight?: string;      // "MS 627"
  transport: boolean;   // NKERP says the tour wants transport for this movement
}

export interface Person {
  id: number;           // NKERP applicant-in-tour id
  its: string;
  name: string;
  gender: string;
  age?: number;
  infant: boolean;
  lead: boolean;
  family?: string;
}

export interface FlightStatus {
  code: string;         // MS627
  date: string;         // service date (local)
  dir: 'arrival' | 'departure';
  airport: string;      // IATA of the Iraqi end: BGW / NJF / BSR
  nkerp: string;        // local ISO yyyy-mm-ddThh:mm
  scheduled?: string;   // local ISO from the airline schedule
  estimated?: string;
  actual?: string;
  status?: string;      // "Scheduled", "Estimated dep 00:35", "Landed 03:52", "Canceled"
  route?: string;       // CAI → BGW
  checkedAt: number;
  error?: string;
}

export type VehicleType = 'bus' | 'coaster' | 'car';
export const VEHICLE_LABEL: Record<VehicleType, string> = { bus: 'Bus', coaster: 'Coaster', car: 'Car' };

export interface FleetSpec {
  seats: number;          // seats in the vehicle
  luggageSeats: number;   // seats given to zaereen when luggage travels too
  cost: number;           // relative running cost, used to pick the cheapest mix
  auto: boolean;          // the planner may pick this type by itself
}

export interface Settings {
  fleet: Record<VehicleType, FleetSpec>;
  waveMinutes: number;         // legs of the same kind and place within this many minutes share vehicles
  vajbaKinds: Kind[];          // movements that get a vajba packet
  staffPerVehicle: number;     // musaid / staff riding along, counted for vajba only
  infantsTakeSeat: boolean;
  pickupLead: Record<string, number>; // minutes before a departure flight the vehicle leaves Najaf, by place
  arrivalMeet: Record<string, number>; // minutes after landing the zaereen reach the vehicle, by place
  daysAhead: number;
}

export const DEFAULT_SETTINGS: Settings = {
  fleet: {
    bus: { seats: 49, luggageSeats: 40, cost: 1.6, auto: true },
    coaster: { seats: 20, luggageSeats: 10, cost: 1, auto: true },
    car: { seats: 4, luggageSeats: 3, cost: 0.45, auto: true },
  },
  waveMinutes: 45,
  vajbaKinds: ['arrival', 'departure', 'toKarbala', 'fromKarbala', 'atraf1', 'atraf2'],
  staffPerVehicle: 0,
  infantsTakeSeat: false,
  pickupLead: { 'Baghdad Airport': 480, 'Najaf Airport': 210, 'Basra Airport': 600, Saffan: 420 },
  arrivalMeet: { 'Baghdad Airport': 60, 'Najaf Airport': 45, 'Basra Airport': 60, Saffan: 0 },
  daysAhead: 10,
};

export interface VehiclePlan {
  key: string;            // waveKey#n
  n: number;              // 1-based within the wave
  type: VehicleType;
  seats: number;          // seats in the vehicle
  allotted: number;       // seats given to zaereen (flexible: a 20-seat coaster may get 10)
  seated: number;         // zaereen actually placed
  vajba: number;
  loads: { legKey: string; short: string; group: string; count: number }[];
  manual: boolean;
  driver?: string;
  driverPhone?: string;
  notes?: string;
}

export interface Wave {
  key: string;            // date|kind|place|anchor
  kind: Kind;
  date: string;
  time: string;           // earliest leg time
  place: string;
  flights: string[];
  legKeys: string[];
  pax: number;            // NKERP pax
  seats: number;          // seats needed for general transport
  privatePax: number;
  skipped: number;
  ownTransport: number;   // NKERP transport = No
  vehicles: VehiclePlan[];
  vajba: number;
  manual: boolean;
}

/** Edits people make in the app or the Sheet. */
export interface LegEdit { privatePax?: number; skipPax?: number; notes?: string }
export interface Pin { wave?: string; vehicle?: number }      // move a tour to another wave / vehicle
export interface VehicleEdit { type?: VehicleType; allotted?: number; driver?: string; driverPhone?: string; notes?: string }

export interface Edits {
  legs: Record<string, LegEdit>;
  people: Record<string, Partial<Record<Kind, Choice>>>;  // person id -> kind -> choice
  pins: Record<string, Pin>;                               // leg key -> pin
  waves: Record<string, { count?: Record<VehicleType, number> }>; // fixed vehicle mix for a wave
  vehicles: Record<string, VehicleEdit>;                   // vehicle key -> edit
}
export const EMPTY_EDITS: Edits = { legs: {}, people: {}, pins: {}, waves: {}, vehicles: {} };

export interface CarBooking {
  id: string;
  date: string;
  time: string;
  passenger: string;
  phone?: string;
  pax: number;
  from: string;
  to: string;
  trip: 'City' | 'Intercity';
  car?: string;           // GMC / Sedan / Coaster + plate
  driver?: string;
  driverPhone?: string;
  staff?: string;         // musaid / staff travelling or responsible
  tour?: string;
  status: 'Requested' | 'Confirmed' | 'Done' | 'Cancelled';
  notes?: string;
  createdAt: number;
}

export interface StockItem {
  id: string;
  name: string;
  unit: string;
  perPacket: number;      // how many go in one vajba packet
  counted: number;        // stock on the count date
  countedOn: string;      // YYYY-MM-DD
  received: number;       // received since the count date
  reorderDays: number;    // keep enough for this many days ahead
}

export interface SyncEvent { at: number; level: 'info' | 'warn' | 'error'; text: string }

export interface TourInfo {
  tourId: number;
  ref: string;
  short: string;
  office: string;
  group: string;
  leader: string;
  pax: number;
  people?: Person[];
  peopleAt?: number;
  detailAt?: number;
}

export interface BoardState {
  now: number;
  today: string;
  legs: Leg[];
  waves: Wave[];
  tours: Record<string, TourInfo>;
  flights: Record<string, FlightStatus>;
  edits: Edits;
  settings: Settings;
  cars: CarBooking[];
  stock: StockItem[];
  vajbaByDate: Record<string, number>;
  firstSeen: Record<string, number>;
  sync: { lastRun?: number; lastOk?: number; nkerpOk?: number; sheetOk?: number; flightsOk?: number; error?: string; sheetUrl?: string; running?: boolean };
  log: SyncEvent[];
}
