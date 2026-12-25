import type { LucideIcon } from 'lucide-react';
import {
  Inbox,
  Thermometer,
  ShieldCheck,
  ClipboardCheck,
  ListChecks,
  BarChart3,
  TrendingUp,
} from 'lucide-react';
import { EmptyStateScene, type EmptySceneVariant } from './visuals';
import { fridgePhoto, type KaioPhoto } from '../lib/kaioPhotos';

/* Illustrated empty state. Callers may pass `scene` explicitly;
   otherwise the scene is inferred from the existing `icon` prop
   so every current call site gets artwork with no change.
   Title / description / action behaviour are unchanged. */
function sceneForIcon(icon: LucideIcon): EmptySceneVariant {
  if (icon === Thermometer) return 'fridge';
  if (icon === ShieldCheck) return 'shield';
  if (icon === BarChart3 || icon === TrendingUp) return 'chart';
  if (icon === ClipboardCheck || icon === ListChecks) return 'clipboard';
  return 'clipboard';
}

export default function EmptyState({
  icon: Icon = Inbox,
  scene,
  photo,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: LucideIcon;
  scene?: EmptySceneVariant;
  /** Explicit photo variant; fridge/food empties get one by default. */
  photo?: KaioPhoto;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const resolvedScene = scene ?? sceneForIcon(Icon);
  const photoToShow = photo ?? (resolvedScene === 'fridge' ? fridgePhoto : undefined);
  return (
    <div className="empty-state">
      {photoToShow ? (
        <div className="relative overflow-hidden rounded-3xl w-full mb-2" style={{ aspectRatio: '16 / 10', maxWidth: 320 }}>
          <img src={photoToShow.src} alt={photoToShow.alt} loading="lazy" decoding="async"
            className="absolute inset-0 w-full h-full object-cover" />
          <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, transparent 60%, rgba(6, 42, 52, 0.4))' }} />
        </div>
      ) : (
        <EmptyStateScene variant={resolvedScene} />
      )}
      <p className="empty-state-title">{title}</p>
      {description && <p className="empty-state-desc">{description}</p>}
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className="empty-state-btn">
          {actionLabel}
        </button>
      )}
    </div>
  );
}
