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
  nkerpTime?: string;   // the time NKERP has, when the desk's fixed transfer time replaced it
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
  phone?: string;       // mobile / WhatsApp number, when NKERP has one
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

/* ---------------- the fleet and the desk's lists (all edited in Settings) ---------------- */

/** A vehicle kind's id in Settings → Vehicles ("bus", "coaster", "taxi", "faiz-landcruiser" …). */
export type VehicleType = string;
export type VehicleIcon = 'bus' | 'coaster' | 'van' | 'car' | 'pickup';
export const VEHICLE_ICONS: VehicleIcon[] = ['bus', 'coaster', 'van', 'car', 'pickup'];

export interface FleetSpec {
  name: string;
  ar?: string;
  icon: VehicleIcon;
  seats: number;          // seats in the vehicle
  luggageSeats: number;   // seats given to zaereen when luggage travels too
  cost: number;           // relative running cost, used to pick the cheapest mix
  auto: boolean;          // the planner may pick this kind by itself
  own?: boolean;          // one of the Faiz-e-Husaini cars (not hired)
  nida?: number;          // nida per vehicle on Baghdad airport runs (IQD), 0 / blank = none
}

export interface RoutePrice { code: string; name?: string; ar?: string; prices: Record<string, number> }
export interface Hotel { id: string; name: string; ar?: string; area?: string; phone?: string; map?: string }
export interface Driver { id: string; name: string; ar?: string; phone?: string; car?: string }
export interface Contact { id: string; name: string; role?: string; phone?: string }
/** Airport entry fee (dukhuliya) per vehicle kind, paid when a vehicle drops zaereen at that airport (departures only). */
export interface Dukhuliya { place: string; prices: Record<VehicleType, number> }
/** A column the desk added to the accounts sheet, typed per line. */
export interface CustomColumn { id: string; name: string }

/** The accounts sheet's own columns, in order. Any of them can be hidden in Settings → Columns. */
export const ACCOUNT_COLUMNS = ['DATE', 'GROUP', 'TOUR ID', 'ROUTE', 'VEHICLE', 'PAX', 'QTY', 'PRICE', 'AMOUNT', 'NIDA', 'DUKHULIYA',
  'VOUCHER NO.', 'IQD', 'USD'] as const;
export type AccountColumn = (typeof ACCOUNT_COLUMNS)[number];

/**
 * A kind of vajba packet and the stock items in it: a full packet (every item), three items, water only …
 * Each pick-up gives one kind; stock used and needed count only the items in it.
 */
export interface VajbaPacket { id: string; name: string; ar?: string; all?: boolean; items: string[] }

/** Movements between Najaf and Karbala whose time the desk fixes (NKERP's sub-venue time is not used). */
export type TransferKind = 'toKarbala' | 'fromKarbala';

export interface Settings {
  fleet: Record<VehicleType, FleetSpec>;
  waveMinutes: number;         // legs of the same kind and place within this many minutes share vehicles
  vajbaKinds: Kind[];          // movements that get a vajba packet
  vajbaPackets: VajbaPacket[]; // the packet kinds (the first is the default)
  vajbaPacketByKind: Partial<Record<Kind, string>>; // the packet kind each movement gets unless a pick-up says otherwise
  staffPerVehicle: number;     // musaid / staff riding along, counted for vajba only
  infantsTakeSeat: boolean;
  pickupLead: Record<string, number>; // minutes before a departure flight the vehicle leaves Najaf, by place
  arrivalMeet: Record<string, number>; // minutes after landing the zaereen reach the vehicle, by place
  daysAhead: number;
  routes: RoutePrice[];        // accounts route codes and the price per vehicle kind (IQD)
  hotels: Hotel[];
  drivers: Driver[];
  contacts: Contact[];         // KGS staff and others the day plan goes to on WhatsApp
  whatsapp: { lang: 'en' | 'ar' };   // the language messages are written in by default
  transferTimes: Partial<Record<TransferKind, string>>; // HH:MM every Najaf ↔ Karbala transfer leaves; blank = NKERP's time
  dukhuliya: Dukhuliya[];      // airport entry fees on departures
  columns: { hidden: string[]; custom: CustomColumn[] };   // accounts sheet columns: built-in ones hidden, and the desk's own
}

