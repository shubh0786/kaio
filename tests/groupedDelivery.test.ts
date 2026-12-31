import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installLocalStorageStub } from './localStorageStub';
installLocalStorageStub();
import { parseBidfoodCsv, inferCategory } from '../src/lib/bidfoodImport';
import { receivingItemsFromOrder } from '../src/lib/supplierOrders';
import {
  applyGroupedChecks, effectiveProbeItem, emptyGroupedDeliveryState, groupDeliveryItems,
  groupedDeliveryIssues, groupedProgress, isGroupableDelivery, toGroupedDeliveryCheck,
  type GroupedDeliveryState,
} from '../src/lib/groupedDelivery';
import {
  groupedDeliverySummary, summariseRecord, validateRecord,
  type ReceivingItem, type ReceivingSendingRecord,
} from '../src/lib/chompRecords';

/**
 * Real Bidfood OrderLines CSV (29 Dec 2026 export, orders 2708446-1 +
 * 2708546-1): 32 items auto-group Frozen 8 / Chilled 9 / Dry 15.
 */
const REAL_CSV = "Order Date,Bidfood Order Number,Product Code,Product Description,Quantity Ordered,Unit of Measure\n\"28/12/2026\",2708446-1,61168,HASH BROWN 65G G/FREE FZN,1.000,Bag\n\"28/12/2026\",2708446-1,96149,SAUCE CRANBERRY,1.000,Tube\n\"28/12/2026\",2708446-1,173317,OIL CANOLA BAG N BOX 20L     @,1.000,Carton\n\"28/12/2026\",2708446-1,172770,ALMOND BLANCHED GROUND       @,3.000,Packet\n\"28/12/2026\",2708446-1,108093,CLAM SCN WHT 9X9X3IN,1.000,Sleeve\n\"28/12/2026\",2708446-1,148146,FZN DES VANILLA C/BOARD,2.000,Packet\n\"28/12/2026\",2708446-1,108630,SPREAD BISCOFF,2.000,Jar\n\"28/12/2026\",2708446-1,173402,PORK PULLED SMOKEY BBQ S/V   @,1.000,Packet\n\"28/12/2026\",2708446-1,45926,WEDGES SEASONED FZN,4.000,Packet\n\"28/12/2026\",2708446-1,91648,MILK OAT BARISTA,6.000,Packet\n\"28/12/2026\",2708446-1,85817,MILK SOY BARISTA ALTERNATIVE,4.000,Packet\n\"28/12/2026\",2708446-1,172579,BEEF CORNED S/SIDE SLICED FS @,1.000,Packet\n\"28/12/2026\",2708446-1,172589,SAUCE CHILI SWEET THAI AUTHN @,1.000,Bottle\n\"28/12/2026\",2708446-1,11018,VINEGAR WHITE                @,3.000,Bottle\n\"28/12/2026\",2708446-1,172781,BERRIES MIXED 3 IQF FZN      @,2.000,Packet\n\"28/12/2026\",2708446-1,70952,SYRUP CARAMEL,1.000,Bottle\n\"28/12/2026\",2708446-1,10375,SPREAD CATERING D/F          @,1.000,Tub\n\"28/12/2026\",2708446-1,88768,CHICK BRST SMK SLICED FSH,2.000,Packet\n\"28/12/2026\",2708446-1,68418,AVOCADO HALVES FZN,3.000,Packet\n\"28/12/2026\",2708446-1,103321,MILK COCONUT BARISTA,4.000,Packet\n\"28/12/2026\",2708446-1,103920,BREAD SOURDOUGH SLICED 1978C,1.000,Carton\n\"28/12/2026\",2708446-1,50320,CHSE SLICES SWISS,1.000,Packet\n\"28/12/2026\",2708446-1,106755,BISC BISCOFF,2.000,Packet\n\"28/12/2026\",2708446-1,172142,FLOUR SELF RAISING           @,1.000,Bag\n\"28/12/2026\",2708446-1,114884,PANINI TURKISH FLAME BAKED FZN,1.000,Carton\n\"28/12/2026\",2708446-1,173026,BACON STREAKY MAN SMK PRECKD @,4.000,Packet\n\"28/12/2026\",2708446-1,31515,SAUCE HOLLANDAISE,1.000,Bottle\n\"28/12/2026\",2708446-1,81753,CONCENTRATE ICED COFFEE,1.000,Bottle\n\"28/12/2026\",2708446-1,110727,CHICK TENDERS LOUIS-STYLE F/R,1.000,Packet\n\"28/12/2026\",2708446-1,84548,FISH FILL BATT STHN STYLE FZN,1.000,Carton\n\"28/12/2026\",2708546-1,33404,SOUR CREAM,1.000,Packet\n\"28/12/2026\",2708546-1,172477,JALAPENO SLICED              @,1.000,Pouch";

