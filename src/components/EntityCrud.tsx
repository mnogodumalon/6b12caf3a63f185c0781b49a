/**
 * EntityCrud — pre-generated CRUD + overlay plumbing for the dashboard.
 * Compose it; NEVER re-roll dialog state, submit handlers, an overlay stack
 * or a RecordOverlayHost in the page — this file owns all of it.
 *
 * API at a glance:
 *   const data = useDashboardData();
 *   const crud = useEntityCrud(data, {
 *     // optional — the ONE semantic slot on the overlay: the record's next
 *     // workflow step. Return undefined for types without one.
 *     footer: (top) => top.type === 'mitglieder'
 *       ? { label: …, onClick: () => … }
 *       : undefined,
 *   });
 *
 *   `top.type` is the SAME camelCase key as `crud.<entity>` — one spelling
 *   per entity, everywhere in this API.
 *   …
 *   crud.mitglieder.openCreate({ …defaults })   // create dialog, prefilled — defaults are
 *                                       // shape-tolerant: bare lookup keys / record ids are fine
 *   crud.mitglieder.openEdit(record)            // edit dialog (recordId + defaults wired)
 *   crud.mitglieder.openDetail(record)          // record overlay — pass the RAW record,
 *                                       // enrichment is resolved inside
 *   crud.overlay                         // RecordOverlayStack<OverlayItem> for drills:
 *                                       // push / pop / replace / close
 *   crud.enriched.mitglieder              // the display-ready array for EVERY entity —
 *                                       // Enriched* where relations exist, the raw array
 *                                       // otherwise. Reuse these; never call enrich*()
 *                                       // in the page, and never guess which entity has
 *                                       // one: they all do.
 *   {crud.surfaces}                      // render ONCE at the end of the page JSX:
 *                                       // all entity dialogs + the overlay host
 *
 * Built in (do NOT re-implement): optimistic update + Rückgängig counter-write
 * on edit, fetchAll-on-error, edit-from-overlay, and per-entity overlay bodies
 * (RecordHeader + <{Entity}Details> with every relation reachable and the
 * contextual "+" prefilled; list-field back-references additionally get a
 * "choose existing" picker that links an EXISTING record — built in, do not
 * re-roll). Drag writes (onEventDrop/onCardMove) stay YOURS:
 * optimistic setter first, PATCH in background, undoToast with counter-write.
 *
 * Overlay content per entity (the host renders these — you never compose
 * Details blocks yourself):
 *   mitglieder: vorname, nachname, stimme, email  ·  ← anwesenheiten (list + contextual +)
 *   termine: titel, ort, beginn, ende, status  ·  ← anwesenheiten (list + contextual +)
 *   anwesenheiten: termin, mitglied, teilnahme, bemerkung  ·  → termine · → mitglieder
 */
import { useState, useMemo, type ReactNode } from 'react';
import type { Mitglieder, Termine, Anwesenheiten } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { enrichAnwesenheiten } from '@/lib/enrich';
import type { EnrichedAnwesenheiten } from '@/types/enriched';
import { useDashboardData } from '@/hooks/useDashboardData';
import {
  useRecordOverlayStack, RecordOverlayHost, RecordHeader,
  type RecordOverlayStack,
} from '@/components/widgets/RecordView';
import { MitgliederDialog, type MitgliederDialogDefaults } from '@/components/dialogs/MitgliederDialog';
import { MitgliederDetails } from '@/components/details/MitgliederDetails';
import { TermineDialog, type TermineDialogDefaults } from '@/components/dialogs/TermineDialog';
import { TermineDetails } from '@/components/details/TermineDetails';
import { AnwesenheitenDialog, type AnwesenheitenDialogDefaults } from '@/components/dialogs/AnwesenheitenDialog';
import { AnwesenheitenDetails } from '@/components/details/AnwesenheitenDetails';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { t, appLabel } from '@/i18n';
import { undoToast } from '@/lib/polish';
import { usePermissions } from '@/lib/permissions';
import { toast } from 'sonner';
import { syncDoorsAfterWrite } from '@/lib/publicDoors';
import { displayNameOf } from '@/lib/journey/rules';
import { formatDate } from '@/lib/formatters';

// The overlay union — one branch per entity, `record` typed the way the data
// flows: Enriched* where enrichment exists, the raw record type otherwise.
// The host resolves enrichment itself; pages pass raw records everywhere.
export type OverlayItem =
  | { type: 'mitglieder'; record: Mitglieder }
  | { type: 'termine'; record: Termine }
  | { type: 'anwesenheiten'; record: EnrichedAnwesenheiten };

/** The useDashboardData() return — pass it in, never re-fetch inside. */
export type EntityCrudData = ReturnType<typeof useDashboardData>;

