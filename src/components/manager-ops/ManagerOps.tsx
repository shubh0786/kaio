import { useState } from 'react';
import { CalendarDays, ClipboardList, Package, Tag, Trash2 } from 'lucide-react';
import { load } from '../../lib/storage';
import { STORAGE_KEYS } from '../../lib/storageKeys';
import RosterPanel from './RosterPanel';
import PrepPanel from './PrepPanel';
import StockPanel from './StockPanel';
import LabelsPanel from './LabelsPanel';
import WastePanel from './WastePanel';
import '../../styles/managerOps.css';

/**
 * Manager ops — the day-to-day running of the café, in one manager-only
 * module: roster, prep lists, stock count + reorder, date labels, waste.
 * Everything is localStorage on this device (kaio-ops-*-v1), like the rest
 * of Kaio. Not available in Staff mode (not in STAFF_VIEWS).
 */

export type ManagerOpsTab = 'roster' | 'prep' | 'stock' | 'labels' | 'waste';

const TABS: { id: ManagerOpsTab; label: string; icon: typeof CalendarDays }[] = [
  { id: 'roster', label: 'Roster', icon: CalendarDays },
  { id: 'prep', label: 'Prep', icon: ClipboardList },
  { id: 'stock', label: 'Stock', icon: Package },
  { id: 'labels', label: 'Labels', icon: Tag },
  { id: 'waste', label: 'Waste', icon: Trash2 },
];

export default function ManagerOps({
  recorder,
  initialTab = 'roster',
}: {
  recorder: string;
  initialTab?: ManagerOpsTab;
}) {
  const [tab, setTab] = useState<ManagerOpsTab>(initialTab);
  // Staff names for roster/label suggestions — same list Staff training uses.
  const [staffNames] = useState<string[]>(() => {
    const staff = load<{ name?: unknown }[]>(STORAGE_KEYS.staffList, []);
    if (!Array.isArray(staff)) return [];
    return staff
      .map((s) => (typeof s?.name === 'string' ? s.name.trim() : ''))
      .filter(Boolean);
  });

  return (
    <div className="w-full min-w-0 max-w-4xl mx-auto px-4 sm:px-6 pt-6 pb-8 md:pb-10">
      <h1 className="text-xl font-semibold tracking-tight mb-1 break-words" style={{ color: 'var(--text)' }}>
        Manager ops
      </h1>
      <p className="text-sm mb-5 break-words" style={{ color: 'var(--text-muted)' }}>
        Roster, prep, stock, date labels and waste — saved on this device.
      </p>

      <div className="filter-tabs mb-5 no-print" role="tablist" aria-label="Manager ops tools">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`filter-tab min-h-11 ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>

      {tab === 'roster' && <RosterPanel recorder={recorder} staffNames={staffNames} />}
      {tab === 'prep' && <PrepPanel recorder={recorder} />}
      {tab === 'stock' && <StockPanel recorder={recorder} />}
      {tab === 'labels' && <LabelsPanel recorder={recorder} staffNames={staffNames} />}
      {tab === 'waste' && <WastePanel recorder={recorder} />}
    </div>
  );
}