/** Planner kinds the desk starts with. Seats as the desk plans them; prices live in the routes. */
export const DEFAULT_FLEET: Record<VehicleType, FleetSpec> = {
  bus: { name: 'Bus', ar: 'باص', icon: 'bus', seats: 49, luggageSeats: 40, cost: 1.6, auto: true },
  coaster: { name: 'Coaster', ar: 'كوستر', icon: 'coaster', seats: 20, luggageSeats: 10, cost: 1, auto: true },
  taxi: { name: 'Car', ar: 'سيارة', icon: 'car', seats: 4, luggageSeats: 3, cost: 0.45, auto: true },
  starex: { name: 'Starex', ar: 'ستاركس', icon: 'van', seats: 10, luggageSeats: 7, cost: 0.7, auto: false },
  carnival: { name: 'Carnival', ar: 'كرنفال', icon: 'van', seats: 6, luggageSeats: 5, cost: 0.55, auto: false },
  'faiz-carnival': { name: 'Faiz Carnival', ar: 'كرنفال فيض', icon: 'van', seats: 7, luggageSeats: 5, cost: 0.5, auto: false, own: true },
  'faiz-blazer': { name: 'Faiz Blazer', ar: 'بليزر فيض', icon: 'car', seats: 5, luggageSeats: 4, cost: 0.5, auto: false, own: true },
  'faiz-landcruiser': { name: 'Faiz Land Cruiser', ar: 'لاندكروزر فيض', icon: 'car', seats: 4, luggageSeats: 3, cost: 0.5, auto: false, own: true },
  'faiz-pickup-white': { name: 'Faiz Pickup (white)', ar: 'بيكب أبيض فيض', icon: 'pickup', seats: 0, luggageSeats: 0, cost: 0.4, auto: false, own: true },
  'faiz-pickup-red': { name: 'Faiz Pickup (red)', ar: 'بيكب أحمر فيض', icon: 'pickup', seats: 0, luggageSeats: 0, cost: 0.4, auto: false, own: true },
};

type P = Partial<Record<'taxi' | 'carnival' | 'starex' | 'coaster' | 'bus', number>>;
const NAJAF_AIRPORT: P = { coaster: 60_000, taxi: 20_000, carnival: 30_000, starex: 35_000, bus: 100_000 };
const BAGHDAD_AIRPORT: P = { coaster: 190_000, taxi: 75_000, carnival: 100_000, starex: 110_000, bus: 325_000 };

/** The desk's price list (IQD per vehicle). Karbala → Najaf (K-N) has no list price yet: typed on the line. */
export const DEFAULT_ROUTES: RoutePrice[] = [
  { code: 'HANNANA', name: 'Atraf 1: Hannanah, Kumail, Kufa', ar: 'اطراف حنانة + كميل + كوفة', prices: { coaster: 60_000, taxi: 25_000, carnival: 40_000, starex: 40_000 } },
  { code: 'RUSHAID', name: 'Atraf 2: Rushaid, Maytham, Kufa', ar: 'رشيد + ميثم + كوفة', prices: { coaster: 75_000, taxi: 35_000, carnival: 50_000, starex: 55_000 } },
  { code: 'KUFA', name: 'Masjid al-Kufa only', ar: 'مسجد الكوفة فقط', prices: { coaster: 45_000 } },
  { code: 'N-K', name: 'Najaf → Karbala (one way)', ar: 'ذهاب كربلاء فقط', prices: { coaster: 100_000, taxi: 40_000, carnival: 60_000, starex: 60_000, bus: 190_000 } },
  { code: 'K-N', name: 'Karbala → Najaf', ar: 'كربلاء ← النجف', prices: {} },
  { code: 'N-K-N', name: 'Karbala return', ar: 'مرجع كربلاء', prices: { coaster: 120_000, taxi: 60_000, carnival: 75_000, starex: 90_000 } },
  { code: 'N-NA-N', name: 'Najaf airport pick-up', ar: 'استلام مطار النجف', prices: NAJAF_AIRPORT as Record<string, number> },
  { code: 'N-NA', name: 'Najaf airport drop', ar: 'مغادرة مطار النجف', prices: NAJAF_AIRPORT as Record<string, number> },
  { code: 'N-BA-N', name: 'Baghdad airport pick-up', ar: 'استلام مطار بغداد', prices: BAGHDAD_AIRPORT as Record<string, number> },
  { code: 'N-BA', name: 'Baghdad airport drop', ar: 'مغادرة مطار بغداد', prices: BAGHDAD_AIRPORT as Record<string, number> },
];

