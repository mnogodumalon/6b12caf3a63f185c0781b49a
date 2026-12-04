import type { Termine, Anwesenheiten } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';
import { SatelliteSection } from '@/components/SatelliteSection';
import { usePermissions } from '@/lib/permissions';
import { displayNameOf } from '@/lib/journey/rules';

export interface TermineDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Termine;
  /** 1:N „Anwesenheiten" (termin): VOLLE Liste — der Block filtert auf diesen Record. */
  anwesenheitenList: Anwesenheiten[];
  /** Zeilen-Klick → overlay.push auf das Anwesenheiten-Detail (nie der Edit-Dialog). */
  onOpenAnwesenheiten: (record: Anwesenheiten) => void;
  /** Kontextuelles „+": öffnet den Anwesenheiten-Dialog mit diesem Record vorgesetzt. */
  onAddAnwesenheiten?: () => void;
}

export function TermineDetails({
  record,
  anwesenheitenList,
  onOpenAnwesenheiten,
  onAddAnwesenheiten,
}: TermineDetailsProps) {
  // attachments are a write to this record — read-only without the platform right
  const perms = usePermissions();
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('termine', 'titel')} value={record.fields.titel} format="text" />
        <RecordField label={fieldLabel('termine', 'ort')} value={record.fields.ort} format="text" />
        <RecordField label={fieldLabel('termine', 'beginn')} value={record.fields.beginn} format="datetime" />
        <RecordField label={fieldLabel('termine', 'ende')} value={record.fields.ende} format="datetime" />
        <RecordField label={fieldLabel('termine', 'status')} value={record.fields.status} format="pill" />
      </RecordSection>

      <SatelliteSection
        title={appLabel('anwesenheiten')}
        items={anwesenheitenList.filter(r => extractRecordId(r.fields.termin) === record.record_id)}
        map={r => ({ name: displayNameOf('anwesenheiten', r.fields as Record<string, unknown>) || appLabel('anwesenheiten'), meta: undefined })}
        onOpen={onOpenAnwesenheiten}
        onAdd={onAddAnwesenheiten}
        getKey={r => r.record_id}
      />

      <RecordAttachments appId={APP_IDS.TERMINE} recordId={record.record_id} readOnly={!perms.canWrite('termine')} />
    </>
  );
}
