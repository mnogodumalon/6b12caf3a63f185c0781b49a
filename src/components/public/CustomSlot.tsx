/**
 * CustomSlot — the place on a designed page where the agent's CUSTOM BLOCK stands (custom-block spec, step 3).
 *
 * The block is drawn only when it passed its probes and was registered (`@/components/public/custom`); until then,
 * while it loads and whenever it crashes, the GENERATOR'S FALLBACK stands — the page is usable in every outcome.
 * The block gets the slot's contract and nothing else: it loads nothing, sends nothing, checks nothing.
 */
import { Component, Suspense, type ReactNode } from 'react';
import * as Sentry from '@sentry/react';
import { CUSTOM_BLOCKS } from '@/components/public/custom';

class Guard extends Component<{ slot: string; fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) {
    Sentry.captureException(error, { tags: { custom_block: this.props.slot }, level: 'warning' });
  }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function CustomSlot<C>({ slot, contract, fallback, after }: {
  /** `<page slug>/<block id>` */
  slot: string;
  contract: C;
  /** the generator's own block — drawn when no custom block stands here */
  fallback: ReactNode;
  /** drawn under the custom block only (what the page still asks around it) */
  after?: ReactNode;
}) {
  const Block = CUSTOM_BLOCKS[slot];
  if (!Block) return <>{fallback}</>;
  return (
    <Guard slot={slot} fallback={fallback}>
      <Suspense fallback={fallback}>
        <div data-custom-block={slot}><Block {...(contract as object)} /></div>
        {after}
      </Suspense>
    </Guard>
  );
}
