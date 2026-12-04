/**
 * publicSend — what every public page's send shares (custom-block spec, step 2: shared, never copied):
 * the device's memory of what it sent (per page and linked record) and the check that refuses a send
 * when a list the door hands out is not whole. Used by `usePublicEntry` and the generated page hooks.
 *
 * Not in the `@/lib/journey` barrel: public pages only.
 */
import { tx } from '@/i18n';
import { isIncompleteList } from './port';
import type { SummaryItem } from './useStepForm';

/** What this device sent on a page (per page slug + linked record), kept in its storage. */
export interface EntrySent {
  /** the record the entry answered (the shown subject), null on a page without one */
  subject: string | null;
  /** the typed answers as sent */
  sent: SummaryItem[];
  at: string;
  /** the entry carries the waiting-list value — the sent state says so and promises no place */
  waiting?: boolean;
}

export function readSent(storeKey: string): EntrySent | null {
  try {
    const raw = window.localStorage.getItem(storeKey);
    const v = raw ? (JSON.parse(raw) as Partial<EntrySent>) : null;
    if (!v || typeof v !== 'object' || !Array.isArray(v.sent)) return null;
    return { subject: typeof v.subject === 'string' ? v.subject : null, sent: v.sent as SummaryItem[], at: String(v.at ?? ''), ...(v.waiting === true ? { waiting: true } : {}) };
  } catch {
    return null;
  }
}

export function writeSent(storeKey: string, value: EntrySent | null): void {
  try {
    if (value) window.localStorage.setItem(storeKey, JSON.stringify(value));
    else window.localStorage.removeItem(storeKey);
  } catch { /* private mode: the page still works, the sent state lasts until a reload */ }
}

/** F3: the sentence of a counting page that could not read its list whole — it never counts from half a list */
export const UNCERTAIN_TEXT = 'Diese Seite kann gerade nicht sicher prüfen, ob noch etwas frei ist. Bitte versuche es später noch einmal.';

/** F3: a send's check that hits a list the door cannot hand out whole refuses with that sentence — never
 *  the offline way (reading again gives the same half list) */
export function refuseIncomplete(check: () => Promise<string | null>): () => Promise<string | null> {
  return async () => {
    try {
      return await check();
    } catch (e) {
      if (isIncompleteList(e)) return tx(UNCERTAIN_TEXT);
      throw e;
    }
  };
}

/** custom-block spec, step 1: every `count(…)` folded into how many of `rows` hold the value (all without one). */
export function foldCounts(t: unknown, rows: Array<Record<string, unknown>>): unknown {
  if (!t || typeof t !== 'object') return t;
  const n = t as Record<string, unknown>;
  if (n.kind === 'count') {
    const key = typeof n.key === 'string' ? n.key : null;
    const keyOf = (v: unknown) => (v && typeof v === 'object' && 'key' in (v as object) ? (v as { key: unknown }).key : v);
    return { kind: 'literal', value: key ? rows.filter(r => String(keyOf(r[key]) ?? '') === String(n.value)).length : rows.length };
  }
  return 'op' in n ? { ...n, left: foldCounts(n.left, rows), right: foldCounts(n.right, rows) } : n;
}

/** F17: a preview tree with every `sum(…)` folded into the number it adds up to. */
export function foldSums(t: unknown, add: (inner: unknown) => number): unknown {
  if (!t || typeof t !== 'object') return t;
  const n = t as Record<string, unknown>;
  if (n.kind === 'sum') return { kind: 'literal', value: add(n.of) };
  return 'op' in n ? { ...n, left: foldSums(n.left, add), right: foldSums(n.right, add) } : n;
}
