import { lookupLabel } from '@/i18n';

// AUTOMATICALLY GENERATED TYPES - DO NOT EDIT

export type LookupValue = { key: string; label: string };
/** A raw record URL (applookup reference). NEVER render this directly
 *  in JSX — it is a URL, not a display value. Show the enriched `*Name`
 *  field or resolve it via the entity map instead. Assignable to/from
 *  string everywhere; the `& {}` keeps the alias NAME visible in tsc
 *  error messages (a plain primitive alias gets normalized away). */
export type RecordUrl = string & {};
export type GeoLocation = { lat: number; long: number; info?: string };
/** A geo value as the REST API takes it on WRITE: `info` is required there
 *  (400 illegal_field_value "must contain the key 'info'" without it). A point
 *  nobody named — the device's position, a map click — is named by its
 *  coordinates. Every write path calls this (service, public client); anything
 *  that is not a point passes through untouched. */
export function geoForWire(v: unknown): unknown {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
  const g = v as { lat?: unknown; long?: unknown; info?: unknown };
  if (typeof g.lat !== 'number' || typeof g.long !== 'number') return v;
  if (typeof g.info === 'string' && g.info.trim()) return v;
  return { ...g, info: `${g.lat.toFixed(5)}, ${g.long.toFixed(5)}` };
}

export type AttachmentType = 'file' | 'note' | 'url' | 'json';
export interface Attachment {
  id: string;
  type: AttachmentType;
  label: string | null;
  value: string | null;
  active: boolean;
  createdat?: string | null;
  updatedat?: string | null;
}

export interface AttachmentInput {
  type: AttachmentType;
  label?: string;
  value: string;
  active?: boolean;
}

export interface Mitglieder {
  record_id: string;
  /** The API field. */
  created_at: string;
  updated_at: string | null;
  /** Alias of created_at, filled by the read helpers. The API sends
   *  snake_case only — reading `createdat` off a raw record yields
   *  undefined, which type-checks and then crashes at runtime. */
  createdat: string;
  updatedat: string | null;
  fields: {
    vorname?: string;
    nachname?: string;
    stimme?: LookupValue;
    email?: string;
  };
}

export interface Termine {
  record_id: string;
  /** The API field. */
  created_at: string;
  updated_at: string | null;
  /** Alias of created_at, filled by the read helpers. The API sends
   *  snake_case only — reading `createdat` off a raw record yields
   *  undefined, which type-checks and then crashes at runtime. */
  createdat: string;
  updatedat: string | null;
  fields: {
    titel?: string;
    ort?: string;
    beginn?: string; // Format: YYYY-MM-DD oder ISO String
    ende?: string; // Format: YYYY-MM-DD oder ISO String
    status?: LookupValue;
  };
}

export interface Anwesenheiten {
  record_id: string;
  /** The API field. */
  created_at: string;
  updated_at: string | null;
  /** Alias of created_at, filled by the read helpers. The API sends
   *  snake_case only — reading `createdat` off a raw record yields
   *  undefined, which type-checks and then crashes at runtime. */
  createdat: string;
  updatedat: string | null;
  fields: {
    termin?: RecordUrl; // applookup -> URL zu 'Termine' Record
    mitglied?: RecordUrl; // applookup -> URL zu 'Mitglieder' Record
    teilnahme?: LookupValue;
    bemerkung?: string;
  };
}

export const APP_IDS = {
  MITGLIEDER: '6b12cadea707bc2e7bfcf832',
  TERMINE: '6b12cae43a54a78dea7cf8ad',
  ANWESENHEITEN: '6b12cae42f47f0085887babc',
} as const;


export const LOOKUP_OPTIONS: Record<string, Record<string, {key: string, label: string}[]>> = {
  'mitglieder': {
    stimme: [{ key: "sopran", get label() { return lookupLabel('mitglieder', 'stimme', "sopran") ?? "Sopran"; } }, { key: "alt", get label() { return lookupLabel('mitglieder', 'stimme', "alt") ?? "Alt"; } }, { key: "tenor", get label() { return lookupLabel('mitglieder', 'stimme', "tenor") ?? "Tenor"; } }, { key: "bass", get label() { return lookupLabel('mitglieder', 'stimme', "bass") ?? "Bass"; } }],
  },
  'termine': {
    status: [{ key: "in_planung", get label() { return lookupLabel('termine', 'status', "in_planung") ?? "In Planung"; } }, { key: "fest", get label() { return lookupLabel('termine', 'status', "fest") ?? "Fest"; } }, { key: "abgesagt", get label() { return lookupLabel('termine', 'status', "abgesagt") ?? "Abgesagt"; } }],
  },
  'anwesenheiten': {
    teilnahme: [{ key: "anwesend", get label() { return lookupLabel('anwesenheiten', 'teilnahme', "anwesend") ?? "Anwesend"; } }, { key: "entschuldigt", get label() { return lookupLabel('anwesenheiten', 'teilnahme', "entschuldigt") ?? "Entschuldigt"; } }, { key: "unentschuldigt", get label() { return lookupLabel('anwesenheiten', 'teilnahme', "unentschuldigt") ?? "Unentschuldigt abwesend"; } }],
  },
};

// Optimistic LookupValue writes: never re-type a label — resolve the schema
// option instead (its label is a locale-aware getter; falls back to the key).
// WRONG: status: { key: 'offen', label: 'Offen' }   (frozen in one language)
// RIGHT: status: lookupOption('<appKey>', 'status', 'offen')
export function lookupOption(app: string, field: string, key: string): LookupValue {
  return LOOKUP_OPTIONS[app]?.[field]?.find(o => o.key === key) ?? { key, label: key };
}

export const FIELD_TYPES: Record<string, Record<string, string>> = {
  'mitglieder': {
    'vorname': 'string/text',
    'nachname': 'string/text',
    'stimme': 'lookup/radio',
    'email': 'string/email',
  },
  'termine': {
    'titel': 'string/text',
    'ort': 'string/text',
    'beginn': 'date/datetimeminute',
    'ende': 'date/datetimeminute',
    'status': 'lookup/radio',
  },
  'anwesenheiten': {
    'termin': 'applookup/select',
    'mitglied': 'applookup/select',
    'teilnahme': 'lookup/radio',
    'bemerkung': 'string/textarea',
  },
};

export const HUB_TOPOLOGY: Record<string, { field: string; entity: string }[]> = {
};

type StripLookup<T> = {
  [K in keyof T]: T[K] extends LookupValue | undefined ? string | LookupValue | undefined
    : T[K] extends LookupValue[] | undefined ? string[] | LookupValue[] | undefined
    : T[K];
};

// Helper Types for creating new records (lookup fields as plain strings for API)
export type CreateMitglieder = StripLookup<Mitglieder['fields']>;
export type CreateTermine = StripLookup<Termine['fields']>;
export type CreateAnwesenheiten = StripLookup<Anwesenheiten['fields']>;