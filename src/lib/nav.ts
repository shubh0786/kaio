import {
  Thermometer, ClipboardCheck, SprayCan, Users, Truck, AlertTriangle,
  CalendarCheck, Flame, Snowflake, MessageSquareWarning, ListChecks,
  ShieldCheck, Settings as SettingsIcon, FlaskConical,
} from 'lucide-react';
import type { Area } from './route';

export type Tab =
  | 'today' | 'records' | 'verify' | 'settings'
  | 'temps' | 'diary' | 'cleaning' | 'staff' | 'suppliers' | 'allergens'
  | 'complaints' | 'incidents' | 'review' | 'cooking' | 'cooling'
  | 'calibration' | 'kitchen' | 'proven' | 'chomp' | 'chomp-admin';

/** The four primary navigation areas. */
export const AREA_NAV: { id: Area; label: string; short: string; icon: typeof Thermometer }[] = [
  { id: 'today', label: 'Today', short: 'Today', icon: ListChecks },
  { id: 'records', label: 'Records', short: 'Records', icon: ClipboardCheck },
  { id: 'verify', label: 'Verify', short: 'Verify', icon: ShieldCheck },
  { id: 'settings', label: 'Settings', short: 'Settings', icon: SettingsIcon },
];

/** Metadata for every module/form view. */
export const MODULES: {
  id: Tab;
  label: string;
  short: string;
  icon: typeof Thermometer;
  desc: string;
}[] = [
  { id: 'temps', label: 'Temperature checks', short: 'Temps', icon: Thermometer, desc: 'Fridge & chiller checks' },
  { id: 'diary', label: 'Daily diary', short: 'Diary', icon: ClipboardCheck, desc: 'Opening & closing checks' },
  { id: 'cleaning', label: 'Cleaning log & maintenance', short: 'Cleaning', icon: SprayCan, desc: 'Completed cleaning & maintenance' },
  { id: 'cooking', label: 'Cooking — prove & validate', short: 'Cooking', icon: Flame, desc: 'Proven methods & weekly validation' },
  { id: 'cooling', label: 'Cooling records', short: 'Cooling', icon: Snowflake, desc: 'Cooling temperature records' },
  { id: 'kitchen', label: 'Kitchen tasks', short: 'Tasks', icon: ListChecks, desc: 'Daily kitchen task manager' },
  { id: 'suppliers', label: 'Suppliers & deliveries', short: 'Suppliers', icon: Truck, desc: 'Supplier list & delivery records' },
  { id: 'staff', label: 'Staff training', short: 'Staff', icon: Users, desc: 'Staff & training records' },
  { id: 'allergens', label: 'Allergen matrix', short: 'Allergens', icon: AlertTriangle, desc: 'Menu allergen register' },
  { id: 'calibration', label: 'Calibration', short: 'Calibrate', icon: Thermometer, desc: 'Thermometer calibration' },
  { id: 'proven', label: 'Proven methods (audit view)', short: 'Proven', icon: FlaskConical, desc: 'Read-only audit view of proven cooking methods' },
  { id: 'complaints', label: 'Complaints', short: 'Complaints', icon: MessageSquareWarning, desc: 'Customer complaints' },
  { id: 'incidents', label: 'Incidents', short: 'Incidents', icon: AlertTriangle, desc: 'When things go wrong' },
  { id: 'review', label: '4-week review', short: 'Review', icon: CalendarCheck, desc: 'Periodic FCP review' },
  { id: 'chomp', label: 'Receiving & daily checks+', short: 'Checks+', icon: ListChecks, desc: 'Receiving, pest, recall, hot holding & more' },
  { id: 'chomp-admin', label: 'Documents & admin', short: 'Admin', icon: Truck, desc: 'Documents, supplier profiles, team & task templates' },
];

export function moduleMeta(id: Tab) {
  return MODULES.find((m) => m.id === id);
}

/**
 * Records screen groupings — 15 entry points in 4 collapsible sections.
 * Overlaps merged/renamed (routes and data unchanged):
 * - 'proven' is a read-only audit view of the same cooking-methods data as
 *   'cooking', so it no longer gets its own row; it stays in MODULES so
 *   search and the direct overlay route keep working.
 * - 'suppliers' (supplier list + deliveries) vs 'chomp-admin' (documents,
 *   supplier profile extras, team, task templates) hold different data, so
 *   both stay, renamed to say what each actually contains.
 * - Cleaning schedule/task templates live in 'kitchen'/'chomp-admin'; the
 *   'cleaning' row is the completed-work log, and is labelled as such.
 */
export const RECORDS_GROUPS: { title: string; ids: Tab[] }[] = [
  { title: 'Daily', ids: ['diary', 'temps', 'cleaning', 'chomp'] },
  { title: 'Food safety', ids: ['cooking', 'cooling', 'allergens', 'calibration'] },
  { title: 'People & suppliers', ids: ['staff', 'suppliers', 'kitchen'] },
  { title: 'Documents & incidents', ids: ['chomp-admin', 'incidents', 'complaints', 'review'] },
];

export { MoreHorizontal } from 'lucide-react';
