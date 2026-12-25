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
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: LucideIcon;
  scene?: EmptySceneVariant;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="empty-state">
      <EmptyStateScene variant={scene ?? sceneForIcon(Icon)} />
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
