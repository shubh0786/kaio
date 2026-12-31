import { createElement, useSyncExternalStore } from 'react';
import {
  Apple, Beef, Carrot, Check, Coffee, Croissant, CupSoda, Drumstick, Egg,
  Fish, Flame, Leaf, Milk, Package, Shrimp, Snowflake, Thermometer, Wheat,
  type LucideIcon,
} from 'lucide-react';

/**
 * Track C shared flat-lime primitives (beta design only).
 * Spec colours: paper #f6f7f0, white, ink #101410, muted #5c6656,
 * lime #a3e635 (fills), lime-deep #3f6212 (text/icons), pale #ecfccb,
 * border #e7e5e4. Track A's design.css utilities (.fl-*) are used as
 * class hooks; inline spec colours keep these correct even before/without
 * those utilities, and every caller gates rendering on useNewDesign() so
 * the old/live design is untouched.
 */
/* CSS-var backed so inline styles follow light/dark tokens in design.css. */
export const FL = {
  paper: 'var(--fl-paper)',
  surface: 'var(--fl-surface)',
  ink: 'var(--fl-ink)',
  muted: 'var(--fl-muted)',
  lime: 'var(--fl-lime)', onLime: 'var(--fl-on-lime)',
  limeDeep: 'var(--fl-lime-deep)',
  pale: 'var(--fl-pale)', paleSoft: 'var(--fl-pale-soft)', deep: 'var(--fl-lime-deep)',
  border: 'var(--fl-border)',
} as const;

function subscribeDesign(onStoreChange: () => void): () => void {
  window.addEventListener('kaio-design', onStoreChange);
  return () => window.removeEventListener('kaio-design', onStoreChange);
}

function designSnapshot(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.design === 'new';
}

/**
 * True only in the beta "new" design; live/old always renders as before.
 * applyDesign() sets data-design before dispatching 'kaio-design', so the
 * snapshot read on each event (and on subscribe, covering any change
 * between render and subscription) always sees the current value.
 */
// eslint-disable-next-line react-refresh/only-export-components -- hook ships with these primitives; 6 components import it from here, moving it is a separate refactor
export function useNewDesign(): boolean {
  return useSyncExternalStore(subscribeDesign, designSnapshot, () => false);
}

const NAME_ICONS: [RegExp, LucideIcon][] = [
  [/\b(milk|cream|cheese|yoghurt|yogurt|butter|dairy|custard)\b/, Milk],
  [/\beggs?\b/, Egg],
  [/\b(chicken|turkey|duck|poultry)\b/, Drumstick],
  [/\b(prawns?|shrimps?|mussels?|oysters?|scallops?|shellfish)\b/, Shrimp],
  [/\b(fish|salmon|tuna|snapper|seafood|cod|hoki)\b/, Fish],
  [/\b(beef|steak|mince|lamb|pork|bacon|ham|sausages?|meat|salami|pepperoni)\b/, Beef],
  [/\b(coffee|tea|matcha|cocoa|chocolate)\b/, Coffee],
  [/\b(bread|croissants?|pastry|pastries|cakes?|muffins?|buns?|scones?|pies?|tarts?|cookies?|biscuits?)\b/, Croissant],
  [/\b(flour|rice|pasta|noodles?|sugar|oats?|grains?|cereal|quinoa|couscous)\b/, Wheat],
  [/\b(juice|soda|soft drink|cola|lemonade|water|smoothies?|syrup)\b/, CupSoda],
  [/\b(apples?|bananas?|lemons?|oranges?|berries|berry|fruit|pears?|grapes?|avocados?|mangoes?|peaches?)\b/, Apple],
  [/\b(carrots?|potatoes|potato|onions?|tomatoes|tomato|vegetables?|veg|kumara|pumpkin|capsicum|cucumber)\b/, Carrot],
  [/\b(salad|lettuce|herbs?|spinach|kale|greens|basil|parsley|coriander|mint)\b/, Leaf],
  [/\b(ice cream|ice-cream|gelato|sorbet)\b/, Snowflake],
];

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  frozen: Snowflake,
  chilled: Thermometer,
  hot: Flame,
  dry: Package,
  'live-shellfish': Shrimp,
  ambient: Package,
};

/** Food-category icon inferred from item name first, then storage class. */
// eslint-disable-next-line react-refresh/only-export-components -- icon lookup ships with ItemIcon; DailyRecords imports it from here, moving it is a separate refactor
export function itemIconFor(name = '', category = ''): LucideIcon {
  const n = name.toLowerCase();
  for (const [re, Icon] of NAME_ICONS) if (re.test(n)) return Icon;
  return CATEGORY_ICONS[category] ?? Package;
}

/** Pale-lime icon tile with a food-category icon (new design only). */
export default function ItemIcon({
  name = '',
  category = '',
  icon: IconProp,
  size = 20,
}: {
  name?: string;
  category?: string;
  icon?: LucideIcon;
  size?: number;
}) {
  const Icon = IconProp ?? itemIconFor(name, category);
  return (
    <span
      className="fl-icon-tile grid shrink-0 place-items-center"
      aria-hidden="true"
      style={{
        width: 44,
        height: 44,
        borderRadius: 14,
        background: FL.pale,
        color: FL.limeDeep,
        border: `1px solid ${FL.border}`,
      }}
    >
      {/* Icon is a stable Lucide component chosen by name/category/prop,
          not a component defined in render; createElement states that. */}
      {createElement(Icon, { size, strokeWidth: 2 })}
    </span>
  );
}

/**
 * Visual checkbox: lime fill + ink tick when checked/OK, white hairline
 * when not. Decorative — callers convey state in text/pills or aria-pressed.
 */
export function FlCheckbox({ checked, size = 26 }: { checked: boolean; size?: number }) {
  return (
    <span
      className="fl-checkbox grid shrink-0 place-items-center"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: 8,
        background: checked ? FL.lime : FL.surface,
        border: `1.5px solid ${checked ? FL.lime : FL.border}`,
        color: FL.ink,
        transition: 'background 160ms ease, border-color 160ms ease',
      }}
    >
      {checked && <Check size={Math.round(size * 0.68)} strokeWidth={3.2} />}
    </span>
  );
}

/** Status pill: pass = pale/lime-deep, fail = red tint, warn = amber tint. */
export function FlPill({
  tone,
  children,
}: {
  tone: 'pass' | 'fail' | 'warn' | 'neutral';
  children: React.ReactNode;
}) {
  const styles: Record<typeof tone, React.CSSProperties> = {
    pass: { background: FL.pale, color: FL.limeDeep },
    fail: { background: '#fee2e2', color: '#991b1b' },
    warn: { background: '#fef3c7', color: '#92400e' },
    neutral: { background: FL.paper, color: FL.muted },
  };
  return (
    <span
      className={`fl-pill-${tone} inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold whitespace-nowrap`}
      style={styles[tone]}
    >
      {children}
    </span>
  );
}
