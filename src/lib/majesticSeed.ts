import { load, save, loadStr, saveStr } from './storage';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Majestic Whangaparāoa seed (extracted read-only from the venue's own
 * Chomp HQ + Kitchen App, 30 Dec 2026 — see workspace/kaio-seed-majestic).
 * Import is additive and idempotent: existing records are never
 * overwritten, only missing venue/team/supplier/unit rows are added.
 * PINs are NOT seeded — a manager assigns each person's PIN in Settings.
 * Task counts: Chomp shows 103 active; category views account for 102
 * (one unaccounted, not invented). Kaio's guided groups already cover
 * opening/closing/cleaning/temps; the seed records the source counts.
 */
export const MAJESTIC_SEED = {
  venue: 'Majestic - Whangaparaoa',
  chompActiveTasks: 103,
  accountedTasks: 102,
  team: [
    { id: 'majestic-shivam-singh', name: 'Shivam Singh', position: 'Manager', isManager: true, email: 'coastplaza@majesticteabar.com' },
    { id: 'majestic-connor-robottom', name: 'Connor Robottom', position: 'Employee', isManager: false, email: '' },
    { id: 'majestic-melissa', name: 'Melissa', position: 'Employee', isManager: false, email: '' },
  ],
  suppliers: [
    'Anchor', 'Bidfood Auckland', 'Coca Cola', 'Coffee and Tea Lovers', 'DKSH',
    'Molly Woppy', 'Pandora', 'Reso', 'Service Foods', 'Sweet Moments', 'Van H', 'Vivace',
  ],
  // Supplier certificate expiries exactly as extracted 30 Dec 2026.
  // Bidfood Auckland / DKSH / Molly Woppy were already expired and
  // Anchor expires 2026-12-31 — seeding them into the certificate store
  // makes the existing Today/Verify expiry alerts fire for them.
  supplierCertificates: [
    { holder: 'Anchor', expiryDate: '2026-12-31' },
    { holder: 'Bidfood Auckland', expiryDate: '2026-08-07' },
    { holder: 'Coca Cola', expiryDate: '2027-10-30' },
    { holder: 'Coffee and Tea Lovers', expiryDate: '2027-02-16' },
    { holder: 'DKSH', expiryDate: '2026-11-27' },
    { holder: 'Molly Woppy', expiryDate: '2026-11-06' },
    { holder: 'Pandora', expiryDate: '2027-09-17' },
    { holder: 'Reso', expiryDate: '2027-08-03' },
    { holder: 'Service Foods', expiryDate: '2027-02-15' },
    { holder: 'Sweet Moments', expiryDate: '2027-02-20' },
    { holder: 'Van H', expiryDate: '2028-02-04' },
    { holder: 'Vivace', expiryDate: '2028-11-05' },
  ],
  fridges: ['Prep Fridge', 'Fridge', 'Storage Fridge', 'Milk Fridge', 'Drink Fridge'],
  freezers: ['Freezer', 'Storage Freezer', 'Freezer 2'],
} as const;

export interface SeedResult {
  venueSet: boolean;
  teamAdded: number;
  suppliersAdded: number;
  unitsAdded: number;
  certificatesAdded: number;
}

interface Row { id: string; name: string; [k: string]: unknown }

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function majesticSeedImported(): boolean {
  return loadStr('kaio-majestic-seed-v1') === '1';
}

export function importMajesticSeed(): SeedResult {
  const result: SeedResult = { venueSet: false, teamAdded: 0, suppliersAdded: 0, unitsAdded: 0, certificatesAdded: 0 };

  if (!loadStr(STORAGE_KEYS.venueTitle)) {
    result.venueSet = saveStr(STORAGE_KEYS.venueTitle, MAJESTIC_SEED.venue);
  }

  const staff = load<Row[]>(STORAGE_KEYS.staffList, []);
  const staffNames = new Set((Array.isArray(staff) ? staff : []).map((s) => s?.name?.toLowerCase()));
  const newStaff = MAJESTIC_SEED.team
    .filter((t) => !staffNames.has(t.name.toLowerCase()))
    .map((t) => ({
      id: t.id, name: t.name, position: t.position, startDate: '',
      email: t.email, phone: '', ...(t.isManager ? { isManager: true } : {}),
    }));
  if (newStaff.length && save(STORAGE_KEYS.staffList, [...newStaff, ...(Array.isArray(staff) ? staff : [])])) {
    result.teamAdded = newStaff.length;
  }

  const suppliers = load<Row[]>(STORAGE_KEYS.suppliers, []);
  const supplierNames = new Set((Array.isArray(suppliers) ? suppliers : []).map((s) => s?.name?.toLowerCase()));
  const newSuppliers = MAJESTIC_SEED.suppliers
    .filter((name) => !supplierNames.has(name.toLowerCase()))
    .map((name) => ({
      id: `majestic-supplier-${slug(name)}`, name, contactPerson: '', phone: '', email: '',
      productsSupplied: '', approved: true, notes: 'Seeded from Majestic supplier list',
      registrationNumber: '', registrationType: '', registrationVerified: false,
    }));
  if (newSuppliers.length && save(STORAGE_KEYS.suppliers, [...newSuppliers, ...(Array.isArray(suppliers) ? suppliers : [])])) {
    result.suppliersAdded = newSuppliers.length;
  }

  const units = load<Row[]>(STORAGE_KEYS.tempUnits, []);
  const unitNames = new Set((Array.isArray(units) ? units : []).map((u) => u?.name?.toLowerCase()));
  const newUnits = [
    ...MAJESTIC_SEED.fridges.filter((n) => !unitNames.has(n.toLowerCase()))
      .map((name) => ({ id: `majestic-${slug(name)}`, name, minTemp: 0, maxTemp: 5 })),
    ...MAJESTIC_SEED.freezers.filter((n) => !unitNames.has(n.toLowerCase()))
      .map((name) => ({ id: `majestic-${slug(name)}`, name, minTemp: -25, maxTemp: -18 })),
  ];
  if (newUnits.length && save(STORAGE_KEYS.tempUnits, [...(Array.isArray(units) ? units : []), ...newUnits])) {
    result.unitsAdded = newUnits.length;
  }

  // Supplier certificates -> the expiry store (expiry.ts), so expired /
  // expiring-soon alerts show on Today and Verify. Additive: a holder
  // who already has a supplier certificate is left untouched (a renewed
  // date entered by hand must never be rolled back to the seed date).
  const certs = load<Row[]>(STORAGE_KEYS.certificates, []);
  const certRows = Array.isArray(certs) ? certs : [];
  const certHolders = new Set(
    certRows
      .filter((c) => c?.category === 'supplier')
      .map((c) => String(c?.holder ?? '').toLowerCase()),
  );
  const newCerts = MAJESTIC_SEED.supplierCertificates
    .filter((c) => !certHolders.has(c.holder.toLowerCase()))
    .map((c) => ({
      id: `majestic-cert-${slug(c.holder)}`,
      name: 'Supplier certificate',
      category: 'supplier',
      holder: c.holder,
      expiryDate: c.expiryDate,
    }));
  if (newCerts.length && save(STORAGE_KEYS.certificates, [...certRows, ...newCerts])) {
    result.certificatesAdded = newCerts.length;
  }

  saveStr('kaio-majestic-seed-v1', '1');
  return result;
}
