/**
 * usePublicEntry — the WORKINGS of „a visitor makes one entry“, without a single pixel
 * (public-page-design, shape `entry`).
 *
 * What the page sends is the plan's, never a surface's decision: the visitor's typed fields
 * from the form; the reference to the record the page SHOWS (`shownRef` — the linked event's
 * one active question) from the record shown or picked here; the reference to the linked
 * record (`linkRef`) from the link unless the door presets it; the submission's key (one per
 * send, renewed by `another()`); the device code. The shown record is the subject list
 * narrowed IN CODE to the linked record and the plan's filter, and it is read FRESH before
 * every send — a record that is no longer active is never sent for.
 *
 *   const entry = usePublicEntry({ port, spec: ENTRIES['<slug>'], linkedId, draftKey: '<slug>' });
 *
 * `ENTRIES` (`@/config/entries`) is generated from plan + structure (`orchestrator/entries.py`).
 *   switch (entry.status) { case 'form': …; case 'done': …; case 'empty': …; … }
 *
 * What this device sent stays across a reload (as `useOptionVote` does): kept per page and
 * linked record, with the record the entry answered — a reload shows the sent state with the
 * device code and „another“; once the page shows ANOTHER record (the active question moved on)
 * the form is open again for it. `another()` forgets it.
 *
 * Steps (`steps`, the design's, checked against the page before the code): each step's check is
 * the fields of THAT step (and, on the first, the pick of the record the entry answers) — never
 * a field another step shows. The send checks the steps in order and goes to the first that is
 * not complete, so an error is always next to its input.
 *
 * Several records in one send (stage 2, `spec.parent` / `spec.children`): the record the main one
 * references is created FIRST (the contact before the request), then the main record with the link,
 * then each of the 1..n children with a link to it (the positions of the order). The plan runner keeps
 * the steps that succeeded: a failure midway shows which part is saved, and „Erneut senden“ sends only
 * the rest — never a second contact. The public door cannot delete, so a send abandoned midway leaves
 * the parts that succeeded; the page says so.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { tx } from '@/i18n';
import { rangeIsFree } from '@/components/blocks/AvailabilityRangePicker';
import { clearJourneyDraft, readJourneyExtra, writeJourneyExtra } from './draft';
import { isFreed, occupancyFor, periodIsFree, takenIdsFrom, type OccupancyRange } from './occupancy';
import { evalComputed, type Computed } from '@/config/form-enhancements/types';
import { useOccupancy } from './useOccupancy';
import { fieldLookup, fieldRef, fieldText } from './fields';
import { newRecordKey, rememberSubmission } from './ownSubmissions';
import { isIncompleteList, type JourneyPort, type JourneyRecord, type ReadPort } from './port';
import { foldCounts, foldSums, readSent, refuseIncomplete, UNCERTAIN_TEXT, writeSent, type EntrySent } from './publicSend';
import { entityLabel, isEmptyValue, labelOf, optionsOf, type EntityKey } from './rules';
import { useJourneySubmit, type JourneySubmit, type PlanStep } from './useJourneySubmit';
import { useLiveList } from './useLiveList';
import { useStepForm, type StepForm, type SummaryItem } from './useStepForm';
import { latestOwnRecord, ownRecordIds, rememberOwnRecord, useVisitorKey } from './visitorKey';

/** One entry page's pattern, generated from plan + structure (`@/config/entries`). */
export interface EntrySpec {
  /** the entity one send creates */
  entity: string;
  /** the visitor's typed fields, in the plan's order, with the page's required flag; `when`: the field is
   *  asked (and sent) only while its condition holds (gap b, F5 — `EntryWhen`) */
  /** K2: `pick` = a plain choice among the records of a list the page reads (drawn by the record's name); one
   *  narrowed by another choice is a `records` choice of `choices` */
  /** `stock`: custom-block spec, step 1 — the values a page setting allows (the hall's rows): a choice, never typed */
  fields: Array<{ key: string; required: boolean; when?: EntryWhen; pick?: { entity: string; title: string | null }; stock?: string[] }>;
  /** → the record the link names; `preset`: the record's door fills it in (never sent) */
  linkRef: { field: string; preset: boolean } | null;
  /** → the record the page shows (the subject) */
  shownRef: string | null;
  /** the records the page shows: of the linked record (`parentRef`), holding the plan's filter */
  subject: {
    entity: string;
    parentRef: string | null;
    mode: 'all' | 'any';
    conditions: Array<{ field: string; value: string | boolean }>;
    /** 1 = the page shows the first one; otherwise several are offered for a pick */
    maxRecords: number | null;
    title: string | null;
    body: string[];
    scopedByDoor: boolean;
  } | null;
  /** the submission's secret key field (EF-50) */
  keyField: string | null;
  /** fields the device fills (its code) */
  deviceFields: string[];
  /** the entries so far: the listed columns and how they are narrowed */
  entries: { columns: string[]; by: 'shown' | 'link' | 'none'; ref: string | null } | null;
  /** entity → fields the code reads (the declaration's projection carries them) */
  reads: Record<string, string[]>;
  /** fields the SERVER sets (a stamp tool, a grant preset) — never asked, never sent */
  systemFields?: Array<{ key: string; source: string }>;
  /** the one field whose value is several records of a list the page shows (checkboxes) */
  multiRef?: { key: string; entity: string; title: string | null } | null;
  /** stage 2: the record created FIRST, which the main record references through `ref` */
  parent?: EntryPart | null;
  /** stage 2: the kind created 1..n times, each referencing the main record through `ref` */
  children?: EntryPart | null;
  /** gap c: values the page SHOWS before the send (a tool sets them after) — the runtime's spec tree over
   *  the visitor's fields and the shown record's columns (`applookup(<shownRef>, <column>)`) */
  previews?: Array<{ field: string; tree: unknown }>;
  /** custom-block spec, step 1: values the page COMPUTES from the visitor's other inputs and SENDS — never asked
   *  (`count()` / `count(<field>, <value>)` / `sum(…)` run over the entries created beside the main record) */
  derived?: Array<{ field: string; tree: unknown }>;
  /** custom-block spec, step 3: the parts of the page the agent draws (each over its generator fallback) */
  customBlocks?: Array<{ id: string; kind: 'input' | 'display'; binds: string; fields: string[]; uses: string[]; place: 'before' | 'after' }>;
  /** `picked:own_earlier`, narrow: an optional reference the page sets to the newest record this device
   *  created that the page's list still shows — never asked, nothing sent for a first-time visitor */
  ownRef?: { field: string; entity: string } | null;
  /** S2-3: the listed children as a count source (what the declaration reads — reference, status, keys) */
  countSource?: { entity: string; per: string; reads: string[]; readsAlso: string[] } | null;
  /** gap g: another list the plan's occupancy rule is about — shown as busy periods with their count, never who */
  overview?: { entity: string; from: string; to: string; statusField: string | null; freeKeys: string[] } | null;
  /** BASIS-INVENTAR step 1: the page's choices as ONE model — what the visitor chooses from × which records
   *  occupy a unit × how many (`orchestrator/choices.py`): the booked period (stage 3), the slot (gap a), the
   *  places (gap d/e, counted on the children S2-3, a waiting list), the units (S2-3), a choice narrowed by
   *  another (K2), at most n per send */
  choices?: EntryChoice[];
}

/** One choice: `source` what is chosen (shown records · key combinations on the children · records of a list ·
 *  a period) · `taken` which records occupy a unit, counted `per` the shown record (null = nothing occupies) ·
 *  `max` how many (`each` once · a `stock` count|stock · `perSend` at most n in one send). */
export type EntryChoice = {
  id: string;
  on: { part: 'main' | 'children'; field: string | null };
  source:
    | { kind: 'shown' }
    | { kind: 'keys'; fields: string[] }
    | { kind: 'records'; entity: string; title: string | null; narrow: { via: string; on: string } | null }
    | { kind: 'period'; from: string; to: string; unit: 'night' | 'time' };
  taken: {
    entity: string; per: string | null; keys: string[];
    period?: { from: string; to: string };
    free: { statusField: string; freeKeys: string[] } | null;
    skip: { field: string; value: unknown } | null;
  } | null;
  max: {
    each: 1 | null;
    stock: { field: string; mode: 'count' | 'stock'; quantity: string | null; waitlist: { field: string; value: unknown; always?: boolean } | null } | null;
    perSend: number | null;
  };
};

/** gap b + F5/F6: a field's condition — a field of the same record (`of` absent) or of the record the page
 *  shows (`of: 'subject'`); `op` in (option keys) · filled · empty · lt/lte/gt/gte (one number or ISO date) */
type EntryWhen = { field: string; values: string[]; op?: 'in' | 'filled' | 'empty' | 'lt' | 'lte' | 'gt' | 'gte'; of?: 'subject' };

/** A value as a condition compares it — a lookup's key, a list of keys, a yes/no as „true“/„false“. */
function condValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(condValue);
  if (v && typeof v === 'object' && 'key' in (v as object)) return String((v as { key: unknown }).key);
  return typeof v === 'boolean' ? String(v) : v;
}

