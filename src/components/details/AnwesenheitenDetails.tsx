import type { Anwesenheiten, Termine, Mitglieder } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';
import { usePermissions } from '@/lib/permissions';
import { displayNameOf } from '@/lib/journey/rules';

export interface AnwesenheitenDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Anwesenheiten;
  /** N:1-Ziel „Termine": volle Liste (Hook-Array) — der Block löst Name + Schlüsselfelder selbst auf. */
  termineList: Termine[];
  /** Klick auf die Termine-Relation → overlay.push auf dessen Detail. */
  onOpenTermine?: (record: Termine) => void;
  /** N:1-Ziel „Mitglieder": volle Liste (Hook-Array) — der Block löst Name + Schlüsselfelder selbst auf. */
  mitgliederList: Mitglieder[];
  /** Klick auf die Mitglieder-Relation → overlay.push auf dessen Detail. */
  onOpenMitglieder?: (record: Mitglieder) => void;
}

export function AnwesenheitenDetails({
  record,
  termineList,
  onOpenTermine,
  mitgliederList,
  onOpenMitglieder,
}: AnwesenheitenDetailsProps) {
  // attachments are a write to this record — read-only without the platform right
  const perms = usePermissions();
  const terminTarget = termineList.find(r => r.record_id === extractRecordId(record.fields.termin));
  const mitgliedTarget = mitgliederList.find(r => r.record_id === extractRecordId(record.fields.mitglied));
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('anwesenheiten', 'teilnahme')} value={record.fields.teilnahme} format="pill" />
        <RecordField label={fieldLabel('anwesenheiten', 'bemerkung')} value={record.fields.bemerkung} format="longtext" className="md:col-span-2" />
      </RecordSection>

      {/* N:1 — verknüpfte Records: IMMER klickbar, nie eine Text-Sackgasse. */}
      <RecordSection title={t('relations')} cols={2}>
        <RecordRelation
          label={fieldLabel('anwesenheiten', 'termin')}
          name={terminTarget ? (displayNameOf('termine', terminTarget.fields as Record<string, unknown>) || '—') : '—'}
          meta={[terminTarget?.fields.ort].filter(Boolean).join(' · ') || undefined}
          onClick={terminTarget && onOpenTermine ? () => onOpenTermine!(terminTarget!) : undefined}
        />
        <RecordRelation
          label={fieldLabel('anwesenheiten', 'mitglied')}
          name={mitgliedTarget ? (displayNameOf('mitglieder', mitgliedTarget.fields as Record<string, unknown>) || '—') : '—'}
          meta={[mitgliedTarget?.fields.email].filter(Boolean).join(' · ') || undefined}
          onClick={mitgliedTarget && onOpenMitglieder ? () => onOpenMitglieder!(mitgliedTarget!) : undefined}
        />
      </RecordSection>

      <RecordAttachments appId={APP_IDS.ANWESENHEITEN} recordId={record.record_id} readOnly={!perms.canWrite('anwesenheiten')} />
    </>
  );
}
