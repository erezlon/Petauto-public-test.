import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import { Share } from '@capacitor/share';
import type { Locale, ServerLocale } from './i18n';
import { matchLanguage } from './languages';

/** The server a fresh install talks to: VITE_API_URL at build time (your own deployment), else the public demo. */
export const DEFAULT_SERVER = import.meta.env.VITE_API_URL || 'https://petauto-demo-khpu.onrender.com';

// ---- API types (subset of openapi/openapi.json) ----
export type Species = 'DOG' | 'CAT' | 'RABBIT' | 'BIRD' | 'REPTILE' | 'RODENT' | 'OTHER';
export type Sex = 'MALE' | 'FEMALE' | 'UNKNOWN';
export interface LocalizedText {
  he: string;
  en?: string;
  ar?: string;
}
export interface DisplayText {
  value: string;
  dir: 'rtl' | 'ltr';
}
export interface Money {
  amountAgorot: number;
  currency: 'ILS';
}
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}
export interface Me {
  id: string;
  email: string;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
  /** Short-lived signed link to the profile photo; absent on older servers. */
  photoUrl?: string | null;
  phone: string | null;
  locale: ServerLocale;
  country?: string;
  currency?: string;
  platformRole?: 'USER' | 'PLATFORM_ADMIN';
  vetProfile?: { licenseNumber: string; status: 'PENDING' | 'VERIFIED' | 'REJECTED' } | null;
}
export interface Pet {
  id: string;
  name: string;
  species: Species;
  breed: string | null;
  sex: Sex;
  neutered: boolean | null;
  dateOfBirth: string | null;
  dobIsEstimate: boolean;
  microchipNumber: string | null;
  emergencyAccessAllowed: boolean;
  photoUrl: string | null; // short-lived signed link (5 minutes)
  createdAt: string;
}
export interface NewPet {
  name: string;
  species: Species;
  sex: Sex;
  breed?: string | null;
  neutered?: boolean | null;
  dateOfBirth?: string | null;
  microchipNumber?: string | null;
}
export interface Vaccination {
  id: string;
  /** Absent on older servers; the visit form's "repeat last visit" uses it. */
  vaccineCode?: VaccineCode;
  vaccineName: LocalizedText;
  productName?: string | null;
  batchNumber?: string | null;
  administeredAt: string;
  nextDueAt: string | null;
}
/** A file on a visit (a lab report, an X-ray, a photo); only READY ones can be opened. */
export interface VisitAttachment {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  status: 'PENDING_UPLOAD' | 'READY' | 'REJECTED';
  createdAt: string;
}
export interface Visit {
  id: string;
  clinic: { id: string; name: LocalizedText };
  vet: { firstName: string; lastName: string };
  visitedAt: string;
  /** AMENDED and ENTERED_IN_ERROR versions stay in the history; a FINAL one with `supersedesId` is a correction. */
  status: 'FINAL' | 'AMENDED' | 'ENTERED_IN_ERROR';
  statusAt: string | null;
  /** Why it was entered in error. */
  statusReason: string | null;
  supersedesId: string | null;
  supersededById: string | null;
  /** Why this corrected version was written. */
  changeReason: string | null;
  reason: string | null;
  diagnosis: string | null;
  treatment: string | null;
  notes: string | null;
  weightGrams: number | null;
  contentAvailable: boolean;
  vaccinations: Vaccination[];
  /** Absent on older servers. */
  attachments?: VisitAttachment[];
}
export interface ChatGroup {
  id: string;
  kind: 'COMMUNITY' | 'DOG_PARK';
  name: string;
  description: string | null;
  citySlug: string | null;
  location: { lat: number; lng: number } | null;
  distanceKm: number | null;
  memberCount: number;
  joined: boolean;
  unreadCount: number;
  lastMessageAt: string | null;
}
export interface GroupMessage {
  id: string;
  body: string;
  deleted: boolean;
  dir: 'rtl' | 'ltr';
  mine: boolean;
  author: { id: string; displayName: string };
  createdAt: string;
}
export type ProductCategory = 'FOOD' | 'TREATS' | 'TOYS' | 'HEALTH' | 'GROOMING' | 'ACCESSORIES' | 'BEDS';
export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  dir: 'rtl' | 'ltr';
  category: ProductCategory;
  species: Species[];
  price: Money;
  inStock: boolean;
  stock: number;
}
export interface Shipping {
  name: string;
  phone: string;
  street: string;
  city: string;
  notes?: string;
}
export interface StoreOrder {
  id: string;
  status: 'PENDING_PAYMENT' | 'PAID' | 'CANCELLED';
  items: { productId: string; name: string; unitPrice: Money; quantity: number }[];
  subtotal: Money;
  shippingFee: Money;
  total: Money;
  vatIncluded: Money;
  shipping: Shipping;
  createdAt: string;
  paidAt: string | null;
}
export interface Trainer {
  id: string;
  name: string;
  citySlug: string;
  distanceKm: number;
  phone: string;
  email: string | null;
  specialties: string[];
  bio: string | null;
  priceFrom: Money | null;
  homeVisits: boolean;
}
export interface Insights {
  summary: string;
  breedNotes: string[];
  healthWatch: { title: string; detail: string; urgency: 'routine' | 'soon' | 'urgent' }[];
  lifestyleTips: string[];
  nextSteps: { title: string; when: string }[];
}
export interface AiMessage {
  id: string;
  role: 'USER' | 'ASSISTANT';
  kind: 'chat' | 'insights';
  text: string;
  insights: Insights | null;
  createdAt: string;
}
export interface Lifestyle {
  activity?: 'LOW' | 'MODERATE' | 'HIGH';
  home?: 'APARTMENT' | 'HOUSE' | 'HOUSE_WITH_YARD' | 'FARM';
  diet?: 'DRY' | 'WET' | 'MIXED' | 'RAW' | 'HOMEMADE';
  walksPerDay?: number;
  hoursAlonePerDay?: number;
  livesWith?: ('CHILDREN' | 'DOGS' | 'CATS' | 'OTHER_PETS')[];
  notes?: string;
}
export interface Weight {
  id: string;
  kg: number;
  measuredAt: string;
}
export type CareKind = 'MEDICATION' | 'FLEA_TICK' | 'DEWORMING' | 'GROOMING' | 'NAILS' | 'DENTAL' | 'OTHER';
export interface CareReminder {
  id: string;
  kind: CareKind;
  title: string;
  notes: string | null;
  everyDays: number | null;
  nextDueAt: string;
  lastDoneAt: string | null;
  overdue: boolean;
}
export interface AppConfig {
  pilot: boolean;
  features: { store: boolean; plans: boolean; ai: boolean };
  /** Current document versions; absent on older servers. */
  policies?: { terms: string; privacy: string };
  /** DEMO_MODE server: fictional data and simulated payments; absent on older servers (treated as demo). */
  demo?: boolean;
  /** Presentations only: one-tap logins as the seeded demo accounts; absent on older servers. */
  demoLogin?: boolean;
  demoAccounts?: DemoAccount[];
}
export type DemoRole = 'OWNER' | 'OWNER_INVOICES' | 'VET' | 'CLINIC_ADMIN' | 'ADMIN';
export interface DemoAccount {
  email: string;
  role: DemoRole;
  /** First name in the app's languages; the role is described by the app. */
  name: LocalizedText;
}
export interface MyClinic {
  clinicId: string;
  name: LocalizedText;
  roles: ('VET' | 'CLINIC_ADMIN')[];
  /** IANA zone the clinic's days are counted in; absent on older servers. */
  timeZone?: string;
}
export interface Patient {
  petId: string;
  name: string;
  species: Species;
  breed: string | null;
  dateOfBirth: string | null;
  microchipNumber: string | null;
  owner: { firstName: string; lastName: string; phone: string | null; email?: string } | null;
  organization: { name: LocalizedText; phone: string } | null;
  grant: { id: string; canWrite: boolean; expiresAt: string | null; createdAt: string };
  /** CRM fields; absent on older servers. */
  lastVisitAt?: string | null;
  nextVaccineDueAt?: string | null;
  openTasks?: number;
  balanceDueAgorot?: number;
}
export interface ChipLookup {
  petId: string;
  name: string;
  species: Species;
  breed: string | null;
  sex: Sex;
  clinicHasAccess: boolean;
}
export type VaccineCode =
  'RABIES' | 'DHPP' | 'LEPTO' | 'BORDETELLA' | 'FVRCP' | 'FELV' | 'RHDV' | 'MYXOMATOSIS' | 'OTHER';