/** Does the condition hold for this value? */
function whenHolds(w: EntryWhen, raw: unknown): boolean {
  const v = condValue(raw);
  const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
  const op = w.op ?? 'in';
  if (op === 'filled') return !empty;
  if (op === 'empty') return empty;
  if (empty) return false;
  if (op === 'in') return (Array.isArray(v) ? v : [v]).some(x => w.values.includes(String(x)));
  const bound = w.values[0] ?? '';
  const a = Number(String(v).replace(',', '.')), b = Number(bound.replace(',', '.'));
  const cmp = Number.isFinite(a) && Number.isFinite(b) ? a - b : String(v).localeCompare(bound);
  return op === 'lt' ? cmp < 0 : op === 'lte' ? cmp <= 0 : op === 'gt' ? cmp > 0 : cmp >= 0;
}

/** Is `key` asked? Its condition holds — and, for a chain, the field it hangs on is asked too. */
function whenShown(whenOf: (key: string) => EntryWhen | undefined, key: string, vals: Record<string, unknown>,
  subject: Record<string, unknown> | null, depth = 0): boolean {
  const w = whenOf(key);
  if (!w || depth > 8) return true;
  if (w.of === 'subject') return whenHolds(w, subject?.[w.field]);
  return whenHolds(w, vals[w.field]) && whenShown(whenOf, w.field, vals, subject, depth + 1);
}

/** A second kind of record in the same send (not exported: the lanes' index stays one read). */
interface EntryPart {
  entity: string;
  /** the link to/from the main record; null = K3: created in the same send without a link to it */
  ref: string | null;
  /** K3: the children's link to the record created BEFORE the main one */
  parentRef?: string;
  /** S2-3: the children's reference to the record the page shows — set by the page, never asked */
  subjectRef?: string;
  fields: Array<{ key: string; required: boolean; when?: EntryWhen; pick?: { entity: string; title: string | null }; stock?: string[] }>;
  systemFields: Array<{ key: string; source: string }>;
  deviceFields: string[];
  keyField: string | null;
}

/** F16: a part's pick of a list the page shows — the choice control's binding and its options. */
type EntryPick = { id: string; value: string | null; onChange: (id: string | null) => void; invalid: boolean; options: Array<{ key: string; label: string }>; required?: boolean;
  /** what to say instead of / under the options: still loading · choose the other first · nothing belongs to it */
  note?: string };

/** K2: the records behind the main record's plain choices — one read per target list, through the page's door. */
function usePickRecords(port: ReadPort | null, entities: string[]): Record<string, JourneyRecord[]> {
  const [records, setRecords] = useState<Record<string, JourneyRecord[]>>({});
  const key = [...new Set(entities)].sort().join(',');
  useEffect(() => {
    const wanted = key ? key.split(',') : [];
    if (!port || wanted.length === 0) return;
    let live = true;
    void Promise.all(wanted.map(async e => {
      try { return [e, await port.list(e as EntityKey)] as const; } catch { return [e, [] as JourneyRecord[]] as const; }
    })).then(pairs => { if (live) setRecords(Object.fromEntries(pairs)); });
    return () => { live = false; };
  }, [port, key]);
  return records;
}

/** custom-block spec, step 3 — the CONTRACT of a block bound to the entries a page takes several times (a seat
 *  map). The block only draws and reports what the visitor chose; the page holds every rule: it takes only values
 *  of the stock, never a taken or doubled unit, never more than `max`, and says why in `rejected`. */
export interface UnitsBlockContract {
  /** the block's id in the plan */
  id: string;
  /** the fields the block chooses, in order (the seat's row and number) */
  fields: string[];
  /** per field the values it may take, in order (from the page's settings) — [] = any */
  stock: Record<string, string[]>;
  /** the units taken already by earlier entries — draw them as not selectable */
  taken: Array<Record<string, string>>;
  /** what this visitor chose so far, in order */
  value: Array<Record<string, string>>;
  /** at most this many entries (null = no limit) */
  max: number | null;
  /** what the page refused of the last change, with the sentence why */
  rejected: Array<{ value: Record<string, string>; reason: string }>;
  /** true while the page sends — the block takes no input */
  locked: boolean;
  /** the visitor's new choice — the WHOLE list; the page keeps what holds and refuses the rest */
  onChange(next: Array<Record<string, string>>): void;
}

/** custom-block spec, step 3 — the CONTRACT of a block bound to ONE field of the main record. The page holds
 *  the rule: a value outside `options` (when there are options) is refused with the sentence why. */
export interface FieldBlockContract {
  id: string;
  field: string;
  /** the values the field may take, with their words — [] = any text */
  options: Array<{ key: string; label: string }>;
  value: string | null;
  rejected: Array<{ value: string; reason: string }>;
  locked: boolean;
  onChange(next: string | null): void;
}

/** custom-block spec, step 3 — the CONTRACT of a DISPLAY block: the records of the lists it shows, as text. */
export interface DisplayBlockContract {
  id: string;
  /** entity → its records: id and the listed columns as the visitor reads them */
  lists: Record<string, Array<{ id: string; values: Record<string, string> }>>;
}

/** The children's list editor — the shape `ListEntries` takes. */
interface EntryChildren {
  form: StepForm;
  fields: string[];
  pickOf: (key: string) => EntryPick | null;
  entries: { id: string; rows: SummaryItem[] }[];
  count: number;
  label: string;
  add(): boolean;
  remove(id: string): void;
  edit(id: string): void;
  /** S2-3: the units of the shown record that are taken already (seats), as the visitor reads them */
  taken?: string[];
  /** custom-block spec, step 3: the contract of a block bound to these entries (a seat map) — null without one */
  block?: UnitsBlockContract | null;
  /** the fields every entry still needs when a block chose it (asked per entry under the block) */
  rest?: string[];
  /** sets one field of one entry (the fields a block does not choose) */
  setEntryValue?(id: string, key: string, value: unknown, label?: string): void;
  /** the entries' values, for the fields asked per entry */
  valuesOf?(id: string): Record<string, unknown>;
}

export interface UsePublicEntryOptions {
  /** The page's door (`usePublicPage(slug).port`). */
  port: JourneyPort | null | undefined;
  /** The page's pattern: `ENTRIES['<slug>']`. */
  spec: EntrySpec;
  /** The record the page's link names, null for a page without one. */
  linkedId?: string | null;
  /** Keeps a half-sent submission across a reload (the plan runner's draft). */
  draftKey: string;
  /** The form in steps: the visitor fields per step (the design's); absent or [] = one form. */
  steps?: string[][];
  /** A last step „Alles richtig?“ before the send (the design's `review`). */
  review?: boolean;
}

/** The form in steps — the step shown, the way between them, the check of one step. */
export interface EntryWizard {
  /** the visitor fields per step, every field in exactly one */
  steps: string[][];
  /** 1-based */
  step: number;
  go: (step: number) => void;
  /** the current step's check (for StepNav's onNext): true = complete, a sentence = what is missing, false = a field is marked */
  check: () => boolean | string;
  /** the draft key the send keeps the entry under — the shell must keep its steps under the same one */
  draftKey: string;
  /** a last step „Alles richtig?“ follows the input steps; its confirm sends */
  review: boolean;
  /** what each input step asks: the record created first, the main record, the children */
  kinds: Array<'parent' | 'main' | 'children'>;
  /** the step that holds the pick of the record the entry answers (the first main step) */
  pickStep: number;
}

export interface PublicEntryView {
  /** loading · error (the shown records could not be read) · empty (nothing to answer) · form · done (this device sent — for the record shown) */
  status: 'loading' | 'error' | 'empty' | 'form' | 'done';
  uncertain: string | null;
  reload: () => void;
  spec: EntrySpec;
  /** the records the visitor may answer about (after narrowing); one = it is shown, several = pick one */
  subjects: JourneyRecord[];
  /** the shown or picked record, null while several wait for a pick (or without a subject) */
  subject: JourneyRecord | null;
  /** several candidates: the visitor picks one before sending */
  needsPick: boolean;
  picked: string | null;
  pick: (id: string) => void;
  // ── the visitor's input ──
  form: StepForm;
  /** gap d: the free places of a shown record (null = no limit), and whether a full one takes waiting entries */
  capacity: { free: (r: JourneyRecord) => number | null; waitlist: boolean; stock: boolean } | null;
  /** gap g: busy periods of the occupancy the page shows (how many, never who), null without one */
  overview: Array<{ from: string; to: string; count: number }> | null;
  /** gap c: the values shown before the send, null while they cannot be computed yet */
  previews: Array<{ field: string; value: number | null }>;
  /** custom-block spec, step 1: the values the page computes and sends along (never asked) */
  derived: Array<{ field: string; value: number | null }>;
  /** custom-block spec, step 3: the contract of the block bound to a main-record field, null for any other field */
  fieldBlock(key: string): FieldBlockContract | null;
  /** custom-block spec, step 3: the display blocks of the page with their contracts and places */
  displayBlocks: Array<{ contract: DisplayBlockContract; place: 'before' | 'after'; uses: string[] }>;
  /** the typed fields, in the plan's order */
  fields: string[];
  /** a send was tried: what is missing may be marked */
  tried: boolean;
  send: (e?: FormEvent) => Promise<void>;
  submit: JourneySubmit;
  // ── after sending ──
  /** the typed answers as sent (kept across a reload) */
  sent: SummaryItem[];
  /** the sent entry is on the waiting list (what the record really carries) — never a promised place */
  waiting: boolean;
  /** the device code the entry carries (a page shows it so the visitor finds it again), null without one */
  code: string | null;
  another: () => void;
  /** the entries so far (the plan's list of the created entity), newest first; [] when the page lists none */
  entries: JourneyRecord[];
  /** the form in steps, null for one form */
  wizard: EntryWizard | null;
  /** the records the visitor may tick for the page's several-records field, with their names */
  choices: { key: string; items: Array<{ id: string; label: string }> } | null;
  /** K2: a main-record field that is a plain choice among a list's records (null for any other field) */
  pickOf: (key: string) => EntryPick | null;
  /** stage 2: the form of the record created first */
  parent: { form: StepForm; fields: string[]; label: string; pickOf: (key: string) => EntryPick | null } | null;
  /** stage 2: the children's list editor */
  children: EntryChildren | null;
  /** a send failed after some parts were saved: what is saved (the retry sends only the rest) */
  partial: string[];
  /** „at least one entry“ — said when a one-card send found the children's list empty */
  childError: string | null;
  /** stage 3: the booking's period — taken periods of the chosen resource, and which resources are taken
   *  in the period chosen so far */
  booking: { from: string; to: string; blocked: OccupancyRange[]; taken: (resourceId: string) => boolean;
    /** `time`: a period by the hour — two date-time inputs, no night calendar; `busy` = the chosen
     *  resource's taken periods on the chosen day, in order */
    unit: 'night' | 'time'; busy: OccupancyRange[] } | null;
}

