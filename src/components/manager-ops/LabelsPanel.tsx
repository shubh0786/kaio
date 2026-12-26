import { useMemo, useState } from 'react';
import { Printer, Tag, Trash2, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { InputField, SelectField } from '../ui/InputField';
import { toast } from '../../lib/toast';
import {
  MAX_LABEL_COPIES, OPS_KEYS, buildLabels, formatDateLabel, labelStatus, labelUseBy,
  sanitizeLabels, todayKey, validateLabelInput, type DateLabel, type LabelInput, type LabelKind,
} from '../../lib/managerOps';
import { EmptyNote, FormError, PanelCard, StaffNameInput } from './shared';
import { actorName, opsAudit, parseNum, useOpsList } from './opsShared';

export default function LabelsPanel({ recorder, staffNames }: { recorder: string; staffNames: string[] }) {
  const { items: labels, persist, itemsRef } = useOpsList(OPS_KEYS.labels, sanitizeLabels);
  const [kind, setKind] = useState<LabelKind>('prep');
  const [item, setItem] = useState('');
  const [prepDate, setPrepDate] = useState(todayKey());
  const [shelfLife, setShelfLife] = useState('3');
  const [useByOverride, setUseByOverride] = useState('');
  const [staffName, setStaffName] = useState(() => actorName(recorder));
  const [copies, setCopies] = useState('1');
  const [error, setError] = useState('');

  const today = todayKey();
  const input: LabelInput = useMemo(() => ({
    kind,
    item,
    prepDate,
    shelfLifeDays: parseNum(shelfLife) ?? -1,
    useByDate: useByOverride || undefined,
    staffName,
    copies: parseNum(copies) ?? 0,
  }), [kind, item, prepDate, shelfLife, useByOverride, staffName, copies]);
  const previewUseBy = validateLabelInput({ ...input, item: input.item || 'x' }) === null
    ? labelUseBy(input)
    : null;

  const addLabels = () => {
    const invalid = validateLabelInput(input);
    if (invalid) { setError(invalid); return; }
    setError('');
    const fresh = buildLabels(input, new Date().toISOString());
    persist([...itemsRef.current, ...fresh]);
    opsAudit(recorder, 'create', fresh[0].id,
      `Date labels made: ${fresh.length} × ${fresh[0].item} (${kind}, use by ${formatDateLabel(fresh[0].useByDate)})`);
    toast.success(`${fresh.length} label${fresh.length === 1 ? '' : 's'} added to the sheet`);
    setItem('');
  };

  const removeLabel = (label: DateLabel) => {
    persist(itemsRef.current.filter((l) => l.id !== label.id));
  };

  const clearSheet = () => {
    persist([]);
    toast.success('Label sheet cleared');
  };

  const printSheet = () => {
    if (!labels.length) return;
    opsAudit(recorder, 'complete', 'label-sheet', `Date labels printed: ${labels.length} label${labels.length === 1 ? '' : 's'}`);
    window.print();
  };

  return (
    <div className="space-y-4 min-w-0">
      <PanelCard title="Date labels — prep & expiry">
        <p className="text-sm mb-3 break-words" style={{ color: 'var(--text-muted)' }}>
          Build a sheet of labels, then print it and cut along the dashed lines.
          Use-by is worked out from the shelf life, or set it yourself.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
          <SelectField label="Label type" value={kind}
            options={[
              { value: 'prep', label: 'Prep label' },
              { value: 'expiry', label: 'Expiry / opened label' },
            ]}
            onChange={(e) => setKind(e.target.value as LabelKind)} />
          <InputField label="Item" value={item} placeholder="Aioli, opened cream…"
            onChange={(e) => setItem(e.target.value)} />
          <InputField label={kind === 'prep' ? 'Prep date' : 'Opened date'} type="date" value={prepDate}
            onChange={(e) => setPrepDate(e.target.value)} />
          <InputField label="Shelf life (days)" type="number" inputMode="numeric" min="0" step="1" value={shelfLife}
            helper={previewUseBy && !useByOverride ? `Use by ${formatDateLabel(previewUseBy)}` : undefined}
            onChange={(e) => setShelfLife(e.target.value)} />
          <InputField label="Use-by date (optional override)" type="date" value={useByOverride}
            helper={useByOverride ? 'Overrides the shelf life' : undefined}
            onChange={(e) => setUseByOverride(e.target.value)} />
          <StaffNameInput label="Staff" value={staffName} staffNames={staffNames} onChange={setStaffName} />
          <InputField label={`Copies (max ${MAX_LABEL_COPIES})`} type="number" inputMode="numeric" min="1"
            max={MAX_LABEL_COPIES} step="1" value={copies}
            onChange={(e) => setCopies(e.target.value)} />
        </div>
        <div className="mt-3 space-y-3">
          <FormError error={error} />
          <Button icon={Tag} onClick={addLabels}>Add to sheet</Button>
        </div>
      </PanelCard>

      <PanelCard
        title={`Label sheet (${labels.length})`}
        action={labels.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" icon={Trash2} onClick={clearSheet}>Clear</Button>
            <Button icon={Printer} onClick={printSheet}>Print labels</Button>
          </div>
        ) : undefined}
      >
        {labels.length === 0 ? (
          <EmptyNote>No labels on the sheet yet. Add some above — they stay here until you clear the sheet, so you can reprint.</EmptyNote>
        ) : (
          <div className="ops-print-area">
            <div className="ops-label-sheet">
              {labels.map((label) => {
                const status = labelStatus(label, today);
                return (
                  <article key={label.id}
                    className={`ops-label${status === 'expired' ? ' ops-label-expired' : status === 'use-today' ? ' ops-label-today' : ''}`}>
                    <button type="button" className="ops-label-remove no-print"
                      aria-label={`Remove ${label.item} label`} onClick={() => removeLabel(label)}>
                      <X size={16} />
                    </button>
                    <p className="ops-label-kind">{label.kind === 'prep' ? 'Prep' : 'Opened'}</p>
                    <p className="ops-label-item">{label.item}</p>
                    <dl>
                      <div className="ops-label-row">
                        <dt>{label.kind === 'prep' ? 'Prepped' : 'Opened'}</dt>
                        <dd>{formatDateLabel(label.prepDate)}</dd>
                      </div>
                      <div className="ops-label-row ops-label-useby">
                        <dt>Use by</dt>
                        <dd>{formatDateLabel(label.useByDate)}{status === 'expired' ? ' — expired' : status === 'use-today' ? ' — today' : ''}</dd>
                      </div>
                      {label.staffName && (
                        <div className="ops-label-row">
                          <dt>Staff</dt>
                          <dd>{label.staffName}</dd>
                        </div>
                      )}
                    </dl>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </PanelCard>
    </div>
  );
}
