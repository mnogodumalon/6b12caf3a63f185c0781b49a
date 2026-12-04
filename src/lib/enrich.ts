import type { EnrichedAnwesenheiten } from '@/types/enriched';
import type { Anwesenheiten, Mitglieder, Termine } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import { displayPart } from '@/lib/journey/rules';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolveDisplay(url: unknown, map: Map<string, any>, ...fields: string[]): string {
  if (!url) return '';
  const id = extractRecordId(url);
  if (!id) return '';
  const r = map.get(id);
  if (!r) return '';
  return fields.map(f => displayPart(r.fields[f])).filter(Boolean).join(' ').trim();
}

interface AnwesenheitenMaps {
  termineMap: Map<string, Termine>;
  mitgliederMap: Map<string, Mitglieder>;
}

export function enrichAnwesenheiten(
  anwesenheiten: Anwesenheiten[],
  maps: AnwesenheitenMaps
): EnrichedAnwesenheiten[] {
  return anwesenheiten.map(r => ({
    ...r,
    terminName: resolveDisplay(r.fields.termin, maps.termineMap, 'titel'),
    mitgliedName: resolveDisplay(r.fields.mitglied, maps.mitgliederMap, 'vorname', 'nachname'),
  }));
}