export const DEFAULT_SETTINGS: Settings = {
  fleet: DEFAULT_FLEET,
  waveMinutes: 45,
  vajbaKinds: ['arrival', 'departure', 'toKarbala', 'fromKarbala', 'atraf1', 'atraf2'],
  vajbaPackets: [],            // made from the stock list until the desk sets them (shared/vajba.ts defaultPackets)
  vajbaPacketByKind: {},
  staffPerVehicle: 0,
  infantsTakeSeat: false,
  pickupLead: { 'Baghdad Airport': 480, 'Najaf Airport': 210, 'Basra Airport': 600, Saffan: 420 },
  arrivalMeet: { 'Baghdad Airport': 60, 'Najaf Airport': 45, 'Basra Airport': 60, Saffan: 0 },
  daysAhead: 10,
  routes: DEFAULT_ROUTES,
  hotels: [],
  drivers: [],
  contacts: [],
  whatsapp: { lang: 'en' },
  transferTimes: { fromKarbala: '08:30', toKarbala: '10:30' },
  dukhuliya: [{ place: 'Najaf Airport', prices: {} }, { place: 'Baghdad Airport', prices: {} }],
  columns: { hidden: ['USD'], custom: [] },
};

export interface VehiclePlan {
  key: string;            // waveKey#n
  n: number;              // 1-based within the wave
  type: VehicleType;
  seats: number;          // seats in the vehicle
  allotted: number;       // seats given to zaereen (flexible: a 20-seat coaster may get 10; 0 = luggage only)
  seated: number;         // zaereen actually placed
  vajba: number;
  loads: { legKey: string; short: string; group: string; count: number }[];
  manual: boolean;
  driver?: string;
  driverPhone?: string;
  notes?: string;
  price?: number;         // typed price for this vehicle (else the route's list price)
  voucher?: string;
  route?: string;         // accounts route code typed for this vehicle (else the wave's)
  nida?: boolean;
  dukhuliya?: boolean;    // false: no airport entry fee on this vehicle (else paid on departures to an airport with a rate)
  extra?: Record<string, string>;  // the desk's own accounts columns (column id -> value)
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
  vajbaOn: boolean;       // this pick-up gets vajba (by kind in Settings, or switched on / off here)
  vajbaPacket: string;    // the packet kind given (VajbaPacket id)
  route: string;          // accounts route code: N-BA-N, N-NA, N-K, HANNANA …
  manual: boolean;
}

/** Edits people make in the app or the Sheet. */
export interface LegEdit { privatePax?: number; skipPax?: number; notes?: string }
export interface Pin { wave?: string; vehicle?: number }      // move a tour to another wave / vehicle
export interface VehicleEdit {
  type?: VehicleType; allotted?: number; driver?: string; driverPhone?: string; notes?: string;
  price?: number; voucher?: string; route?: string; nida?: boolean; dukhuliya?: boolean; extra?: Record<string, string>;
}
export interface WaveEdit { count?: Record<VehicleType, number>; vajba?: boolean; vajbaCount?: number; vajbaPacket?: string }

export interface Edits {
  legs: Record<string, LegEdit>;
  people: Record<string, Partial<Record<Kind, Choice>>>;  // person id -> kind -> choice
  pins: Record<string, Pin>;                               // leg key -> pin
  waves: Record<string, WaveEdit>;                         // fixed vehicle mix and vajba for a wave
  vehicles: Record<string, VehicleEdit>;                   // vehicle key -> edit
  hotels: Record<string, string>;                          // tour short (3556) -> hotel id
  tourPhones: Record<string, string>;                      // tour short -> WhatsApp number of its leader or group
  barnamaj?: Record<string, BarnamajDay>;                  // departure date -> what the desk typed on its barnamaj
}

/** The day's departure barnamaj for the zaereen: the desk's own wording per flight, and notices for everyone. */
export interface BarnamajCardEdit { transport?: string; time?: string; hide?: boolean }
export interface BarnamajNotice { id: string; title: string; text: string; time?: string }
export interface BarnamajDay { cards?: Record<string, BarnamajCardEdit>; notices?: BarnamajNotice[] }
export const EMPTY_EDITS: Edits = { legs: {}, people: {}, pins: {}, waves: {}, vehicles: {}, hotels: {}, tourPhones: {} };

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
  vehicle?: VehicleType;  // the vehicle kind, for the accounts
  driver?: string;
  driverPhone?: string;
  staff?: string;         // musaid / staff travelling or responsible
  tour?: string;
  status: 'Requested' | 'Confirmed' | 'Done' | 'Cancelled';
  notes?: string;
  price?: number;         // IQD, for the accounts
  route?: string;
  voucher?: string;
  extra?: Record<string, string>;  // the desk's own accounts columns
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

