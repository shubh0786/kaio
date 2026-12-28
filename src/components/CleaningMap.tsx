import { useEffect, useState } from 'react';
import { Camera, Check, Sparkles, X } from 'lucide-react';
import {
  areaStatus,
  CLEANING_AREAS,
  cleaningMapSummary,
  lastDoneLabel,
  loadCleaningMap,
  MAX_CLEANING_PHOTO_CHARS,
  recordCleaning,
  type CleaningArea,
  type CleaningAreaStatus,
  type CleaningMapState,
  type CleaningRecord,
} from '../lib/cleaningMap';
import {
  cafeHero,
  displayPhoto,
  freezerPhoto,
  fridgePhoto,
  type KaioPhoto,
} from '../lib/kaioPhotos';
import { appendAudit } from '../lib/auditTrail';
import { pinSessionSignOff, unsignedSignOff } from '../lib/pinAuth';
import StatusBadge, { type BadgeStatus } from './StatusBadge';
import { useSheetA11y } from './useSheetA11y';

/**
 * Visual cleaning photo map: one photo card per area, heat-coloured by
 * cleaning status (green done / amber due / red overdue — see
 * lib/cleaningMap for the thresholds). Tapping a card marks the area
 * done; high-risk areas first prompt for before/after photo evidence
 * (compressed on-device, only the latest pair is kept). The card photo
 * is the latest "after" shot when there is one, otherwise the matching
 * stock café photo from lib/kaioPhotos.
 */

const AREA_PHOTOS: Record<string, KaioPhoto> = {
  'grill-hobs': cafeHero,
  benches: displayPhoto,
  fridges: fridgePhoto,
  floors: cafeHero,
  toilets: displayPhoto,
  bins: cafeHero,
  'coffee-machine': displayPhoto,
  storage: freezerPhoto,
};

const HEAT: Record<CleaningAreaStatus, { border: string; badge: BadgeStatus; label: string }> = {
  done: { border: '#16a34a', badge: 'completed', label: 'Done' },
  due: { border: '#d97706', badge: 'due', label: 'Due' },
  overdue: { border: '#dc2626', badge: 'overdue', label: 'Overdue' },
};

const RISK_LABEL: Record<CleaningArea['risk'], string> = {
  high: 'High risk',
  medium: 'Medium risk',
  low: 'Low risk',
};

