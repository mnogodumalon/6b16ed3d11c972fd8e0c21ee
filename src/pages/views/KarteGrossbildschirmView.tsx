/**
 * src/pages/views/KarteGrossbildschirmView.tsx — „Karte Großbildschirm“ (ROUTE #/ansicht/karte-grossbildschirm).
 * Live map of all reports of the last 30 days, colour by Art, strength in the pin; never names, e-mail, description.
 */
import { useMemo } from 'react';
import { format } from 'date-fns';
import { useLiveRecords } from '@/hooks/useLiveRecords';
import { MapWidget, type MapMarker } from '@/components/widgets/MapWidget';
import { MeldungAbgebenQr } from '@/components/widgets/JoinQr';
import { countOf } from '@/config/plan';
import { appLabel, tx, dateFnsLocale } from '@/i18n';
import { lookupKey } from '@/lib/formatters';

export default function KarteGrossbildschirmView() {
  const live = useLiveRecords('laerm_und_geruchsmeldung', { intervalMs: 60000, query: { filter: "r.v_zeitpunkt >= now() - days(30)" } });

  const markers = useMemo<MapMarker[]>(() => live.records.flatMap(r => {
    const geo = r.fields.ort;
    if (!geo) return [];
    const art = lookupKey(r.fields.art);
    const staerke = r.fields.staerke?.label ?? '–';
    const zeit = r.fields.zeitpunkt ? format(new Date(r.fields.zeitpunkt), 'dd.MM.yyyy HH:mm:ss', { locale: dateFnsLocale() }) : '';
    return [{
      id: `meldung:${r.record_id}`,
      lat: geo.lat,
      long: geo.long,
      title: `${r.fields.art?.label ?? ''} · ${tx('Stärke')} ${staerke}`, // i18n-exempt
      subtitle: zeit,
      tone: art === 'laerm' ? 'warning' : 'primary',
    } as MapMarker];
  }), [live.records]);

  const big = { fontSize: 'clamp(1.5rem, 2.8vh, 3rem)' } as const;
  const mid = { fontSize: 'clamp(1.25rem, 2.2vh, 2.25rem)' } as const;

  return (
    <main className="flex h-dvh flex-col gap-4 bg-background p-6 text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-semibold" style={{ fontSize: 'clamp(2rem, 4.5vh, 4.5rem)' }}>{tx('Meldungen der letzten 30 Tage')}</h1>
        <div className="flex flex-wrap items-center gap-6">
          <span className="font-semibold" style={mid}>{countOf('laerm_und_geruchsmeldung', live.records.length, appLabel('laerm_und_geruchsmeldung'))}</span>
          {!live.stale && !live.error ? (
            <span className="inline-flex items-center gap-2 font-semibold text-emerald-700" style={mid}>
              <span className="h-3 w-3 rounded-full bg-emerald-500" aria-hidden />{tx('Live')}
            </span>
          ) : (
            <span className="font-semibold text-amber-700" style={mid}>{tx('Verbindung unterbrochen')}</span>
          )}
        </div>
      </header>

      {live.error && live.records.length === 0 ? (
        <p role="alert" data-live-error className="text-destructive" style={big}>
          {live.unauthorized ? tx('Bitte melde dich an, um diese Ansicht zu sehen.') : tx('Die Daten konnten nicht geladen werden.')}
        </p>
      ) : (
        <div className="relative min-h-0 flex-1">
          <MapWidget
            markers={markers}
            legend={[
              { label: tx('Lärm'), tone: 'warning' },
              { label: tx('Geruch'), tone: 'primary' },
            ]}
          />
          {!live.loading && markers.length === 0 && (
            <p className="absolute inset-x-0 top-6 mx-auto w-fit rounded-xl bg-card px-6 py-3 font-semibold shadow-lg" style={big}>
              {tx('Keine Meldungen in den letzten 30 Tagen')}
            </p>
          )}
        </div>
      )}

      <footer className="flex items-center gap-4" style={mid}>
        <div className="w-24 shrink-0"><MeldungAbgebenQr /></div>
        <span>{tx('Lärm oder Geruch melden — Link oder QR-Code.')}</span>
      </footer>
    </main>
  );
}
