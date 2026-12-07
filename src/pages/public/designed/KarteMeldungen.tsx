// Generated from the plan — the page „karte-meldungen“: its workings are the hook, its look the block list.
import { DesignedPage, type BlockDrawers } from '@/components/public/DesignedPage';
import { DesignedList } from '@/components/public/DesignedList';
import { PAGE_BLOCKS } from '@/config/designs';
import { useKarteMeldungenPage } from '@/lib/journey/pages/KarteMeldungen';

// the drawers of the block types this page has — nothing else is loaded with it
const DRAW = { list: DesignedList } as unknown as BlockDrawers;

export default function KarteMeldungen() {
  return <DesignedPage slug="karte-meldungen" blocks={PAGE_BLOCKS['karte-meldungen']} page={useKarteMeldungenPage()} draw={DRAW} />;
}
