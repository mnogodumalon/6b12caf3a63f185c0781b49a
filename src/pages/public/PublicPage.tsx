import { lazy, Suspense, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
// Lazy: the generic form renderer (and the DatePicker it carries) only loads
// when a config-driven page needs it — a bespoke page never pays for it (P-2).
const PublicFormPage = lazy(() => import('@/pages/public/PublicFormPage'));
import { PUBLIC_PAGES } from '@/pages/public/registry';
import { DESIGNED_PAGES } from '@/pages/public/designed';
import { checkDoorLink, loadPublicPagesConfig, type PublicPagesConfig } from '@/lib/publicClient';
import { PublicShell } from '@/components/PublicShell';
import { initPublicLocale, tx } from '@/i18n';

const APP_TITLE = 'Chorverwaltung';

// One config read per SPA session is enough for tab titles — the page
// components below do their own fresh read for the actual content.
let configForTitle: Promise<PublicPagesConfig | null> | undefined;

// Route target for /#/public/:slug. Resolution order: a page the plan designs
// (generated workings + design), then a bespoke page from the registry;
// otherwise the generic config-driven form renderer takes over. Both read the same runtime config, so upgrading a page never
// changes its shared link.
export default function PublicPage() {
  // Anonymous visitors have no dashboard profile and no stored preference —
  // public chrome follows the BROWSER language. Synchronous and first in the
  // body, so every localized string below (and in every child page) already
  // renders in the visitor's language on the first paint. Never persisted:
  // a visitor must not pin the owner's dashboard locale.
  initPublicLocale();

  const { slug } = useParams<{ slug: string }>();

  // Public pages mount outside <Layout>, so its document.title effect never
  // runs here — without this one the tab keeps the static shell's default.
  useEffect(() => {
    let cancelled = false;
    document.title = APP_TITLE;
    configForTitle ??= loadPublicPagesConfig(slug);
    configForTitle.then((cfg) => {
      const title = slug ? cfg?.pages[slug]?.title : undefined;
      if (!cancelled && title) document.title = `${title} – ${APP_TITLE}`;
    });
    return () => { cancelled = true; };
  }, [slug]);

  // EF-57: a page reached only through a record's doors has no page-wide grant. A link
  // without doors, or with doors that are gone (renewed, the record deleted), opens NOTHING —
  // the visitor reads one clear sentence, never an empty table, never another record's data.
  // While the gate checks and while a lazy page loads, the shell's loading state stands — never a blank
  // page: a visitor on a slow line saw white, and render-smoke judged the empty body (03.12.2026).
  const gate = useDoorGate(slug);
  if (gate === 'checking') return <PublicShell loading />;
  if (gate === 'invalid') {
    return (
      <PublicShell>
        <p role="alert" data-public-link-invalid="" className="text-sm">
          {tx('Dieser Link ist nicht mehr gültig. Bitte frage den Organisator nach einem neuen.')}
        </p>
      </PublicShell>
    );
  }

  // a page the plan designs (generated workings + design) comes before a bespoke one
  const Custom = slug ? (DESIGNED_PAGES[slug] ?? PUBLIC_PAGES[slug]) : undefined;
  if (Custom) {
    return (
      <Suspense fallback={<PublicShell loading />}>
        <Custom />
      </Suspense>
    );
  }
  return <Suspense fallback={<PublicShell loading />}><PublicFormPage /></Suspense>;
}

type DoorGate = 'checking' | 'open' | 'invalid';

function useDoorGate(slug: string | undefined): DoorGate {
  const [gate, setGate] = useState<DoorGate>('checking');
  // The gate reads the page and the link's parts — never the wizard's own `?step=`: keyed on the
  // whole hash it went back to 'checking' on every „Weiter“, rendered nothing for a tick and
  // UNMOUNTED the page, so everything it held outside the draft was gone (live 03.12.2026: the
  // chosen room of a booking — nothing could be booked). A re-check keeps the page standing.
  const hash = typeof window !== 'undefined' ? gateKey(window.location.hash) : '';
  useEffect(() => {
    let alive = true;
    (slug ? checkDoorLink(slug, hash) : Promise.resolve('open' as const)).then(g => { if (alive) setGate(g); });
    return () => { alive = false; };
  }, [slug, hash]);
  return gate;
}

/** The hash without the parameters a page writes for itself while it runs (the wizard's step). */
function gateKey(hash: string): string {
  const [path, query = ''] = hash.split('?');
  const params = new URLSearchParams(query);
  params.delete('step');
  const rest = params.toString();
  return rest ? `${path}?${rest}` : path;
}