/** Packets handed out per day, by packet kind (kept after the day leaves the board, so stock stays right). */
export type VajbaLedger = Record<string, Record<string, number>>;

/** A file the desk keeps with the app: a link (OneDrive, Google Sheets …) or a file uploaded to it. */
export type FileSection = 'vajba' | 'accounts';
export const FILE_SECTIONS: FileSection[] = ['vajba', 'accounts'];
export interface LinkedFile {
  id: string;
  section: FileSection;
  name: string;           // "Vajba register", "Maintenance", "Arabaana rounds"
  url?: string;           // a link
  fileName?: string;      // an upload
  size?: number;
  type?: string;
  note?: string;
  by: string;
  at: number;
}

/* ---------------- feedback from zaereen ---------------- */

export type QuestionType = 'rating' | 'yesno' | 'text';
export const QUESTION_TYPES: QuestionType[] = ['rating', 'yesno', 'text'];
export interface FeedbackQuestion { id: string; text: string; ar?: string; type: QuestionType }
export interface FeedbackForm { title: string; titleAr?: string; open: boolean; questions: FeedbackQuestion[] }
export const FEEDBACK_QUESTIONS = 6;
export const DEFAULT_FEEDBACK: FeedbackForm = {
  title: 'Your transport in Najaf', titleAr: 'تنقلكم في النجف', open: true,
  questions: [
    { id: 'q1', text: 'How was the transport overall?', ar: 'كيف كان النقل بشكل عام؟', type: 'rating' },
    { id: 'q2', text: 'Was the vehicle there on time?', ar: 'هل كانت المركبة في الوقت المحدد؟', type: 'yesno' },
    { id: 'q3', text: 'How was the driver?', ar: 'كيف كان السائق؟', type: 'rating' },
    { id: 'q4', text: 'Anything we can do better?', ar: 'هل من شيء يمكننا تحسينه؟', type: 'text' },
    { id: 'q5', text: 'How were the snacks?', ar: 'كيف كانت الوجبات الخفيفة؟', type: 'rating' },
    { id: 'q6', text: 'Did your group leader guide you during the trip?', ar: 'هل أرشدكم مسؤول مجموعتكم خلال الرحلة؟', type: 'yesno' },
  ],
};
/** One zair's answers, with each question as it was asked then (the questions may change later). */
export interface FeedbackAnswer { id: string; text: string; type: QuestionType; value: number | boolean | string }
export interface FeedbackResponse { id: string; at: number; tour?: string; lang: 'en' | 'ar'; answers: FeedbackAnswer[] }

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

export interface SyncState {
  lastRun?: number; lastOk?: number; nkerpOk?: number; sheetOk?: number; flightsOk?: number; njfOk?: number;
  error?: string; sheetUrl?: string; running?: boolean; syncUser?: string; importedAt?: number; ms?: number;
}

/** admin: everything, and users; desk: everything but users; vajba: only the vajba stock and the vajba packets of each pick-up. */
export type Role = 'admin' | 'desk' | 'vajba';
export const ROLES: Role[] = ['admin', 'desk', 'vajba'];
export interface Me { user: string; name: string; admin: boolean; role: Role }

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
  vajbaLedger: VajbaLedger;   // packets handed out on past days, by kind
  files: LinkedFile[];
  firstSeen: Record<string, number>;
  sync: SyncState;
  log: SyncEvent[];
  history: string[];      // past dates the app has a record of (newest first)
  me: Me;
}

/** A past day as it was planned, kept so it can be seen, searched and billed after NKERP and the board move on. */
export interface DayRecord {
  date: string;
  legs: Leg[];
  tours: Record<string, TourInfo>;
  seats: Record<string, { seats: number; privatePax: number; skipped: number; infants: number; own: number; perPerson: boolean }>;
  settings: Pick<Settings, 'fleet' | 'waveMinutes' | 'vajbaKinds' | 'staffPerVehicle' | 'infantsTakeSeat' | 'pickupLead' | 'arrivalMeet' | 'routes'>;
  source: 'plan' | 'desk';
  savedAt: number;
}

/** What /api/day returns for a past date. */
export interface DayView { date: string; legs: Leg[]; waves: Wave[]; tours: Record<string, TourInfo>; seatsByLeg: DayRecord['seats']; source: DayRecord['source'] }

export interface User { id: string; name: string; admin: boolean; role: Role; createdAt: number; by?: string }
