// Auto-generated. Per-entity form-enhancements config for "Termine".
// Written by the backend form polish (app/services/form_polish.py) from the
// generator's manifest; scripts/parse-formulas.mjs expands the formula strings.
// Schema: see ./types.ts.

import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: ["titel", "status", {"row": ["beginn", "ende"]}, "ort"],
  defaults: {
    'beginn': { kind: 'today', withTime: true },
    'status': { kind: 'lookup', key: 'in_planung', label: 'In Planung' },
  },
  computed: {
    '_termin_dauer_stunden': { kind: 'dateDiff', from: 'beginn', to: 'ende', unit: 'hours' },
  },
};

export const computedDeps: Record<string, string[]> = {};
export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
