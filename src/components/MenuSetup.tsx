import { useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Camera, Check, Edit2, EyeOff, Grid3X3, Plus, RefreshCw,
  Search, Sparkles, Trash2, UtensilsCrossed, X,
} from 'lucide-react';
import {
  estimateNutrition, formatNutrition, inferProfile, loadMenu, saveMenu,
  seedDemoMenu,
  type Allergen, type DietaryTag, type MenuItem, type NutritionInfo,
} from '../lib/menuAssistant';
import { seedMajesticMenu } from '../lib/majesticMenu';
import { deleteListItemWithUndo } from '../lib/undoDelete';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff } from '../lib/pinAuth';

/**
 * Manager menu setup.
 *
 * Allergens/dietary tags are drafted from the item's name, description and
 * ingredients (inferProfile) for the manager to check and edit; "may
 * contain" is always set by hand. Only approved items are shown to staff
 * and customers. Every change is persisted immediately via saveMenu.
 */

const ALLERGEN_OPTIONS: Allergen[] = [
  'gluten', 'dairy', 'egg', 'peanut', 'tree-nut', 'soy', 'sesame',
  'fish', 'shellfish', 'mustard', 'celery', 'lupin', 'sulphites',
];

const DIETARY_OPTIONS: DietaryTag[] = [
  'vegan', 'vegetarian', 'gluten-free', 'dairy-free',
  'nut-free', 'spicy', 'caffeine', 'kids',
];

const LABELS: Record<string, string> = {
  egg: 'Eggs',
  peanut: 'Peanuts',
  'tree-nut': 'Tree nuts',
};

const DEFAULT_CATEGORIES = [
  'Breakfast', 'Brunch', 'Lunch', 'Mains', 'Cabinet', 'Sides',
  'Desserts', 'Tea', 'Coffee', 'Cold Drinks', 'Drinks', 'Kids',
];

const CUSTOM_CATEGORY = '__custom__';

/** Cap for a stored photo data URL (~150 KB of image once base64 decoded). */
const MAX_PHOTO_CHARS = 200_000;

type StatusFilter = 'all' | 'approved' | 'unapproved';

