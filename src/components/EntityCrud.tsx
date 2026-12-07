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
 *     footer: (top) => top.type === 'umweltNewsletter'
 *       ? { label: …, onClick: () => … }
 *       : undefined,
 *   });
 *
 *   `top.type` is the SAME camelCase key as `crud.<entity>` — one spelling
 *   per entity, everywhere in this API.
 *   …
 *   crud.umweltNewsletter.openCreate({ …defaults })   // create dialog, prefilled — defaults are
 *                                       // shape-tolerant: bare lookup keys / record ids are fine
 *   crud.umweltNewsletter.openEdit(record)            // edit dialog (recordId + defaults wired)
 *   crud.umweltNewsletter.openDetail(record)          // record overlay — pass the RAW record,
 *                                       // enrichment is resolved inside
 *   crud.overlay                         // RecordOverlayStack<OverlayItem> for drills:
 *                                       // push / pop / replace / close
 *   crud.enriched.umweltNewsletter              // the display-ready array for EVERY entity —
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
 *   umwelt_newsletter: vorname, nachname, email, einwilligung
 *   laerm_und_geruchsmeldung: art, zeitpunkt, staerke, laermquelle, geruchsart, beschreibung, ort, vorname, …
 */
import { useState, type ReactNode } from 'react';
import type { UmweltNewsletter, LaermUndGeruchsmeldung } from '@/types/app';
import { LivingAppsService } from '@/services/livingAppsService';
import { useDashboardData } from '@/hooks/useDashboardData';
import {
  useRecordOverlayStack, RecordOverlayHost, RecordHeader,
  type RecordOverlayStack,
} from '@/components/widgets/RecordView';
import { UmweltNewsletterDialog, type UmweltNewsletterDialogDefaults } from '@/components/dialogs/UmweltNewsletterDialog';
import { UmweltNewsletterDetails } from '@/components/details/UmweltNewsletterDetails';
import { LaermUndGeruchsmeldungDialog, type LaermUndGeruchsmeldungDialogDefaults } from '@/components/dialogs/LaermUndGeruchsmeldungDialog';
import { LaermUndGeruchsmeldungDetails } from '@/components/details/LaermUndGeruchsmeldungDetails';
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
  | { type: 'umweltNewsletter'; record: UmweltNewsletter }
  | { type: 'laermUndGeruchsmeldung'; record: LaermUndGeruchsmeldung };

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
  umweltNewsletter: EntityCrudApi<UmweltNewsletter, UmweltNewsletterDialogDefaults>;
  laermUndGeruchsmeldung: EntityCrudApi<LaermUndGeruchsmeldung, LaermUndGeruchsmeldungDialogDefaults>;
  /** The display-ready array per entity: Enriched* where an enrich function
   *  exists, the raw array otherwise. One key per entity so no page has to
   *  know which is which. Reuse these; never re-enrich in the page. */
  enriched: { umweltNewsletter: UmweltNewsletter[]; laermUndGeruchsmeldung: LaermUndGeruchsmeldung[] };
}