function holds(rec: JourneyRecord, spec: NonNullable<EntrySpec['subject']>, linkedId: string | null | undefined): boolean {
  if (spec.parentRef && linkedId && fieldRef(rec, spec.parentRef) !== linkedId) return false;
  if (spec.conditions.length === 0) return true;
  const ok = spec.conditions.map(c => {
    const v = (rec.fields as Record<string, unknown>)[c.field];
    if (typeof c.value === 'boolean') return (v === true || v === 'true' || v === 1) === c.value;
    return fieldLookup(rec, c.field)?.key === c.value;
  });
  return spec.mode === 'any' ? ok.some(Boolean) : ok.every(Boolean);
}

function newestFirst(a: JourneyRecord, b: JourneyRecord): number {
  return (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.id.localeCompare(a.id);
}

const NO_STEPS: string[][] = [];
const NO_KEYS: string[] = [];
const NO_TAKEN: Set<string> = new Set();
const NO_CHOICES: EntryChoice[] = [];
const NO_ROWS: JourneyRecord[] = [];
// before the page's door exists: nothing to read
const NO_PORT = { list: async () => [], count: async () => null, get: async () => null } as unknown as ReadPort;

interface ChildItem { id: string; values: Record<string, unknown>; rows: SummaryItem[] }

export function usePublicEntry({ port, spec, linkedId, draftKey, steps: stepsIn = NO_STEPS, review = false }: UsePublicEntryOptions): PublicEntryView {
  const E = spec.entity as EntityKey;
  const S = spec.subject;
  const visitor = useVisitorKey();
  const subjectList = useLiveList(port, (S?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(S) });
  const entryList = useLiveList(port, E, { enabled: Boolean(spec.entries) });
  const M = spec.multiRef ?? null;
  const multiList = useLiveList(port, (M?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(M) });
  const choices = useMemo(() => (M ? {
    key: M.key,
    items: multiList.records.map(r => ({ id: r.id, label: (M.title ? fieldText(r, M.title) : '') || '—' })),
  } : null), [M, multiList.records]);

  // what this device sent here — the sent state holds while the page shows the record it answered
  const storeKey = `klar:entry:${draftKey}:${linkedId ?? ''}`;
  const [memory, setMemory] = useState<EntrySent | null>(() => readSent(storeKey));
  useEffect(() => { setMemory(readSent(storeKey)); }, [storeKey]);

  // stage 2: the record created first (P) and the kind created several times (C)
  const P = spec.parent ?? null;
  const C = spec.children ?? null;
  // F16: a part's pick of a list the page shows (the article of a position) — one list per part, its records
  // the choice, the picked record's name kept with the value (the review never shows an id)
  const pPickList = useLiveList(port, (P?.fields.find(f => f.pick)?.pick?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(P?.fields.some(f => f.pick)) });
  const cPickList = useLiveList(port, (C?.fields.find(f => f.pick)?.pick?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(C?.fields.some(f => f.pick)) });

  // BASIS-INVENTAR step 1: the page's choices are ONE model (source × taken × max) with ONE availability
  // computation — who occupies a unit is `occupants`, read once per entity, never who it was
  const CH = spec.choices ?? NO_CHOICES;
  // gap a: the shown record is taken once an entry points at it
  const SL = CH.find(c => c.source.kind === 'shown' && c.max.each === 1 && c.taken) ?? null;
  // gap d: the shown record's places; gap e: a stock a tool counts down IS what is left — nothing occupies
  const CAP = CH.find(c => c.source.kind === 'shown' && c.max.stock) ?? null;
  const STOCK = CAP?.max.stock ?? null;
  const COUNTED = Boolean(CAP?.taken);
  // S2-3: the places may be taken by the CHILDREN (a seat each) — counted by their reference
  const CAP_KIDS = CAP?.on.part === 'children';
  // S2-3: units taken once per shown record — typed keys (seats: row + number) or ONE record of a list (the seat)
  const U = CH.find(c => c.on.part === 'children' && c.max.each === 1 && c.taken) ?? null;
  // at most n in one send (a page setting)
  const PER_SEND = CH.find(c => c.on.part === 'children' && c.max.perSend)?.max.perSend ?? null;
  // ONE reader per entity the choices count on — the page's own entries and the children's
  const KID_E = (CH.find(c => c.taken && !c.taken.period && c.taken.entity !== E)?.taken?.entity ?? E) as EntityKey;
  const mainOn = CH.some(c => c.taken && !c.taken.period && c.taken.entity === E);
  const kidOn = KID_E !== E;
  const mainOcc = useLiveList(port, E, { enabled: mainOn });
  const kidOcc = useLiveList(port, KID_E, { enabled: kidOn });
  const occRows = useCallback((c: EntryChoice | null): JourneyRecord[] => (!c?.taken ? NO_ROWS : c.taken.entity === E ? mainOcc.records : kidOcc.records),
    [E, mainOcc.records, kidOcc.records]);
  const occReload = (c: EntryChoice | null): void => { if (c?.taken) void (c.taken.entity === E ? mainOcc.reload() : kidOcc.reload()); };
  /** the records that occupy under a choice — counted per the shown record, never a freed or a waiting one */
  const occupants = useCallback((c: EntryChoice | null, rows: JourneyRecord[], perId: string | null): JourneyRecord[] => {
    const t = c?.taken;
    if (!t) return NO_ROWS;
    return rows.filter(r => (!t.per || fieldRef(r, t.per) === perId)
      && !(t.free && isFreed(r, t.free))
      && !(t.skip && (r.fields as Record<string, unknown>)[t.skip.field] === t.skip.value));
  }, []);
  /** the fields a fresh read of a choice's occupants needs */
  const occFields = (c: EntryChoice): string[] => (c.taken
    ? [c.taken.per, ...c.taken.keys, c.taken.free?.statusField, c.taken.skip?.field, c.taken.entity === E ? c.max.stock?.quantity : null] : [])
    .filter((f): f is string => Boolean(f));
  const taken = useMemo(
    () => (SL?.taken ? takenIdsFrom({ entity: E, field: SL.taken.keys[0] }, occupants(SL, occRows(SL), null)) : NO_TAKEN),
    [SL, E, occRows, occupants],
  );
  // this device's own earlier record (`ownRef`): read the list only when the device remembers one
  const OWN = spec.ownRef ?? null;
  const ownList = useLiveList(port, (OWN?.entity ?? E) as EntityKey, { enabled: Boolean(OWN) && ownRecordIds(OWN?.entity ?? '').length > 0 });
  const ownEarlier = OWN ? latestOwnRecord(OWN.entity, ownList.records) : null;
  const ownRefNow = useRef<string | null>(ownEarlier);
  ownRefNow.current = ownEarlier;
  const unitRows = occRows(U);
  // step 1d (live theater build 5): the unit may be ONE record a child picks (the seat) — its key is the record's id,
  // whether the value is a picked id, a `{key, label}` or the stored reference; its words are the record's name
  const UNIT_PICK = U?.source.kind === 'records' ? { key: U.on.field ?? '', title: U.source.title } : null;
  const unitKey = useCallback((values: Record<string, unknown>): string => (U?.taken ? U.taken.keys.map(k => {
    const v = values[k];
    const raw = String((v && typeof v === 'object' && 'key' in (v as object) ? (v as { key: unknown }).key : v) ?? '').trim();
    if (UNIT_PICK?.key === k) return /([0-9a-f]{24})\/?$/.exec(raw)?.[1] ?? raw;
    return raw.toLowerCase();
  }).join('\u0001') : ''), [U, UNIT_PICK?.key]);
  const unitText = useCallback((values: Record<string, unknown>): string => (U?.taken ? U.taken.keys.map(k => {
    const v = values[k];
    if (UNIT_PICK?.key === k) {
      const id = unitKey({ [k]: v });
      const rec = cPickList.records.find(r => r.id === id);
      const name = (rec && UNIT_PICK.title ? fieldText(rec, UNIT_PICK.title) : '')
        || String((v && typeof v === 'object' && 'label' in (v as object) ? (v as { label: unknown }).label : '') ?? '');
      return `${labelOf(KID_E, k)} ${name || '—'}`;
    }
    const raw = v && typeof v === 'object' && 'label' in (v as object) ? (v as { label: unknown }).label : v;
    return `${labelOf(KID_E, k)} ${String(raw ?? '').trim()}`;
  }).join(', ') : ''), [U, KID_E, UNIT_PICK?.key, UNIT_PICK?.title, unitKey, cPickList.records]);
  const takenUnits = useCallback((rows: JourneyRecord[], id: string): Map<string, string> => {
    const out = new Map<string, string>();
    for (const r of occupants(U, rows, id)) out.set(unitKey(r.fields as Record<string, unknown>), unitText(r.fields as Record<string, unknown>));
    return out;
  }, [U, occupants, unitKey, unitText]);
  // what the entries take of a shown record: each its `quantity`, else one (F2: a cancelled entry, a waiting one: none)
  const usedOf = useCallback((rows: JourneyRecord[], id: string): number => occupants(CAP, rows, id)
    .reduce((n, r) => n + (STOCK?.quantity && !CAP_KIDS ? Number((r.fields as Record<string, unknown>)[STOCK.quantity]) || 0 : 1), 0),
  [CAP, STOCK, CAP_KIDS, occupants]);
  // free places of a shown record — null when it names no capacity (no limit)
  const freeOf = useCallback((rec: JourneyRecord, rows: JourneyRecord[] = occRows(CAP)): number | null => {
    if (!STOCK) return null;
    const raw = (rec.fields as Record<string, unknown>)[STOCK.field];
    const total = typeof raw === 'number' ? raw : Number(raw);
    if (raw === null || raw === undefined || raw === '' || !Number.isFinite(total)) return null;
    return Math.max(0, COUNTED ? total - usedOf(rows, rec.id) : total);
  }, [CAP, STOCK, COUNTED, occRows, usedOf]);

  // the records this page may be about: the linked record's, holding the plan's filter — and on a slot
  // page not taken (the one this device took stays, so its sent state still shows it)
  const mine = memory?.subject ?? null;
  const subjects = useMemo(() => {
    if (!S) return [];
    const rows = subjectList.records.filter(r => holds(r, S, linkedId) && (!taken.has(r.id) || r.id === mine)
      // gap d: a full record is not offered — unless a waiting list takes the entry
      && (!STOCK || STOCK.waitlist || r.id === mine || freeOf(r) !== 0));
    return S.maxRecords === 1 ? rows.slice(0, 1) : rows;
  }, [subjectList.records, S, linkedId, taken, mine, STOCK, freeOf]);
  // the chosen record belongs to the draft: a reload (or a remount) keeps it like every typed value —
  // before, it lived only here, and a page that lost it sent without its reference (live 03.12.2026)
  const subjectDraft = `subject:${linkedId ?? ''}`;
  const [picked, setPickedState] = useState<string | null>(() => readJourneyExtra<string>(draftKey, subjectDraft));
  const setPicked = useCallback((id: string | null) => {
    setPickedState(id);
    writeJourneyExtra(draftKey, subjectDraft, id);
  }, [draftKey, subjectDraft]);
  const needsPick = subjects.length > 1;
  const remembered = memory !== null && (!S || (memory.subject !== null && subjects.some(r => r.id === memory.subject)));
  const subject = !S ? null
    : remembered ? subjects.find(r => r.id === memory?.subject) ?? null
      : needsPick ? subjects.find(r => r.id === picked) ?? null : subjects[0] ?? null;
  const subjectRef = useRef<JourneyRecord | null>(subject);
  subjectRef.current = subject;
  // stage 3: the taken periods of the chosen resource (the whole entity without a resource)
  const BK = CH.find(c => c.source.kind === 'period') ?? null;
  const B = BK && BK.source.kind === 'period'
    ? { from: BK.source.from, to: BK.source.to, unit: BK.source.unit, resource: BK.taken?.per ?? null, statusField: BK.taken?.free?.statusField ?? null }
    : null;
  const occ = useOccupancy((port ?? NO_PORT) as ReadPort, E, { resource: B?.resource ? subject?.id ?? null : null });

  // ── the visitor's input ──────────────────────────────────────────────────────
  // gap b: a conditional field is asked, checked and sent only while its condition holds — `cond` mirrors
  // the condition fields' values (one render behind the choice, before any click can send)
  const [cond, setCond] = useState<Record<string, unknown>>({});
  const subjectFields = (subject?.fields ?? null) as Record<string, unknown> | null;
  const shownIn = useCallback((key: string, vals: Record<string, unknown>): boolean =>
    whenShown(k => spec.fields.find(f => f.key === k)?.when, key, vals, subjectFields), [spec.fields, subjectFields]);
  const fields = useMemo(() => spec.fields.map(f => f.key).filter(k => shownIn(k, cond)), [spec.fields, shownIn, cond]);
  const required = useMemo(() => Object.fromEntries(spec.fields.map(f => [f.key, f.required && shownIn(f.key, cond)])), [spec.fields, shownIn, cond]);
  // the input steps: the design's, or — for a review or a second record without steps — all fields on one step
  const stepped = stepsIn.length > 1 || review;
  const steps = useMemo(() => (stepsIn.length > 1 ? stepsIn : stepped ? [spec.fields.map(f => f.key)] : NO_STEPS), [stepsIn, stepped, spec.fields]);
  // field → its step: the form's error summary and „Ändern“ read it, the shell's draft keeps it
  const stepOf = useMemo(
    () => (stepped ? Object.fromEntries(steps.flatMap((keys, i) => keys.map(k => [k, i + 1]))) : undefined),
    [steps, stepped],
  );
  const form = useStepForm(E, { fields, required, autoComplete: true, ...(stepOf ? { steps: stepOf } : {}) });
  const condNow = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const f of spec.fields) {
      if (!f.when || f.when.of === 'subject') continue;
      out[f.when.field] = condValue(form.values[f.when.field]) ?? '';
    }
    return out;
  }, [spec.fields, form.values]);
  const condSig = JSON.stringify(condNow);
  useEffect(() => { setCond(prev => (JSON.stringify(prev) === condSig ? prev : condNow)); },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [condSig]);
  // stage 2: the record created first, and the children's editor
  // F6: the parent's and the children's own conditions — on their own values, one render behind like `cond`
  const [pCond, setPCond] = useState<Record<string, unknown>>({});
  const [cCond, setCCond] = useState<Record<string, unknown>>({});
  const partShown = (part: EntryPart | null, vals: Record<string, unknown>) => (key: string): boolean =>
    !part || whenShown(k => part.fields.find(f => f.key === k)?.when, key, vals, null);
  const pKeys = useMemo(() => (P ? P.fields.map(f => f.key).filter(partShown(P, pCond)) : NO_KEYS), [P, pCond]);
  const cKeys = useMemo(() => (C ? C.fields.map(f => f.key).filter(partShown(C, cCond)) : NO_KEYS), [C, cCond]);
  const parentForm = useStepForm((P?.entity ?? spec.entity) as EntityKey, {
    fields: pKeys, required: Object.fromEntries((P?.fields ?? []).filter(f => pKeys.includes(f.key)).map(f => [f.key, f.required])), autoComplete: true });
  const childForm = useStepForm((C?.entity ?? spec.entity) as EntityKey, {
    fields: cKeys, required: Object.fromEntries((C?.fields ?? []).filter(f => cKeys.includes(f.key)).map(f => [f.key, f.required])) });
  const partCond = (part: EntryPart | null, values: Record<string, unknown>): string =>
    JSON.stringify(Object.fromEntries((part?.fields ?? []).filter(f => f.when).map(f => [f.when!.field, condValue(values[f.when!.field]) ?? ''])));
  // custom-block spec, step 1: a field whose values a page setting gives (the hall's rows, the seats per row) is a
  // choice of those values; for a unit (a seat: row + number) a value whose unit is taken — by an earlier
  // reservation or an entry of this send — is not offered. The send still reads the units fresh.
  const stockPick = (f: { key: string; required: boolean; stock?: string[] }, of: StepForm, unitsOf: boolean): EntryPick | null => {
    if (!f.stock) return null;
    const vals = of.values as Record<string, unknown>;
    const taken = new Set<string>(unitsOf && U && subjectRef.current ? takenUnits(unitRows, subjectRef.current.id).keys() : []);
    if (unitsOf) for (const it of itemsRef.current) taken.add(unitKey(it.values as Record<string, unknown>));
    const keys = U?.taken?.keys ?? NO_KEYS;
    const free = (v: string) => !(unitsOf && U && keys.includes(f.key) && keys.every(k => k === f.key || !isEmptyValue(vals[k]))
      && taken.has(unitKey({ ...vals, [f.key]: v })));
    const options = f.stock.filter(free).map(v => ({ key: v, label: v }));
    const rec = of.record(f.key);
    const now = vals[f.key];
    const num = of.rules[f.key]?.kind === 'number';
    return {
      ...rec, options, required: f.required, value: isEmptyValue(now) ? null : String(now),
      ...(options.length === 0 ? { note: tx('Hier ist nichts mehr frei. Bitte wähle oben etwas anderes.') } : {}),
      onChange: v => (of.set as unknown as (k: string, v: unknown) => void)(f.key, v === null ? null : num ? Number(v) : v),
    };
  };
  const pickOf = (part: EntryPart | null, of: StepForm, records: JourneyRecord[]) => (key: string): EntryPick | null => {
    const field = part?.fields.find(f => f.key === key);
    if (field?.stock) return stockPick(field, of, part === C && Boolean(U) && part?.entity === U?.taken?.entity);
    const pk = field?.pick;
    if (!pk) return null;
    // step 1d: the seat a child takes once per shown record — a taken one, or one already in this send, is not offered
    const gone = part === C && UNIT_PICK?.key === key ? new Set<string>([
      ...(subjectRef.current ? takenUnits(unitRows, subjectRef.current.id).keys() : []),
      ...itemsRef.current.map(it => unitKey(it.values as Record<string, unknown>))]) : null;
    const options = records.filter(r => !gone || !gone.has(r.id))
      .map(r => ({ key: r.id, label: (pk.title ? fieldText(r, pk.title) : '') || '—' }));
    const rec = of.record(key);
    return { ...rec, options, onChange: id => { rec.onChange(id); if (id) of.set(key, id, options.find(o => o.key === id)?.label); } };
  };
  // K2: the main record's plain choices, by the name of the record (the review never shows an id)
  const pickRecords = usePickRecords(port ?? null, spec.fields.flatMap(f => (f.pick ? [f.pick.entity] : [])));
  // custom-block spec, step 3: display blocks read the lists they show (through the page's door, as text)
  const DB = useMemo(() => (spec.customBlocks ?? []).filter(b => b.kind === 'display'), [spec.customBlocks]);
  const displayRecords = usePickRecords(port ?? null, DB.flatMap(b => b.uses));
  const [fieldRejected, setFieldRejected] = useState<Record<string, FieldBlockContract['rejected']>>({});
  // a choice that belongs to another: the other's record (the shown record, or another choice's value) and its name
  const parentOf = (on: string): { id: string; name: string } | null => {
    if (on === 'subject') return subject ? { id: subject.id, name: (S?.title ? fieldText(subject, S.title) : '') || entityLabel(S?.entity as EntityKey) } : null;
    const id = form.values[on as keyof typeof form.values];
    if (typeof id !== 'string' || !id) return null;
    const pk = spec.fields.find(x => x.key === on)?.pick;
    const rec = pk ? (pickRecords[pk.entity] ?? []).find(r => r.id === id) : undefined;
    return { id, name: (rec && pk?.title ? fieldText(rec, pk.title) : '') || form.titleOf(on) };
  };
  const parentLabel = (on: string): string => (on === 'subject' ? entityLabel(S?.entity as EntityKey) : form.titleOf(on));
  // a choice of records that belong to another choice (`source.narrow`: `via` their reference, `on` the other)
  const narrowOf = (key: string): { via: string; on: string } | null => {
    const c = CH.find(x => x.on.part === 'main' && x.on.field === key && x.source.kind === 'records');
    return c && c.source.kind === 'records' ? c.source.narrow : null;
  };
  // the other choice changed: a dependent choice that no longer belongs to it is emptied (never a pair that does not exist)
  const depSig = spec.fields.filter(f => narrowOf(f.key)).map(f => `${f.key}:${parentOf(narrowOf(f.key)!.on)?.id ?? ''}:${String(form.values[f.key as keyof typeof form.values] ?? '')}`).join('|');
  useEffect(() => {
    for (const f of spec.fields) {
      const dep = narrowOf(f.key);
      const chosen = form.values[f.key as keyof typeof form.values];
      const rows = f.pick ? pickRecords[f.pick.entity] : undefined;
      if (!dep || typeof chosen !== 'string' || !chosen || !rows) continue;
      const rec = rows.find(r => r.id === chosen);
      if (!rec || fieldRef(rec, dep.via) !== (parentOf(dep.on)?.id ?? null)) (form.set as unknown as (k: string, v: unknown) => void)(f.key, null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depSig, pickRecords]);
  const mainPickOf = (key: string): EntryPick | null => {
    const f = spec.fields.find(x => x.key === key);
    if (f?.stock) return stockPick(f, form, false);
    if (!f?.pick) return null;
    const pk = f.pick;
    const loaded = pickRecords[pk.entity];
    const dep = narrowOf(key);
    const parent = dep ? parentOf(dep.on) : null;
    const rows = (loaded ?? []).filter(r => !dep || (parent !== null && fieldRef(r, dep.via) === parent.id));
    const options = rows.map(r => ({ key: r.id, label: (pk.title ? fieldText(r, pk.title) : '') || '—' }));
    const rec = form.record(key);
    const note = !loaded ? tx('Wird geladen …')
      : dep && !parent ? tx('Bitte zuerst „{label}“ wählen.').replace('{label}', parentLabel(dep.on))
        : dep && parent && options.length === 0 ? tx('Für „{name}“ gibt es hier nichts zur Auswahl.').replace('{name}', parent.name)
          : undefined;
    return { ...rec, options, required: f.required, ...(note ? { note } : {}), onChange: id => { rec.onChange(id); if (id) (form.set as unknown as (k: string, v: unknown, label?: string) => void)(key, id, options.find(o => o.key === id)?.label); } };
  };
  const pSig = partCond(P, parentForm.values as Record<string, unknown>);
  const cSig = partCond(C, childForm.values as Record<string, unknown>);
  useEffect(() => { setPCond(prev => (JSON.stringify(prev) === pSig ? prev : JSON.parse(pSig))); }, [pSig]);
  useEffect(() => { setCCond(prev => (JSON.stringify(prev) === cSig ? prev : JSON.parse(cSig))); }, [cSig]);
  // the entries taken so far live in the draft too (live theater build 3, 03.12.2026: after a reload name and
  // performance came back, the chosen seats did not — the seat map stood empty under a review that counted 0)
  const itemsDraft = `items:${linkedId ?? ''}`;
  const [items, setItemsState] = useState<ChildItem[]>(() => {
    const kept = readJourneyExtra<ChildItem[]>(draftKey, itemsDraft);
    return Array.isArray(kept) ? kept.filter(it => it && typeof it.id === 'string' && it.values && Array.isArray(it.rows)) : [];
  });
  const setItems = useCallback((next: ChildItem[]) => {
    setItemsState(next);
    writeJourneyExtra(draftKey, itemsDraft, next.length ? next : null);
  }, [draftKey, itemsDraft]);
  const itemsRef = useRef<ChildItem[]>(items);
  itemsRef.current = items;
  const [sendSoon, setSendSoon] = useState(false);
  const childFilled = () => cKeys.some(k => !isEmptyValue(childForm.values[k]));
  const addChild = (): boolean => {
    if (!C) return false;
    if (!childForm.validate(cKeys)) { setChildError(null); return false; }
    // snapshot BEFORE the updater (EF-41): the editor is reset right after
    const item: ChildItem = { id: newRecordKey(), values: childForm.payload(), rows: childForm.summary() };
    const shownNow = subjectRef.current;
    if (U) {
      // S2-3: a unit is taken once — not twice in this list, not one somebody else holds
      const key = unitKey(item.values as Record<string, unknown>);
      const said = unitText(item.values as Record<string, unknown>);
      if (itemsRef.current.some(it => unitKey(it.values as Record<string, unknown>) === key)) {
        setChildError(tx('„{unit}“ steht schon in deiner Liste.').replace('{unit}', said));
        return false;
      }
      if (shownNow && takenUnits(unitRows, shownNow.id).has(key)) {
        setChildError(tx('„{unit}“ ist schon vergeben. Bitte wähle etwas anderes.').replace('{unit}', said));
        return false;
      }
    }
    if (PER_SEND && itemsRef.current.length + 1 > PER_SEND) {
      setChildError(capSaid);
      return false;
    }
    if (CAP_KIDS && shownNow) {
      // S2-3: each entry takes a place — no more entries than places left
      const free = freeOf(shownNow);
      if (free !== null && itemsRef.current.length + 1 > free) {
        setChildError(free === 0 ? tx('Ausgebucht — es ist kein Platz mehr frei.') : tx('Es sind nur noch {n} Plätze frei.').replace('{n}', String(free)));
        return false;
      }
    }
    itemsRef.current = [...itemsRef.current, item];
    setItems(itemsRef.current);
    childForm.reset();
    return true;
  };
  const childLabel = C ? entityLabel(C.entity as EntityKey) : '';
  // live theater build 4 (04.12.2026): „höchstens 8 pro Reservierung“ — a page setting caps one send
  const capSaid = tx('Es gehen höchstens {n} auf einmal.').replace('{n}', String(PER_SEND ?? ''));
  const sendMax = (free: number | null): number | null => (PER_SEND ? (free === null ? PER_SEND : Math.min(free, PER_SEND)) : free);
  const childrenMissing = tx('Bitte mindestens einen Eintrag „{label}“ hinzufügen.').replace('{label}', childLabel);
  // custom-block spec, step 3: a block bound to these entries (the seat map) chooses `UB.fields`; the page asks
  // the rest per entry and holds every rule of the units itself
  const UB = (spec.customBlocks ?? []).find(b => b.kind === 'input' && C !== null && b.binds === C.entity) ?? null;
  const keyOfValue = (v: unknown): string => String((v && typeof v === 'object' && 'key' in (v as object) ? (v as { key: unknown }).key : v) ?? '').trim();
  const restKeys = UB && C ? C.fields.map(f => f.key).filter(k => !UB.fields.includes(k)) : NO_KEYS;
  const [blockRejected, setBlockRejected] = useState<UnitsBlockContract['rejected']>([]);
  const rowsOf = (values: Record<string, unknown>): SummaryItem[] => (C ? C.fields.map(f => f.key)
    .filter(k => !isEmptyValue(values[k]))
    .map(k => ({ key: k, label: labelOf(C.entity as EntityKey, k), value: wordOf(k, values[k]) })) : []);
  // live theater build 4: a choice the entry holds as its KEY („ermaessigt“) is said with its word
  const wordOf = (k: string, v: unknown): string => {
    if (v && typeof v === 'object' && 'label' in (v as object)) return String((v as { label: unknown }).label ?? '');
    const key = String(v ?? '');
    return (C ? optionsOf(C.entity as EntityKey, k).find(o => o.key === key)?.label : undefined) ?? key;
  };
  const takenNow = (): Array<Record<string, string>> => {
    const shown = subjectRef.current;
    if (!UB || !U || !shown) return [];
    return occupants(U, unitRows, shown.id)
      .map(r => Object.fromEntries(UB.fields.map(k => [k, keyOfValue((r.fields as Record<string, unknown>)[k])])));
  };
  const chooseUnits = (next: Array<Record<string, string>>) => {
    if (!UB || !C) return;
    const shown = subjectRef.current;
    const free = shown && CAP_KIDS ? freeOf(shown) : null;
    const max = sendMax(free);
    const taken = new Set(takenNow().map(u => unitKey(u)));
    const seen = new Set<string>();
    const keep: ChildItem[] = [];
    const refused: UnitsBlockContract['rejected'] = [];
    for (const raw of next) {
      const unit = Object.fromEntries(UB.fields.map(k => [k, keyOfValue(raw?.[k])]));
      const key = unitKey(unit);
      const stockBad = UB.fields.find(k => { const st = C.fields.find(f => f.key === k)?.stock; return !unit[k] || (st && st.length > 0 && !st.includes(unit[k])); });
      const said = unitText(unit);
      const why = stockBad ? tx('„{unit}“ gibt es hier nicht.').replace('{unit}', said)
        : U && taken.has(key) ? tx('„{unit}“ ist schon vergeben. Bitte wähle etwas anderes.').replace('{unit}', said)
          : seen.has(key) ? tx('„{unit}“ steht schon in deiner Liste.').replace('{unit}', said)
            : max !== null && keep.length + 1 > max ? (max === 0 ? tx('Ausgebucht — es ist kein Platz mehr frei.') : max !== free ? capSaid : tx('Es sind nur noch {n} Plätze frei.').replace('{n}', String(max)))
              : null;
      if (why) { refused.push({ value: unit, reason: why }); continue; }
      seen.add(key);
      const before = itemsRef.current.find(it => unitKey(Object.fromEntries(UB.fields.map(k => [k, keyOfValue(it.values[k])]))) === key);
      const values = before ? before.values : { ...unit };
      keep.push(before ?? { id: newRecordKey(), values, rows: rowsOf(values) });
    }
    itemsRef.current = keep;
    setItems(keep);
    setBlockRejected(refused);
  };
  const setEntryValue = (id: string, key: string, value: unknown, label?: string) => {
    const shownValue = label !== undefined && value !== null && value !== '' ? { key: value, label } : value;
    itemsRef.current = itemsRef.current.map(it => (it.id === id ? { ...it, values: { ...it.values, [key]: shownValue }, rows: rowsOf({ ...it.values, [key]: shownValue }) } : it));
    setItems(itemsRef.current);
  };
  const restMissing = (): string | null => {
    if (!UB || !C) return null;
    const required = C.fields.filter(f => restKeys.includes(f.key) && f.required).map(f => f.key);
    const gap = itemsRef.current.find(it => required.some(k => isEmptyValue(it.values[k])));
    if (!gap) return null;
    const k = required.find(x => isEmptyValue(gap.values[x]))!;
    return tx('Bitte bei „{unit}“ noch „{field}“ angeben.').replace('{unit}', unitText(gap.values)).replace('{field}', labelOf(C.entity as EntityKey, k));
  };
  /** the children's part of a check: a filled editor counts as one more entry, at least one entry */
  const checkChildren = (): boolean | string => {
    if (!C) return true;
    if (childFilled() && !addChild()) return false;
    if (itemsRef.current.length === 0) return childrenMissing;
    return restMissing() ?? true;
  };
  const extrasOf = (x: EntryPart): Record<string, unknown> => ({
    ...(x.keyField ? { [x.keyField]: keyRef.current } : {}),
    ...Object.fromEntries(x.deviceFields.map(k => [k, visitor])),
  });
  const [step, setStep] = useState(1);
  const keyRef = useRef<string>(newRecordKey());
  const waitRef = useRef(false);

  const plan: PlanStep[] = useMemo(() => [
    // the record the main one references comes FIRST (its id is linked into the main record)
    ...(P ? [{ key: 'parent', entity: P.entity as EntityKey, form: parentForm, values: () => extrasOf(P) } as PlanStep] : []),
    {
      key: 'entry',
      entity: E,
      form,
      primary: true,
      values: () => ({
        ...(spec.shownRef && subjectRef.current ? { [spec.shownRef]: subjectRef.current.id } : {}),
        ...(spec.linkRef && !spec.linkRef.preset && linkedId ? { [spec.linkRef.field]: linkedId } : {}),
        ...(spec.keyField ? { [spec.keyField]: keyRef.current } : {}),
        ...Object.fromEntries(spec.deviceFields.map(k => [k, visitor])),
        ...(OWN && ownRefNow.current ? { [OWN.field]: ownRefNow.current } : {}),
        // custom-block spec, step 1: the declared derivations, computed from exactly what this send carries
        ...derivedNow(),
        // gap d: an entry that no longer fits goes onto the waiting list (decided at the send's fresh count)
        ...(waitRef.current && STOCK?.waitlist ? { [STOCK.waitlist.field]: STOCK.waitlist.value } : {}),
      }),
      ...(P?.ref ? { link: { [P.ref]: 'parent' } } : {}),
    },
    // the children after the main record, each with its link — keyed by entry, so a retry skips the done ones
    ...(C ? items.map(it => ({
      key: `child-${it.id}`, entity: C.entity as EntityKey,
      values: () => ({ ...it.values, ...extrasOf(C),
        // S2-3: the children's own reference to the shown record — the page's, never asked
        ...(C.subjectRef && subjectRef.current ? { [C.subjectRef]: subjectRef.current.id } : {}) }),
      link: { ...(C.ref ? { [C.ref]: 'entry' } : {}), ...(C.parentRef ? { [C.parentRef]: 'parent' } : {}) },
      // no `review` here: the designed page lists each entry in its review itself, with its „Ändern“ step — the
      // step's own rows stood there a second time (live theater build 3: two seats read as four blocks)
    } as PlanStep)) : []),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [E, spec, linkedId, visitor, items]);

  const submit = useJourneySubmit(port as JourneyPort, plan, {
    draftKey,
    // read fresh at every send and resend: the shown record must still be the linked record's
    // and still hold the filter — never send for a record that changed meanwhile. A failed
    // read throws: offline is the layer's way (saved, sent when back online)
    check: refuseIncomplete(async () => {
      const shown = subjectRef.current;
      // ONE fresh read per entity the choices count on (the fields of all of them) — never the page's copy
      const freshReads = new Map<string, Promise<JourneyRecord[]>>();
      const freshRows = (c: EntryChoice): Promise<JourneyRecord[]> => {
        const ent = c.taken?.entity ?? E;
        if (!freshReads.has(ent)) {
          const fields = [...new Set(CH.filter(x => x.taken && !x.taken.period && x.taken.entity === ent).flatMap(occFields))];
          freshReads.set(ent, port ? port.list(ent as EntityKey, { fields }) : Promise.resolve(NO_ROWS));
        }
        return freshReads.get(ent)!;
      };
      if (port && B) {
        // the period must still be free when it is sent — read the taken periods again, never the page's copy
        const values = form.payload() as Record<string, unknown>;
        const from = String(values[B.from] ?? ''), to = String(values[B.to] ?? '');
        const rows = await port.list(E, { fields: [B.from, B.to, B.resource, B.statusField].filter((f): f is string => Boolean(f)) });
        const taken = occupancyFor(E, rows, { resource: B.resource ? shown?.id ?? null : null, times: B.unit === 'time' });
        if (B.unit === 'time' && from && to && !(from.slice(0, 16) < to.slice(0, 16))) {
          return tx('Das Ende muss nach dem Beginn liegen.');
        }
        if (from && to && !(B.unit === 'time' ? periodIsFree(from, to, taken) : rangeIsFree(from, to, taken))) {
          void occ.reload();
          return tx('Dieser Zeitraum ist inzwischen belegt. Bitte wähle einen anderen.');
        }
      }
      if (port && SL?.taken && shown) {
        // the slot must still be free when it is sent — read who points at it again
        if (takenIdsFrom({ entity: E, field: SL.taken.keys[0] }, occupants(SL, await freshRows(SL), null)).has(shown.id)) {
          occReload(SL);
          return tx('Dieser Termin ist inzwischen vergeben. Bitte wähle einen anderen.');
        }
      }
      if (port && CAP && STOCK && shown && spec.shownRef) {
        // the places must still be there when it is sent — count the entries again (gap e: read the stock again)
        const rows = COUNTED ? await freshRows(CAP) : NO_ROWS;
        const fresh = COUNTED || !S ? shown : (await port.get(S.entity as EntityKey, shown.id)) ?? shown;
        const free = freeOf(fresh, rows);
        const want = CAP_KIDS ? itemsRef.current.length : STOCK.quantity ? Number((form.payload() as Record<string, unknown>)[STOCK.quantity]) || 0 : 1;
        waitRef.current = false;
        if (free !== null && want > free) {
          occReload(CAP);
          if (!COUNTED) void subjectList.reload();
          if (STOCK.waitlist) waitRef.current = true;
          else if (free === 0) return COUNTED ? tx('Inzwischen ausgebucht. Bitte wähle etwas anderes.') : tx('Inzwischen ausverkauft. Bitte wähle etwas anderes.');
          else return (COUNTED ? tx('Es sind nur noch {n} Plätze frei.') : tx('Es sind nur noch {n} vorrätig.')).replace('{n}', String(free));
        }
      }
      if (port && U && shown) {
        // S2-3: every unit of this send must still be free — read the taken ones again, never the page's copy
        const gone = takenUnits(await freshRows(U), shown.id);
        const hit = itemsRef.current.find(it => gone.has(unitKey(it.values as Record<string, unknown>)));
        if (hit) {
          occReload(U);
          return tx('„{unit}“ ist inzwischen vergeben. Bitte wähle etwas anderes.').replace('{unit}', unitText(hit.values as Record<string, unknown>));
        }
      }
      for (const f of spec.fields) {
        // a dependent choice must still belong to the other choice when it is sent — read it again, never the page's copy
        const dep = narrowOf(f.key);
        const chosen = (form.payload() as Record<string, unknown>)[f.key];
        if (!port || !dep || !f.pick || typeof chosen !== 'string' || !chosen) continue;
        const want = dep.on === 'subject' ? shown?.id ?? null : (form.payload() as Record<string, unknown>)[dep.on] ?? null;
        const rows = await port.list(f.pick.entity as EntityKey, { fields: [dep.via] });
        const rec = rows.find(r => r.id === chosen);
        if (!rec || fieldRef(rec, dep.via) !== want) {
          (form.set as unknown as (k: string, v: unknown) => void)(f.key, null);
          return tx('„{label}“ passt nicht mehr zur übrigen Auswahl. Bitte wähle neu.').replace('{label}', form.titleOf(f.key));
        }
      }
      if (!port || !S || !shown) return null;
      const now = await port.get(S.entity as EntityKey, shown.id);
      if (now && holds(now, S, linkedId)) return null;
      void subjectList.reload();
      return tx('Das ist inzwischen nicht mehr aktiv. Die Seite wurde aktualisiert.');
    }),
  });

  const [tried, setTried] = useState(false);
  const handled = useRef<unknown>(null);
  useEffect(() => {
    const result = submit.result;
    if (!result || handled.current === result) return;
    handled.current = result;
    const ids = Object.values(result.records).map(r => r.id).filter(Boolean);
    // each record under its OWN entity (until 0.0.625 every id of a send was kept under the main record's
    // entity — the contact's id as an „own request“). An older device's memory still holds such ids;
    // `latestOwnRecord` only ever takes an id the read list shows, so they are never used.
    const entityOf = Object.fromEntries(plan.map(st => [st.key, st.entity]));
    for (const [key, rec] of Object.entries(result.records)) if (rec.id) rememberOwnRecord(String(entityOf[key] ?? E), rec.id);
    if (spec.keyField) rememberSubmission(E, ids, keyRef.current, { linkedId: linkedId ?? null });
    const next: EntrySent = { subject: subjectRef.current?.id ?? null,
      sent: [...(P ? parentForm.summary() : []), ...form.summary(), ...itemsRef.current.flatMap(it => it.rows)],
      at: new Date().toISOString(),
      ...(STOCK?.waitlist && (waitRef.current || STOCK.waitlist.always) ? { waiting: true } : {}) };
    writeSent(storeKey, next);
    setMemory(next);
    setTried(false);
    if (spec.entries) void entryList.reload();
    if (mainOn) void mainOcc.reload();
    if (kidOn) void kidOcc.reload();
    if (CAP && !COUNTED) void subjectList.reload();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submit.result]);

  const pickMissing = tx('Bitte wähle zuerst aus, worauf sich dein Eintrag bezieht.');
  // the input steps of the wizard: the record created first, the main record's steps, the children
  const kinds = useMemo<Array<'parent' | 'main' | 'children'>>(
    () => [...(P ? ['parent' as const] : []), ...steps.map(() => 'main' as const), ...(C ? ['children' as const] : [])],
    [P, C, steps]);
  const wizardSteps = useMemo(() => [...(P ? [pKeys] : []), ...steps, ...(C ? [cKeys] : [])], [P, C, steps, pKeys, cKeys]);
  const pickStep = P ? 2 : 1;
  // one step's check: its own fields, the pick on the first main step, the children's list on theirs
  // the period the visitor typed is taken already — said when they leave the step that asks it, not
  // only at the send (live 03.12.2026: three steps filled, then „inzwischen belegt“ for a period
  // that was taken from the start). The send's fresh read stays the guard against a race.
  const periodTaken = (): boolean => {
    if (!B || B.unit !== 'time') return false;
    const f = form.values[B.from], t = form.values[B.to];
    if (!f || !t || (B.resource && !subjectRef.current)) return false;
    const a = String(f).slice(0, 16), b = String(t).slice(0, 16);
    return a < b && !periodIsFree(a, b, occupancyFor(E, occ.records, { resource: B.resource ? subjectRef.current?.id ?? null : null, times: true }));
  };
  const checkStep = (n: number): boolean | string => {
    const kind = kinds[n - 1];
    if (kind === 'parent') return parentForm.validate(pKeys);
    if (kind === 'children') return checkChildren();
    const keys = wizardSteps[n - 1] ?? [];
    const ok = form.validate(keys.filter(k => fields.includes(k)));
    if (!ok) return false;
    if (n === pickStep && S && !subjectRef.current) { setTried(true); return pickMissing; }
    if (B && (keys.includes(B.from) || keys.includes(B.to)) && periodTaken()) return tx('Diese Zeit ist schon belegt. Bitte wähle eine andere.');
    return true;
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (submit.submitting || remembered) return;
    setTried(true);
    const before = itemsRef.current.length;
    if (stepped) {
      // every step in order — the first incomplete one is shown, its error next to its input
      for (let n = 1; n <= wizardSteps.length; n++) {
        if (checkStep(n) !== true) { setStep(n); return; }
      }
    } else {
      const okParent = P ? parentForm.validate(pKeys) : true;
      const ok = form.validate();
      const kids = checkChildren();
      // a refusal of the editor (a taken unit, no place left) keeps its own sentence
      if (typeof kids === 'string') setChildError(kids);
      if (!okParent || !ok || kids !== true || (S && !subjectRef.current)) return;
    }
    setChildError(null);
    // a child taken from the editor just now is in the plan only after the next render
    if (itemsRef.current.length !== before) { setSendSoon(true); return; }
    await submit.run();
  };
  const [childError, setChildError] = useState<string | null>(null);
  useEffect(() => {
    if (!sendSoon) return;
    setSendSoon(false);
    void submit.run();
  }, [sendSoon, submit]);

  const another = useCallback(() => {
    submit.reset();
    form.reset();
    parentForm.reset();
    childForm.reset();
    itemsRef.current = [];
    setItems([]);
    keyRef.current = newRecordKey();
    handled.current = null;
    // a fresh entry: the steps' draft of the last one is never restored into it
    clearJourneyDraft(draftKey);
    writeSent(storeKey, null);
    setMemory(null);
    setTried(false);
    setStep(1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submit, form, storeKey, draftKey]);

  const entries = useMemo(() => {
    const by = spec.entries;
    if (!by) return [];
    const want = by.by === 'shown' ? subject?.id ?? null : by.by === 'link' ? linkedId ?? null : null;
    const rows = by.ref && by.by !== 'none' ? entryList.records.filter(r => want !== null && fieldRef(r, by.ref as string) === want) : entryList.records;
    return [...rows].sort(newestFirst);
  }, [entryList.records, spec.entries, subject, linkedId]);

  // gap g: the busy periods of the occupancy list — grouped by period, counted, never named
  const OV = spec.overview ?? null;
  const ovList = useLiveList(port, (OV?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(OV) });
  const overview = useMemo(() => {
    if (!OV) return null;
    const counts = new Map<string, number>();
    for (const r of ovList.records) {
      const f = r.fields as Record<string, unknown>;
      const st = OV.statusField ? String(fieldLookup(r, OV.statusField)?.key ?? f[OV.statusField] ?? '') : '';
      if (st && OV.freeKeys.includes(st)) continue;
      const a = String(f[OV.from] ?? '').slice(0, 10);
      const b = String(f[OV.to] ?? '').slice(0, 10);
      if (!a || !b) continue;
      counts.set(`${a}|${b}`, (counts.get(`${a}|${b}`) ?? 0) + 1);
    }
    return [...counts.entries()].map(([k, count]) => { const [from, to] = k.split('|'); return { from, to, count }; })
      .sort((x, y) => x.from.localeCompare(y.from));
  }, [OV, ovList.records]);

  // gap c: the expected values — the visitor's fields and the shown record, evaluated like a dialog's computed field.
  // One evaluation for previews and derived values: `rows` are the entries created beside the main record.
  const computeTree = (t: unknown, rows: Array<Record<string, unknown>>, values: Record<string, unknown>): number | null => {
    const shown = subjectRef.current && spec.shownRef ? { [spec.shownRef]: `record/${subjectRef.current.id}` } : {};
    const lists = subjectRef.current && spec.shownRef ? { [spec.shownRef]: [{ record_id: subjectRef.current.id, fields: subjectRef.current.fields }] } : {};
    const pickKey = C?.fields.find(f => f.pick)?.key;
    const kidLists = pickKey ? { [pickKey]: cPickList.records.map(r => ({ record_id: r.id, fields: r.fields })) } : {};
    const tree = foldSums(foldCounts(t, rows), inner => rows.reduce((sum, vals) => {
      const refs = pickKey && vals[pickKey] ? { [pickKey]: `record/${String(vals[pickKey])}` } : {};
      return sum + (evalComputed(inner as Computed, { ...vals, ...refs }, { lookupLists: kidLists }) ?? 0);
    }, 0));
    return evalComputed(tree as Computed, { ...values, ...shown }, { lookupLists: lists });
  };
  // F17: a sum over the positions — every entry taken plus the editor when it is filled (it counts as one more)
  const liveRows = [...items.map(it => it.values), ...(C && cKeys.some(k => !isEmptyValue(childForm.values[k])) ? [childForm.values as Record<string, unknown>] : [])];
  // custom-block spec, step 1: the derived values as the visitor sees them now; the send computes them again
  // from what it sends (`derivedNow`), never from this copy
  const derived = useMemo(() => (spec.derived ?? []).map(d => ({ field: d.field, value: computeTree(d.tree, liveRows, form.values) })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [spec.derived, spec.shownRef, subject, form.values, items, C, cKeys, childForm.values, cPickList.records]);
  // a preview may read what the page computes (live theater build 3: the total from the counted price categories)
  const previews = useMemo(() => {
    const values = { ...form.values, ...Object.fromEntries(derived.map(d => [d.field, d.value])) } as Record<string, unknown>;
    return (spec.previews ?? []).map(p => ({ field: p.field, value: computeTree(p.tree, liveRows, values) }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.previews, spec.shownRef, subject, form.values, items, C, cKeys, childForm.values, cPickList.records, derived]);
  const derivedNow = (): Record<string, unknown> => Object.fromEntries((spec.derived ?? []).map(d => [
    d.field, computeTree(d.tree, itemsRef.current.map(it => it.values), form.payload() as Record<string, unknown>) ?? 0]));

  const status: PublicEntryView['status'] =
    !port ? 'loading'
      : S && subjectList.loading && !subjectList.loaded ? 'loading'
        // a slot page never offers a record before it knows which are taken
        : mainOn && mainOcc.loading && !mainOcc.loaded ? 'loading'
        : kidOn && kidOcc.loading && !kidOcc.loaded ? 'loading'
        : S && subjectList.error && !subjectList.loaded ? 'error'
          : remembered ? 'done'
            : S && subjects.length === 0 ? 'empty' : 'form';

  // F3 (`uncertain` of the view): a counting list (taken slots, places, occupancy) could not be read whole —
  // the sentence to show instead of the form; null while the page can count
  const uncertain = (mainOn && isIncompleteList(mainOcc.error)) || (kidOn && isIncompleteList(kidOcc.error))
    || (B && occ.incomplete) ? tx(UNCERTAIN_TEXT) : null;

  return {
    status,
    uncertain,
    reload: () => { void subjectList.reload(); void entryList.reload(); },
    spec, subjects, subject, needsPick, picked, pick: setPicked,
    fieldBlock: (key: string): FieldBlockContract | null => {
      const b = (spec.customBlocks ?? []).find(x => x.kind === 'input' && x.binds === `${spec.entity}.${key}`);
      if (!b) return null;
      const stock = spec.fields.find(f => f.key === key)?.stock;
      const options = stock && stock.length ? stock.map(v => ({ key: v, label: v })) : optionsOf(E, key);
      const raw = (form.values as Record<string, unknown>)[key];
      const now = raw && typeof raw === 'object' && 'key' in (raw as object) ? String((raw as { key: unknown }).key) : isEmptyValue(raw) ? null : String(raw);
      return {
        id: b.id, field: key, options, value: now, rejected: fieldRejected[key] ?? [], locked: submit.submitting,
        onChange: (next: string | null) => {
          if (next !== null && options.length > 0 && !options.some(o => o.key === next)) {
            setFieldRejected(r => ({ ...r, [key]: [{ value: next, reason: tx('„{value}“ gibt es hier nicht.').replace('{value}', next) }] }));
            return;
          }
          setFieldRejected(r => ({ ...r, [key]: [] }));
          const label = options.find(o => o.key === next)?.label;
          (form.set as unknown as (k: string, v: unknown, l?: string) => void)(key, next, label);
        },
      };
    },
    displayBlocks: DB.map(b => ({
      place: b.place, uses: b.uses,
      contract: { id: b.id, lists: Object.fromEntries(b.uses.map(ent => [ent, (displayRecords[ent] ?? []).map(r => ({
        id: r.id, values: Object.fromEntries(Object.keys(r.fields ?? {}).map(k => [k, fieldText(r, k)])),
      }))])) },
    })),
    form, fields, tried, send, submit, previews, derived, overview, pickOf: mainPickOf,
    capacity: STOCK ? { free: (r: JourneyRecord) => freeOf(r), waitlist: Boolean(STOCK.waitlist), stock: !COUNTED } : null,
    sent: remembered && memory ? memory.sent : [], waiting: Boolean(remembered && memory?.waiting), code: spec.deviceFields.length ? visitor : null, another,
    entries,
    wizard: stepped ? { steps: wizardSteps, step, go: setStep, check: () => checkStep(step), draftKey, review, kinds, pickStep } : null,
    choices,
    parent: P ? { form: parentForm, fields: pKeys, label: entityLabel(P.entity as EntityKey), pickOf: pickOf(P, parentForm, pPickList.records) } : null,
    children: C ? {
      form: childForm, fields: cKeys, pickOf: pickOf(C, childForm, cPickList.records), entries: items.map(it => ({ id: it.id, rows: it.rows })), count: items.length, label: childLabel,
      ...(U && subject ? { taken: [...takenUnits(unitRows, subject.id).values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) } : {}),
      ...(UB ? {
        block: {
          id: UB.id, fields: UB.fields,
          stock: Object.fromEntries(UB.fields.map(k => [k, C.fields.find(f => f.key === k)?.stock ?? []])),
          taken: takenNow(),
          value: items.map(it => Object.fromEntries(UB.fields.map(k => [k, keyOfValue(it.values[k])]))),
          max: sendMax(subject && CAP_KIDS ? freeOf(subject) : null),
          rejected: blockRejected, locked: submit.submitting, onChange: chooseUnits,
        } as UnitsBlockContract,
        rest: restKeys, setEntryValue,
        valuesOf: (id: string) => itemsRef.current.find(it => it.id === id)?.values ?? {},
      } : {}),
      add: () => { const ok = addChild(); if (ok) setChildError(null); return ok; },
      remove: id => { itemsRef.current = itemsRef.current.filter(it => it.id !== id); setItems(itemsRef.current); },
      edit: id => {
        const it = itemsRef.current.find(x => x.id === id);
        if (!it) return;
        itemsRef.current = itemsRef.current.filter(x => x.id !== id);
        setItems(itemsRef.current);
        childForm.reset(it.values as never);
      },
    } : null,
    partial: submit.error && submit.doneCount > 0
      ? plan.slice(0, submit.doneCount).map(st => (st.entity ? entityLabel(st.entity) : st.key))
      : [],
    childError,
    booking: B ? {
      from: B.from, to: B.to, blocked: occ.blocked, unit: B.unit === 'time' ? 'time' : 'night',
      taken: (resourceId: string) => {
        const f = form.values[B.from], t = form.values[B.to];
        if (!f || !t) return false;
        if (B.unit === 'time') {
          const a = String(f).slice(0, 16), b = String(t).slice(0, 16);
          return a < b && !periodIsFree(a, b, occupancyFor(E, occ.records, { resource: B.resource ? resourceId : null, times: true }));
        }
        return !occ.isFree(String(f), String(t), resourceId);
      },
      // a period by the hour: what is taken on the chosen day, for the chosen resource
      busy: B.unit === 'time' && form.values[B.from]
        ? occupancyFor(E, occ.records, { resource: B.resource ? subject?.id ?? null : null, times: true })
          .filter(p => p.start.slice(0, 10) <= String(form.values[B.from]).slice(0, 10) && String(form.values[B.from]).slice(0, 10) <= String(p.end ?? p.start).slice(0, 10))
          .sort((x, y) => x.start.localeCompare(y.start))
        : [],
    } : null,
  };
}