function label(value: string): string {
  if (LABELS[value]) return LABELS[value];
  const spaced = value.replace(/[-_]+/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : value;
}

function parseIngredients(text: string): string[] {
  return text.split(/[\n,]+/).map((part) => part.trim()).filter(Boolean);
}

function formatPrice(price: number | undefined): string {
  return price !== undefined && price > 0 ? `$${price.toFixed(2)}` : 'No price set';
}

/**
 * Downscale + re-encode a picked photo to a JPEG data URL that fits the
 * storage cap, stepping size then quality down (same approach as
 * CleaningMap / ChompRecords photo evidence).
 */
async function compressPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not read that photo. Try another one.'));
      image.src = url;
    });
    let smallest = '';
    for (const maxDimension of [1024, 768, 512]) {
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      // White backdrop so transparent PNGs don't turn black as JPEG.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.72, 0.55, 0.4]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (!smallest || dataUrl.length < smallest.length) smallest = dataUrl;
        if (dataUrl.length <= MAX_PHOTO_CHARS) return dataUrl;
      }
    }
    if (smallest && smallest.length <= MAX_PHOTO_CHARS) return smallest;
    throw new Error('That photo is too large to store on this device, even compressed. Try a closer crop.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function MenuSetup() {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const photoRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState<MenuItem[]>(() => loadMenu());
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [message, setMessage] = useState('');

  // Add / edit sheet.
  const [showSheet, setShowSheet] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formIngredients, setFormIngredients] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formCategory, setFormCategory] = useState('Mains');
  const [customCategory, setCustomCategory] = useState('');
  const [formPhoto, setFormPhoto] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [formAllergens, setFormAllergens] = useState<Allergen[]>([]);
  const [formMayContain, setFormMayContain] = useState<Allergen[]>([]);
  const [formDietary, setFormDietary] = useState<DietaryTag[]>([]);
  const [formKcal, setFormKcal] = useState('');
  const [formProtein, setFormProtein] = useState('');
  const [formCarbs, setFormCarbs] = useState('');
  const [formFat, setFormFat] = useState('');
  const [formNutritionApproved, setFormNutritionApproved] = useState(false);
  const [nutritionNotes, setNutritionNotes] = useState<string[]>([]);
  const [formRemovable, setFormRemovable] = useState('');
  const [formModifications, setFormModifications] = useState('');
  const [profileNotes, setProfileNotes] = useState<string[]>([]);
  const [profileDrafted, setProfileDrafted] = useState(false);
  const [formError, setFormError] = useState('');

  const persist = (next: MenuItem[]) => {
    setItems(next);
    saveMenu(next);
  };

  const approvedCount = items.filter((item) => item.approved).length;
  const unapprovedCount = items.length - approvedCount;

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const category of [...DEFAULT_CATEGORIES, ...items.map((item) => item.category)]) {
      const trimmed = category.trim();
      if (trimmed && !seen.has(trimmed.toLowerCase())) seen.set(trimmed.toLowerCase(), trimmed);
    }
    return [...seen.values()];
  }, [items]);

  const visibleGroups = useMemo(() => {
    const query = search.trim().toLowerCase();
    const visible = items.filter((item) => {
      if (statusFilter === 'approved' && !item.approved) return false;
      if (statusFilter === 'unapproved' && item.approved) return false;
      if (!query) return true;
      const haystack = [
        item.name, item.description, item.category,
        ...item.ingredients, ...item.allergens, ...item.dietary,
      ].join(' ').toLowerCase();
      return haystack.includes(query);
    });
    const groups = new Map<string, MenuItem[]>();
    for (const item of visible) {
      const category = item.category.trim() || 'Uncategorised';
      groups.set(category, [...(groups.get(category) ?? []), item]);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([category, groupItems]) => ({
        category,
        items: [...groupItems].sort((a, b) => a.name.localeCompare(b.name)),
      }));
  }, [items, search, statusFilter]);

  // Soft cross-checks between the dietary tags and allergens in the form.
  const profileWarnings = useMemo(() => {
    const warnings: string[] = [];
    const has = (allergen: Allergen) => formAllergens.includes(allergen);
    if (formDietary.includes('gluten-free') && has('gluten')) {
      warnings.push('tagged gluten-free but gluten is listed as an allergen');
    }
    if (formDietary.includes('dairy-free') && has('dairy')) {
      warnings.push('tagged dairy-free but dairy is listed as an allergen');
    }
    if (formDietary.includes('nut-free') && (has('tree-nut') || has('peanut'))) {
      warnings.push('tagged nut-free but nuts/peanuts are listed as allergens');
    }
    if (formDietary.includes('vegan') && (['dairy', 'egg', 'fish', 'shellfish'] as Allergen[]).some(has)) {
      warnings.push('tagged vegan but an animal-product allergen is listed');
    }
    if (formDietary.includes('vegetarian') && (['fish', 'shellfish'] as Allergen[]).some(has)) {
      warnings.push('tagged vegetarian but seafood is listed as an allergen');
    }
    return warnings;
  }, [formAllergens, formDietary]);

  /**
   * Re-draft allergens + dietary from name/description/ingredients.
   * inferProfile doesn't guess "may contain", so those stay as the manager
   * set them — minus anything now listed as definitely contained.
   */
  const draftProfile = (name: string, description: string, ingredientsText: string) => {
    const profile = inferProfile(name, description, parseIngredients(ingredientsText));
    setFormAllergens(profile.allergens);
    setFormDietary(profile.dietary);
    setFormMayContain((prev) => prev.filter((a) => !profile.allergens.includes(a)));
    setProfileNotes(profile.notes);
    setProfileDrafted(true);
  };

  const resetForm = () => {
    setEditId(null);
    setFormName('');
    setFormDescription('');
    setFormIngredients('');
    setFormPrice('');
    setFormCategory('Mains');
    setCustomCategory('');
    setFormPhoto('');
    setFormAllergens([]);
    setFormMayContain([]);
    setFormDietary([]);
    setFormKcal('');
    setFormProtein('');
    setFormCarbs('');
    setFormFat('');
    setFormNutritionApproved(false);
    setNutritionNotes([]);
    setFormRemovable('');
    setFormModifications('');
    setProfileNotes([]);
    setProfileDrafted(false);
    setFormError('');
    if (photoRef.current) photoRef.current.value = '';
  };

  const openAdd = () => {
    resetForm();
    setShowSheet(true);
  };

  const openEdit = (item: MenuItem) => {
    resetForm();
    setEditId(item.id);
    setFormName(item.name);
    setFormDescription(item.description);
    setFormIngredients(item.ingredients.join('\n'));
    setFormPrice(item.price !== undefined ? String(item.price) : '');
    const existing = categories.find((c) => c.toLowerCase() === item.category.trim().toLowerCase());
    if (existing) {
      setFormCategory(existing);
    } else if (item.category.trim()) {
      setFormCategory(CUSTOM_CATEGORY);
      setCustomCategory(item.category.trim());
    }
    setFormPhoto(item.photo ?? '');
    setFormAllergens([...item.allergens]);
    setFormMayContain([...item.mayContain]);
    setFormDietary([...item.dietary]);
    setFormKcal(item.nutrition?.kcal !== undefined ? String(item.nutrition.kcal) : '');
    setFormProtein(item.nutrition?.proteinG !== undefined ? String(item.nutrition.proteinG) : '');
    setFormCarbs(item.nutrition?.carbsG !== undefined ? String(item.nutrition.carbsG) : '');
    setFormFat(item.nutrition?.fatG !== undefined ? String(item.nutrition.fatG) : '');
    setFormNutritionApproved(item.nutrition?.approved === true);
    setFormRemovable((item.removableIngredients ?? []).join('\n'));
    setFormModifications((item.modifications ?? []).join('\n'));
    setShowSheet(true);
  };

  const closeSheet = () => {
    setShowSheet(false);
    resetForm();
  };

  const handlePhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoBusy(true);
    setFormError('');
    try {
      setFormPhoto(await compressPhoto(file));
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not read that photo. Try another one.');
    } finally {
      setPhotoBusy(false);
      if (photoRef.current) photoRef.current.value = '';
    }
  };

  const toggleIn = <T extends string>(list: T[], value: T): T[] =>
    list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];

  // An allergen can't be both "contains" and "may contain".
  const toggleAllergen = (allergen: Allergen) => {
    if (!formAllergens.includes(allergen)) {
      setFormMayContain(formMayContain.filter((a) => a !== allergen));
    }
    setFormAllergens(toggleIn(formAllergens, allergen));
  };

  const toggleMayContain = (allergen: Allergen) => {
    if (!formMayContain.includes(allergen)) {
      setFormAllergens(formAllergens.filter((a) => a !== allergen));
    }
    setFormMayContain(toggleIn(formMayContain, allergen));
  };

  /** Fill nutrition from the category/ingredient draft estimate. The
   *  owner must check/edit and tick approval before customers see it. */
  const draftNutrition = () => {
    const category = formCategory === CUSTOM_CATEGORY ? customCategory.trim() : formCategory;
    const estimate = estimateNutrition(
      formName, formDescription, parseIngredients(formIngredients), category || 'Menu',
    );
    setFormKcal(String(estimate.kcal));
    setFormProtein(String(estimate.proteinG));
    setFormCarbs(String(estimate.carbsG));
    setFormFat(String(estimate.fatG));
    setFormNutritionApproved(false);
    setNutritionNotes(estimate.notes);
  };

  /** Editing a nutrition value withdraws its customer approval. */
  const editNutritionValue = (setter: (v: string) => void) => (value: string) => {
    setter(value);
    setFormNutritionApproved(false);
  };

  const handleSubmit = () => {
    const name = formName.trim();
    if (!name) {
      setFormError('Give the item a name first.');
      return;
    }
    const category = formCategory === CUSTOM_CATEGORY ? customCategory.trim() : formCategory;
    if (!category) {
      setFormError('Enter a category, or pick one from the list.');
      return;
    }
    const price = formPrice.trim() === '' ? undefined : Number(formPrice);
    if (price !== undefined && (!Number.isFinite(price) || price < 0)) {
      setFormError('Price must be a number of $0 or more, or left blank.');
      return;
    }

    const nutritionNumber = (value: string, labelText: string): number | undefined | null => {
      if (value.trim() === '') return undefined;
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setFormError(`${labelText} must be a number of 0 or more, or left blank.`);
        return null;
      }
      return Math.round(parsed * 10) / 10;
    };
    const kcal = nutritionNumber(formKcal, 'Calories (kcal)');
    const proteinG = nutritionNumber(formProtein, 'Protein (g)');
    const carbsG = nutritionNumber(formCarbs, 'Carbs (g)');
    const fatG = nutritionNumber(formFat, 'Fat (g)');
    if (kcal === null || proteinG === null || carbsG === null || fatG === null) return;
    let nutrition: NutritionInfo | undefined;
    if ([kcal, proteinG, carbsG, fatG].some((v) => v !== undefined)) {
      // Key order matches menuAssistant sanitising so unchanged edits
      // do not look like changes.
      nutrition = { approved: formNutritionApproved };
      if (kcal !== undefined) nutrition.kcal = Math.round(kcal);
      if (proteinG !== undefined) nutrition.proteinG = proteinG;
      if (carbsG !== undefined) nutrition.carbsG = carbsG;
      if (fatG !== undefined) nutrition.fatG = fatG;
    }

    const fields = {
      name,
      description: formDescription.trim(),
      ingredients: parseIngredients(formIngredients),
      price: price === undefined ? undefined : Math.round(price * 100) / 100,
      category,
      photo: formPhoto || undefined,
      allergens: formAllergens,
      mayContain: formMayContain,
      dietary: formDietary,
      nutrition,
      removableIngredients: parseIngredients(formRemovable),
      modifications: formModifications.split(/\n+/).map((part) => part.trim()).filter(Boolean),
    };
    const updatedAt = new Date().toISOString();

    if (editId) {
      const original = items.find((item) => item.id === editId);
      // Any change to an approved item sends it back for re-approval, so
      // staff/customers never see an allergen profile nobody has checked.
      const changed = !original || (Object.keys(fields) as (keyof typeof fields)[]).some(
        (key) => JSON.stringify(fields[key]) !== JSON.stringify(original[key]),
      );
      persist(items.map((item) => (item.id === editId
        ? { ...item, ...fields, approved: changed ? false : item.approved, updatedAt }
        : item)));
      setMessage(changed
        ? `Saved “${name}”. It is not approved, so it is hidden from staff and customers until you approve it.`
        : `Saved “${name}”.`);
    } else {
      const entry: MenuItem = {
        id: crypto.randomUUID(), ...fields, approved: false, updatedAt,
      };
      persist([...items, entry]);
      setMessage(`Added “${name}”. It is not approved yet, so it is hidden from staff and customers.`);
    }
    closeSheet();
  };

  const toggleApproved = (item: MenuItem) => {
    if (!item.approved && item.ingredients.length === 0
      && !window.confirm(`“${item.name}” has no ingredients listed, so its allergen profile can't be checked. Approve it anyway?`)) {
      return;
    }
    persist(items.map((entry) => (entry.id === item.id
      ? { ...entry, approved: !entry.approved, updatedAt: new Date().toISOString() }
      : entry)));
    setMessage(item.approved
      ? `“${item.name}” is no longer approved and is hidden from staff and customers.`
      : `“${item.name}” approved — now visible to staff and customers.`);
  };

  const deleteItem = (item: MenuItem) => {
    // No recorder prop reaches this screen, so only audit when a PIN
    // session identifies the actor — never invent an identity.
    const signOff = pinSessionSignOff();
    deleteListItemWithUndo({
      label: item.name,
      id: item.id,
      getItems: () => loadMenu(),
      persist,
      onDelete: (removed) => {
        if (signOff) {
          appendAudit(signOff, 'menu', removed.id, 'delete', `Menu item deleted: ${removed.name}`);
        }
      },
      onUndo: (removed) => {
        if (signOff) {
          appendAudit(signOff, 'menu', removed.id, 'create', `Menu item restored (undo delete): ${removed.name}`);
        }
      },
    });
  };

  const loadDemo = () => {
    if (items.length > 0 && !window.confirm(
      `Load the demo menu? This replaces your current ${items.length} item${items.length === 1 ? '' : 's'}. Demo items come pre-approved, so they will be visible to staff and customers straight away.`,
    )) {
      return;
    }
    const seeded = seedDemoMenu();
    persist(seeded);
    setSearch('');
    setStatusFilter('all');
    setMessage(`Demo menu loaded — ${seeded.length} items, pre-approved and visible to staff and customers. Unapprove or delete any you don't want shown.`);
  };

  const loadMajestic = () => {
    if (items.length > 0 && !window.confirm(
      `Load the Majestic Whangaparaoa menu? This replaces your current ${items.length} item${items.length === 1 ? '' : 's'}. ` +
      'Ingredients and allergen profiles are drafted for you to check, so every item starts unapproved and hidden from staff and customers.',
    )) {
      return;
    }
    const seeded = seedMajesticMenu();
    persist(seeded);
    setSearch('');
    setStatusFilter('unapproved');
    setMessage(
      `Majestic menu loaded — ${seeded.length} items with prices. Check ingredients and allergen profiles, ` +
      'then approve items one by one or use Approve all. Until then they are hidden from staff and customers.',
    );
  };

  const approveAll = () => {
    if (unapprovedCount === 0) return;
    if (!window.confirm(
      `Approve all ${unapprovedCount} waiting item${unapprovedCount === 1 ? '' : 's'}? ` +
      'Only do this after checking ingredients and allergen profiles — approved items become visible to staff and customers in Ask Kaio. ' +
      'Nutrition values stay hidden until approved separately on each item.',
    )) {
      return;
    }
    const now = new Date().toISOString();
    persist(items.map((item) => (item.approved ? item : { ...item, approved: true, updatedAt: now })));
    setStatusFilter('all');
    setMessage(`All ${items.length} items approved — now visible to staff and customers in Ask Kaio.`);
  };

  const checkboxGrid = <T extends string>(
    legend: string,
    hint: string,
    options: T[],
    selected: T[],
    onToggle: (value: T) => void,
  ) => (
    <fieldset className="min-w-0">
      <legend className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>{legend}</legend>
      <p className="text-xs mt-0.5 mb-2" style={{ color: 'var(--text-muted)' }}>{hint}</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {options.map((option) => {
          const checked = selected.includes(option);
          return (
            <label
              key={option}
              className="check-row flex items-center gap-2 px-2.5 py-2.5 rounded-xl cursor-pointer transition-all active:scale-[0.97] min-w-0 min-h-[44px]"
              style={{
                background: checked ? 'var(--bg-alt)' : 'transparent',
                border: '1px solid',
                borderColor: checked ? 'var(--navy)' : 'var(--border)',
              }}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onToggle(option)}
                aria-label={`${legend}: ${label(option)}`}
                className="w-5 h-5 shrink-0"
                style={{ accentColor: 'var(--navy)' }}
              />
              <span className="text-[13px] sm:text-sm font-medium leading-tight min-w-0 break-words" style={{ color: 'var(--text)' }}>
                {label(option)}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );

  const chip = (value: string, variant: 'allergen' | 'mayContain' | 'dietary') => (
    <span
      key={`${variant}-${value}`}
      className="text-[11px] font-medium px-2 py-0.5 rounded-full break-words"
      style={variant === 'mayContain'
        ? { background: 'transparent', color: 'var(--text-muted)', border: '1.5px dashed var(--text-muted)' }
        : variant === 'dietary'
          ? { background: 'var(--kaio-primary-soft)', color: 'var(--kaio-primary-text)' }
          : { background: 'var(--bg-alt)', color: 'var(--navy)' }}
    >
      {label(value)}{variant === 'mayContain' ? ' (may contain)' : ''}
    </span>
  );

  const statusChips: { key: StatusFilter; text: string }[] = [
    { key: 'all', text: `All (${items.length})` },
    { key: 'approved', text: `Approved (${approvedCount})` },
    { key: 'unapproved', text: `Needs approval (${unapprovedCount})` },
  ];

  const editingApproved = editId !== null && items.find((item) => item.id === editId)?.approved;

  return (
    <section aria-label="Menu setup" className="space-y-4 content-area w-full min-w-0 max-w-full px-4">
      <div className="card rounded-2xl p-4 min-w-0">
        <div className="flex items-start gap-2 min-w-0">
          <UtensilsCrossed size={20} className="shrink-0 mt-0.5" style={{ color: 'var(--navy)' }} />
          <div className="flex-1 min-w-0">
            <h2 className="font-semibold break-words" style={{ color: 'var(--text)' }}>Menu setup</h2>
            <p className="text-sm mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
              Add items and their ingredients — Kaio drafts the allergen and dietary
              profile for you to check. Only approved items are shown to staff and customers.
            </p>
            <p className="text-sm mt-2 font-medium" style={{ color: 'var(--text)' }}>
              {approvedCount} approved · {unapprovedCount} waiting for approval
            </p>
          </div>
        </div>
        {unapprovedCount > 0 && (
          <p
            className="flex items-start gap-2 text-sm rounded-xl px-3 py-2.5 mt-3 break-words"
            style={{ background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' }}
          >
            <EyeOff size={16} className="shrink-0 mt-0.5" />
            {unapprovedCount} item{unapprovedCount === 1 ? ' is' : 's are'} not approved and
            {' '}{unapprovedCount === 1 ? 'is' : 'are'} hidden from staff and customers.
          </p>
        )}
        <div className="flex flex-wrap gap-3 mt-4">
          <button
            type="button"
            onClick={openAdd}
            className="btn-primary flex-1 min-w-[140px] min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"
          >
            <Plus size={16} /> Add menu item
          </button>
          <button
            type="button"
            onClick={loadDemo}
            className="btn-outline flex-1 min-w-[140px] min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"
          >
            <Sparkles size={16} /> Load demo menu
          </button>
          <button
            type="button"
            onClick={loadMajestic}
            className="btn-outline flex-1 min-w-[140px] min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"
          >
            <UtensilsCrossed size={16} /> Load Majestic menu
          </button>
          {unapprovedCount > 0 && (
            <button
              type="button"
              onClick={approveAll}
              className="btn-primary flex-1 min-w-[140px] min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"
            >
              <Check size={16} /> Approve all ({unapprovedCount})
            </button>
          )}
        </div>
      </div>

      <div aria-live="polite">
        {message && (
          <p className="text-sm rounded-xl px-3 py-2.5 break-words" style={{ background: 'var(--bg-alt)', color: 'var(--text)' }}>
            {message}
          </p>
        )}
      </div>

      {items.length > 0 && (
        <div className="space-y-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Search size={18} className="shrink-0" style={{ color: 'var(--text-faint)' }} />
            <label htmlFor={`${uid}-search`} className="sr-only">Search menu items</label>
            <input
              id={`${uid}-search`}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, category or ingredient"
              className="glass-input flex-1 min-w-0 min-h-[44px] px-4 py-3 rounded-xl text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by approval status">
            {statusChips.map((filterChip) => (
              <button
                key={filterChip.key}
                type="button"
                aria-pressed={statusFilter === filterChip.key}
                onClick={() => setStatusFilter(filterChip.key)}
                className="min-h-[44px] px-4 rounded-full text-sm font-semibold transition-all active:scale-[0.97]"
                style={statusFilter === filterChip.key
                  ? { background: 'var(--navy)', color: 'var(--btn-primary-text)' }
                  : { background: 'transparent', color: 'var(--text-muted)', border: '1px solid var(--border)' }}
              >
                {filterChip.text}
              </button>
            ))}
          </div>
        </div>
      )}

      {items.length === 0 && (
        <div className="card rounded-2xl p-8 text-center min-w-0">
          <UtensilsCrossed size={28} className="mx-auto" style={{ color: 'var(--text-faint)' }} />
          <p className="text-sm mt-3" style={{ color: 'var(--text-faint)' }}>No menu items yet</p>
          <p className="text-xs mt-1 break-words" style={{ color: 'var(--text-faint)' }}>
            Add your first item, load the Majestic menu, or load the demo menu to see how it works.
          </p>
        </div>
      )}

      {items.length > 0 && visibleGroups.length === 0 && (
        <div className="card rounded-2xl p-8 text-center min-w-0">
          <p className="text-sm break-words" style={{ color: 'var(--text-faint)' }}>
            No items match your search or filter.
          </p>
        </div>
      )}

      {visibleGroups.map((group) => (
        <div key={group.category} className="space-y-3 min-w-0">
          <h3 className="section-header text-xs font-semibold uppercase tracking-wider break-words" style={{ color: 'var(--text-muted)' }}>
            {group.category} ({group.items.length})
          </h3>
          {group.items.map((item) => (
            <article key={item.id} className="card rounded-2xl p-4 min-w-0">
              <div className="flex items-start gap-3 min-w-0">
                {item.photo ? (
                  <img src={item.photo} alt={`Photo of ${item.name}`} className="w-16 h-16 rounded-xl object-cover shrink-0" />
                ) : (
                  <div
                    aria-hidden="true"
                    className="w-16 h-16 rounded-xl shrink-0 flex items-center justify-center"
                    style={{ background: 'var(--bg-alt)', color: 'var(--text-faint)' }}
                  >
                    <UtensilsCrossed size={22} />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <h4 className="font-semibold break-words min-w-0" style={{ color: 'var(--text)' }}>{item.name}</h4>
                    {item.approved ? (
                      <span
                        className="text-[11px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1"
                        style={{ background: 'var(--kaio-success-bg)', color: 'var(--kaio-success-text)' }}
                      >
                        <Check size={12} /> Approved
                      </span>
                    ) : (
                      <span
                        className="text-[11px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1"
                        style={{ background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' }}
                      >
                        <EyeOff size={12} /> Not approved — hidden from staff &amp; customers
                      </span>
                    )}
                  </div>
                  <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>{formatPrice(item.price)}</p>
                  {item.description && (
                    <p className="text-sm mt-1 break-words" style={{ color: 'var(--text-muted)' }}>{item.description}</p>
                  )}
                  {item.ingredients.length > 0 && (
                    <p className="text-xs mt-1.5 break-words" style={{ color: 'var(--text-faint)' }}>
                      Ingredients: {item.ingredients.join(', ')}
                    </p>
                  )}
                  {item.nutrition && (
                    <p className="text-xs mt-1.5 break-words" style={{ color: 'var(--text-faint)' }}>
                      {item.nutrition.approved
                        ? `Approx. nutrition (shown to customers): ${formatNutrition(item.nutrition)}`
                        : `Nutrition draft (not shown to customers): ${formatNutrition(item.nutrition)}`}
                    </p>
                  )}
                  {(item.removableIngredients?.length ?? 0) > 0 && (
                    <p className="text-xs mt-1.5 break-words" style={{ color: 'var(--text-faint)' }}>
                      Can make without: {(item.removableIngredients ?? []).join(', ')}
                    </p>
                  )}
                  {(item.modifications?.length ?? 0) > 0 && (
                    <p className="text-xs mt-1.5 break-words" style={{ color: 'var(--text-faint)' }}>
                      Modifications: {(item.modifications ?? []).join('; ')}
                    </p>
                  )}
                  {(item.allergens.length > 0 || item.mayContain.length > 0 || item.dietary.length > 0) && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {item.allergens.map((a) => chip(a, 'allergen'))}
                      {item.mayContain.map((a) => chip(a, 'mayContain'))}
                      {item.dietary.map((d) => chip(d, 'dietary'))}
                    </div>
                  )}
                  {item.allergens.length === 0 && item.mayContain.length === 0 && (
                    <p className="text-xs mt-2" style={{ color: 'var(--text-faint)' }}>No allergens listed</p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-3 mt-4">
                <button
                  type="button"
                  onClick={() => toggleApproved(item)}
                  aria-label={item.approved ? `Unapprove ${item.name}` : `Approve ${item.name}`}
                  className={`${item.approved ? 'btn-outline' : 'btn-primary'} flex-1 min-w-[110px] min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2`}
                >
                  {item.approved ? <EyeOff size={15} /> : <Check size={15} />}
                  {item.approved ? 'Unapprove' : 'Approve'}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(item)}
                  aria-label={`Edit ${item.name}`}
                  className="btn-outline flex-1 min-w-[90px] min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"
                >
                  <Edit2 size={15} /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => deleteItem(item)}
                  aria-label={`Delete ${item.name}`}
                  className="flex-1 min-w-[90px] min-h-[44px] rounded-xl text-sm font-semibold text-white bg-red-500 active:scale-[0.97] transition-all flex items-center justify-center gap-2"
                >
                  <Trash2 size={15} /> Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      ))}

      {items.length > 0 && (
        <div className="card rounded-2xl p-3 sm:p-4 min-w-0">
          <h3
            className="section-header text-xs font-semibold uppercase tracking-wider mb-1 flex items-center gap-2"
            style={{ color: 'var(--text-muted)' }}
          >
            <Grid3X3 size={15} /> Allergen matrix
          </h3>
          <p className="text-xs mb-3 break-words" style={{ color: 'var(--text-faint)' }}>
            <Check size={12} className="inline" aria-hidden="true" /> contains · ~ may contain ·
            — not listed. Scroll sideways on a phone. Unapproved items are marked hidden.
          </p>
          <div className="table-scroll overflow-x-auto max-w-full">
            <table className="min-w-[640px] w-full text-xs" style={{ color: 'var(--text)' }}>
              <caption className="sr-only">Allergen matrix for all menu items, including unapproved items</caption>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="text-left py-2 pr-3 font-semibold sticky left-0 z-10"
                    style={{ background: 'var(--bg-card)', color: 'var(--text-muted)', minWidth: 'min(130px, 36vw)' }}
                  >
                    Item
                  </th>
                  {ALLERGEN_OPTIONS.map((allergen) => (
                    <th
                      key={allergen}
                      scope="col"
                      title={label(allergen)}
                      className="text-center py-2 px-1 font-semibold"
                      style={{ color: 'var(--text-muted)', minWidth: 40 }}
                    >
                      {label(allergen).slice(0, 4)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} style={{ borderTop: '1px solid var(--border)' }}>
                    <th
                      scope="row"
                      className="text-left py-2 pr-3 font-medium sticky left-0 z-10 break-words"
                      style={{ background: 'var(--bg-card)', maxWidth: 'min(150px, 40vw)' }}
                    >
                      {item.name}
                      {!item.approved && (
                        <span className="block text-[10px] font-semibold" style={{ color: 'var(--kaio-warning-text)' }}>
                          Hidden (not approved)
                        </span>
                      )}
                    </th>
                    {ALLERGEN_OPTIONS.map((allergen) => {
                      const contains = item.allergens.includes(allergen);
                      const mayContain = item.mayContain.includes(allergen);
                      return (
                        <td
                          key={allergen}
                          className="text-center py-2 px-1"
                          aria-label={`${item.name}: ${label(allergen)} ${contains ? 'contained' : mayContain ? 'may be contained' : 'not listed'}`}
                        >
                          {contains ? (
                            <Check size={14} className="mx-auto" style={{ color: '#22c55e' }} aria-hidden="true" />
                          ) : mayContain ? (
                            <span aria-hidden="true" style={{ color: 'var(--gold)' }}>~</span>
                          ) : (
                            <span aria-hidden="true" style={{ color: 'var(--text-faint)' }}>—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showSheet && (
        <>
          <div className="sheet-overlay" onClick={closeSheet} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={editId ? 'Edit menu item' : 'Add menu item'}>
            <div className="sheet-handle" />
            <form
              className="p-4 sm:p-5 space-y-4 max-h-[calc(92dvh-2.5rem)] overflow-y-auto overscroll-contain min-w-0"
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmit();
              }}
            >
              <h3 className="text-lg font-semibold" style={{ color: 'var(--text)' }}>
                {editId ? 'Edit menu item' : 'Add menu item'}
              </h3>
              {editingApproved && (
                <p
                  className="flex items-start gap-2 text-sm rounded-xl px-3 py-2.5 break-words"
                  style={{ background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' }}
                >
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  This item is approved. Saving changes will return it to unapproved —
                  hidden from staff and customers — until you approve it again.
                </p>
              )}

              <div>
                <label htmlFor={`${uid}-name`} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Name *
                </label>
                <input
                  id={`${uid}-name`}
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Caesar Salad"
                  autoComplete="off"
                  className="glass-input w-full min-h-[44px] px-4 py-3 rounded-xl text-sm"
                />
              </div>

              <div>
                <label htmlFor={`${uid}-description`} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Description
                </label>
                <textarea
                  id={`${uid}-description`}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="What customers read on the menu"
                  rows={2}
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor={`${uid}-category`} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Category
                  </label>
                  <select
                    id={`${uid}-category`}
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="glass-input w-full min-h-[44px] px-4 py-3 rounded-xl text-sm"
                  >
                    {categories.map((category) => (
                      <option key={category} value={category}>{category}</option>
                    ))}
                    <option value={CUSTOM_CATEGORY}>Custom category…</option>
                  </select>
                  {formCategory === CUSTOM_CATEGORY && (
                    <>
                      <label htmlFor={`${uid}-custom-category`} className="block text-sm font-medium mt-3 mb-1" style={{ color: 'var(--text-secondary)' }}>
                        Custom category *
                      </label>
                      <input
                        id={`${uid}-custom-category`}
                        type="text"
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value)}
                        placeholder="e.g. Chef's specials"
                        autoComplete="off"
                        className="glass-input w-full min-h-[44px] px-4 py-3 rounded-xl text-sm"
                      />
                    </>
                  )}
                </div>
                <div>
                  <label htmlFor={`${uid}-price`} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Price ($)
                  </label>
                  <input
                    id={`${uid}-price`}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    placeholder="e.g. 18.50"
                    className="glass-input w-full min-h-[44px] px-4 py-3 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div>
                <span className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Photo</span>
                {formPhoto ? (
                  <div className="relative min-w-0 max-w-full">
                    <img
                      src={formPhoto}
                      alt={formName ? `Photo of ${formName}` : 'Menu item photo'}
                      className="w-full max-w-xs rounded-xl object-cover"
                      style={{ aspectRatio: '4 / 3' }}
                    />
                    <button
                      type="button"
                      aria-label="Remove photo"
                      onClick={() => setFormPhoto('')}
                      className="absolute top-2 right-2 w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center rounded-xl"
                      style={{ background: 'var(--bg-card)', color: 'var(--text)' }}
                    >
                      <X size={18} className="shrink-0" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={photoBusy}
                    onClick={() => photoRef.current?.click()}
                    className="btn-outline w-full min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"
                  >
                    <Camera size={16} /> {photoBusy ? 'Compressing photo…' : 'Add photo'}
                  </button>
                )}
                <input
                  ref={photoRef}
                  type="file"
                  accept="image/*"
                  hidden
                  aria-label="Upload menu item photo"
                  onChange={(e) => void handlePhoto(e.target.files?.[0])}
                />
                <p className="text-xs mt-1" style={{ color: 'var(--text-faint)' }}>
                  Photos are compressed on this device before saving.
                </p>
              </div>

              <div>
                <label htmlFor={`${uid}-ingredients`} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Ingredients
                </label>
                <textarea
                  id={`${uid}-ingredients`}
                  value={formIngredients}
                  onChange={(e) => {
                    setFormIngredients(e.target.value);
                    draftProfile(formName, formDescription, e.target.value);
                  }}
                  placeholder={'One per line, or comma separated\ne.g. chicken, cos lettuce, parmesan, egg, croutons'}
                  rows={4}
                  className="glass-input w-full px-4 py-3 rounded-xl text-sm resize-none"
                />
                <p className="text-xs mt-1 break-words" style={{ color: 'var(--text-faint)' }}>
                  Changing the ingredients re-drafts the allergen and dietary profile below.
                </p>
              </div>

              <div
                className="rounded-2xl p-3 sm:p-4 space-y-4 min-w-0"
                style={{ background: 'var(--bg-alt)', border: '1px solid var(--border)' }}
              >
                <div>
                  <h4 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text)' }}>
                    <Sparkles size={15} style={{ color: 'var(--navy)' }} />
                    {profileDrafted ? 'Drafted profile — check and edit' : 'Allergen & dietary profile'}
                  </h4>
                  <p className="text-xs mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
                    {profileDrafted
                      ? `Drafted from the name, description and ingredients: contains ${
                          formAllergens.map(label).join(', ') || 'no allergens'
                        }; dietary ${formDietary.map(label).join(', ') || 'none'}. ` +
                        'This is a draft only — correct it below before approving. ' +
                        '“May contain” is never drafted; set it yourself.'
                      : 'Saved profile. Edit the ingredients to re-draft it, or adjust the checkboxes directly.'}
                  </p>
                  {profileNotes.map((note) => (
                    <p key={note} className="text-xs mt-1 break-words" style={{ color: 'var(--text-muted)' }}>{note}</p>
                  ))}
                  {profileWarnings.length > 0 && (
                    <p
                      className="flex items-start gap-2 text-sm rounded-xl px-3 py-2.5 mt-2 break-words"
                      style={{ background: 'var(--kaio-warning-bg)', color: 'var(--kaio-warning-text)' }}
                      role="alert"
                    >
                      <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                      Check: this item is {profileWarnings.join('; and ')}.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => draftProfile(formName, formDescription, formIngredients)}
                    className="btn-outline min-h-[44px] px-4 rounded-xl text-sm flex items-center justify-center gap-2 mt-3"
                  >
                    <RefreshCw size={15} /> Re-draft from name, description &amp; ingredients
                  </button>
                </div>

                {checkboxGrid('Contains', 'Allergens definitely in this item.', ALLERGEN_OPTIONS, formAllergens, toggleAllergen)}
                {checkboxGrid('May contain', 'Possible traces from shared equipment or suppliers. Set by you — never drafted.', ALLERGEN_OPTIONS, formMayContain, toggleMayContain)}
                {checkboxGrid('Dietary', 'Tags shown to staff and customers once approved.', DIETARY_OPTIONS, formDietary, (tag) => setFormDietary(toggleIn(formDietary, tag)))}
              </div>

              <div
                className="rounded-2xl p-3 sm:p-4 space-y-4 min-w-0"
                style={{ background: 'var(--bg-alt)', border: '1px solid var(--border)' }}
              >
                <div>
                  <h4 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                    Nutrition &amp; modifications
                  </h4>
                  <p className="text-xs mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
                    Nutrition is only shown to customers when you approve it below.
                    Draft an estimate from the category and ingredients, check or
                    edit the values, then approve. Editing a value withdraws approval.
                  </p>
                  <button
                    type="button"
                    onClick={draftNutrition}
                    className="btn-outline min-h-[44px] px-4 rounded-xl text-sm flex items-center justify-center gap-2 mt-3"
                  >
                    <Sparkles size={15} /> Draft nutrition estimate
                  </button>
                  {nutritionNotes.map((note) => (
                    <p key={note} className="text-xs mt-2 break-words" style={{ color: 'var(--text-muted)' }}>{note}</p>
                  ))}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {([
                    ['Calories (kcal)', formKcal, editNutritionValue(setFormKcal), 'e.g. 450'],
                    ['Protein (g)', formProtein, editNutritionValue(setFormProtein), 'e.g. 20'],
                    ['Carbs (g)', formCarbs, editNutritionValue(setFormCarbs), 'e.g. 50'],
                    ['Fat (g)', formFat, editNutritionValue(setFormFat), 'e.g. 15'],
                  ] as Array<[string, string, (v: string) => void, string]>).map(([labelText, value, onChange, placeholder]) => (
                    <div key={labelText} className="min-w-0">
                      <label htmlFor={`${uid}-nutrition-${labelText}`} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                        {labelText}
                      </label>
                      <input
                        id={`${uid}-nutrition-${labelText}`}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        placeholder={placeholder}
                        className="glass-input w-full min-w-0 min-h-[44px] px-3 py-3 rounded-xl text-sm"
                      />
                    </div>
                  ))}
                </div>

                <label
                  className="check-row flex items-start gap-2 px-3 py-3 rounded-xl cursor-pointer min-h-[44px]"
                  style={{
                    background: formNutritionApproved ? 'var(--bg-alt)' : 'transparent',
                    border: '1px solid',
                    borderColor: formNutritionApproved ? 'var(--navy)' : 'var(--border)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={formNutritionApproved}
                    onChange={(e) => setFormNutritionApproved(e.target.checked)}
                    aria-label="Show nutrition to customers (owner approved)"
                    className="w-5 h-5 shrink-0 mt-0.5"
                    style={{ accentColor: 'var(--navy)' }}
                  />
                  <span className="text-sm min-w-0 break-words" style={{ color: 'var(--text)' }}>
                    Show nutrition to customers (I have checked and approve these values)
                  </span>
                </label>

                <div>
                  <label htmlFor={`${uid}-removable`} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Can make without (removable ingredients)
                  </label>
                  <textarea
                    id={`${uid}-removable`}
                    value={formRemovable}
                    onChange={(e) => setFormRemovable(e.target.value)}
                    placeholder={'One per line, or comma separated\ne.g. mayo, tomato, cheese'}
                    rows={3}
                    className="glass-input w-full px-4 py-3 rounded-xl text-sm resize-none"
                  />
                  <p className="text-xs mt-1 break-words" style={{ color: 'var(--text-faint)' }}>
                    Ask Kaio answers “can you make it without X?” from this list.
                    Removing an ingredient does not guarantee the item is allergen-free.
                  </p>
                  <button
                    type="button"
                    onClick={() => setFormRemovable(parseIngredients(formIngredients).join('\n'))}
                    className="btn-outline min-h-[44px] px-4 rounded-xl text-sm flex items-center justify-center gap-2 mt-2"
                  >
                    <RefreshCw size={15} /> Start from ingredients list
                  </button>
                </div>

                <div>
                  <label htmlFor={`${uid}-modifications`} className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Modifications
                  </label>
                  <textarea
                    id={`${uid}-modifications`}
                    value={formModifications}
                    onChange={(e) => setFormModifications(e.target.value)}
                    placeholder={'One per line\ne.g. swap milk for oat milk\nmake it mild'}
                    rows={3}
                    className="glass-input w-full px-4 py-3 rounded-xl text-sm resize-none"
                  />
                </div>
              </div>

              {formError && (
                <p
                  className="text-sm rounded-xl px-3 py-2.5 break-words"
                  style={{ background: 'var(--kaio-danger-bg)', color: 'var(--kaio-danger-text)' }}
                  role="alert"
                >
                  {formError}
                </p>
              )}

              <div className="flex gap-3 pt-2 pb-1 sticky bottom-0" style={{ background: 'var(--bg-sheet)' }}>
                <button type="button" onClick={closeSheet} className="btn-outline flex-1 min-h-[44px] rounded-xl text-sm">
                  Cancel
                </button>
                <button type="submit" className="btn-primary flex-1 min-h-[44px] rounded-xl text-sm">
                  {editId ? 'Save changes' : 'Add item'}
                </button>
              </div>
            </form>
          </div>
        </>
      )}
    </section>
  );
}

export default MenuSetup;