export function useEntityCrud(data: EntityCrudData, options?: EntityCrudOptions): EntityCrud {
  const overlay = useRecordOverlayStack<OverlayItem>();
  // the platform's rights of the signed-in user (lib/permissions.ts) — unknown = allowed
  const perms = usePermissions();
  const refuse = () => { toast.error(t('perm_denied_title'), { description: t('perm_denied_desc') }); };
  const [umweltNewsletterDialog, setUmweltNewsletterDialog] = useState<{ defaults?: UmweltNewsletterDialogDefaults; editing?: UmweltNewsletter } | null>(null);
  const [laermUndGeruchsmeldungDialog, setLaermUndGeruchsmeldungDialog] = useState<{ defaults?: LaermUndGeruchsmeldungDialogDefaults; editing?: LaermUndGeruchsmeldung } | null>(null);

  function detailUmweltNewsletter(record: UmweltNewsletter, push = false) {
    const item: OverlayItem = { type: 'umweltNewsletter', record };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitUmweltNewsletter(fields: UmweltNewsletter['fields']) {
    const editing = umweltNewsletterDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setUmweltNewsletter(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateUmweltNewsletterEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('umwelt_newsletter')} — ${t('crud_updated')}`, async () => {
        data.setUmweltNewsletter(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateUmweltNewsletterEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('umwelt_newsletter', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createUmweltNewsletterEntry(fields);
      undoToast(`${appLabel('umwelt_newsletter')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('umwelt_newsletter', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  function detailLaermUndGeruchsmeldung(record: LaermUndGeruchsmeldung, push = false) {
    const item: OverlayItem = { type: 'laermUndGeruchsmeldung', record };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitLaermUndGeruchsmeldung(fields: LaermUndGeruchsmeldung['fields']) {
    const editing = laermUndGeruchsmeldungDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setLaermUndGeruchsmeldung(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateLaermUndGeruchsmeldungEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('laerm_und_geruchsmeldung')} — ${t('crud_updated')}`, async () => {
        data.setLaermUndGeruchsmeldung(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateLaermUndGeruchsmeldungEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('laerm_und_geruchsmeldung', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createLaermUndGeruchsmeldungEntry(fields);
      undoToast(`${appLabel('laerm_und_geruchsmeldung')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('laerm_und_geruchsmeldung', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  const surfaces = (
    <>
      <UmweltNewsletterDialog
        open={umweltNewsletterDialog !== null}
        onClose={() => setUmweltNewsletterDialog(null)}
        onSubmit={submitUmweltNewsletter}
        defaultValues={umweltNewsletterDialog?.defaults}
        recordId={umweltNewsletterDialog?.editing?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['UmweltNewsletter']}
        enablePhotoLocation={AI_PHOTO_LOCATION['UmweltNewsletter']}
      />
      <LaermUndGeruchsmeldungDialog
        open={laermUndGeruchsmeldungDialog !== null}
        onClose={() => setLaermUndGeruchsmeldungDialog(null)}
        onSubmit={submitLaermUndGeruchsmeldung}
        defaultValues={laermUndGeruchsmeldungDialog?.defaults}
        recordId={laermUndGeruchsmeldungDialog?.editing?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['LaermUndGeruchsmeldung']}
        enablePhotoLocation={AI_PHOTO_LOCATION['LaermUndGeruchsmeldung']}
      />
      <RecordOverlayHost
        overlay={overlay}
        placement={options?.placement}
        size={options?.size}
        footer={options?.footer}
        render={(top) => {
          if (top.type === 'umweltNewsletter') {
            return (
              <>
                <RecordHeader title={displayNameOf('umwelt_newsletter', top.record.fields as Record<string, unknown>) || appLabel('umwelt_newsletter')} subtitle={undefined} />
                <UmweltNewsletterDetails
                  record={top.record}
                />
              </>
            );
          }
          if (top.type === 'laermUndGeruchsmeldung') {
            return (
              <>
                <RecordHeader title={displayNameOf('laerm_und_geruchsmeldung', top.record.fields as Record<string, unknown>) || appLabel('laerm_und_geruchsmeldung')} subtitle={top.record.fields.zeitpunkt ? formatDate(top.record.fields.zeitpunkt) : undefined} />
                <LaermUndGeruchsmeldungDetails
                  record={top.record}
                />
              </>
            );
          }
          return null;
        }}
        canEdit={(top) => {
          if (top.type === 'umweltNewsletter') return perms.canWrite('umwelt_newsletter');
          if (top.type === 'laermUndGeruchsmeldung') return perms.canWrite('laerm_und_geruchsmeldung');
          return true;
        }}
        onEdit={(top) => {
          overlay.close();
          if (top.type === 'umweltNewsletter') setUmweltNewsletterDialog({ editing: top.record, defaults: top.record.fields });
          if (top.type === 'laermUndGeruchsmeldung') setLaermUndGeruchsmeldungDialog({ editing: top.record, defaults: top.record.fields });
        }}
      />
    </>
  );

  return {
    overlay,
    surfaces,
    umweltNewsletter: {
      openCreate: (defaults?: UmweltNewsletterDialogDefaults) => (perms.canWrite('umwelt_newsletter') ? setUmweltNewsletterDialog({ defaults }) : refuse()),
      openEdit: (record: UmweltNewsletter) => (perms.canWrite('umwelt_newsletter') ? setUmweltNewsletterDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: UmweltNewsletter) => detailUmweltNewsletter(record, false),
      canWrite: perms.canWrite('umwelt_newsletter'),
    },
    laermUndGeruchsmeldung: {
      openCreate: (defaults?: LaermUndGeruchsmeldungDialogDefaults) => (perms.canWrite('laerm_und_geruchsmeldung') ? setLaermUndGeruchsmeldungDialog({ defaults }) : refuse()),
      openEdit: (record: LaermUndGeruchsmeldung) => (perms.canWrite('laerm_und_geruchsmeldung') ? setLaermUndGeruchsmeldungDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: LaermUndGeruchsmeldung) => detailLaermUndGeruchsmeldung(record, false),
      canWrite: perms.canWrite('laerm_und_geruchsmeldung'),
    },
    enriched: { umweltNewsletter: data.umweltNewsletter, laermUndGeruchsmeldung: data.laermUndGeruchsmeldung },
  };
}