export interface NewVisit {
  clinicId: string;
  visitedAt: string;
  reason?: string;
  diagnosis?: string;
  treatment?: string;
  notes?: string;
  weightGrams?: number;
  vaccinations: {
    vaccineCode: VaccineCode;
    administeredAt: string;
    nextDueAt?: string;
    productName?: string;
    batchNumber?: string;
  }[];
}
/** A corrected version of a visit: the full content again, plus why it changed. */
export type AmendVisit = NewVisit & { changeReason: string };
export type TriageUrgency = 'routine' | 'soon' | 'urgent' | 'emergency';
export interface TriageResult {
  summary: string;
  urgency: TriageUrgency;
  urgencyReason: string;
  differentials: { name: string; likelihood: 'high' | 'medium' | 'low'; why: string }[];
  redFlags: string[];
  suggestedWorkup: string[];
  questionsToAsk: string[];
  imageFindings: string[];
  notes: string;
}
export interface TriageNote {
  id: string;
  petId: string;
  clinicId: string;
  vet: { id: string; firstName: string; lastName: string };
  description: string;
  result: TriageResult;
  images: { url: string }[];
  urgency: TriageUrgency;
  model: string;
  createdAt: string;
  disclaimer: string;
}
export interface ClinicNote {
  id: string;
  body: string;
  author: { id: string; firstName: string; lastName: string };
  pinned: boolean;
  createdAt: string;
}
export type TaskKind = 'FOLLOW_UP' | 'RECALL' | 'CALL' | 'OTHER';
export interface ClinicTask {
  id: string;
  kind: TaskKind;
  title: string;
  details: string | null;
  dueAt: string | null;
  status: 'OPEN' | 'DONE';
  doneAt: string | null;
  pet: { id: string; name: string; species: Species } | null;
  assignee: { id: string; firstName: string; lastName: string } | null;
  createdBy: { id: string; firstName: string; lastName: string };
  createdAt: string;
}
export interface RecallRow {
  pet: { id: string; name: string; species: Species; photoUrl?: string | null };
  owner: { id: string; firstName: string; lastName: string; phone: string | null; email: string } | null;
  vaccineCode: VaccineCode;
  vaccineName: LocalizedText;
  nextDueAt: string;
  overdue: boolean;
  lastRecallAt: string | null;
}
export interface ClinicDashboard {
  visitsToday: number;
  visitsThisMonth: number;
  patients: number;
  vaccinesDue30d: number;
  openTasks: number;
  overdueTasks: number;
  unpaidInvoices: { count: number; totalAgorot: number };
  revenueThisMonthAgorot: number;
  /** The last 6 calendar months in the clinic's time zone, oldest first; quiet months are zeros. */
  /** The last six months, oldest first; absent on older servers. */
  history?: { month: string; visits: number; newPatients: number; revenueAgorot: number }[];
  recentVisits: {
    id: string;
    visitedAt: string;
    pet: { id: string; name: string; species: Species };
    vet: { firstName: string; lastName: string };
    reason: string | null;
  }[];
  upcomingTasks: ClinicTask[];
  recallsDue: RecallRow[];
}
export interface AdminDashboard {
  users: number;
  newUsers7d: number;
  pets: number;
  clinics: { active: number; total: number };
  vetsPendingReview: number;
  reportsOpen: number;
  visits7d: number;
  invoicesIssuedThisMonth: number;
  revenueThisMonthAgorot: number;
  triageNotes7d: number;
}
// Clinic billing
export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID';
export type PaymentMethod = 'CARD_ONLINE' | 'CARD_DESK' | 'CASH' | 'BANK_TRANSFER' | 'OTHER';
export interface BillingSettings {
  clinicId: string;
  legalName: string | null;
  taxId: string | null;
  invoicePrefix: string;
  vatRateBps: number;
  autoDraftOnVisit: boolean;
  onlinePayments: boolean;
  footerNote: string | null;
  nextNumber: number;
}
export interface PriceItem {
  id: string;
  clinicId: string;
  code: string;
  name: LocalizedText;
  displayName: string;
  unitPriceAgorot: number;
  vatRateBps: number;
  active: boolean;
  sortOrder: number;
}
export interface InvoiceSummary {
  id: string;
  clinicId: string;
  clinicName: LocalizedText;
  number: number | null;
  numberLabel: string | null;
  status: InvoiceStatus;
  currency: string;
  petId: string | null;
  petName: string | null;
  ownerId: string | null;
  ownerName: string | null;
  visitId: string | null;
  subtotalAgorot: number;
  vatAgorot: number;
  totalAgorot: number;
  issuedAt: string | null;
  dueAt: string | null;
  paidAt: string | null;
  paymentMethod: PaymentMethod | null;
  createdAt: string;
}
export interface InvoiceLine {
  id: string;
  priceItemId: string | null;
  description: string;
  quantity: number;
  unitPriceAgorot: number;
  vatRateBps: number;
  totalAgorot: number;
}
export interface Invoice extends InvoiceSummary {
  notes: string | null;
  paymentId: string | null;
  canPayOnline: boolean;
  lines: InvoiceLine[];
  clinic: {
    id: string;
    name: LocalizedText;
    legalName: string | null;
    taxId: string | null;
    address: LocalizedText;
    phone: string;
    footerNote: string | null;
  };
  pet: { id: string; name: string; species: Species } | null;
  owner: { id: string; displayName: string } | null;
}
export interface NewInvoiceLine {
  priceItemId?: string;
  description?: string;
  quantity: number;
  unitPriceAgorot?: number;
  vatRateBps?: number;
}
export interface AdminVet {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  licenseNumber: string;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  submittedAt: string;
}
export interface StaffMember {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  role: 'VET' | 'CLINIC_ADMIN';
  vetLicenseNumber: string | null;
  since: string;
}
export interface ModerationItem {
  targetType: 'POST' | 'COMMENT';
  targetId: string;
  reportCount: number;
  reasons: string[];
  body: string;
  status: 'VISIBLE' | 'HIDDEN';
  firstReportedAt: string;
}
export interface NewClinic {
  name: LocalizedText;
  address: LocalizedText;
  citySlug: string;
  cityName: LocalizedText;
  phone: string;
  location: { lat: number; lng: number };
  is24h: boolean;
  countryCode?: string;
  timeZone?: string;
}
export interface WorldPlace {
  name: string;
  countryCode: string;
  region: string;
  lat: number;
  lng: number;
  population: number;
  timeZone: string;
}
export interface WeeklyHours {
  dayOfWeek: number; // 0 = Sunday
  opensAt: string; // HH:mm
  closesAt: string; // HH:mm, 24:00 allowed
}
export interface ClinicFull {
  id: string;
  name: LocalizedText;
  address: LocalizedText;
  city: { slug: string; name: LocalizedText };
  phone: string;
  email: string | null;
  website: string | null;
  location: { lat: number; lng: number };
  is24h: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  hours: WeeklyHours[];
  /** IANA zone of the opening hours; absent on older servers. */
  timeZone?: string;
  /** Booking settings; absent on older servers. */
  onlineBooking?: boolean;
  slotMinutes?: number;
}
export interface NearbyClinic {
  id: string;
  display: { name: DisplayText; address: DisplayText; city: DisplayText };
  phone: string;
  is24h: boolean;
  openNow: boolean;
  distanceMeters: number;
  onlineBooking?: boolean;
  slotMinutes?: number;
}
export interface ClinicHit {
  id: string;
  display: { name: DisplayText; address: DisplayText; city: DisplayText };
  phone: string;
  is24h: boolean;
  openNow: boolean;
  onlineBooking?: boolean;
}
export type AppointmentStatus = 'REQUESTED' | 'CONFIRMED' | 'ARRIVED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
export interface AvailabilitySlot {
  startsAt: string;
  endsAt: string;
  available: boolean;
}
export interface Availability {
  date: string;
  timeZone: string;
  slotMinutes: number;
  onlineBooking: boolean;
  slots: AvailabilitySlot[];
}
export interface Appointment {
  id: string;
  clinicId: string;
  clinicName: LocalizedText;
  timeZone: string;
  petId: string;
  pet: { id: string; name: string; species: Species };
  /** Null for a pet held by an organization. */
  owner: { id: string; firstName: string; lastName: string; phone: string | null } | null;
  vet: { id: string; firstName: string; lastName: string } | null;
  bookedById: string;
  bookedByStaff: boolean;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  status: AppointmentStatus;
  cancelReason: string | null;
  visitId: string | null;
  createdAt: string;
}
export interface AccessGrant {
  id: string;
  kind: 'OWNER' | 'EMERGENCY';
  clinic: { id: string; name: LocalizedText };
  canWrite: boolean;
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED';
  expiresAt: string | null;
  createdAt: string;
}
export interface AccessLogEntry {
  at: string;
  action: string;
  outcome: 'ALLOWED' | 'DENIED';
  resourceType: string;
  actor: { role: string; name: string | null } | null;
  clinic: { id: string; name: LocalizedText } | null;
}
export interface Notification {
  id: string;
  type: string;
  data: Record<string, unknown>;
  read: boolean;
  createdAt: string;
}
export interface Coverage {
  serviceCategory: string;
  coveragePercent: number;
  perVisitDeductible: Money;
  annualCap: Money | null; // null: no cap
  waitingPeriodDays: number;
}
export interface Plan {
  id: string;
  code: string;
  name: LocalizedText;
  description: LocalizedText;
  price: Money;
  interval: 'MONTH' | 'YEAR';
  species: Species[];
  insured: boolean;
  coverage: Coverage[];
  multiPetDiscounts: { fromCount: number; discountPercent: number }[];
}
export interface Membership {
  id: string;
  petId: string;
  plan: { id: string; code: string; name: LocalizedText };
  sponsored: boolean;
  status: 'PENDING' | 'ACTIVE' | 'LAPSED' | 'CANCELLED';
  price: Money;
  discountPercent: number;
  interval: 'MONTH' | 'YEAR';
  startsAt: string | null;
  endsAt: string | null;
}
export interface Quote {
  lines: {
    petId: string;
    eligible: boolean;
    reason: string | null;
    discountPercent: number;
    basePrice: Money;
    price: Money;
  }[];
  total: Money;
}
export interface SponsorablePet {
  petId: string;
  name: string;
  species: Species;
  breed: string | null;
  sex: string;
  dateOfBirth: string | null;
  organization: { id: string; name: LocalizedText; citySlug: string | null };
}
export interface Sponsorship {
  id: string;
  petId: string;
  petName: string;
  organization: { id: string; name: LocalizedText };
  status: 'ACTIVE' | 'ENDED' | 'ADOPTED';
  membership: Membership;
  startedAt: string;
}
/** A privacy request: a copy of my data, or the deletion of my account. */
export interface DataRequest {
  id: string;
  type: 'EXPORT' | 'ERASURE';
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
  /** For erasure: the end of the grace period; it can be cancelled until then. */
  executeAfter: string;
  createdAt: string;
  completedAt: string | null;
  /** Completed exports only; a signed link valid for 15 minutes. */
  downloadUrl: string | null;
}
export interface LostReport {
  id: string;
  status: 'OPEN' | 'FOUND' | 'CLOSED' | 'EXPIRED';
  pet: { name: string; species: Species; breed: string | null; sex: string; photoUrl: string | null };
  lastSeenAt: string;
  approximateLocation: { lat: number; lng: number };
  description: string | null;
  reward: Money;
  expiresAt: string;
  createdAt: string;
  distanceMeters?: number;
  petId?: string;
  claimsCount?: number;
}
export interface Claim {
  id: string;
  reportId: string;
  status: 'SUBMITTED' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN';
  message: string | null;
  finder: { firstName: string; contactPhone: string | null };
  createdAt: string;
}
export interface Post {
  id: string;
  author: { id: string; displayName: string };
  body: string;
  dir: 'rtl' | 'ltr';
  pet: { id: string; name: string; species: Species } | null;
  commentCount: number;
  mine: boolean;
  createdAt: string;
}
export interface Comment {
  id: string;
  author: { id: string; displayName: string };
  body: string;
  dir: 'rtl' | 'ltr';
  mine: boolean;
  createdAt: string;
}
export interface ChatMessage {
  id: string;
  body: string;
  deleted: boolean;
  dir: 'rtl' | 'ltr';
  mine: boolean;
  createdAt: string;
}
export interface Conversation {
  id: string;
  other: { id: string; displayName: string; active: boolean };
  lostReport: { id: string; petName: string } | null;
  lastMessage: ChatMessage | null;
  unreadCount: number;
  blockedByMe: boolean;
  canSend: boolean;
}
export type ReportReason = 'SPAM' | 'ABUSE' | 'ANIMAL_CRUELTY' | 'MISINFORMATION' | 'OTHER';