function realItems(): ReceivingItem[] {
  const parsed = parseBidfoodCsv(REAL_CSV, { fallbackDate: '2026-12-29', createdBy: 'Shubh' });
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.orders.length, 2);
  return parsed.orders.flatMap((o) => receivingItemsFromOrder(o));
}

const names = (items: ReceivingItem[]) => items.map((i) => i.name.replace(/ \(\d+\)$/, ''));

test('real CSV auto-groups Frozen 8 / Chilled 9 / Dry 15 (32 items)', () => {
  const items = realItems();
  assert.equal(items.length, 32);
  assert.equal(isGroupableDelivery(items), true);
  const groups = groupDeliveryItems(items);
  assert.equal(groups.other.length, 0);
  assert.equal(groups.frozen.length, 8);
  assert.equal(groups.chilled.length, 9);
  assert.equal(groups.dry.length, 15);
  assert.deepEqual(names(groups.frozen), [
    'HASH BROWN 65G G/FREE FZN', 'FZN DES VANILLA C/BOARD', 'WEDGES SEASONED FZN',
    'BERRIES MIXED 3 IQF FZN', 'AVOCADO HALVES FZN', 'BREAD SOURDOUGH SLICED 1978C',
    'PANINI TURKISH FLAME BAKED FZN', 'FISH FILL BATT STHN STYLE FZN',
  ]);
  assert.deepEqual(names(groups.chilled), [
    'PORK PULLED SMOKEY BBQ S/V', 'BEEF CORNED S/SIDE SLICED FS', 'SPREAD CATERING D/F',
    'CHICK BRST SMK SLICED FSH', 'CHSE SLICES SWISS', 'BACON STREAKY MAN SMK PRECKD',
    'SAUCE HOLLANDAISE', 'CHICK TENDERS LOUIS-STYLE F/R', 'SOUR CREAM',
  ]);
  assert.ok(names(groups.dry).includes('CLAM SCN WHT 9X9X3IN')); // packaging, not shellfish
  assert.ok(names(groups.dry).includes('SPREAD BISCOFF'));
  assert.ok(names(groups.dry).includes('MILK OAT BARISTA'));
  assert.equal(inferCategory('CLAM SCN WHT 9X9X3IN'), 'dry');
  assert.equal(inferCategory('Live Oysters'), 'live-shellfish');
});

const happyState = (items: ReceivingItem[]): GroupedDeliveryState => ({
  ...emptyGroupedDeliveryState(),
  frozenSolid: true,
  probeItemId: effectiveProbeItem(items, emptyGroupedDeliveryState())?.id ?? '',
  chilledTempC: 3.5,
  chilledUseByOk: true,
  chilledPackagingOk: true,
  dryCounted: true,
});

function groupedRecord(
  items: ReceivingItem[],
  state: GroupedDeliveryState,
  over: Partial<ReceivingSendingRecord> = {},
): ReceivingSendingRecord {
  const issues = groupedDeliveryIssues(items, state);
  return {
    id: 'g1', date: '2026-12-29', recorder: 'Shubh', signed: true,
    createdAt: '2026-12-29T01:00:00.000Z',
    direction: 'receiving', supplierId: '', supplierName: 'Bidfood',
    orderId: 'o1', orderReference: '2708446-1',
    items: applyGroupedChecks(items, state),
    problems: issues.length > 0,
    problemDetail: issues.join('; '),
    correctiveAction: '', photoDataUrl: '',
    groupedDelivery: toGroupedDeliveryCheck(items, state, 'Shubh', '2026-12-29T01:00:00.000Z'),
    ...over,
  };
}

