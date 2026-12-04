/**
 * The custom blocks that passed their probes (custom-block spec, step 3) — `<page slug>/<block id>` → the agent's
 * component. The build writes the entries after the probes; an update keeps them (a preserved custom area).
 * A slot without an entry draws the generator's fallback.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const CUSTOM_BLOCKS: Record<string, LazyExoticComponent<ComponentType<any>>> = {
  // <custom:blocks>
  // </custom:blocks>
};

void lazy;