/** RFC 9457 problem from the API, already localized by the server. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fieldErrors: { path: string; message: string }[] = [],
    /** The server's problem code (`consent_required`…), when it sent one. */
    readonly code?: string,
  ) {
    super(message);
  }
}

// ---- Session (persisted on the device) ----
const KEYS = { server: 'server', tokens: 'tokens', locale: 'locale', pet: 'selectedPet' };

async function get(key: string) {
  return (await Preferences.get({ key })).value;
}

export const settings = {
  get: (key: string) => get(key),
  set: (key: string, value: string) => Preferences.set({ key, value }),
  // Served by the API itself (web app at /app or /clinic): talk to that server.
  server: async () =>
    (await get(KEYS.server)) ??
    (/^\/(app|clinic)(\/|$)/.test(window.location.pathname) ? window.location.origin : DEFAULT_SERVER),
  setServer: (url: string) => Preferences.set({ key: KEYS.server, value: url.trim().replace(/\/+$/, '') }),
  // First launch: the phone's language when the app has it, else Hebrew.
  locale: async () => ((await get(KEYS.locale)) as Locale | null) ?? matchLanguage(navigator.language) ?? 'he',
  setLocale: (l: Locale) => Preferences.set({ key: KEYS.locale, value: l }),
  selectedPet: () => get(KEYS.pet),
  setSelectedPet: (id: string) => Preferences.set({ key: KEYS.pet, value: id }),
};

