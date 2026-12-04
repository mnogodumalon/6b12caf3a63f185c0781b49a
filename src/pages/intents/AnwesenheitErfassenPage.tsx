/**
 * Anwesenheit erfassen — 3-Schritt-Wizard.
 * Steps: 1) Termin wählen → 2) Mitglieder hinzufügen (Teilnahme + Bemerkung je Mitglied) → 3) Prüfen & speichern.
 * Reads: termine, mitglieder. Writes: anwesenheiten (mehrere pro Durchlauf, über flow.lists).
 * Composes: IntentWizardShell, EntitySelectStep, ListEntries, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { ListEntries } from '@/components/blocks/ListEntries';
import { Bound } from '@/components/blocks/Bound';
import { Field } from '@/components/blocks/Field';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldLookup, fieldDate, refFilter, fieldRef } from '@/lib/journey';
import { useAnwesenheitErfassenFlow } from '@/lib/journey/flows/AnwesenheitErfassen';
import type { AnwesenheitErfassenFlow } from '@/lib/journey/flows/AnwesenheitErfassen';
import { tx } from '@/i18n';

function beginnText(iso: string | null): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'dd.MM.yyyy HH:mm');
  } catch {
    return iso;
  }
}

export default function AnwesenheitErfassenPage() {
  const [step, setStep] = useState(1);
  const flowRef = useRef<AnwesenheitErfassenFlow | null>(null);

  const flow = useAnwesenheitErfassenFlow({
    steps: { termin: 1, mitglied: 2, teilnahme: 2, bemerkung: 2 },
    items: {
      termin: r => ({
        id: r.id,
        title: fieldText(r, 'titel'),
        subtitle: [beginnText(fieldDate(r, 'beginn')), fieldText(r, 'ort')].filter(Boolean).join(' · '),
        status: fieldLookup(r, 'status') ?? undefined,
      }),
      mitglied: r => ({
        id: r.id,
        title: `${fieldText(r, 'vorname')} ${fieldText(r, 'nachname')}`.trim(),
        subtitle: fieldLookup(r, 'stimme')?.label,
      }),
    },
    check: async ctx => {
      const entries = flowRef.current?.lists.anwesenheiten.entries as
        | { values: Record<string, unknown> }[]
        | undefined;
      if (!entries || entries.length === 0) return null;
      const message = tx('Für dieses Mitglied ist bei diesem Termin die Anwesenheit schon erfasst.');
      const terminId = String(entries[0].values.termin ?? '');
      const memberIds = entries.map(e => String(e.values.mitglied ?? ''));
      if (new Set(memberIds).size !== memberIds.length) return message;
      if (!terminId) return null;
      const existing = await ctx.port.list('anwesenheiten', { filter: refFilter('termin', terminId) });
      const taken = new Set(existing.map(r => fieldRef(r, 'mitglied')).filter(Boolean));
      return memberIds.some(id => taken.has(id)) ? message : null;
    },
  });
  flowRef.current = flow;

  const list = flow.lists.anwesenheiten;
  const form = flow.forms.anwesenheiten;
  const terminId = form.get('termin') as string | null;

  return (
    <IntentWizardShell
      title={tx('Anwesenheit erfassen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Halte für einen Termin die Teilnahme mehrerer Mitglieder in einem Zug fest.'),
        needs: [tx('Den Termin'), tx('Die Mitglieder, die du eintragen willst')],
      }}
    >
      <WizardStep label={tx('Termin')} description={tx('Für welchen Termin trägst du die Anwesenheit ein?')}>
        <EntitySelectStep
          {...flow.picks.termin.select}
          {...flow.pick('termin')}
          avatar="none"
          searchPlaceholder={tx('Titel oder Ort …')}
        />
      </WizardStep>

      <WizardStep
        label={tx('Mitglieder')}
        description={tx('Wähle ein Mitglied, gib die Teilnahme an und füge es hinzu — so oft du brauchst.')}
        needs={['termin']}
      >
        <div className="space-y-4">
          <Field form={form} name="mitglied">
            <EntitySelectStep
              {...flow.picks.mitglied.select}
              {...flow.pick('mitglied')}
              avatar="initials"
              searchPlaceholder={tx('Vor- oder Nachname …')}
            />
          </Field>
          <ListEntries list={list} addLabel={tx('Mitglied hinzufügen')}>
            <Bound form={form} name="teilnahme" />
            <Bound form={form} name="bemerkung" rows={2} hint={tx('Optional, z. B. Grund der Abwesenheit')} />
          </ListEntries>
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => flow.validateStep(2)}
            nextStepLabel={tx('Prüfen')}
          >
            <span className="text-sm text-muted-foreground">
              {tx`${list.count} Mitglieder erfasst`}
            </span>
          </StepNav>
        </div>
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            whatHappensNext={
              terminId
                ? tx`Für jedes Mitglied wird ein Anwesenheitseintrag zu ${flow.picks.termin.labelOf(terminId) ?? ''} angelegt.`
                : tx('Für jedes Mitglied wird ein Anwesenheitseintrag angelegt.')
            }
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Termin festlegen'), href: '#/intents/termin-festlegen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