test('happy path: frozen solid yes, one named chilled probe \u22645, dry counted, done who/when', () => {
  const items = realItems();
  const state = happyState(items);
  const probe = effectiveProbeItem(items, state);
  assert.equal(probe?.name, 'PORK PULLED SMOKEY BBQ S/V (173402)');
  assert.deepEqual(groupedProgress(items, state), { frozen: true, chilled: true, dry: true, done: true });
  assert.deepEqual(groupedDeliveryIssues(items, state), []);
  const rec = groupedRecord(items, state);
  assert.deepEqual(validateRecord('receivingSending', rec), []);
  // Probe temperature is recorded ONLY on the one named item.
  const withTemp = rec.items.filter((i) => i.tempC !== null);
  assert.equal(withTemp.length, 1);
  assert.equal(withTemp[0].id, probe?.id);
  assert.equal(withTemp[0].tempC, 3.5);
  assert.ok(rec.items.filter((i) => i.storageClass === 'frozen').every((i) => i.frozenFirm === true));
  const summary = groupedDeliverySummary(rec);
  assert.match(summary, /Frozen \(8\) solid: yes/);
  assert.match(summary, /Chilled \(9\) probe PORK PULLED SMOKEY BBQ S\/V \(173402\): 3\.5\u00b0C \(limit \u22645\u00b0C\), use-by OK, packaging OK/);
  assert.match(summary, /Dry \(15\) counted: yes/);
  assert.match(summary, /done by Shubh at 2026-12-29T01:00:00\.000Z/);
  assert.match(summariseRecord('receivingSending', rec), /grouped check:/);
});

test('unanswered groups block saving with plain errors', () => {
  const items = realItems();
  const rec = groupedRecord(items, emptyGroupedDeliveryState());
  const errs = validateRecord('receivingSending', rec);
  assert.ok(errs.some((e) => /Frozen solid\? Yes or Problem/.test(e)), errs.join(' | '));
  assert.ok(errs.some((e) => /Probe temperature required/.test(e)), errs.join(' | '));
  assert.ok(errs.some((e) => /use-by OK/.test(e)), errs.join(' | '));
  assert.ok(errs.some((e) => /packaging OK/.test(e)), errs.join(' | '));
  assert.ok(errs.some((e) => /dry items were counted/.test(e)), errs.join(' | '));
  assert.equal(groupedProgress(items, emptyGroupedDeliveryState()).done, false);
});

test('chilled over 5\u00b0C needs corrective + photo + 2/4hr recheck', () => {
  const items = realItems();
  const warm: GroupedDeliveryState = { ...happyState(items), chilledTempC: 7 };
  assert.ok(groupedDeliveryIssues(items, warm).some((i) => /7\u00b0C \(above 5\u00b0C\)/.test(i)));
  const noRecheck = validateRecord('receivingSending', groupedRecord(items, warm));
  assert.ok(noRecheck.some((e) => /recheck in 2 or 4 hours/.test(e)), noRecheck.join(' | '));
  assert.ok(noRecheck.some((e) => /Corrective action/.test(e)), noRecheck.join(' | '));
  assert.ok(noRecheck.some((e) => /Photo evidence/.test(e)), noRecheck.join(' | '));
  for (const hours of [2, 4] as const) {
    const rec = groupedRecord(items, { ...warm, recheckHours: hours }, {
      correctiveAction: `Rapid-chilled and rechecked \u00b7 Recheck in ${hours} hours`,
      photoDataUrl: 'data:image/jpeg;base64,x',
    });
    assert.deepEqual(validateRecord('receivingSending', rec), []);
    assert.equal(rec.groupedDelivery?.recheckHours, hours);
    assert.match(groupedDeliverySummary(rec), new RegExp(`recheck in ${hours} hours`));
  }
  // Within limit: no recheck is stored even if one was tapped earlier.
  const cool = toGroupedDeliveryCheck(items, { ...happyState(items), recheckHours: 2 }, 'Shubh', '2026-12-29T01:00:00.000Z');
  assert.equal(cool.recheckHours, null);
});