/**
 * Downscale + re-encode a picked photo to a JPEG data URL that fits the
 * storage cap, stepping size then quality down (same approach as
 * ChompRecords' photo evidence, with a hard cap on the result).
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
        if (dataUrl.length <= MAX_CLEANING_PHOTO_CHARS) return dataUrl;
      }
    }
    if (smallest && smallest.length <= MAX_CLEANING_PHOTO_CHARS) return smallest;
    throw new Error('That photo is too large to store on this device, even compressed. Try a closer crop.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

type PhotoSlot = 'before' | 'after';

export default function CleaningMap({
  recorder,
  onRecorded,
}: {
  recorder: string;
  onRecorded?: (area: CleaningArea, record: CleaningRecord) => void;
}) {
  const [state, setState] = useState<CleaningMapState>(() => loadCleaningMap());
  const [now, setNow] = useState(() => new Date());
  const [message, setMessage] = useState('');
  // High-risk photo prompt sheet.
  const [promptArea, setPromptArea] = useState<CleaningArea | null>(null);
  const sheetProps = useSheetA11y(promptArea !== null, () => setPromptArea(null));
  const [beforePhoto, setBeforePhoto] = useState('');
  const [afterPhoto, setAfterPhoto] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [busySlot, setBusySlot] = useState<PhotoSlot | null>(null);

  // Heat colours age with the clock, not just with taps.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const summary = cleaningMapSummary(state, now);

  const markDone = (area: CleaningArea, photos: { beforePhoto?: string; afterPhoto?: string } = {}) => {
    const result = recordCleaning(area.id, { by: recorder, ...photos });
    if (!result.saved) {
      setState(loadCleaningMap());
      setMessage(`Could not save ${area.label} on this device — storage may be full. Free up space and try again.`);
      return false;
    }
    appendAudit(
      pinSessionSignOff() ?? unsignedSignOff(recorder),
      'cleaning',
      `cleaning-map-${area.id}`,
      'complete',
      `Cleaning map: ${area.label} marked done${recorder ? ` by ${recorder}` : ''}` +
        `${result.record.beforePhoto ? ' (before photo)' : ''}` +
        `${result.record.afterPhoto ? ' (after photo)' : ''}`,
    );
    setState(loadCleaningMap());
    setNow(new Date());
    setMessage(
      result.droppedPhotos.length > 0
        ? `${area.label} marked done, but the ${result.droppedPhotos.join(' and ')} photo was too large to store.`
        : '',
    );
    onRecorded?.(area, result.record);
    return true;
  };

  const handleTap = (area: CleaningArea) => {
    if (area.risk === 'high') {
      setBeforePhoto('');
      setAfterPhoto('');
      setPhotoError('');
      setPromptArea(area);
    } else {
      markDone(area);
    }
  };

  const handlePhoto = async (slot: PhotoSlot, file: File | undefined) => {
    if (!file) return;
    setBusySlot(slot);
    setPhotoError('');
    try {
      const dataUrl = await compressPhoto(file);
      if (slot === 'before') setBeforePhoto(dataUrl);
      else setAfterPhoto(dataUrl);
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'Could not read that photo. Try another one.');
    } finally {
      setBusySlot(null);
    }
  };

  const photoInput = (slot: PhotoSlot, label: string, value: string, setValue: (v: string) => void) => (
    <div className="flex-1 min-w-0">
      <span className="block text-sm font-medium mb-1 break-words leading-snug" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </span>
      {value ? (
        <div className="relative min-w-0 max-w-full">
          <img src={value} alt={`${label} cleaning evidence`} className="w-full rounded-xl object-cover" style={{ aspectRatio: '4 / 3' }} />
          <button
            type="button"
            aria-label={`Remove ${label.toLowerCase()} photo`}
            onClick={() => setValue('')}
            className="absolute top-2 right-2 w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center rounded-xl"
            style={{ background: 'var(--bg-card)', color: 'var(--text)' }}
          >
            <X size={18} className="shrink-0" />
          </button>
        </div>
      ) : (
        <label
          className="btn-outline w-full min-w-0 max-w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer px-2 text-center whitespace-normal break-words leading-tight [&>svg]:shrink-0"
          style={{ aspectRatio: '4 / 3' }}
        >
          <Camera size={16} />
          {busySlot === slot ? 'Compressing…' : `Add ${label.toLowerCase()} photo`}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            aria-label={`${label} photo`}
            onChange={(e) => {
              void handlePhoto(slot, e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      )}
    </div>
  );

  return (
    <section aria-label="Cleaning photo map" className="space-y-4 content-area w-full min-w-0 max-w-full px-4">
      <div className="card rounded-2xl p-4 min-w-0 max-w-full">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles size={18} className="shrink-0" style={{ color: 'var(--navy)' }} />
          <p className="font-semibold flex-1 min-w-0 break-words leading-snug" style={{ color: 'var(--text)' }}>
            {summary.done} of {summary.total} areas done
            {summary.overdue > 0 && ` · ${summary.overdue} overdue`}
            {summary.due > 0 && ` · ${summary.due} due`}
          </p>
        </div>
        <p className="text-sm mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
          Tap an area to mark it cleaned. High-risk areas ask for before/after photos first.
        </p>
        <div className="flex flex-wrap gap-3 mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
          {(Object.keys(HEAT) as CleaningAreaStatus[]).map((status) => (
            <span key={status} className="flex items-center gap-1.5 min-w-0 break-words">
              <span
                aria-hidden="true"
                className="inline-block w-3 h-3 shrink-0 rounded-full"
                style={{ background: HEAT[status].border }}
              />
              {HEAT[status].label}
            </span>
          ))}
        </div>
      </div>

      {message && (
        <p role="status" className="text-sm rounded-2xl p-3 min-w-0 break-words" style={{ color: '#b45309', background: 'rgba(245, 158, 11, 0.1)' }}>
          {message}
        </p>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 min-w-0">
        {CLEANING_AREAS.map((area) => {
          const record = state[area.id];
          const status = areaStatus(area, record?.lastDoneISO, now);
          const heat = HEAT[status];
          const photo = AREA_PHOTOS[area.id] ?? cafeHero;
          return (
            <article
              key={area.id}
              onClick={() => handleTap(area)}
              className="card rounded-2xl overflow-hidden cursor-pointer active:scale-[0.99] transition-all min-w-0 max-w-full"
              style={{ border: `2px solid ${heat.border}` }}
              aria-label={`${area.label}: ${heat.label}. ${lastDoneLabel(record, now)}`}
            >
              <div className="relative min-w-0 max-w-full" style={{ aspectRatio: '4 / 3' }}>
                <img
                  src={record?.afterPhoto ?? photo.src}
                  alt={record?.afterPhoto ? `${area.label} after cleaning` : photo.alt}
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div
                  className="absolute inset-0"
                  style={{ background: 'linear-gradient(180deg, transparent 55%, rgba(6, 42, 52, 0.55))' }}
                />
                <span className="absolute top-2 right-2 max-w-[calc(100%-1rem)]">
                  <StatusBadge status={heat.badge} label={heat.label} className="max-w-full whitespace-normal! text-center leading-tight" />
                </span>
                <p className="absolute bottom-2 left-3 right-3 font-semibold text-white text-sm leading-tight break-words">
                  {area.label}
                </p>
              </div>
              <div className="p-3 space-y-2 min-w-0">
                <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold min-w-0">
                  <span
                    className="rounded-full px-2 py-0.5 max-w-full break-words text-center leading-tight"
                    style={
                      area.risk === 'high'
                        ? { background: 'rgba(220, 38, 38, 0.1)', color: '#dc2626' }
                        : area.risk === 'medium'
                          ? { background: 'rgba(245, 158, 11, 0.12)', color: '#b45309' }
                          : { background: 'rgba(var(--accent-rgb), 0.1)', color: 'var(--navy)' }
                    }
                  >
                    {RISK_LABEL[area.risk]}
                  </span>
                  <span className="rounded-full px-2 py-0.5 max-w-full break-words text-center leading-tight" style={{ background: 'var(--bg-alt)', color: 'var(--text-muted)' }}>
                    {area.frequency === 'daily' ? 'Daily' : 'Weekly'}
                  </span>
                </div>
                <p className="text-xs break-words leading-snug" style={{ color: 'var(--text-muted)' }}>
                  {record ? `Last done ${lastDoneLabel(record, now)}` : 'Never cleaned'}
                </p>
                {record?.beforePhoto && record?.afterPhoto && (
                  <div className="flex gap-2 min-w-0">
                    {(['beforePhoto', 'afterPhoto'] as const).map((key) => (
                      <figure key={key} className="flex-1 min-w-0">
                        <img
                          src={record[key]}
                          alt={`${area.label} ${key === 'beforePhoto' ? 'before' : 'after'} cleaning`}
                          loading="lazy"
                          className="w-full rounded-lg object-cover"
                          style={{ aspectRatio: '4 / 3' }}
                        />
                        <figcaption className="text-[11px] text-center mt-0.5 break-words leading-tight" style={{ color: 'var(--text-faint)' }}>
                          {key === 'beforePhoto' ? 'Before' : 'After'}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTap(area);
                  }}
                  className="btn-primary w-full min-w-0 max-w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 px-2 text-center whitespace-normal break-words leading-tight [&>svg]:shrink-0"
                >
                  {area.risk === 'high' ? <Camera size={16} className="shrink-0" /> : <Check size={16} className="shrink-0" />}
                  {area.risk === 'high'
                    ? 'Photos + mark done'
                    : status === 'done'
                      ? 'Mark done again'
                      : 'Mark done'}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {promptArea && (
        <>
          <div className="sheet-overlay" onClick={() => setPromptArea(null)} aria-hidden />
          <div className="sheet max-w-full" {...sheetProps} aria-label={`Clean ${promptArea.label}`}>
            <div className="sheet-handle" />
            <div className="p-5 space-y-4 min-w-0">
              <div className="min-w-0">
                <h3 className="text-lg font-semibold break-words leading-snug" style={{ color: 'var(--text)' }}>
                  {promptArea.label}
                </h3>
                <p className="text-sm mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
                  High-risk area — add before/after photos as evidence. {promptArea.hint}.
                  {recorder ? ` Recording as ${recorder}.` : ''}
                </p>
                <p className="text-xs mt-1 break-words" style={{ color: 'var(--text-faint)' }}>
                  Photos are compressed and stored on this device only; only the latest pair is kept.
                </p>
              </div>
              <div className="flex gap-3 min-w-0">
                {photoInput('before', 'Before', beforePhoto, setBeforePhoto)}
                {photoInput('after', 'After', afterPhoto, setAfterPhoto)}
              </div>
              {photoError && (
                <p role="alert" className="text-sm break-words [overflow-wrap:anywhere]" style={{ color: '#dc2626' }}>
                  {photoError}
                </p>
              )}
              <div className="flex flex-col min-[430px]:flex-row gap-3 pt-2 min-w-0">
                <button onClick={() => setPromptArea(null)} className="btn-outline flex-1 min-w-0 max-w-full py-3 min-h-[44px] rounded-xl text-sm whitespace-normal break-words leading-tight">
                  Cancel
                </button>
                <button
                  disabled={busySlot !== null}
                  onClick={() => {
                    if (
                      markDone(promptArea, {
                        ...(beforePhoto ? { beforePhoto } : {}),
                        ...(afterPhoto ? { afterPhoto } : {}),
                      })
                    ) {
                      setPromptArea(null);
                    }
                  }}
                  className="btn-primary flex-1 min-w-0 max-w-full py-3 min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 text-center whitespace-normal break-words leading-tight [&>svg]:shrink-0"
                >
                  <Check size={16} className="shrink-0" />
                  {beforePhoto || afterPhoto ? 'Mark done' : 'Mark done without photos'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
