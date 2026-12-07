import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { IconAlertTriangle, IconPlus, IconFlame } from '@tabler/icons-react';
import type { DashboardData } from '@/hooks/useDashboardData';
import { useEntityCrud } from '@/components/EntityCrud';
import type { LaermUndGeruchsmeldung } from '@/types/app';
import { lookupKey } from '@/lib/formatters';
import { useLiveRecords } from '@/hooks/useLiveRecords';
import { useClock, gruss, namen } from '@/lib/polish';
import { tx, appLabel, dateFnsLocale } from '@/i18n';
import { countOf } from '@/config/plan';
import { DashboardGrid } from '@/components/DashboardGrid';
import { HeroBanner } from '@/components/HeroBanner';
import { WorkList } from '@/components/WorkList';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { Button } from '@/components/ui/button';
import { MapWidget, type MapMarker } from '@/components/widgets/MapWidget';
import { ChartWidget, type ChartRow } from '@/components/widgets/ChartWidget';
import { KarteMeldungenQr } from '@/components/widgets/JoinQr';

type Meldung = LaermUndGeruchsmeldung;

function missingDetail(r: Meldung): boolean {
  const art = lookupKey(r.fields.art);
  if (art === 'laerm') return !r.fields.laermquelle?.trim();
  if (art === 'geruch') return !r.fields.geruchsart?.trim();
  return false;
}

export default function DashboardOverview({ data }: { data: DashboardData }) {
  const crud = useEntityCrud(data);
  const clock = useClock();
  const [onlyStrong, setOnlyStrong] = useState(false);
  // The map reads the last 30 days directly and refreshes itself.
  const live = useLiveRecords('laerm_und_geruchsmeldung', { intervalMs: 60000, query: { filter: "r.v_zeitpunkt >= now() - days(30)" } });
  const records = live.records as unknown as Meldung[];

  const strong = (r: Meldung) => {
    const k = lookupKey(r.fields.staerke);
    return k === 'staerke_4' || k === 'staerke_5';
  };
  const strongCount = useMemo(() => records.filter(strong).length, [records]);
  const incomplete = useMemo(() => records.filter(missingDetail), [records]);
  const recent = useMemo(
    () => [...records].sort((a, b) => (b.fields.zeitpunkt ?? '').localeCompare(a.fields.zeitpunkt ?? '')),
    [records],
  );
  const newsletterCount = data.umweltNewsletter.length;

  const fmt = (s?: string) => (s ? format(new Date(s), 'dd.MM. HH:mm:ss', { locale: dateFnsLocale() }) : '');

  const markers = useMemo<MapMarker[]>(() => records.filter(r => !onlyStrong || strong(r)).flatMap(r => {
    const geo = r.fields.ort;
    if (!geo) return [];
    return [{
      id: `meldung:${r.record_id}`,
      lat: geo.lat,
      long: geo.long,
      title: `${r.fields.art?.label ?? ''} · ${r.fields.staerke?.label ?? '–'}`,
      subtitle: fmt(r.fields.zeitpunkt),
      tone: missingDetail(r) ? 'destructive' : lookupKey(r.fields.art) === 'laerm' ? 'warning' : 'primary',
    } as MapMarker];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [records, onlyStrong]);

  const rows = useMemo<ChartRow<Meldung>[]>(() => records.map(r => ({ id: `meldung:${r.record_id}`, data: r })), [records]);

  const open = (id: string) => {
    const r = records.find(x => x.record_id === id);
    if (r) crud.laermUndGeruchsmeldung.openDetail(r);
  };

  const context = incomplete.length > 0
    ? tx`${namen(incomplete.map(r => r.fields.art?.label ?? ''))} — Angaben zur Quelle fehlen.`
    : recent.length > 0
      ? tx`Zuletzt gemeldet: ${recent[0].fields.art?.label ?? ''} um ${fmt(recent[0].fields.zeitpunkt)} Uhr.`
      : tx`Noch keine Meldung in den letzten 30 Tagen.`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{gruss(clock)}</h1>
          <p className="text-muted-foreground">{context}</p>
        </div>
        {crud.laermUndGeruchsmeldung.canWrite && (
          <Button onClick={() => crud.laermUndGeruchsmeldung.openCreate({})}>
            <IconPlus size={16} className="shrink-0" />{tx('Meldung erfassen')}
          </Button>
        )}
      </div>

      <DashboardGrid
        variant="split"
        hero={incomplete.length > 0 && (
          <HeroBanner
            icon={<IconAlertTriangle size={18} />}
            action={{ label: tx('Ergänzen'), onClick: () => crud.laermUndGeruchsmeldung.openEdit(incomplete[0]) }}
          >
            {incomplete.length === 1
              ? tx`Eine Meldung ohne Lärmquelle bzw. Geruchsart: ${incomplete[0].fields.art?.label ?? ''} vom ${fmt(incomplete[0].fields.zeitpunkt)} Uhr.`
              : tx`${countOf('laerm_und_geruchsmeldung', incomplete.length, appLabel('laerm_und_geruchsmeldung'))} ohne Lärmquelle bzw. Geruchsart — zuerst: ${fmt(incomplete[0].fields.zeitpunkt)} Uhr.`}
          </HeroBanner>
        )}
        kpis={
          <StatStrip>
            <StatStripItem
              title={tx('Starke Meldungen (4–5)')}
              value={strongCount}
              icon={<IconFlame size={18} className="text-muted-foreground" />}
              tone={strongCount > 0 ? 'warning' : 'default'}
              onClick={() => setOnlyStrong(v => !v)}
              active={onlyStrong}
            />
            <StatStripItem title={tx('Newsletter-Anmeldungen')} value={newsletterCount} />
          </StatStrip>
        }
        aside={
          <>
            <WorkList
              title={tx('Neueste Meldungen')}
              items={recent.slice(0, 8).map(r => ({
                id: r.record_id,
                title: `${r.fields.art?.label ?? '–'} · ${tx('Stärke')} ${r.fields.staerke?.label ?? '–'}`, // i18n-exempt
                secondLine: <span className="text-muted-foreground">{fmt(r.fields.zeitpunkt)}</span>,
                action: missingDetail(r)
                  ? { label: tx('Ergänzen'), onClick: () => crud.laermUndGeruchsmeldung.openEdit(r) }
                  : undefined,
              }))}
              max={8}
              onItemClick={open}
              empty={{ text: tx('Keine Meldungen in den letzten 30 Tagen.') }}
            />
            <ChartWidget<Meldung>
              title={tx('Meldungen je Art')}
              rows={rows}
              dimension={{ kind: 'category', accessor: r => r.data.fields.art, label: tx('Art') }}
              footer={<KarteMeldungenQr />}
            />
          </>
        }
        primary={
          <MapWidget
            markers={markers}
            legend={[
              { label: tx('Lärm'), tone: 'warning' },
              { label: tx('Geruch'), tone: 'primary' },
              { label: tx('Quelle/Geruchsart fehlt'), tone: 'destructive' },
            ]}
            onMarkerClick={m => open(m.id.split(':')[1] ?? '')}
          />
        }
      />
      {crud.surfaces}
    </div>
  );
}