let tokens: TokenPair | null = null;
/** Why the app lost its session without the user logging out: the refresh token was rejected. */
export type LogoutReason = 'expired';
let onLoggedOut: (reason: LogoutReason) => void = () => {};

export async function loadSession(onLogout: (reason: LogoutReason) => void): Promise<boolean> {
  onLoggedOut = onLogout;
  const raw = await get(KEYS.tokens);
  tokens = raw ? (JSON.parse(raw) as TokenPair) : null;
  return tokens !== null;
}

async function saveTokens(t: TokenPair | null) {
  tokens = t;
  if (t) await Preferences.set({ key: KEYS.tokens, value: JSON.stringify(t) });
  else await Preferences.remove({ key: KEYS.tokens });
}

// ---- HTTP ----
let currentLocale: Locale = 'he';
export const setRequestLocale = (l: Locale) => (currentLocale = l);

// ---- Waking the free test server ----
// Render's free plan sleeps after 15 idle minutes; the first request then takes
// up to a minute. Requests that fail that way wait for /healthz and retry once,
// and the app shows a "connecting" banner meanwhile.
const wakeListeners = new Set<(waking: boolean) => void>();
export const onServerWaking = (fn: (waking: boolean) => void) => {
  wakeListeners.add(fn);
  return () => void wakeListeners.delete(fn);
};
const emitWaking = (w: boolean) => wakeListeners.forEach((fn) => fn(w));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const withTimeout = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
const WAKE_BUDGET_MS = 150_000;
const REQUEST_TIMEOUT_MS = 70_000;

let warming: Promise<boolean> | null = null;
/** Resolves true once the server answers /healthz (shows the banner if that takes a while). */
export function warmUp(): Promise<boolean> {
  warming ??= (async () => {
    const start = Date.now();
    const banner = setTimeout(() => emitWaking(true), 1500);
    try {
      while (Date.now() - start < WAKE_BUDGET_MS) {
        try {
          const res = await withTimeout(fetch(`${await settings.server()}/healthz`), 30_000);
          if (res.ok) return true;
        } catch {
          // still asleep, or no network
        }
        await sleep(3000);
      }
      return false;
    } finally {
      clearTimeout(banner);
      emitWaking(false);
      warming = null;
    }
  })();
  return warming;
}