export interface EntityCrudOptions {
  /** Per-type overlay footer — the record's next workflow step. */
  /** The action may return a sentence — the reason the step was NOT taken; the overlay shows it under the button. */
  footer?: (top: OverlayItem) => ReactNode | { label: ReactNode; onClick: () => void | string | Promise<void | string> } | undefined;
  placement?: 'side' | 'center';
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export interface EntityCrudApi<TRecord, TDefaults> {
  /** Open the create dialog, optionally prefilled (shape-tolerant defaults). */
  openCreate: (defaults?: TDefaults) => void;
  /** Open the edit dialog for a record (recordId + defaults are wired). */
  openEdit: (record: TRecord) => void;
  /** Open the record overlay (raw record is fine — enrichment resolved inside). */
  openDetail: (record: TRecord) => void;
  /** May the signed-in user create/change records of this list? (the
   *  platform's rights — show a „+ Neu“ only when true; openCreate/openEdit
   *  refuse with a notice otherwise). */
  canWrite: boolean;
}

export interface EntityCrud {
  /** The overlay stack for drills: push / pop / replace / close. */
  overlay: RecordOverlayStack<OverlayItem>;
  /** Render ONCE at the end of the page JSX — all dialogs + the overlay host. */
  surfaces: ReactNode;
  mitglieder: EntityCrudApi<Mitglieder, MitgliederDialogDefaults>;
  termine: EntityCrudApi<Termine, TermineDialogDefaults>;
  anwesenheiten: EntityCrudApi<Anwesenheiten, AnwesenheitenDialogDefaults>;
  /** The display-ready array per entity: Enriched* where an enrich function
   *  exists, the raw array otherwise. One key per entity so no page has to
   *  know which is which. Reuse these; never re-enrich in the page. */
  enriched: { mitglieder: Mitglieder[]; termine: Termine[]; anwesenheiten: EnrichedAnwesenheiten[] };
}

export function useEntityCrud(data: EntityCrudData, options?: EntityCrudOptions): EntityCrud {
  const overlay = useRecordOverlayStack<OverlayItem>();
  // the platform's rights of the signed-in user (lib/permissions.ts) — unknown = allowed
  const perms = usePermissions();
  const refuse = () => { toast.error(t('perm_denied_title'), { description: t('perm_denied_desc') }); };
  const [mitgliederDialog, setMitgliederDialog] = useState<{ defaults?: MitgliederDialogDefaults; editing?: Mitglieder } | null>(null);
  const [termineDialog, setTermineDialog] = useState<{ defaults?: TermineDialogDefaults; editing?: Termine } | null>(null);
  const [anwesenheitenDialog, setAnwesenheitenDialog] = useState<{ defaults?: AnwesenheitenDialogDefaults; editing?: Anwesenheiten } | null>(null);
  const enrichedAnwesenheiten = useMemo(() => enrichAnwesenheiten(data.anwesenheiten, { termineMap: data.termineMap, mitgliederMap: data.mitgliederMap }), [data.anwesenheiten, data.termineMap, data.mitgliederMap]);

  function detailMitglieder(record: Mitglieder, push = false) {
    const item: OverlayItem = { type: 'mitglieder', record };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitMitglieder(fields: Mitglieder['fields']) {
    const editing = mitgliederDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setMitglieder(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateMitgliederEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('mitglieder')} — ${t('crud_updated')}`, async () => {
        data.setMitglieder(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateMitgliederEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('mitglieder', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createMitgliederEntry(fields);
      undoToast(`${appLabel('mitglieder')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('mitglieder', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  function detailTermine(record: Termine, push = false) {
    const item: OverlayItem = { type: 'termine', record };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitTermine(fields: Termine['fields']) {
    const editing = termineDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setTermine(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateTermineEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('termine')} — ${t('crud_updated')}`, async () => {
        data.setTermine(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateTermineEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('termine', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createTermineEntry(fields);
      undoToast(`${appLabel('termine')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('termine', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  function detailAnwesenheiten(record: Anwesenheiten, push = false) {
    const rec = enrichedAnwesenheiten.find(r => r.record_id === record.record_id);
    if (!rec) return;
    const item: OverlayItem = { type: 'anwesenheiten', record: rec };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitAnwesenheiten(fields: Anwesenheiten['fields']) {
    const editing = anwesenheitenDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setAnwesenheiten(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateAnwesenheitenEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('anwesenheiten')} — ${t('crud_updated')}`, async () => {
        data.setAnwesenheiten(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateAnwesenheitenEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('anwesenheiten', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createAnwesenheitenEntry(fields);
      undoToast(`${appLabel('anwesenheiten')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('anwesenheiten', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  const surfaces = (
    <>
      <MitgliederDialog
        open={mitgliederDialog !== null}
        onClose={() => setMitgliederDialog(null)}
        onSubmit={submitMitglieder}
        defaultValues={mitgliederDialog?.defaults}
        recordId={mitgliederDialog?.editing?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['Mitglieder']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Mitglieder']}
      />
      <TermineDialog
        open={termineDialog !== null}
        onClose={() => setTermineDialog(null)}
        onSubmit={submitTermine}
        defaultValues={termineDialog?.defaults}
        recordId={termineDialog?.editing?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['Termine']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Termine']}
      />
      <AnwesenheitenDialog
        open={anwesenheitenDialog !== null}
        onClose={() => setAnwesenheitenDialog(null)}
        onSubmit={submitAnwesenheiten}
        defaultValues={anwesenheitenDialog?.defaults}
        recordId={anwesenheitenDialog?.editing?.record_id}
        termineList={data.termine}
        mitgliederList={data.mitglieder}
        enablePhotoScan={AI_PHOTO_SCAN['Anwesenheiten']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Anwesenheiten']}
      />
      <RecordOverlayHost
        overlay={overlay}
        placement={options?.placement}
        size={options?.size}
        footer={options?.footer}
        render={(top) => {
          if (top.type === 'mitglieder') {
            return (
              <>
                <RecordHeader title={displayNameOf('mitglieder', top.record.fields as Record<string, unknown>) || appLabel('mitglieder')} subtitle={undefined} />
                <MitgliederDetails
                  record={top.record}
                  anwesenheitenList={data.anwesenheiten}
                  onOpenAnwesenheiten={(r) => detailAnwesenheiten(r, true)}
                  onAddAnwesenheiten={perms.canWrite('anwesenheiten') ? () => setAnwesenheitenDialog({ defaults: { mitglied: createRecordUrl(APP_IDS.MITGLIEDER, top.record.record_id) } }) : undefined}
                />
              </>
            );
          }
          if (top.type === 'termine') {
            return (
              <>
                <RecordHeader title={displayNameOf('termine', top.record.fields as Record<string, unknown>) || appLabel('termine')} subtitle={top.record.fields.beginn ? formatDate(top.record.fields.beginn) : undefined} />
                <TermineDetails
                  record={top.record}
                  anwesenheitenList={data.anwesenheiten}
                  onOpenAnwesenheiten={(r) => detailAnwesenheiten(r, true)}
                  onAddAnwesenheiten={perms.canWrite('anwesenheiten') ? () => setAnwesenheitenDialog({ defaults: { termin: createRecordUrl(APP_IDS.TERMINE, top.record.record_id) } }) : undefined}
                />
              </>
            );
          }
          if (top.type === 'anwesenheiten') {
            return (
              <>
                <RecordHeader title={displayNameOf('anwesenheiten', top.record.fields as Record<string, unknown>) || appLabel('anwesenheiten')} subtitle={undefined} />
                <AnwesenheitenDetails
                  record={top.record}
                  termineList={data.termine}
                  onOpenTermine={(r) => detailTermine(r, true)}
                  mitgliederList={data.mitglieder}
                  onOpenMitglieder={(r) => detailMitglieder(r, true)}
                />
              </>
            );
          }
          return null;
        }}
        canEdit={(top) => {
          if (top.type === 'mitglieder') return perms.canWrite('mitglieder');
          if (top.type === 'termine') return perms.canWrite('termine');
          if (top.type === 'anwesenheiten') return perms.canWrite('anwesenheiten');
          return true;
        }}
        onEdit={(top) => {
          overlay.close();
          if (top.type === 'mitglieder') setMitgliederDialog({ editing: top.record, defaults: top.record.fields });
          if (top.type === 'termine') setTermineDialog({ editing: top.record, defaults: top.record.fields });
          if (top.type === 'anwesenheiten') setAnwesenheitenDialog({ editing: top.record, defaults: top.record.fields });
        }}
      />
    </>
  );

  return {
    overlay,
    surfaces,
    mitglieder: {
      openCreate: (defaults?: MitgliederDialogDefaults) => (perms.canWrite('mitglieder') ? setMitgliederDialog({ defaults }) : refuse()),
      openEdit: (record: Mitglieder) => (perms.canWrite('mitglieder') ? setMitgliederDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Mitglieder) => detailMitglieder(record, false),
      canWrite: perms.canWrite('mitglieder'),
    },
    termine: {
      openCreate: (defaults?: TermineDialogDefaults) => (perms.canWrite('termine') ? setTermineDialog({ defaults }) : refuse()),
      openEdit: (record: Termine) => (perms.canWrite('termine') ? setTermineDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Termine) => detailTermine(record, false),
      canWrite: perms.canWrite('termine'),
    },
    anwesenheiten: {
      openCreate: (defaults?: AnwesenheitenDialogDefaults) => (perms.canWrite('anwesenheiten') ? setAnwesenheitenDialog({ defaults }) : refuse()),
      openEdit: (record: Anwesenheiten) => (perms.canWrite('anwesenheiten') ? setAnwesenheitenDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Anwesenheiten) => detailAnwesenheiten(record, false),
      canWrite: perms.canWrite('anwesenheiten'),
    },
    enriched: { mitglieder: data.mitglieder, termine: data.termine, anwesenheiten: enrichedAnwesenheiten },
  };
}
