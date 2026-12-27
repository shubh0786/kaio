import { useState, useEffect, useCallback, useRef, lazy, Suspense, type CSSProperties } from 'react';
import { Moon, Sun, ArrowLeft, WifiOff, Lock } from 'lucide-react';
import { loadStr, saveStr, isDemoMode, ensureSchemaVersion, getLastStorageError, STORAGE_ERROR_EVENT, type StorageErrorDetail } from './lib/storage';
import { STORAGE_KEYS, hasExistingKaioData } from './lib/storageKeys';
import { AREA_NAV, MODULES, moduleMeta, type Tab } from './lib/nav';
import { getRoute, navigateToApp, areaOfView } from './lib/route';
import ThemeTransition from './components/ThemeTransition';
import { KaioLogo } from './components/KaioLogo';
import { AlertBanner } from './components/ui/AlertBanner';
import SetupWizard from './components/SetupWizard';
import TodayHome from './components/TodayHome';
import TodayTasks from './components/TodayTasks';
import QuickTempCheck from './components/QuickTempCheck';
import ChillerGrid from './components/ChillerGrid';
import GuidedFlow from './components/GuidedFlow';
import StaffLockBar from './components/StaffLockBar';
import StaffHome, { type StaffEvent } from './components/StaffHome';
import type { StaffGroupId } from './lib/staffGroups';
import type { ChompKind } from './lib/chompRecords';
import { exitDemoMode, hasDemoSnapshot, isDemoVenueActive } from './lib/demoMode';
import { loadGuidedQueue } from './lib/guidedQueue';
import RecordsHome from './components/RecordsHome';
import VerifyHome from './components/VerifyHome';
import SettingsHome from './components/SettingsHome';
import EmptyState from './components/EmptyState';
import { ManagerPinPrompt } from './components/StaffMode';
import { loadStaffMode, saveStaffMode, canAccessStaffView, hasManagerPin } from './lib/staffMode';
import { getScrollPosition, saveScrollPosition } from './lib/scrollRestore';
import { getDesign, type KaioDesign } from './lib/design';
import {
  BETA_SHARED_DATA_TITLE,
  BETA_SHARED_DATA_WARNING,
  isBetaBlockedActionLabel,
  isBetaBuild,
} from './components/BetaBadge';

const TempLogApp = lazy(() => import('./temp-log/TempLogApp'));
const DailyDiary = lazy(() => import('./components/DailyDiary'));
const CleaningMaintenance = lazy(() => import('./components/CleaningMaintenance'));
const StaffTraining = lazy(() => import('./components/StaffTraining'));
const SuppliersDeliveries = lazy(() => import('./components/SuppliersDeliveries'));
const AllergenRegister = lazy(() => import('./components/AllergenRegister'));
const CookingValidation = lazy(() => import('./components/CookingValidation'));
const CoolingRecords = lazy(() => import('./components/CoolingRecords'));
const Calibration = lazy(() => import('./components/Calibration'));
const CustomerComplaints = lazy(() => import('./components/CustomerComplaints'));
const Incidents = lazy(() => import('./components/Incidents'));
const FourWeekReview = lazy(() => import('./components/FourWeekReview'));
const GlobalExport = lazy(() => import('./components/GlobalExport'));
const AboutPage = lazy(() => import('./components/AboutPage'));
const ProvenMethodsAudit = lazy(() => import('./components/ProvenMethodsAudit'));
const KitchenTaskManager = lazy(() => import('./components/KitchenTaskManager'));
const ChompRecords = lazy(() => import('./components/ChompRecords'));
const ChompAdmin = lazy(() => import('./components/ChompAdmin'));
const AskKaio = lazy(() => import('./components/AskKaio').then(m => ({ default: m.AskKaio })));
const MenuSetup = lazy(() => import('./components/MenuSetup').then(m => ({ default: m.MenuSetup })));
const CustomerAskView = lazy(() => import('./components/AskKaio').then(m => ({ default: m.CustomerAskView })));
// Manager ops hidden in simplification (code/data retained, recoverable)
const AskKaioChat = lazy(() => import('./components/AskKaioChat'));