const SLEEPY = new Set([0, 502, 503, 504]);

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  auth = true,
  retried = false,
  woke = false,
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': currentLocale };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && tokens) headers.Authorization = `Bearer ${tokens.accessToken}`;
  let res: Response | null = null;
  try {
    res = await withTimeout(
      fetch(`${await settings.server()}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      REQUEST_TIMEOUT_MS,
    );
  } catch {
    res = null;
  }
  // Reads and log-ins are safe to repeat; other writes are not retried blindly.
  // A device that knows it is offline is not a sleeping server: fail at once, with the retry.
  const repeatable = method === 'GET' || path.startsWith('/v1/auth/');
  if (!woke && repeatable && navigator.onLine !== false && SLEEPY.has(res?.status ?? 0)) {
    if (await warmUp()) return request<T>(method, path, body, auth, retried, true);
  }
  if (!res) throw new ApiError(0, 'network');
  if (res.status === 401 && auth && tokens && !retried) {
    if (await refresh()) return request<T>(method, path, body, auth, true, woke);
    await saveTokens(null);
    onLoggedOut('expired');
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    // A proxy's HTML error page while the server starts.
    throw new ApiError(res.status === 200 ? 502 : res.status, `HTTP ${res.status}`);
  }
  if (!res.ok) {
    const p = (data ?? {}) as {
      title?: string;
      detail?: string;
      code?: string;
      errors?: { path: string; message: string }[];
    };
    throw new ApiError(res.status, p.detail ?? p.title ?? `HTTP ${res.status}`, p.errors ?? [], p.code);
  }
  return data as T;
}

let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  // One refresh at a time: the refresh token rotates, so parallel 401s share it.
  refreshing ??= (async () => {
    try {
      if (!tokens) return false;
      const t = await request<TokenPair>('POST', '/v1/auth/refresh', { refreshToken: tokens.refreshToken }, false);
      await saveTokens(t);
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

const items = <T>(p: Promise<{ items: T[] }>) => p.then((r) => r.items);
const qs = (params: Record<string, string | number | undefined>) => {
  const s = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');
  return s ? `?${s}` : '';
};

/** Fetches a file with the session and hands it to the browser as a download (a CSV export). */
/**
 * Hands a file to the user: a download in a browser or the desktop app; on a
 * phone (where the WebView drops downloads) it is written to the app's cache
 * and offered through the system share sheet (calendar, files, mail…).
 */
export async function saveFile(blob: Blob, fileName: string) {
  if (Capacitor.isNativePlatform()) {
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
      reader.readAsDataURL(blob);
    });
    const { uri } = await Filesystem.writeFile({ path: fileName, data, directory: Directory.Cache });
    try {
      await Share.share({ title: fileName, url: uri });
    } catch (e) {
      // Dismissing the share sheet is not an error (the plugin rejects with "Share canceled").
      if (!/cancel/i.test(String((e as { message?: unknown } | null)?.message ?? e))) throw e;
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A fetch outside request(): a failed connection is reported the same way (ApiError 0, "server unreachable"). */
async function connect(fetchOnce: () => Promise<Response>): Promise<Response> {
  try {
    return await fetchOnce();
  } catch {
    throw new ApiError(0, 'network');
  }
}

export async function downloadFile(path: string, fileName: string) {
  const res = await connect(async () =>
    fetch(`${await settings.server()}${path}`, {
      headers: {
        ...(tokens ? { Authorization: `Bearer ${tokens.accessToken}` } : {}),
        'Accept-Language': currentLocale,
      },
    }),
  );
  if (!res.ok) throw new ApiError(res.status, res.statusText);
  await saveFile(await res.blob(), fileName);
}

/** A printable server page (an invoice, a certificate) fetched with the session, as HTML. */
export async function fetchDocument(path: string): Promise<string> {
  const res = await connect(async () =>
    fetch(`${await settings.server()}${path}`, {
      headers: {
        ...(tokens ? { Authorization: `Bearer ${tokens.accessToken}` } : {}),
        'Accept-Language': currentLocale,
      },
    }),
  );
  if (!res.ok) throw new ApiError(res.status, res.statusText);
  return res.text();
}

/**
 * The WebView's own fetch, not Capacitor's native HTTP bridge, for storage links: binary
 * bodies go through unchanged, and the storage link allows any origin (like a bucket's CORS).
 */
const webFetch = () => (window as { CapacitorWebFetch?: typeof fetch }).CapacitorWebFetch ?? fetch;

/** Uploads a resized JPEG through a signed link, then attaches it: `<base>/upload-url`, PUT to storage, PUT `<base>`. */
async function uploadPhoto<T>(base: string, photo: Blob): Promise<T> {
  const slot = await request<{ key: string; upload: { url: string } }>('POST', `${base}/upload-url`, {
    contentType: 'image/jpeg',
    sizeBytes: photo.size,
  });
  const res = await connect(() =>
    webFetch()(slot.upload.url, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: photo,
    }),
  );
  if (!res.ok) throw new ApiError(res.status, `Upload failed (${res.status})`);
  return request<T>('PUT', base, { key: slot.key });
}

// ---- Endpoints ----
export const api = {
  // Account
  async login(email: string, password: string) {
    await saveTokens(await request<TokenPair>('POST', '/v1/auth/login', { email, password }, false));
  },
  /** Presentations only: logs in as a seeded demo account (see AppConfig.demoAccounts). */
  async demoLogin(email: string) {
    await saveTokens(await request<TokenPair>('POST', '/v1/auth/demo-login', { email }, false));
  },
  async register(input: { email: string; password: string; firstName: string; lastName: string; phone?: string }) {
    const res = await request<{ tokens: TokenPair }>(
      'POST',
      '/v1/auth/register',
      { ...input, locale: currentLocale, acceptTerms: true, acceptPrivacyPolicy: true },
      false,
    );
    await saveTokens(res.tokens);
  },
  async logout() {
    if (tokens)
      await request('POST', '/v1/auth/logout', { refreshToken: tokens.refreshToken }, true, true).catch(() => {});
    await saveTokens(null);
  },
  me: () => request<Me>('GET', '/v1/me'),
  updateMe: (patch: Partial<Pick<Me, 'firstName' | 'lastName' | 'phone' | 'locale' | 'country' | 'currency'>>) =>
    request<Me>('PATCH', '/v1/me', patch),
  verifyEmail: (token: string) => request<void>('POST', '/v1/auth/verify-email', { token }, false),
  /** Always answers 202: whether the address has an account is not disclosed. */
  forgotPassword: (email: string) => request<unknown>('POST', '/v1/auth/password/forgot', { email }, false),
  resetPassword: (token: string, newPassword: string) =>
    request<void>('POST', '/v1/auth/password/reset', { token, newPassword }, false),
  resendVerification: () => request<unknown>('POST', '/v1/auth/resend-verification'),
  requestExport: () => request<DataRequest>('POST', '/v1/me/data-export'),
  dataRequests: () => items(request<{ items: DataRequest[] }>('GET', '/v1/me/data-requests')),
  /** Schedules the account's erasure after the server's grace period; needs the current password. */
  requestErasure: (password: string) => request<DataRequest>('POST', '/v1/me/erasure', { password }),
  /** Calls off a scheduled erasure while it is still PENDING (409 once it runs). */
  cancelErasure: () => request<DataRequest>('POST', '/v1/me/erasure/cancel'),

  // Pets and medical records
  pets: () => items(request<{ items: Pet[] }>('GET', '/v1/pets')),
  createPet: (p: NewPet) => request<Pet>('POST', '/v1/pets', p),
  deletePet: (id: string) => request<void>('DELETE', `/v1/pets/${id}`),
  updatePet: (id: string, patch: Partial<NewPet & { emergencyAccessAllowed: boolean }>) =>
    request<Pet>('PATCH', `/v1/pets/${id}`, patch),
  /** Uploads a (resized) JPEG to the signed link the API hands out, then attaches it. */
  setPetPhoto: (petId: string, photo: Blob) => uploadPhoto<Pet>(`/v1/pets/${petId}/photo`, photo),
  removePetPhoto: (petId: string) => request<void>('DELETE', `/v1/pets/${petId}/photo`),
  setMyPhoto: (photo: Blob) => uploadPhoto<Me>('/v1/me/photo', photo),
  removeMyPhoto: () => request<void>('DELETE', '/v1/me/photo'),
  /**
   * One page of a pet's visits, newest first; `nextCursor` fetches the older ones. Amended and
   * entered-in-error versions are included, so a correction and its reason are visible.
   */
  visits: (petId: string, cursor?: string) =>
    request<{ items: Visit[]; nextCursor: string | null }>(
      'GET',
      `/v1/pets/${petId}/visits${qs({ cursor, limit: 50, includeHistory: 'true' })}`,
    ),
  vaccinations: (petId: string) => items(request<{ items: Vaccination[] }>('GET', `/v1/pets/${petId}/vaccinations`)),
  grants: (petId: string) => items(request<{ items: AccessGrant[] }>('GET', `/v1/pets/${petId}/access-grants`)),
  grant: (petId: string, clinicId: string) =>
    request<AccessGrant>('POST', `/v1/pets/${petId}/access-grants`, { clinicId, canWrite: true }),
  revokeGrant: (petId: string, grantId: string) =>
    request<void>('DELETE', `/v1/pets/${petId}/access-grants/${grantId}`),
  accessLog: (petId: string) =>
    items(request<{ items: AccessLogEntry[] }>('GET', `/v1/pets/${petId}/access-log?limit=50`)),

  // Clinics
  clinicsNear: (lat: number, lng: number, opts: { radiusKm?: number; openNow?: boolean } = {}) =>
    items(
      request<{ items: NearbyClinic[] }>(
        'GET',
        `/v1/clinics/near${qs({ lat, lng, radiusKm: opts.radiusKm ?? 15, openNow: opts.openNow ? 'true' : undefined })}`,
        undefined,
        false,
      ),
    ),
  searchClinics: (q: string) =>
    items(request<{ items: ClinicHit[] }>('GET', `/v1/clinics${qs({ q, limit: 20 })}`, undefined, false)),

  // Notifications
  notifications: () => request<{ items: Notification[]; unreadCount: number }>('GET', '/v1/me/notifications?limit=50'),
  readAllNotifications: () => request<void>('POST', '/v1/me/notifications/read-all'),

  // Membership and sponsorship
  plans: (species?: Species) => items(request<{ items: Plan[] }>('GET', `/v1/membership/plans${qs({ species })}`)),
  quote: (planId: string, petIds: string[]) => request<Quote>('POST', '/v1/membership/quote', { planId, petIds }),
  enroll: (petId: string, planId: string) => request<Membership>('POST', `/v1/pets/${petId}/memberships`, { planId }),
  myMemberships: () => items(request<{ items: Membership[] }>('GET', '/v1/me/memberships')),
  cancelMembership: (id: string) => request<Membership>('POST', `/v1/memberships/${id}/cancel`),
  sponsorable: () => items(request<{ items: SponsorablePet[] }>('GET', '/v1/sponsorships/available?limit=50')),
  sponsor: (petId: string, planId: string) =>
    request<Sponsorship>('POST', `/v1/pets/${petId}/sponsorships`, { planId }),
  mySponsorships: () => items(request<{ items: Sponsorship[] }>('GET', '/v1/me/sponsorships')),

  // Lost and found
  lostNear: (lat: number, lng: number, radiusKm = 25) =>
    items(request<{ items: LostReport[] }>('GET', `/v1/lost-reports/near${qs({ lat, lng, radiusKm, limit: 50 })}`)),
  myLostReports: () => items(request<{ items: LostReport[] }>('GET', '/v1/me/lost-reports')),
  reportLost: (input: {
    petId: string;
    lastSeenAt: string;
    location: { lat: number; lng: number };
    description?: string;
  }) => request<{ report: LostReport }>('POST', '/v1/lost-reports', input).then((r) => r.report),
  closeLostReport: (id: string) => request<LostReport>('POST', `/v1/lost-reports/${id}/cancel`),
  claimFound: (id: string, message: string, contactPhone?: string) =>
    request<Claim>('POST', `/v1/lost-reports/${id}/claims`, { message, ...(contactPhone ? { contactPhone } : {}) }),
  claims: (reportId: string) => items(request<{ items: Claim[] }>('GET', `/v1/lost-reports/${reportId}/claims`)),
  acceptClaim: (reportId: string, claimId: string) =>
    request<unknown>('POST', `/v1/lost-reports/${reportId}/claims/${claimId}/accept`),
  rejectClaim: (reportId: string, claimId: string) =>
    request<unknown>('POST', `/v1/lost-reports/${reportId}/claims/${claimId}/reject`),

  // Community
  feed: (cursor?: string) =>
    request<{ items: Post[]; nextCursor: string | null }>('GET', `/v1/feed${qs({ cursor, limit: 20 })}`),
  createPost: (body: string, petId?: string) =>
    request<Post>('POST', '/v1/posts', { body, lang: currentLocale, ...(petId ? { petId } : {}) }),
  deletePost: (id: string) => request<void>('DELETE', `/v1/posts/${id}`),
  reportPost: (id: string, reason: ReportReason) => request<void>('POST', `/v1/posts/${id}/report`, { reason }),
  comments: (postId: string) => items(request<{ items: Comment[] }>('GET', `/v1/posts/${postId}/comments?limit=50`)),
  comment: (postId: string, body: string) => request<Comment>('POST', `/v1/posts/${postId}/comments`, { body }),

  // Chat
  conversations: () => request<{ items: Conversation[]; unreadTotal: number }>('GET', '/v1/conversations'),
  openConversation: (target: { userId: string } | { lostReportId: string }) =>
    request<Conversation>('POST', '/v1/conversations', target),
  conversation: (id: string) => request<Conversation>('GET', `/v1/conversations/${id}`),
  messages: (id: string, after?: string) =>
    request<{ items: ChatMessage[]; hasMore: boolean }>(
      'GET',
      `/v1/conversations/${id}/messages${qs({ after, limit: 100 })}`,
    ),
  send: (id: string, body: string) => request<ChatMessage>('POST', `/v1/conversations/${id}/messages`, { body }),
  markRead: (id: string) => request<void>('POST', `/v1/conversations/${id}/read`),
  setBlocked: (id: string, blocked: boolean) =>
    request<Conversation>('POST', `/v1/conversations/${id}/${blocked ? 'block' : 'unblock'}`),

  // Groups and dog parks
  groups: (q: { kind?: 'COMMUNITY' | 'DOG_PARK'; q?: string; lat?: number; lng?: number; radiusKm?: number } = {}) =>
    items(request<{ items: ChatGroup[] }>('GET', `/v1/groups${qs(q)}`)),
  myGroups: () => request<{ items: ChatGroup[]; unreadTotal: number }>('GET', '/v1/me/groups'),
  group: (id: string) => request<ChatGroup>('GET', `/v1/groups/${id}`),
  createGroup: (name: string, description?: string) =>
    request<ChatGroup>('POST', '/v1/groups', { name, ...(description ? { description } : {}) }),
  joinGroup: (id: string) => request<ChatGroup>('POST', `/v1/groups/${id}/join`),
  leaveGroup: (id: string) => request<void>('POST', `/v1/groups/${id}/leave`),
  groupMessages: (id: string, after?: string) =>
    request<{ items: GroupMessage[]; hasMore: boolean }>('GET', `/v1/groups/${id}/messages${qs({ after, limit: 50 })}`),
  sendToGroup: (id: string, body: string) => request<GroupMessage>('POST', `/v1/groups/${id}/messages`, { body }),
  readGroup: (id: string) => request<void>('POST', `/v1/groups/${id}/read`),
  deleteGroupMessage: (id: string, messageId: string) =>
    request<void>('DELETE', `/v1/groups/${id}/messages/${messageId}`),

  // Store
  products: (q: { species?: Species; category?: ProductCategory; q?: string } = {}) =>
    request<{ items: Product[]; freeShippingFrom: Money; shippingFee: Money; testMode: boolean }>(
      'GET',
      `/v1/store/products${qs(q)}`,
    ),
  placeOrder: (lines: { productId: string; quantity: number }[], shipping: Shipping) =>
    request<{ order: StoreOrder; clientSecret: string; testMode: boolean }>('POST', '/v1/store/orders', {
      items: lines,
      shipping,
    }),
  testPay: (id: string) => request<StoreOrder>('POST', `/v1/store/orders/${id}/test-pay`),
  cancelOrder: (id: string) => request<StoreOrder>('POST', `/v1/store/orders/${id}/cancel`),
  myOrders: () => items(request<{ items: StoreOrder[] }>('GET', '/v1/me/orders')),

  // Trainers
  trainersNear: (lat: number, lng: number, specialty?: string) =>
    items(request<{ items: Trainer[] }>('GET', `/v1/trainers/near${qs({ lat, lng, radiusKm: 60, specialty })}`)),

  // AI assistant
  assistant: (petId: string) =>
    request<{ available: boolean; consented: boolean; messages: AiMessage[] }>('GET', `/v1/pets/${petId}/assistant`),
  insights: (petId: string) => request<AiMessage>('POST', `/v1/pets/${petId}/assistant/insights`),
  ask: (petId: string, text: string) =>
    request<{ question: AiMessage; answer: AiMessage }>('POST', `/v1/pets/${petId}/assistant/messages`, { text }),
  clearAssistant: (petId: string) => request<void>('DELETE', `/v1/pets/${petId}/assistant`),
  consents: () =>
    items(request<{ items: { type: string; version: string; granted: boolean }[] }>('GET', '/v1/me/consents')),
  setAiConsent: (granted: boolean) => request<unknown>('POST', '/v1/me/consents', { type: 'AI_ASSISTANT', granted }),
  setConsent: (type: string, granted: boolean) => request<unknown>('POST', '/v1/me/consents', { type, granted }),
  lifestyle: (petId: string) => request<Lifestyle>('GET', `/v1/pets/${petId}/lifestyle`),
  setLifestyle: (petId: string, l: Lifestyle) => request<Lifestyle>('PUT', `/v1/pets/${petId}/lifestyle`, l),

  // Care log
  weights: (petId: string) => items(request<{ items: Weight[] }>('GET', `/v1/pets/${petId}/weights`)),
  addWeight: (petId: string, kg: number) => request<Weight>('POST', `/v1/pets/${petId}/weights`, { kg }),
  deleteWeight: (petId: string, id: string) => request<void>('DELETE', `/v1/pets/${petId}/weights/${id}`),
  care: (petId: string) => items(request<{ items: CareReminder[] }>('GET', `/v1/pets/${petId}/care`)),
  addCare: (petId: string, c: { kind: CareKind; title: string; everyDays?: number; nextDueAt: string }) =>
    request<CareReminder>('POST', `/v1/pets/${petId}/care`, c),
  careDone: (petId: string, id: string) => request<CareReminder | null>('POST', `/v1/pets/${petId}/care/${id}/done`),
  deleteCare: (petId: string, id: string) => request<void>('DELETE', `/v1/pets/${petId}/care/${id}`),

  // Server and clinic
  appConfig: () => request<AppConfig>('GET', '/v1/app-config', undefined, false),
  applyAsVet: (licenseNumber: string) => request<unknown>('POST', '/v1/me/vet-profile', { licenseNumber }),
  myClinics: () => items(request<{ items: MyClinic[] }>('GET', '/v1/me/clinics')),
  patients: (clinicId: string) => items(request<{ items: Patient[] }>('GET', `/v1/clinics/${clinicId}/patients`)),
  lookupChip: (chip: string, clinicId: string) =>
    request<ChipLookup>('GET', `/v1/pets/lookup${qs({ chip, clinicId })}`),
  /** Finds or opens the chat between me and the owner of a pet shared with the clinic (409 if they blocked me). */
  contactOwner: (clinicId: string, petId: string) =>
    request<{ conversationId: string }>('POST', `/v1/clinics/${clinicId}/pets/${petId}/contact`),
  /** Finds a pet by the 8-character member number printed on the owner's card (and in its QR code). */
  lookupMember: (member: string, clinicId: string) =>
    request<ChipLookup>('GET', `/v1/pets/lookup${qs({ member, clinicId })}`),
  clinicVisits: (petId: string, clinicId: string) =>
    items(
      request<{ items: Visit[] }>(
        'GET',
        `/v1/pets/${petId}/visits${qs({ clinicId, limit: 50, includeHistory: 'true' })}`,
      ),
    ),
  clinicVaccinations: (petId: string, clinicId: string) =>
    items(request<{ items: Vaccination[] }>('GET', `/v1/pets/${petId}/vaccinations${qs({ clinicId })}`)),
  recordVisit: (petId: string, v: NewVisit) => request<Visit>('POST', `/v1/pets/${petId}/visits`, v),
  /** Records are never edited in place: a corrected version is added and the original becomes AMENDED. */
  amendVisit: (petId: string, visitId: string, v: AmendVisit) =>
    request<Visit>('POST', `/v1/pets/${petId}/visits/${visitId}/amend`, v),
  /** Retracts a visit saved by mistake; it stays in the history as ENTERED_IN_ERROR with the reason. */
  markVisitInError: (petId: string, visitId: string, clinicId: string, reason: string) =>
    request<Visit>('POST', `/v1/pets/${petId}/visits/${visitId}/entered-in-error`, { clinicId, reason }),
  /** Attaches a file to a visit the clinic wrote: a signed upload link, PUT to storage, then confirm. */
  attachToVisit: async (visitId: string, clinicId: string, file: Blob, fileName: string, contentType: string) => {
    const slot = await request<{
      attachment: VisitAttachment;
      upload: { url: string; headers: Record<string, string> };
    }>('POST', `/v1/visits/${visitId}/attachments`, { clinicId, fileName, contentType, sizeBytes: file.size });
    const res = await webFetch()(slot.upload.url, { method: 'PUT', headers: slot.upload.headers, body: file });
    if (!res.ok) throw new ApiError(res.status, `Upload failed (${res.status})`);
    return request<VisitAttachment>('POST', `/v1/visits/${visitId}/attachments/${slot.attachment.id}/complete`, {
      clinicId,
    });
  },
  /** Fetches a visit's file through its short-lived link and hands it to the user (download or share sheet). */
  openAttachment: async (visitId: string, attachmentId: string, fileName: string, clinicId?: string) => {
    const { url } = await request<{ url: string; expiresAt: string }>(
      'GET',
      `/v1/visits/${visitId}/attachments/${attachmentId}/download-url${qs({ clinicId })}`,
    );
    const res = await webFetch()(url);
    if (!res.ok) throw new ApiError(res.status, `Download failed (${res.status})`);
    await saveFile(await res.blob(), fileName);
  },
  triage: (
    petId: string,
    body: { clinicId: string; description: string; images: { contentType: string; dataBase64: string }[] },
  ) => request<TriageNote>('POST', `/v1/pets/${petId}/triage`, body),
  // Clinic CRM and dashboards
  clinicDashboard: (clinicId: string) => request<ClinicDashboard>('GET', `/v1/clinics/${clinicId}/dashboard`),
  adminDashboard: () => request<AdminDashboard>('GET', '/v1/admin/dashboard'),
  clinicNotes: (clinicId: string, petId: string) =>
    items(request<{ items: ClinicNote[] }>('GET', `/v1/clinics/${clinicId}/pets/${petId}/notes`)),
  addClinicNote: (clinicId: string, petId: string, body: string) =>
    request<ClinicNote>('POST', `/v1/clinics/${clinicId}/pets/${petId}/notes`, { body }),
  pinClinicNote: (clinicId: string, petId: string, id: string, pinned: boolean) =>
    request<ClinicNote>('PATCH', `/v1/clinics/${clinicId}/pets/${petId}/notes/${id}`, { pinned }),
  deleteClinicNote: (clinicId: string, petId: string, id: string) =>
    request<void>('DELETE', `/v1/clinics/${clinicId}/pets/${petId}/notes/${id}`),
  clinicTasks: (
    clinicId: string,
    f: { status?: 'OPEN' | 'DONE'; petId?: string; due?: 'overdue' | 'today' | 'week' } = {},
  ) => items(request<{ items: ClinicTask[] }>('GET', `/v1/clinics/${clinicId}/tasks${qs(f)}`)),
  addClinicTask: (
    clinicId: string,
    tsk: { title: string; details?: string; kind: TaskKind; dueAt?: string; petId?: string; assigneeId?: string },
  ) => request<ClinicTask>('POST', `/v1/clinics/${clinicId}/tasks`, tsk),
  updateClinicTask: (
    clinicId: string,
    id: string,
    patch: Partial<{ status: 'OPEN' | 'DONE'; title: string; dueAt: string | null; assigneeId: string | null }>,
  ) => request<ClinicTask>('PATCH', `/v1/clinics/${clinicId}/tasks/${id}`, patch),
  deleteClinicTask: (clinicId: string, id: string) => request<void>('DELETE', `/v1/clinics/${clinicId}/tasks/${id}`),
  recalls: (clinicId: string, days = 30) =>
    items(request<{ items: RecallRow[] }>('GET', `/v1/clinics/${clinicId}/recalls${qs({ days })}`)),
  sendRecall: (clinicId: string, petId: string, vaccineCode: VaccineCode) =>
    request<unknown>('POST', `/v1/clinics/${clinicId}/recalls`, { petId, vaccineCode }),
  /** Sends every due recall not reminded in the last 14 days. */
  sendAllRecalls: (clinicId: string, days = 30) =>
    request<{ sent: number; skipped: number }>('POST', `/v1/clinics/${clinicId}/recalls/send-all`, { days }),
  // Billing (clinic side)
  billingSettings: (clinicId: string) => request<BillingSettings>('GET', `/v1/clinics/${clinicId}/billing`),
  updateBillingSettings: (clinicId: string, patch: Partial<Omit<BillingSettings, 'clinicId' | 'nextNumber'>>) =>
    request<BillingSettings>('PUT', `/v1/clinics/${clinicId}/billing`, patch),
  priceItems: (clinicId: string, includeInactive = false) =>
    items(
      request<{ items: PriceItem[] }>(
        'GET',
        `/v1/clinics/${clinicId}/price-items${qs(includeInactive ? { includeInactive: 'true' } : {})}`,
      ),
    ),
  addPriceItem: (
    clinicId: string,
    item: { code: string; name: LocalizedText; unitPriceAgorot: number; vatRateBps?: number; sortOrder?: number },
  ) => request<PriceItem>('POST', `/v1/clinics/${clinicId}/price-items`, item),
  updatePriceItem: (
    clinicId: string,
    id: string,
    patch: Partial<{ code: string; name: LocalizedText; unitPriceAgorot: number; vatRateBps: number; active: boolean }>,
  ) => request<PriceItem>('PATCH', `/v1/clinics/${clinicId}/price-items/${id}`, patch),
  invoices: (clinicId: string, f: { status?: InvoiceStatus; petId?: string } = {}) =>
    items(request<{ items: InvoiceSummary[] }>('GET', `/v1/clinics/${clinicId}/invoices${qs({ ...f, limit: 100 })}`)),
  invoice: (clinicId: string, id: string) => request<Invoice>('GET', `/v1/clinics/${clinicId}/invoices/${id}`),
  createInvoice: (
    clinicId: string,
    body: { petId?: string; visitId?: string; lines: NewInvoiceLine[]; notes?: string; dueAt?: string },
  ) => request<Invoice>('POST', `/v1/clinics/${clinicId}/invoices`, body),
  updateInvoice: (clinicId: string, id: string, body: { lines?: NewInvoiceLine[]; notes?: string; dueAt?: string }) =>
    request<Invoice>('PATCH', `/v1/clinics/${clinicId}/invoices/${id}`, body),
  issueInvoice: (clinicId: string, id: string) =>
    request<Invoice>('POST', `/v1/clinics/${clinicId}/invoices/${id}/issue`),
  payInvoiceAtDesk: (clinicId: string, id: string, method: Exclude<PaymentMethod, 'CARD_ONLINE'>, reference?: string) =>
    request<Invoice>('POST', `/v1/clinics/${clinicId}/invoices/${id}/payments`, {
      method,
      ...(reference ? { reference } : {}),
    }),
  voidInvoice: (clinicId: string, id: string, reason: string) =>
    request<Invoice>('POST', `/v1/clinics/${clinicId}/invoices/${id}/void`, { reason }),
  /**
   * A printable server page (an invoice, a certificate) opened in a new browser tab.
   * Web browsers only: a phone's WebView and the desktop app's single window load the "new
   * window" over the app with no way back, so screens go through useOpenDocument (ui.tsx),
   * which shows it in-app there.
   */
  openHtml: async (path: string) => {
    const html = await fetchDocument(path);
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const w = window.open(url, '_blank');
    if (!w) window.location.assign(url);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
  /** Path of the printable vaccination certificate, for openHtml. Staff pass the clinic that issues it. */
  certificateUrl: (petId: string, clinicId?: string) => `/v1/pets/${petId}/certificate${qs({ clinicId })}`,
  // CSV exports for the desk and the accountant (downloaded with the session)
  exportPatientsCsv: (clinicId: string) => downloadFile(`/v1/clinics/${clinicId}/patients.csv`, 'patients.csv'),
  exportInvoicesCsv: (clinicId: string, f: { status?: InvoiceStatus; from?: string; to?: string } = {}) =>
    downloadFile(`/v1/clinics/${clinicId}/invoices.csv${qs(f)}`, 'invoices.csv'),
  // Billing (owner side)
  myInvoices: () => items(request<{ items: InvoiceSummary[] }>('GET', '/v1/me/invoices')),
  myInvoice: (id: string) => request<Invoice>('GET', `/v1/me/invoices/${id}`),
  payInvoice: (id: string) =>
    request<{ paymentId: string; clientSecret: string; testMode: boolean }>('POST', `/v1/me/invoices/${id}/pay`),
  testPayInvoice: (id: string) => request<unknown>('POST', `/v1/me/invoices/${id}/test-pay`),
  triageNotes: (petId: string, clinicId?: string) =>
    items(request<{ items: TriageNote[] }>('GET', `/v1/pets/${petId}/triage${qs({ clinicId })}`)),

  // Appointments (owner side)
  availability: (clinicId: string, date: string) =>
    request<Availability>('GET', `/v1/clinics/${clinicId}/availability${qs({ date })}`),
  book: (body: { clinicId: string; petId: string; startsAt: string; reason?: string }) =>
    request<Appointment>('POST', '/v1/appointments', body),
  myAppointments: (f: { from?: string; to?: string } = {}) =>
    items(request<{ items: Appointment[] }>('GET', `/v1/me/appointments${qs(f)}`)),
  cancelMyAppointment: (id: string, reason?: string) =>
    request<Appointment>('POST', `/v1/me/appointments/${id}/cancel`, reason ? { reason } : {}),
  // Appointments (clinic side)
  clinicAppointments: (
    clinicId: string,
    f: { date?: string; from?: string; to?: string; status?: AppointmentStatus } = {},
  ) => items(request<{ items: Appointment[] }>('GET', `/v1/clinics/${clinicId}/appointments${qs(f)}`)),
  bookForPatient: (clinicId: string, body: { petId: string; startsAt: string; reason?: string }) =>
    request<Appointment>('POST', `/v1/clinics/${clinicId}/appointments`, body),
  confirmAppointment: (clinicId: string, id: string) =>
    request<Appointment>('POST', `/v1/clinics/${clinicId}/appointments/${id}/confirm`),
  cancelAppointment: (clinicId: string, id: string, reason?: string) =>
    request<Appointment>('POST', `/v1/clinics/${clinicId}/appointments/${id}/cancel`, reason ? { reason } : {}),
  arrive: (clinicId: string, id: string) =>
    request<Appointment>('POST', `/v1/clinics/${clinicId}/appointments/${id}/arrive`),
  noShow: (clinicId: string, id: string) =>
    request<Appointment>('POST', `/v1/clinics/${clinicId}/appointments/${id}/no-show`),
  completeAppointment: (clinicId: string, id: string, visitId: string) =>
    request<Appointment>('POST', `/v1/clinics/${clinicId}/appointments/${id}/complete`, { visitId }),

  // Clinic staff and PetAuto admins
  clinicStaff: (clinicId: string) => items(request<{ items: StaffMember[] }>('GET', `/v1/clinics/${clinicId}/staff`)),
  addStaff: (clinicId: string, email: string, role: 'VET' | 'CLINIC_ADMIN') =>
    request<StaffMember>('POST', `/v1/clinics/${clinicId}/staff`, { email, role }),
  removeStaff: (clinicId: string, userId: string, role: 'VET' | 'CLINIC_ADMIN') =>
    request<void>('DELETE', `/v1/clinics/${clinicId}/staff/${userId}${qs({ role })}`),
  adminVets: (status: 'PENDING' | 'VERIFIED' | 'REJECTED') =>
    items(request<{ items: AdminVet[] }>('GET', `/v1/admin/vets${qs({ status, limit: 100 })}`)),
  reviewVet: (userId: string, decision: 'VERIFIED' | 'REJECTED') =>
    request<unknown>('POST', `/v1/admin/vets/${userId}/review`, { decision }),
  createClinic: (c: NewClinic) => request<{ id: string }>('POST', '/v1/clinics', c),
  moderation: () => items(request<{ items: ModerationItem[] }>('GET', '/v1/admin/moderation')),
  resolveModeration: (targetType: 'POST' | 'COMMENT', targetId: string, action: 'HIDE' | 'DISMISS') =>
    request<void>('POST', '/v1/admin/moderation/resolve', { targetType, targetId, action }),
  clinic: (id: string) => request<ClinicFull>('GET', `/v1/clinics/${id}`),
  updateClinic: (
    id: string,
    patch: Partial<
      Pick<
        ClinicFull,
        'name' | 'address' | 'phone' | 'email' | 'website' | 'is24h' | 'status' | 'onlineBooking' | 'slotMinutes'
      >
    >,
  ) => request<ClinicFull>('PATCH', `/v1/clinics/${id}`, patch),
  setClinicHours: (id: string, hours: WeeklyHours[]) =>
    request<ClinicFull>('PUT', `/v1/clinics/${id}/hours`, { hours }),
  searchPlaces: (q: string, country?: string) =>
    items(
      request<{ items: WorldPlace[] }>('GET', `/v1/places/search${qs({ q, country, limit: 10 })}`, undefined, false),
    ),
  nearestPlace: (lat: number, lng: number) =>
    request<{ place: WorldPlace | null }>('GET', `/v1/places/nearest${qs({ lat, lng })}`, undefined, false),
  fxRate: (to: string) =>
    request<{ rate: number | null; date: string | null }>('GET', `/v1/fx${qs({ to })}`, undefined, false),
};
