/**
 * Termin festlegen — 3-Schritt-Wizard.
 * Steps: 1) Termin in Planung wählen → 2) Ort, Beginn und Ende prüfen und ergänzen → 3) Als fest speichern.
 * Reads: termine. Writes: termine (ändert ort, beginn, ende, status=fest).
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldDate, fieldLookup } from '@/lib/journey';
import { useTerminFestlegenFlow } from '@/lib/journey/flows/TerminFestlegen';
import { tx } from '@/i18n';

function readDate(iso: string | null): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'dd.MM.yyyy HH:mm');
  } catch {
    return iso;
  }
}

export default function TerminFestlegenPage() {
  const [step, setStep] = useState(1);
  const flow = useTerminFestlegenFlow({
    steps: { termine: 1, ort: 2, beginn: 2, ende: 2 },
    items: {
      termine: r => {
        const when = readDate(fieldDate(r, 'beginn'));
        const ort = fieldText(r, 'ort');
        return {
          id: r.id,
          title: fieldText(r, 'titel'),
          subtitle: [when, ort].filter(Boolean).join(' · '),
          status: fieldLookup(r, 'status') ?? undefined,
        };
      },
    },
    where: {
      termine: r => fieldLookup(r, 'status')?.key === 'in_planung',
    },
  });

  return (
    <IntentWizardShell
      title={tx('Termin festlegen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Einen geplanten Termin verbindlich auf „Fest“ setzen.'),
        needs: [tx('Ort des Termins'), tx('Beginn und Ende')],
      }}
    >
      <WizardStep label={tx('Termin')} description={tx('Welcher Termin in Planung soll fest werden?')}>
        <EntitySelectStep
          {...flow.picks.termine.select}
          {...flow.pick('termine')}
          searchPlaceholder={tx('Titel oder Ort …')}
          emptyText={tx('Aktuell ist kein Termin in Planung.')}
        />
      </WizardStep>
      <WizardStep
        label={tx('Details')}
        description={tx('Ort, Beginn und Ende abschließend festhalten.')}
        needs={['termine']}
      >
        <div className="space-y-4">
          <Bound form={flow.forms.termine} name="ort" />
          <Bound form={flow.forms.termine} name="beginn" />
          <Bound form={flow.forms.termine} name="ende" />
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => flow.validateStep(2)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>
      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'status', label: tx('Status'), value: tx('Fest') }]}
            confirmLabel={tx('Als fest speichern')}
            whatHappensNext={tx('Der Termin wird als „Fest“ markiert und ist ab jetzt verbindlich.')}
          />
        )}
      </WizardStep>
      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          undo={flow.undo}
          next={[
            { label: tx('Anwesenheit erfassen'), href: '#/intents/anwesenheit-erfassen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
