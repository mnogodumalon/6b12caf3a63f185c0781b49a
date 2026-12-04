import type { Mitglieder, Anwesenheiten } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';
import { SatelliteSection } from '@/components/SatelliteSection';
import { usePermissions } from '@/lib/permissions';
import { displayNameOf } from '@/lib/journey/rules';

export interface MitgliederDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Mitglieder;
  /** 1:N „Anwesenheiten" (mitglied): VOLLE Liste — der Block filtert auf diesen Record. */
  anwesenheitenList: Anwesenheiten[];
  /** Zeilen-Klick → overlay.push auf das Anwesenheiten-Detail (nie der Edit-Dialog). */
  onOpenAnwesenheiten: (record: Anwesenheiten) => void;
  /** Kontextuelles „+": öffnet den Anwesenheiten-Dialog mit diesem Record vorgesetzt. */
  onAddAnwesenheiten?: () => void;
}

export function MitgliederDetails({
  record,
  anwesenheitenList,
  onOpenAnwesenheiten,
  onAddAnwesenheiten,
}: MitgliederDetailsProps) {
  // attachments are a write to this record — read-only without the platform right
  const perms = usePermissions();
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('mitglieder', 'vorname')} value={record.fields.vorname} format="text" />
        <RecordField label={fieldLabel('mitglieder', 'nachname')} value={record.fields.nachname} format="text" />
        <RecordField label={fieldLabel('mitglieder', 'stimme')} value={record.fields.stimme} format="pill" />
        <RecordField label={fieldLabel('mitglieder', 'email')} value={record.fields.email} format="email" />
      </RecordSection>

      <SatelliteSection
        title={appLabel('anwesenheiten')}
        items={anwesenheitenList.filter(r => extractRecordId(r.fields.mitglied) === record.record_id)}
        map={r => ({ name: displayNameOf('anwesenheiten', r.fields as Record<string, unknown>) || appLabel('anwesenheiten'), meta: undefined })}
        onOpen={onOpenAnwesenheiten}
        onAdd={onAddAnwesenheiten}
        getKey={r => r.record_id}
      />

      <RecordAttachments appId={APP_IDS.MITGLIEDER} recordId={record.record_id} readOnly={!perms.canWrite('mitglieder')} />
    </>
  );
}