const DAILY_MODULES: Tab[] = ['temps', 'diary', 'cleaning', 'cooking', 'cooling'];
const MODULE_IDS = MODULES.map((m) => m.id);

function TabLoader() {
  return (
    <div className="w-full min-w-0 max-w-2xl mx-auto px-4 sm:px-6 pt-6" role="status" aria-label="Loading">
      <div className="motion-skeleton motion-skeleton--text" style={{ width: '42%', height: 22 }} />
      <div className="motion-skeleton mt-4" style={{ height: 132, borderRadius: 22 }} />
      <div className="motion-skeleton mt-3" style={{ height: 72, borderRadius: 18 }} />
      <div className="motion-skeleton mt-3" style={{ height: 72, borderRadius: 18 }} />
    </div>
  );
}

function App() {
  const [staffMode, setStaffMode] = useState<boolean>(() => loadStaffMode());
  const [showManagerPin, setShowManagerPin] = useState(false);
  const [view, setView] = useState<string>(() => {
    const routeView = getRoute().view;
    if (loadStaffMode()) return canAccessStaffView(routeView) ? routeView : 'staff-home';
    if (routeView && routeView !== 'today') return routeView === 'hq' ? 'today' : routeView;
    // Zero-nav auto-start: opening the app with checks due goes straight
    // into the guided queue (PIN first if enabled, no Start taps). Only on
    // first load — navigating back to Today never re-hijacks, and the
    // header Back arrow is the one-tap escape for managers.
    const setUp = loadStr(STORAGE_KEYS.setupComplete) === '1' || hasExistingKaioData();
    if (setUp && loadGuidedQueue().queue.items.length > 0) return 'guided';
    return routeView || 'today';
  });
  const [recorder, setRecorder] = useState(() => loadStr(STORAGE_KEYS.recorder));
  const [dark, setDark] = useState(() => loadStr(STORAGE_KEYS.theme) !== 'light'); // mock direction: deep-navy dark by default
  // Beta-only design trial: getDesign() is always 'old' in live builds, so
  // effDark === dark there and the locked teal/sun design is untouched.
  const [design, setDesign] = useState<KaioDesign>(() => getDesign());
  const effDark = dark && design === 'old';
  useEffect(() => {
    if (!__KAIO_BETA__) return;
    const on = (e: Event) => setDesign((e as CustomEvent<KaioDesign>).detail);
    window.addEventListener('kaio-design', on);
    return () => window.removeEventListener('kaio-design', on);
  }, []);
  const [themeAnim, setThemeAnim] = useState(false);
  const [animTarget, setAnimTarget] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [overlay, setOverlay] = useState<null | 'proven' | 'kitchen'>(null);
  const [staffGroup, setStaffGroup] = useState<StaffGroupId | 'all-staff' | null>(null);
  const [chompKind, setChompKind] = useState<ChompKind>('receivingSending');
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [storageError, setStorageError] = useState<StorageErrorDetail | null>(() => getLastStorageError());
  const [setupDone, setSetupDone] = useState(() => {
    if (loadStr(STORAGE_KEYS.setupComplete) === '1' || isDemoMode()) return true;
    // Existing users predate the setup wizard: treat their data as set up
    // rather than forcing them through it and overwriting their records.
    if (hasExistingKaioData()) {
      saveStr(STORAGE_KEYS.setupComplete, '1');
      return true;
    }
    return false;
  });

  const scrollKey = view === 'chomp' ? `chomp:${chompKind}` : view;

  useEffect(() => {
    const onStorageError = (e: Event) => {
      setStorageError((e as CustomEvent<StorageErrorDetail | null>).detail);
    };
    window.addEventListener(STORAGE_ERROR_EVENT, onStorageError);
    ensureSchemaVersion();
    return () => window.removeEventListener(STORAGE_ERROR_EVENT, onStorageError);
  }, []);

  // M10 interim beta guard: beta shares this device's live localStorage
  // (same origin), so reset/restore/clear-today/demo must not run here.
  // DemoModeCard/GlobalExport are outside this batch's ownership, so the
  // guard lives at App level: matching buttons are disabled as they mount
  // (MutationObserver) and clicks/changes are stopped in the capture phase
  // as a backstop. Backup download stays available; exiting demo to
  // restore real data stays available (recovery path).
  useEffect(() => {
    if (!isBetaBuild()) return;
    const blockedButton = (el: Element | null): HTMLButtonElement | null => {
      const button = el?.closest?.('button');
      if (!button) return null;
      const label = `${button.textContent ?? ''} ${button.getAttribute('aria-label') ?? ''}`;
      return isBetaBlockedActionLabel(label) ? (button as HTMLButtonElement) : null;
    };
    const disableBlocked = () => {
      document.querySelectorAll('button').forEach((button) => {
        if (button.dataset.kaioBetaBlocked === '1') return;
        const label = `${button.textContent ?? ''} ${button.getAttribute('aria-label') ?? ''}`;
        if (!isBetaBlockedActionLabel(label)) return;
        button.dataset.kaioBetaBlocked = '1';
        button.disabled = true;
        button.setAttribute('aria-disabled', 'true');
        button.title = 'Disabled in beta — beta shares this device’s live data. Use the live app.';
        button.style.opacity = '0.5';
      });
      document
        .querySelectorAll<HTMLInputElement>('input[type="file"][aria-label="Select backup file"]')
        .forEach((input) => {
          input.disabled = true;
        });
    };
    const stopBlocked = (event: Event) => {
      const target = event.target as Element | null;
      const isRestoreFile =
        target instanceof HTMLInputElement &&
        target.type === 'file' &&
        target.getAttribute('aria-label') === 'Select backup file';
      if (isRestoreFile || blockedButton(target)) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
      }
    };
    disableBlocked();
    const observer = new MutationObserver(disableBlocked);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('click', stopBlocked, true);
    document.addEventListener('change', stopBlocked, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('click', stopBlocked, true);
      document.removeEventListener('change', stopBlocked, true);
    };
  }, []);

  useEffect(() => {
    const onOn = () => setOnline(true);
    const onOff = () => setOnline(false);
    window.addEventListener('online', onOn);
    window.addEventListener('offline', onOff);
    return () => {
      window.removeEventListener('online', onOn);
      window.removeEventListener('offline', onOff);
    };
  }, []);

  useEffect(() => {
    const onHash = () => {
      saveScrollPosition(scrollKey, window.scrollY);
      const v = getRoute().view || 'today';
      if (loadStaffMode()) setView(canAccessStaffView(v) ? v : 'staff-home');
      else setView(v === 'hq' ? 'today' : v);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [scrollKey]);

  const themePersistedRef = useRef(dark);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', effDark);
    if (themePersistedRef.current !== dark) {
      themePersistedRef.current = dark;
      saveStr(STORAGE_KEYS.theme, dark ? 'dark' : 'light');
    }
  }, [dark, effDark]);

  // Scroll restoration: returning to a screen restores where the user
  // left it; a first visit starts at the top. Positions are saved on
  // navigation (go/hashchange below) and restored here after render.
  // Lazy screens may grow after the first frame, so retry briefly —
  // unless the user starts scrolling themselves.
  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    const target = getScrollPosition(scrollKey);
    let cancelled = false;
    const cancel = () => { cancelled = true; };
    const restore = () => { if (!cancelled) window.scrollTo(0, target); };
    const raf = requestAnimationFrame(restore);
    const timers = [80, 250].map((ms) => setTimeout(restore, ms));
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchstart', cancel, { passive: true });
    window.addEventListener('keydown', cancel);
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('keydown', cancel);
    };
  }, [scrollKey]);

  const toggleTheme = useCallback(() => {
    const next = !dark;
    setAnimTarget(next);
    setThemeAnim(true);
    setTimeout(() => setDark(next), 350);
    setTimeout(() => setThemeAnim(false), 1100);
  }, [dark]);

  const updateRecorder = (v: string) => { setRecorder(v); saveStr(STORAGE_KEYS.recorder, v); };

  const enterStaffMode = () => {
    setShowExport(false); // backup/restore is manager-only
    saveScrollPosition(scrollKey, window.scrollY);
    saveStaffMode(true);
    setStaffMode(true);
    setStaffGroup(null);
    setView('staff-home');
    navigateToApp('staff-home');
  };

  const exitStaffMode = () => {
    saveScrollPosition(scrollKey, window.scrollY);
    saveStaffMode(false);
    setStaffMode(false);
    setShowManagerPin(false);
    setStaffGroup(null);
    setView('today');
    navigateToApp('today');
  };

  const requestExitStaffMode = () => {
    if (hasManagerPin()) setShowManagerPin(true);
    else exitStaffMode();
  };

  const go = (v: string) => {
    if (staffMode && !canAccessStaffView(v)) v = 'staff-home';
    if (!staffMode && v === 'hq') v = 'today';
    saveScrollPosition(scrollKey, window.scrollY);
    if (v === view) {
      // Re-tapping the current screen goes back to its top.
      saveScrollPosition(scrollKey, 0);
      window.scrollTo(0, 0);
      return;
    }
    setView(v);
    navigateToApp(v);
  };

  const openModule = (id: Tab) => {
    if (id === 'kitchen') { setOverlay('kitchen'); return; }
    if (id === 'proven') { setOverlay('proven'); return; }
    go(id);
  };

  const isStaff = staffMode;
  const staffHome = () => { setStaffGroup(null); go('staff-home'); };
  const openStaffGroup = (g: StaffGroupId) => { setStaffGroup(g); go('guided'); };
  const openStaffEvent = (e: StaffEvent) => {
    if (e.type === 'chomp') { setChompKind(e.kind); go('chomp'); }
    else go(e.id);
  };

  const area = areaOfView(view);
  const isModule = (MODULE_IDS.includes(view as Tab) || view === 'ask-customer') && !['today', 'records', 'verify', 'settings', 'checks', 'quick-temp'].includes(view);
  const isChecks = view === 'checks';
  const isQuickTemp = view === 'quick-temp';
  const isChillerGrid = view === 'chiller-grid';
  const isGuided = view === 'guided';
  const isStaffHome = view === 'staff-home';
  const isDetail = isModule || isChecks || isQuickTemp || isChillerGrid || isGuided || isStaffHome;
  const meta = isModule ? moduleMeta(view as Tab) : undefined;
  const detailTitle = isStaffHome ? 'Tasks' : isChecks ? "Today's checks" : isQuickTemp ? 'Quick check' : isChillerGrid ? 'Chiller grid' : isGuided ? 'Guided checks' : meta?.label;
  const backTarget = isStaff ? 'staff-home' : isChecks || isQuickTemp || isChillerGrid || isGuided ? 'today' : isModule && DAILY_MODULES.includes(view as Tab) ? 'today' : 'records';

  const renderArea = () => {
    switch (area) {
      case 'today':
        return <TodayHome recorder={recorder} onOpen={openModule} onChecks={() => go('checks')} onGuided={() => go('guided')} onChillerGrid={() => go('chiller-grid')} onBackup={() => setShowExport(true)} onStaffMode={enterStaffMode} />;
      case 'records':
        return <RecordsHome onOpen={openModule} onChillerGrid={() => go('chiller-grid')} />;
      case 'verify':
        return <VerifyHome onOpen={openModule} />;
      case 'settings':
        return (
          <SettingsHome
            recorder={recorder}
            updateRecorder={updateRecorder}
            dark={effDark}
            toggleTheme={toggleTheme}
            onBackup={() => setShowExport(true)}
            onAbout={() => setShowAbout(true)}
            onEnterStaffMode={enterStaffMode}
          />
        );
    }
  };

  const renderModule = () => {
    switch (view) {
      case 'temps': return <TempLogApp recorder={recorder} />;
      case 'diary': return <DailyDiary recorder={recorder} />;
      case 'cleaning': return <CleaningMaintenance recorder={recorder} />;
      case 'staff': return <StaffTraining recorder={recorder} venueTitle={loadStr(STORAGE_KEYS.venueTitle) || undefined} />;
      case 'suppliers': return <SuppliersDeliveries recorder={recorder} />;
      case 'allergens': return <AllergenRegister recorder={recorder} />;
      case 'cooking': return <CookingValidation recorder={recorder} />;
      case 'cooling': return <CoolingRecords recorder={recorder} />;
      case 'calibration': return <Calibration recorder={recorder} />;
      case 'complaints': return <CustomerComplaints recorder={recorder} />;
      case 'incidents': return <Incidents recorder={recorder} />;
      case 'review': return <FourWeekReview recorder={recorder} />;
      case 'chomp': return <ChompRecords key={chompKind} recorder={recorder} initialKind={chompKind} />;
      case 'chomp-admin': return <ChompAdmin recorder={recorder} />;
      case 'ask': return <AskKaio />;
      case 'menu': return <MenuSetup />;
      case 'ops': return <RecordsHome onOpen={openModule} onChillerGrid={() => go('chiller-grid')} />;
      case 'ask-customer': return <CustomerAskView />;
      default: return <EmptyState title="Not found" description="This view doesn't exist." actionLabel="Back to Today" onAction={() => go('today')} />;
    }
  };

  const betaBanner = isBetaBuild() && (
    <div className="w-full min-w-0 px-3 min-[400px]:px-4 pt-3">
      <AlertBanner variant="warning" title={BETA_SHARED_DATA_TITLE}>
        {BETA_SHARED_DATA_WARNING}
      </AlertBanner>
    </div>
  );

  const demoBanner = hasDemoSnapshot() && (
    <div className="w-full min-w-0 px-3 min-[400px]:px-4 pt-3">
      <AlertBanner variant="warning" title={isDemoVenueActive() ? 'DEMO venue — test data only' : 'Real data snapshot saved on this device'}>
        {isDemoVenueActive()
          ? 'Your real data is snapshotted and untouched.'
          : 'Demo mode is off, but a snapshot of your real data is still saved. Exit to restore it.'}{' '}
        <button
          type="button"
          className="font-semibold underline inline-flex min-h-11 items-center"
          onClick={() => {
            try {
              exitDemoMode();
              window.location.hash = '#/app/today';
              window.location.reload();
            } catch {
              go('settings');
            }
          }}
        >
          Exit demo — restore my real data
        </button>
      </AlertBanner>
    </div>
  );

  const storageBanner = storageError && (
    <div className="w-full min-w-0 px-3 min-[400px]:px-4 pt-3">
      <AlertBanner variant="warning" title={storageError.quota ? 'Device storage is full' : "Couldn't save on this device"}>
        {storageError.message}{' '}
        {isStaff ? (
          <span className="font-semibold">Ask a manager to download a backup.</span>
        ) : (
          <button type="button" onClick={() => setShowExport(true)} className="font-semibold underline inline-flex min-h-11 items-center">
            Download a backup
          </button>
        )}{' '}
        <button type="button" onClick={() => setStorageError(null)} className="underline inline-flex min-h-11 items-center px-1">
          Dismiss
        </button>
      </AlertBanner>
    </div>
  );

  if (!setupDone) {
    return (
      <>
        {betaBanner}
        {storageBanner}
        <SetupWizard onComplete={() => setSetupDone(true)} />
        <Suspense fallback={null}>
          {showExport && !isStaff && <GlobalExport recorder={recorder} onClose={() => setShowExport(false)} />}
        </Suspense>
      </>
    );
  }

  return (
    <div className="min-h-screen flex w-full max-w-full overflow-x-clip" style={{ background: 'var(--bg)' }}>
      {/* Desktop sidebar */}
      <aside className="hidden md:flex flex-col w-60 fixed top-0 left-0 bottom-0 z-40" style={{ background: 'var(--bg-sidebar)', borderRight: '1px solid var(--border)' }}>
        <div className="px-5 py-5 flex items-center">
          <KaioLogo dark={effDark} className="h-10 w-auto max-w-[150px]" />
        </div>
        <nav className="flex-1 overflow-y-auto py-2 px-2">
          {!isStaff && AREA_NAV.map((a) => {
            const Icon = a.icon;
            const active = area === a.id;
            return (
              <button key={a.id} onClick={() => go(a.id)} aria-current={active ? 'page' : undefined}
                className={`motion-tap motion-nav-item ${active ? 'is-active' : ''} w-full min-h-11 flex items-center gap-3 px-3 py-2.5 rounded-lg mb-0.5 text-left transition-all`}
                style={active
                  ? { background: 'var(--bg-card)', color: 'var(--text-nav-active)', fontWeight: 600, boxShadow: 'var(--shadow-card)' }
                  : { color: 'var(--text-nav)' }}>
                <Icon size={18} style={{ color: active ? 'var(--navy)' : 'var(--text-faint)' }} />
                <span className="text-[13px]">{a.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="px-4 py-3 space-y-2">
          {isStaff && (
            <button onClick={requestExitStaffMode} className="motion-tap w-full min-h-11 flex items-center gap-2.5 px-2 py-2 rounded-lg text-left" style={{ color: 'var(--text-muted)' }}>
              <Lock size={16} />
              <span className="text-[12px] font-medium">Exit Staff mode</span>
            </button>
          )}
          <button onClick={toggleTheme} className="motion-tap w-full min-h-11 flex items-center gap-2.5 px-2 py-2 rounded-lg text-left" style={{ color: 'var(--text-muted)' }}>
            <span className="theme-icon inline-block">{effDark ? <Sun size={16} /> : <Moon size={16} />}</span>
            <span className="text-[12px] font-medium">{effDark ? 'Light mode' : 'Dark mode'}</span>
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 min-w-0 w-full md:ml-60 min-h-screen flex flex-col">
        {betaBanner}
        {demoBanner}
        {storageBanner}
        {!online && (
          <div className="w-full min-w-0 px-3 min-[400px]:px-4 pt-3">
            <AlertBanner variant="info" title="You're offline" icon={WifiOff}>
              Records are saved on this device only. Download a backup in Settings to keep a copy elsewhere.
            </AlertBanner>
          </div>
        )}
        {/* Mobile top header */}
        <div className="sticky top-0 z-30 md:hidden" style={{ background: 'var(--bg-bar)', borderBottom: '1px solid var(--border)', paddingTop: 'max(4px, env(safe-area-inset-top))', paddingLeft: 'env(safe-area-inset-left, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)' }}>
          <div className="px-2 min-[400px]:px-3 h-14 flex items-center justify-between gap-1.5 min-[400px]:gap-2 min-w-0 overflow-hidden">
            <div className="flex items-center gap-1.5 min-[400px]:gap-2 min-w-0 flex-1">
              {isDetail ? (
                <button onClick={() => go(backTarget)} className="motion-tap motion-tap--sm grid place-items-center min-w-11 min-h-11 shrink-0 -ml-1 rounded-lg" style={{ color: 'var(--text-muted)' }} aria-label="Back">
                  <ArrowLeft size={20} />
                </button>
              ) : null}
              {isDetail ? (
                <span className="text-sm font-semibold truncate min-w-0" style={{ color: 'var(--text)' }}>{detailTitle}</span>
              ) : (
                <KaioLogo dark={effDark} className="h-9 w-auto max-w-[132px] min-w-0 object-contain" />
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {isStaff && (
                <button onClick={requestExitStaffMode} className="motion-tap motion-tap--sm flex items-center justify-center gap-1 min-h-11 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap" style={{ color: 'var(--text-muted)' }} aria-label="Exit Staff mode">
                  <Lock size={15} /> Exit
                </button>
              )}
              <button onClick={toggleTheme} className="motion-tap motion-tap--sm grid place-items-center min-w-11 min-h-11 shrink-0 rounded-lg" style={{ color: 'var(--text-muted)' }} aria-label="Toggle theme">
                <span className="theme-icon inline-block">{effDark ? <Sun size={18} /> : <Moon size={18} />}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Desktop detail header */}
        {isDetail && detailTitle && (
          <div className="hidden md:flex items-center px-6 lg:px-8 py-4" style={{ background: 'var(--bg-card)', borderBottom: '1px solid var(--border)' }}>
            <button onClick={() => go(backTarget)} className="motion-tap flex items-center gap-1.5 min-h-11 text-sm font-medium mr-4 shrink-0 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
              <ArrowLeft size={16} /> Back
            </button>
            <h2 className="text-base font-semibold min-w-0 truncate" style={{ color: 'var(--text)' }}>{detailTitle}</h2>
          </div>
        )}

        {isStaff && !isGuided && <div className="px-4 pt-3"><StaffLockBar /></div>}
        <div className={`flex-1 min-w-0 w-full ${!isStaff ? 'content-area-mobile' : ''}`} style={{ background: 'var(--bg-content)' }}>
          <div key={view} className="motion-page-enter min-w-0 max-w-full">
          {isStaffHome ? (
            <StaffHome onGroup={openStaffGroup} onEvent={openStaffEvent} onStartShift={() => { setStaffGroup('all-staff'); go('guided'); }} />
          ) : isChecks ? (
            <TodayTasks onOpen={openModule} onQuickTemp={() => go('quick-temp')} />
          ) : isQuickTemp ? (
            <QuickTempCheck recorder={recorder} onDone={() => go('today')} onManageUnits={() => go('temps')} />
          ) : isChillerGrid ? (
            <ChillerGrid recorder={recorder} onDone={() => go('today')} onManageUnits={() => go('temps')} />
          ) : isGuided ? (
            <GuidedFlow recorder={recorder} onDone={() => (isStaff ? staffHome() : go('today'))} onManageUnits={() => go('temps')} onOpenModule={openModule} groupFilter={isStaff ? staffGroup : null} />
          ) : isModule ? (
            <Suspense fallback={<TabLoader />}>
              <div className="w-full min-w-0 max-w-4xl mx-auto">{renderModule()}</div>
            </Suspense>
          ) : (
            renderArea()
          )}
          </div>
        </div>
      </div>

      {/* Mobile bottom bar — 4 areas (hidden for Staff: cards only) */}
      {!isStaff && (<div className="bottom-bar md:hidden no-print max-w-full" style={{ paddingLeft: 'env(safe-area-inset-left, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)' }}>
        <div
          className="motion-tabbar flex items-stretch justify-around min-w-0 max-w-full"
          style={{ '--active-index': Math.max(0, AREA_NAV.findIndex((a) => a.id === area)), '--tab-count': AREA_NAV.length } as CSSProperties}
        >
          <span className="motion-tab-pill" aria-hidden="true" />
          {AREA_NAV.map((a) => {
            const Icon = a.icon;
            const active = area === a.id;
            return (
              <button key={a.id} onClick={() => go(a.id)} aria-current={active ? 'page' : undefined} className="bottom-bar-item motion-tab-item motion-tap motion-tap--sm min-w-0 min-h-[56px] justify-center" style={active ? { color: 'var(--text-nav-active)' } : {}}>
                <div className="bar-icon shrink-0" style={active ? { background: 'var(--mock-grad-soft)', border: '1px solid rgba(45,212,191,0.4)' } : undefined}><Icon size={20} /></div>
                <span className="block max-w-full truncate leading-tight">{a.short}</span>
              </button>
            );
          })}
        </div>
      </div>)}

      {/* Ask Kaio floating chat — manager + staff pages, hidden on the
          full Ask page, customer view and guided checks (focused flow). */}
      <Suspense fallback={null}>
        <AskKaioChat
          staffMode={isStaff}
          hidden={view === 'ask' || view === 'ask-customer' || isGuided}
          onOpenFullPage={() => go('ask')}
        />
      </Suspense>

      {themeAnim && <ThemeTransition animTarget={animTarget} />}
      {showManagerPin && <ManagerPinPrompt onSuccess={exitStaffMode} onCancel={() => setShowManagerPin(false)} />}

      <Suspense fallback={null}>
        {showExport && !isStaff && <GlobalExport recorder={recorder} onClose={() => setShowExport(false)} />}
        {showAbout && <AboutPage onClose={() => setShowAbout(false)} />}
        {overlay === 'proven' && (
          <div className="fixed inset-0 z-[200] overflow-y-auto overflow-x-clip" style={{ background: 'var(--bg)' }}>
            <ProvenMethodsAudit onBack={() => setOverlay(null)} recorderName={recorder} />
          </div>
        )}
        {overlay === 'kitchen' && <KitchenTaskManager onClose={() => setOverlay(null)} />}
      </Suspense>
    </div>
  );
}

export default App;
