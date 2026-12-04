import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { IconCalendarPlus, IconChecklist, IconCalendarEvent, IconUsers } from '@tabler/icons-react';
import type { DashboardData } from '@/hooks/useDashboardData';
import { useEntityCrud } from '@/components/EntityCrud';
import { flowActionFor, countOf } from '@/config/plan';
import { lookupKey, formatDateTime } from '@/lib/formatters';
import { tx, appLabel, dateFnsLocale } from '@/i18n';
import { useClock, gruss } from '@/lib/polish';
import { DashboardGrid } from '@/components/DashboardGrid';
import { WorkList } from '@/components/WorkList';
import { StatCard, StatCardRow } from '@/components/StatCard';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CalendarWidget, useCalendar, type CalendarEvent, type CalendarTone } from '@/components/widgets/CalendarWidget';
import { ChartWidget, type ChartRow } from '@/components/widgets/ChartWidget';
import type { Mitglieder, Termine } from '@/types/app';

type TermFilter = 'all' | 'planung';

export default function DashboardOverview({ data }: { data: DashboardData }) {
  const { mitglieder, termine, anwesenheiten } = data;
  const crud = useEntityCrud(data, {
    footer: (top) => {
      if (top.type !== 'termine') return undefined;
      if (lookupKey(top.record.fields.status) !== 'in_planung') return undefined;
      const go = flowActionFor('termine', 'status', top.record.record_id, 'fest');
      return go ? { label: tx('Termin festschreiben'), onClick: go } : undefined;
    },
  });
  const enrichedAnwesenheiten = crud.enriched.anwesenheiten;

  const clock = useClock();
  const cal = useCalendar({ initialView: 'month' });
  const [filter, setFilter] = useState<TermFilter>('all');
  const [pickedTermin, setPickedTermin] = useState<string | null>(null);

  const nowKey = format(clock, "yyyy-MM-dd'T'HH:mm");
  const statusOf = (t: Termine) => lookupKey(t.fields.status);

  const { upcoming, planning, cancelledCount } = useMemo(() => {
    const active = termine.filter(t => statusOf(t) !== 'abgesagt');
    const up = active
      .filter(t => (t.fields.beginn ?? '') >= nowKey)
      .sort((a, b) => (a.fields.beginn ?? '').localeCompare(b.fields.beginn ?? ''));
    const plan = active
      .filter(t => statusOf(t) === 'in_planung')
      .sort((a, b) => (a.fields.beginn ?? '9999').localeCompare(b.fields.beginn ?? '9999'));
    return { upcoming: up, planning: plan, cancelledCount: termine.length - active.length };
  }, [termine, nowKey]);

  const nextTermin = upcoming[0];

  // calendar events — cancelled ones stay visible but clearly marked
  const events = useMemo<CalendarEvent[]>(() =>
    termine
      .filter(t => !!t.fields.beginn)
      .filter(t => filter === 'all' || statusOf(t) === 'in_planung')
      .map(t => {
        const s = statusOf(t);
        const tone: CalendarTone = s === 'abgesagt' ? 'destructive' : s === 'fest' ? 'success' : 'warning';
        return {
          id: `termine:${t.record_id}`,
          start: t.fields.beginn!,
          end: t.fields.ende,
          title: s === 'abgesagt' ? tx`Abgesagt: ${t.fields.titel ?? ''}` : (t.fields.titel ?? ''),
          subtitle: [t.fields.ort, t.fields.status?.label].filter(Boolean).join(' · '),
          tone,
        };
      }),
  [termine, filter]);

  // attendance per Termin
  const attendanceTermin = useMemo(() => {
    const id = pickedTermin ?? nextTermin?.record_id
      ?? [...termine].sort((a, b) => (b.fields.beginn ?? '').localeCompare(a.fields.beginn ?? ''))[0]?.record_id;
    return termine.find(t => t.record_id === id);
  }, [pickedTermin, nextTermin, termine]);

  const rowsOfTermin = useMemo(() => {
    if (!attendanceTermin) return [];
    return enrichedAnwesenheiten
      .filter(a => a.fields.termin?.endsWith(attendanceTermin.record_id))
      .sort((a, b) => (a.mitgliedName ?? '').localeCompare(b.mitgliedName ?? ''));
  }, [enrichedAnwesenheiten, attendanceTermin]);
  const countBy = (k: string) => rowsOfTermin.filter(a => lookupKey(a.fields.teilnahme) === k).length;

  const totalA = anwesenheiten.length;
  const presentA = anwesenheiten.filter(a => lookupKey(a.fields.teilnahme) === 'anwesend').length;
  const quote = totalA > 0 ? Math.round((presentA / totalA) * 100) : 0;

  const memberRows = useMemo<ChartRow<Mitglieder>[]>(
    () => mitglieder.map(m => ({ id: `mitglieder:${m.record_id}`, data: m })), [mitglieder]);

  const termById = (id: string) => termine.find(t => t.record_id === id);
  const fmtDay = (s?: string) => (s ? format(parseISO(s), 'EEE, d. MMM', { locale: dateFnsLocale() }) : '');

  const contextLine = nextTermin
    ? (planning.length > 0
      ? tx`Als Nächstes: ${nextTermin.fields.titel ?? ''} am ${fmtDay(nextTermin.fields.beginn)} — ${planning.length} Termin(e) noch in Planung.`
      : tx`Als Nächstes: ${nextTermin.fields.titel ?? ''} am ${fmtDay(nextTermin.fields.beginn)} — alles festgelegt.`)
    : tx('Keine kommenden Termine — plane den nächsten Auftritt oder die nächste Probe.');

  const dayStatusWord = (t: Termine) => (
    <span className={`font-medium ${statusOf(t) === 'fest' ? 'text-emerald-600' : 'text-amber-600'}`}>
      {t.fields.status?.label ?? ''}
    </span>
  );

  const teilnahmeColor = (k?: string) =>
    k === 'anwesend' ? 'text-emerald-600' : k === 'entschuldigt' ? 'text-amber-600' : 'text-destructive';

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{gruss(clock)}</h1>
          <p className="text-sm text-muted-foreground">{contextLine}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <a href="#/intents/termin-festlegen"><IconCalendarPlus size={16} className="shrink-0" />{tx('Termin festlegen')}</a>
          </Button>
          <Button asChild variant="outline">
            <a href="#/intents/anwesenheit-erfassen"><IconChecklist size={16} className="shrink-0" />{tx('Anwesenheit erfassen')}</a>
          </Button>
        </div>
      </div>

      <DashboardGrid
        variant="wide"
        kpis={
          <StatCardRow>
            <StatCard
              title={tx('Kommende Termine')}
              value={upcoming.length}
              description={nextTermin ? tx`Nächster: ${fmtDay(nextTermin.fields.beginn)}` : tx('Noch nichts geplant')}
              icon={<IconCalendarEvent size={18} className="text-muted-foreground" />}
            />
            <StatCard
              title={tx('In Planung')}
              value={planning.length}
              description={planning.length > 0 ? tx('Noch festzulegen') : tx('Alles festgelegt')}
              tone={planning.length > 0 ? 'warning' : 'default'}
              onClick={() => setFilter(f => (f === 'planung' ? 'all' : 'planung'))}
              active={filter === 'planung'}
            />
            <StatCard
              title={tx('Anwesenheitsquote')}
              value={`${quote} %`}
              description={tx`${presentA} von ${totalA} Einträgen anwesend`}
              icon={<IconUsers size={18} className="text-muted-foreground" />}
            />
          </StatCardRow>
        }
        primary={
          <CalendarWidget
            events={events}
            view={cal.view}
            referenceDate={cal.cursor}
            locale={dateFnsLocale()}
            onViewChange={cal.setView}
            onCursorChange={cal.setCursor}
            onEventClick={ev => {
              const t = termById(ev.id.split(':')[1] ?? '');
              if (t) crud.termine.openDetail(t);
            }}
            onEmptyClick={crud.termine.canWrite ? (date => crud.termine.openCreate({
              beginn: format(date, "yyyy-MM-dd'T'HH:mm"),
              status: 'in_planung',
            })) : undefined}
          />
        }
        aside={
          <>
            <WorkList
              title={tx('Noch festzulegen')}
              max={5}
              items={planning.map(t => {
                const go = flowActionFor('termine', 'status', t.record_id, 'fest');
                return {
                  id: t.record_id,
                  title: t.fields.titel ?? '',
                  secondLine: (
                    <>
                      {dayStatusWord(t)}
                      <span className="text-muted-foreground"> · {formatDateTime(t.fields.beginn)}</span>
                    </>
                  ),
                  action: go ? { label: tx('Festschreiben'), onClick: go } : undefined,
                };
              })}
              onItemClick={id => { const t = termById(id); if (t) crud.termine.openDetail(t); }}
              empty={{
                text: nextTermin
                  ? tx`Alles festgelegt — nächster Termin: ${nextTermin.fields.titel ?? ''}`
                  : tx('Keine Termine in Planung'),
                action: crud.termine.canWrite ? { label: tx('Neuer Termin'), onClick: () => crud.termine.openCreate({ status: 'in_planung' }) } : undefined,
              }}
            />

            <section className="rounded-[27px] bg-card p-5 shadow-lg overflow-hidden space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">{tx('Wer war dabei?')}</h2>
                {termine.length > 0 && attendanceTermin && (
                  <Select value={attendanceTermin.record_id} onValueChange={setPickedTermin}>
                    <SelectTrigger className="w-full sm:w-56"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {[...termine]
                        .sort((a, b) => (b.fields.beginn ?? '').localeCompare(a.fields.beginn ?? ''))
                        .map(t => (
                          <SelectItem key={t.record_id} value={t.record_id}>
                            {`${t.fields.titel ?? ''} · ${fmtDay(t.fields.beginn)}`}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              {attendanceTermin && statusOf(attendanceTermin) === 'abgesagt' && (
                <p className="text-sm font-medium text-destructive">{tx('Dieser Termin wurde abgesagt.')}</p>
              )}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span className="text-emerald-600 font-medium">{tx`${countBy('anwesend')} anwesend`}</span>
                <span className="text-amber-600 font-medium">{tx`${countBy('entschuldigt')} entschuldigt`}</span>
                <span className="text-destructive font-medium">{tx`${countBy('unentschuldigt')} unentschuldigt`}</span>
              </div>
              {rowsOfTermin.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {tx('Noch keine Anwesenheit erfasst.')}{' '}
                  <a className="font-medium text-primary hover:underline" href="#/intents/anwesenheit-erfassen">{tx('Jetzt erfassen')}</a>
                </p>
              ) : (
                <ul className="max-h-64 overflow-y-auto divide-y divide-border">
                  {rowsOfTermin.map(a => (
                    <li key={a.record_id}>
                      <button
                        type="button"
                        className="flex w-full min-w-0 items-center justify-between gap-3 py-2 text-left text-sm hover:bg-muted/50"
                        onClick={() => crud.anwesenheiten.openDetail(a)}
                      >
                        <span className="truncate">{a.mitgliedName}</span>
                        <span className={`shrink-0 font-medium ${teilnahmeColor(lookupKey(a.fields.teilnahme))}`}>
                          {a.fields.teilnahme?.label ?? ''}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {cancelledCount > 0 && (
                <p className="text-xs text-muted-foreground">{tx`${countOf('termine', cancelledCount, appLabel('termine'))} abgesagt — im Kalender rot markiert`}</p>
              )}
            </section>

            <ChartWidget<Mitglieder>
              title={tx('Mitglieder je Stimme')}
              rows={memberRows}
              dimension={{ kind: 'category', accessor: r => r.data.fields.stimme, label: tx('Stimme') }}
            />
          </>
        }
      />
      {crud.surfaces}
    </div>
  );
}