test('frozen problem + use-by/packaging No are issues needing corrective + photo', () => {
  const items = realItems();
  const state: GroupedDeliveryState = {
    ...happyState(items), frozenSolid: false, chilledUseByOk: false, chilledPackagingOk: false,
  };
  const issues = groupedDeliveryIssues(items, state);
  assert.ok(issues.some((i) => /^Frozen not solid:/.test(i)), issues.join(' | '));
  assert.ok(issues.some((i) => /use-by not OK/.test(i)), issues.join(' | '));
  assert.ok(issues.some((i) => /packaging not OK/.test(i)), issues.join(' | '));
  // One grouped frozen issue, not eight per-item repeats.
  assert.equal(issues.filter((i) => /frozen/i.test(i)).length, 1);
  const errs = validateRecord('receivingSending', groupedRecord(items, state));
  assert.ok(errs.some((e) => /Corrective action/.test(e)));
  assert.ok(errs.some((e) => /Photo evidence/.test(e)));
  const fixed = groupedRecord(items, state, {
    correctiveAction: 'Quarantined \u2014 manager notified',
    photoDataUrl: 'data:image/jpeg;base64,x',
  });
  assert.deepEqual(validateRecord('receivingSending', fixed), []);
});

test('exceptions: unticked short/damaged/missing need photo; probe moves off missing', () => {
  const items = realItems().map((i) => {
    if (i.name.startsWith('WEDGES')) return { ...i, condition: 'short' as const, quantity: '3' };
    if (i.name.startsWith('FLOUR')) return { ...i, condition: 'damaged' as const };
    if (i.name.startsWith('PORK PULLED')) return { ...i, condition: 'missing' as const, quantity: '0' };
    return i;
  });
  const state = happyState(items);
  // Default probe was the pork; missing -> next chilled item is probed.
  assert.equal(effectiveProbeItem(items, { ...state, probeItemId: '' })?.name,
    'BEEF CORNED S/SIDE SLICED FS (172579)');
  const issues = groupedDeliveryIssues(items, state);
  assert.ok(issues.some((i) => /WEDGES.*short \u2014 received 3 of 4/.test(i)), issues.join(' | '));
  assert.ok(issues.some((i) => /FLOUR.*damaged/.test(i)), issues.join(' | '));
  assert.ok(issues.some((i) => /PORK PULLED.*missing/.test(i)), issues.join(' | '));
  const noPhoto = validateRecord('receivingSending',
    groupedRecord(items, state, { correctiveAction: 'Supplier notified' }));
  assert.ok(noPhoto.some((e) => /Photo evidence/.test(e)), noPhoto.join(' | '));
  const withPhoto = groupedRecord(items, state, {
    correctiveAction: 'Supplier notified', photoDataUrl: 'data:image/jpeg;base64,x',
  });
  assert.deepEqual(validateRecord('receivingSending', withPhoto), []);
});

test('hot / live-shellfish deliveries are not grouped (different limits)', () => {
  const items: ReceivingItem[] = [
    { id: 'a', name: 'Rotisserie chicken', storageClass: 'hot', tempC: null, quantity: '2' },
    { id: 'b', name: 'Live oysters', storageClass: 'live-shellfish', tempC: null, quantity: '1' },
    { id: 'c', name: 'Flour', storageClass: 'dry', tempC: null, quantity: '1' },
  ];
  assert.equal(isGroupableDelivery(items), false);
  assert.equal(groupDeliveryItems(items).other.length, 2);
  assert.equal(isGroupableDelivery([]), false);
});
