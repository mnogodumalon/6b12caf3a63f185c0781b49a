// Auto-generated. Per-entity form-enhancements config for "Anwesenheiten".
// Written by the backend form polish (app/services/form_polish.py) from the
// generator's manifest; scripts/parse-formulas.mjs expands the formula strings.
// Schema: see ./types.ts.

import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: ["termin", "mitglied", "teilnahme", "bemerkung"],
  defaults: {
    'teilnahme': { kind: 'lookup', key: 'anwesend', label: 'Anwesend' },
  },
  computed: {},
};

export const computedDeps: Record<string, string[]> = {};
export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
