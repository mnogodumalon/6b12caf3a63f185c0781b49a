import type { Anwesenheiten } from './app';

export type EnrichedAnwesenheiten = Anwesenheiten & {
  terminName: string;
  mitgliedName: string;
};
