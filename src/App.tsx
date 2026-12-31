import { useState, useEffect, useCallback, useRef, lazy, Suspense, type CSSProperties } from 'react';
import { Moon, Sun, ArrowLeft, WifiOff, Lock } from 'lucide-react';
import { loadStr, saveStr, isDemoMode, ensureSchemaVersion, getLastStorageError, STORAGE_ERROR_EVENT, type StorageErrorDetail } from './lib/storage';
import { STORAGE_KEYS, hasExistingKaioData } from './lib/storageKeys';
import { AREA_NAV, MODULES, moduleMeta, type Tab } from './lib/nav';
import { canonicalAppView, getRoute, navigateToApp, areaOfView } from './lib/route';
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
import StaffSwitcher from './components/StaffSwitcher';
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
import PinLogin from './components/PinLogin';
import { clearRoleSession, loadRoleSession, pinLoginEnabled, staffRestricted, touchRoleSession, type RoleSession } from './lib/roles';
import { appendAudit } from './lib/auditTrail';
import { loadStaffMode, saveStaffMode, canAccessStaffView, hasManagerPin } from './lib/staffMode';
import { getScrollPosition, saveScrollPosition } from './lib/scrollRestore';
import { requestPersistentStorage } from './lib/storageMeter';
import { RouteAnnouncer, SkipLink } from './components/RouteAnnouncer';
import {
  BETA_ISOLATED_DATA_TITLE,
  BETA_ISOLATED_DATA_WARNING,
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
const DailyRecords = lazy(() => import('./components/DailyRecords'));
const AdminRecords = lazy(() => import('./components/AdminRecords'));
const AskKaio = lazy(() => import('./components/AskKaio').then(m => ({ default: m.AskKaio })));
const MenuSetup = lazy(() => import('./components/MenuSetup').then(m => ({ default: m.MenuSetup })));
const CustomerAskView = lazy(() => import('./components/AskKaio').then(m => ({ default: m.CustomerAskView })));
// Manager ops hidden in simplification (code/data retained, recoverable)
const AskKaioChat = lazy(() => import('./components/AskKaioChat'));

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
  const [staffMode, setStaffMode] = useState<boolean>(() => loadStaffMode() || loadRoleSession()?.role === 'staff');
  const [roleSession, setRoleSession] = useState<RoleSession | null>(() => loadRoleSession());
  const [showManagerPin, setShowManagerPin] = useState(false);
  const [view, setView] = useState<string>(() => {
    const routeView = getRoute().view;
    if (staffRestricted()) return canAccessStaffView(routeView) ? routeView : 'staff-home';
    if (routeView && routeView !== 'today') return routeView === 'hq' ? 'today' : routeView;
    // Zero-nav auto-start: opening the app with checks due goes straight
    // into the guided queue (PIN first if enabled, no Start taps). Only on
    // first load — navigating back to Today never re-hijacks, and the
    // header Back arrow is the one-tap escape for managers.
    const setUp = loadStr(STORAGE_KEYS.setupComplete) === '1' || hasExistingKaioData();
    let enterToday = false;
    try { enterToday = sessionStorage.getItem('kaio-enter-today') === '1'; sessionStorage.removeItem('kaio-enter-today'); } catch { /* private mode */ }
    if (!enterToday && setUp && loadRoleSession()?.role !== 'manager' && loadGuidedQueue().queue.items.length > 0) return 'guided';
    return routeView || 'today';
  });
  const [recorder, setRecorder] = useState(() => loadStr(STORAGE_KEYS.recorder));
  const [dark, setDark] = useState(() => loadStr(STORAGE_KEYS.theme) === 'dark');
  // Dark applies in BOTH designs. It was gated to design==='old', which
  // made the toggle a no-op once flat-lime became main (28 Dec 2026);
  // design.css carries real dark tokens + the white-script lime logo.
  const effDark = dark;
  const [themeAnim, setThemeAnim] = useState(false);
  const [animTarget, setAnimTarget] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [overlay, setOverlay] = useState<null | 'proven' | 'kitchen'>(null);
  const [staffGroup, setStaffGroup] = useState<StaffGroupId | 'all-staff' | null>(null);
  const [detailOrigin, setDetailOrigin] = useState<'today' | 'records' | 'verify' | 'settings'>('records');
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

  const scrollKey = view === 'daily-records' ? `daily-records:${chompKind}` : view;

  // Ask the browser to protect on-device records from automatic
  // eviction (audit §2). Fire-and-forget: unsupported/denied resolves
  // quietly, and Settings shows the resulting state + a retry button.
  useEffect(() => {
    void requestPersistentStorage();
  }, []);

  useEffect(() => {
    const onStorageError = (e: Event) => {
      setStorageError((e as CustomEvent<StorageErrorDetail | null>).detail);
    };
    window.addEventListener(STORAGE_ERROR_EVENT, onStorageError);
    ensureSchemaVersion();
    return () => window.removeEventListener(STORAGE_ERROR_EVENT, onStorageError);
  }, []);

  // Beta storage is isolated under a `beta:` key prefix (Phase 0, see
  // lib/storageNamespace.ts), so reset/restore/clear-today/demo run
  // normally in beta — they can only touch beta's own test data. The
  // banner below is the only beta chrome needed here.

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
      setRoleSession(loadRoleSession()); // revalidate on navigation
      if (staffRestricted()) setView(canAccessStaffView(v) ? v : 'staff-home');
      else setView(v === 'hq' ? 'today' : v);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [scrollKey]);

  // PIN-first roles: revalidate the session against current PIN/staff
  // records (demotion, PIN change/removal, staff deletion, expiry) on a
  // timer, on activity, on refocus, and when another tab changes the
  // underlying records. A session that no longer validates locks to the
  // PIN pad; a staff session can never drift into the manager view by
  // the staff-mode flag being cleared.
  useEffect(() => {
    const revalidate = () => {
      const session = loadRoleSession();
      setRoleSession((prev) =>
        prev?.staffId === session?.staffId && prev?.role === session?.role && prev?.name === session?.name
          ? prev : session);
      if (session?.role === 'staff' && !staffMode) {
        saveStaffMode(true);
        setStaffMode(true);
      }
      if (staffRestricted() && !canAccessStaffView(view)) setView('staff-home');
    };
    const touch = () => { touchRoleSession(); revalidate(); };
    const onVisible = () => { if (document.visibilityState === 'visible') revalidate(); };
    const timer = setInterval(revalidate, 30_000);
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    window.addEventListener('focus', revalidate);
    window.addEventListener('storage', revalidate);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('kaio-role-locked', revalidate);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      window.removeEventListener('focus', revalidate);
      window.removeEventListener('storage', revalidate);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('kaio-role-locked', revalidate);
    };
  }, [view, staffMode]);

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
    const target = view === 'guided' || view === 'staff-home' ? 0 : getScrollPosition(scrollKey);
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

  const onPinLogin = (session: RoleSession) => {
    setRoleSession(session);
    updateRecorder(session.name);
    appendAudit({ staffName: session.name, signed: true, signedAt: new Date().toISOString() },
      'pin', session.staffId, 'create', `PIN login (${session.role})`);
    if (session.role === 'staff') {
      saveStaffMode(true); setStaffMode(true); setStaffGroup(null);
      setView('staff-home'); navigateToApp('staff-home');
    } else {
      saveStaffMode(false); setStaffMode(false);
      setView('today'); navigateToApp('today');
    }
  };

  const lockToPin = () => {
    if (roleSession) {
      appendAudit({ staffName: roleSession.name, signed: true, signedAt: new Date().toISOString() },
        'pin', roleSession.staffId, 'edit', `Locked (${roleSession.role})`);
    }
    clearRoleSession();
    setRoleSession(null);
    setShowManagerPin(false);
  };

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
    // A staff PIN session exits only by locking to the PIN pad — never
    // straight into the manager experience.
    if (loadRoleSession()?.role === 'staff') { lockToPin(); return; }
    saveScrollPosition(scrollKey, window.scrollY);
    saveStaffMode(false);
    setStaffMode(false);
    setShowManagerPin(false);
    setStaffGroup(null);
    setView('today');
    navigateToApp('today');
  };

  const requestExitStaffMode = () => {
    if (pinLoginEnabled()) lockToPin();
    else if (hasManagerPin()) setShowManagerPin(true);
    else exitStaffMode();
  };

  const go = (rawView: string) => {
    let v = canonicalAppView(rawView);
    // Revalidate on every navigation: role session, not just the
    // staff-mode flag, decides what may open (fail closed).
    const session = loadRoleSession();
    if (session?.staffId !== roleSession?.staffId || session?.role !== roleSession?.role) {
      setRoleSession(session);
    }
    const restricted = staffRestricted();
    if (restricted && !staffMode) { saveStaffMode(true); setStaffMode(true); }
    if (restricted && !canAccessStaffView(v)) v = 'staff-home';
    if (!restricted && v === 'hq') v = 'today';
    saveScrollPosition(scrollKey, window.scrollY);
    if (['today', 'records', 'verify', 'settings'].includes(view) && !['today', 'records', 'verify', 'settings'].includes(v)) {
      setDetailOrigin(view as 'today' | 'records' | 'verify' | 'settings');
    }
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
    if (staffRestricted() && (id === 'kitchen' || id === 'proven')) { go('staff-home'); return; }
    if (id === 'kitchen') { setOverlay('kitchen'); return; }
    if (id === 'proven') { setOverlay('proven'); return; }
    go(id);
  };

  const isStaff = staffMode || roleSession?.role === 'staff' || (pinLoginEnabled() && !roleSession);
  const staffHome = () => { setStaffGroup(null); go('staff-home'); };
  const openStaffGroup = (g: StaffGroupId) => { setStaffGroup(g); go('guided'); };
  const openStaffEvent = (e: StaffEvent) => {
    if (e.type === 'daily-records') { setChompKind(e.kind); go('daily-records'); }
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
  const backTarget = isStaff ? 'staff-home' : isChecks || isQuickTemp || isChillerGrid || isGuided ? 'today' : isModule ? detailOrigin : 'records';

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
            onVerifier={() => go('verify')}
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
      case 'suppliers': return <SuppliersDeliveries recorder={recorder} onEditReceiving={(id) => {
        try { sessionStorage.setItem('kaio-edit-receiving-id', id); } catch { /* ignore */ }
        setChompKind('receivingSending');
        go('daily-records');
      }} />;
      case 'allergens': return <AllergenRegister recorder={recorder} />;
      case 'cooking': return <CookingValidation recorder={recorder} />;
      case 'cooling': return <CoolingRecords recorder={recorder} />;
      case 'calibration': return <Calibration recorder={recorder} />;
      case 'complaints': return <CustomerComplaints recorder={recorder} />;
      case 'incidents': return <Incidents recorder={recorder} />;
      case 'review': return <FourWeekReview recorder={recorder} />;
      case 'daily-records': return <DailyRecords key={chompKind} recorder={recorder} initialKind={chompKind} />;
      case 'admin': return <AdminRecords recorder={recorder} />;
      case 'ask': return <AskKaio />;
      case 'menu': return <MenuSetup />;
      case 'ops': return <RecordsHome onOpen={openModule} onChillerGrid={() => go('chiller-grid')} />;
      case 'ask-customer': return <CustomerAskView />;
      default: return <EmptyState title="Not found" description="This view doesn't exist." actionLabel="Back to Today" onAction={() => go('today')} />;
    }
  };

  const betaBanner = isBetaBuild() && (
    <div className="w-full min-w-0 px-3 min-[400px]:px-4 pt-3">
      <AlertBanner variant="warning" title={BETA_ISOLATED_DATA_TITLE}>
        {BETA_ISOLATED_DATA_WARNING}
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
              setRoleSession(null); // re-lock: PIN pad next if real data requires a PIN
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
          <span className="font-semibold">Your checks are saved on this device.</span>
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

  if (pinLoginEnabled() && !roleSession) {
    return (
      <>
        <SkipLink />
        <RouteAnnouncer label="Enter your PIN" />
        <PinLogin dark={effDark} onLogin={onPinLogin} />
      </>
    );
  }

  if (!setupDone) {
    return (
      <>
        <SkipLink />
        <RouteAnnouncer label="Set up Kaio" />
        {betaBanner}
        {storageBanner}
        <main id="kaio-main" tabIndex={-1} className="outline-none">
          <SetupWizard onComplete={() => setSetupDone(true)} />
        </main>
        <Suspense fallback={null}>
          {showExport && !isStaff && <GlobalExport recorder={recorder} onClose={() => setShowExport(false)} />}
        </Suspense>
      </>
    );
  }

  const viewLabel = detailTitle ?? AREA_NAV.find((a) => a.id === area)?.label ?? 'Kaio';

  return (
    <div className="min-h-screen flex w-full max-w-full overflow-x-clip" style={{ background: 'var(--bg)' }}>
      <SkipLink />
      <RouteAnnouncer label={viewLabel} />
      {/* Desktop sidebar (new design: hidden on tablet, bottom nav instead —
          see design.css; kaio-* classes are shell hooks for that CSS) */}
      {!isStaff && (<aside className="kaio-sidebar hidden md:flex flex-col w-60 fixed top-0 left-0 bottom-0 z-40" style={{ background: 'var(--bg-sidebar)', borderRight: '1px solid var(--border)' }}>
        <div className="px-5 py-5 flex items-center gap-3">
          <KaioLogo dark={effDark} className="h-10 w-auto max-w-[150px]" />
          <span className="kaio-brand-label hidden" aria-hidden="true">Food Safety<small>New Zealand Cafes</small></span>
        </div>
        <div className="px-4 pb-2"><button type="button" onClick={() => go('today')} className="mock-search w-full text-left" aria-label="Search checks">⌕&nbsp; Search checks</button></div><nav className="flex-1 overflow-y-auto py-2 px-2">
          {!isStaff && AREA_NAV.map((a) => {
            const Icon = a.icon;
            const active = area === a.id;
            return (
              <button key={a.id} onClick={() => go(a.id)} aria-current={active ? 'page' : undefined}
                className={`motion-tap motion-nav-item ${active ? 'is-active' : ''} w-full min-h-11 flex items-center gap-3 px-3 py-2.5 rounded-lg mb-0.5 text-left transition-all`}
                style={active
                  ? { background: 'var(--bg-card)', color: 'var(--text-nav-active)', fontWeight: 600, boxShadow: 'var(--shadow-card)' }
                  : { color: 'var(--text-nav)' }}>
                <span className="mock-nav-tile" data-area={a.id}><Icon size={16} /></span>
                <span className="text-[15px]">{a.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="px-4 py-3 space-y-2">
          <StaffSwitcher recorder={recorder} onSwitch={updateRecorder} variant="sidebar"
            pinLockedName={roleSession?.name ?? null} onLockSwitch={lockToPin} />
          {roleSession && !isStaff && (
            <span className="kaio-role-chip">{roleSession.name} · Manager</span>
          )}
          {roleSession && !isStaff && (
            <button onClick={lockToPin} className="motion-tap w-full min-h-11 flex items-center gap-2.5 px-2 py-2 rounded-lg text-left" style={{ color: 'var(--text-muted)' }}>
              <Lock size={16} />
              <span className="text-[12px] font-medium">Lock</span>
            </button>
          )}
          {isStaff && (
            <button onClick={requestExitStaffMode} className="motion-tap w-full min-h-11 flex items-center gap-2.5 px-2 py-2 rounded-lg text-left" style={{ color: 'var(--text-muted)' }}>
              <Lock size={16} />
              <span className="text-[12px] font-medium">Lock</span>
            </button>
          )}
          <button onClick={toggleTheme} className="motion-tap w-full min-h-11 flex items-center gap-2.5 px-2 py-2 rounded-lg text-left" style={{ color: 'var(--text-muted)' }}>
            <span className="theme-icon inline-block">{effDark ? <Sun size={16} /> : <Moon size={16} />}</span>
            <span className="text-[12px] font-medium">{effDark ? 'Light mode' : 'Dark mode'}</span>
          </button>
        </div>
      </aside>)}

      {/* Main */}
      <div className={`kaio-shell-main flex-1 min-w-0 w-full ${isStaff ? "" : "md:ml-60"} min-h-screen flex flex-col`}>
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
        {/* Mobile top header (new design: also the tablet header) */}
        <div className={`kaio-topbar sticky top-0 z-30 md:hidden ${isDetail && !isStaffHome && !isGuided ? '' : 'hidden'}`} style={{ background: 'var(--bg-bar)', borderBottom: '1px solid var(--border)', paddingTop: 'max(4px, env(safe-area-inset-top))', paddingLeft: 'env(safe-area-inset-left, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)' }}>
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
                <>
                  <KaioLogo dark={effDark} className="h-9 w-auto max-w-[132px] min-w-0 object-contain" />
                  <span className="kaio-brand-label hidden" aria-hidden="true">Food Safety<small>New Zealand Cafes</small></span>
                </>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <StaffSwitcher recorder={recorder} onSwitch={updateRecorder} variant="header"
                pinLockedName={roleSession?.name ?? null} onLockSwitch={lockToPin} />
              {isStaff && (
                <button onClick={requestExitStaffMode} className="motion-tap motion-tap--sm flex items-center justify-center gap-1 min-h-11 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap" style={{ color: 'var(--text-muted)' }} aria-label="Lock">
                  <Lock size={15} /> Lock
                </button>
              )}
              <button onClick={toggleTheme} aria-pressed={effDark}
                className="motion-tap motion-tap--sm flex items-center gap-1.5 min-h-11 shrink-0 rounded-full px-3 text-[13px] font-bold"
                style={{ color: 'var(--text)', background: 'var(--bg-card)', border: '1px solid var(--border)' }}
                aria-label={effDark ? 'Switch to light mode' : 'Switch to dark mode'}>
                <span className="theme-icon inline-block">{effDark ? <Sun size={17} /> : <Moon size={17} />}</span>
                <span className="hidden min-[420px]:inline">{effDark ? 'Light' : 'Dark'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Desktop detail header */}
        {isDetail && detailTitle && (
          <div className="kaio-detailbar hidden md:flex items-center px-6 lg:px-8 py-4" style={{ background: 'var(--bg-card)', borderBottom: '1px solid var(--border)' }}>
            <button onClick={() => go(backTarget)} className="motion-tap flex items-center gap-1.5 min-h-11 text-sm font-medium mr-4 shrink-0 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
              <ArrowLeft size={16} /> Back
            </button>
            <h2 className="text-base font-semibold min-w-0 truncate flex-1" style={{ color: 'var(--text)' }}>{detailTitle}</h2>
            <StaffSwitcher recorder={recorder} onSwitch={updateRecorder} variant="header"
              pinLockedName={roleSession?.name ?? null} onLockSwitch={lockToPin} />
            {isStaff && (
              <button onClick={requestExitStaffMode} className="motion-tap flex items-center gap-1.5 min-h-11 px-4 rounded-full text-sm font-extrabold shrink-0" style={{ color: 'var(--text)', border: '1.5px solid var(--border)' }} aria-label="Exit Staff mode">
                <Lock size={15} /> Exit staff mode
              </button>
            )}
          </div>
        )}

        {isStaff && !isGuided && (
          <div className="px-4 pt-3 flex items-start gap-2">
            <div className="flex-1 min-w-0"><StaffLockBar /></div>
            {isStaffHome && (
              <StaffSwitcher recorder={recorder} onSwitch={updateRecorder} variant="bar"
                pinLockedName={roleSession?.name ?? null} onLockSwitch={lockToPin} />
            )}
          </div>
        )}
        <main id="kaio-main" tabIndex={-1} className={`flex-1 min-w-0 w-full outline-none ${!isStaff ? 'content-area-mobile' : ''}`} style={{ background: 'var(--bg-content)' }}>
          <div key={view} className="motion-page-enter min-w-0 max-w-full">
          {isStaffHome ? (
            <StaffHome onGroup={openStaffGroup} onEvent={openStaffEvent} onExitStaff={requestExitStaffMode} onStartShift={() => { setStaffGroup('all-staff'); go('guided'); }} />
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
        </main>
      </div>

      {/* Mobile bottom bar — 4 areas (hidden for Staff: cards only) */}
      {!isStaff && !isGuided && !isStaffHome && (<div className="bottom-bar md:hidden no-print max-w-full" style={{ paddingLeft: 'env(safe-area-inset-left, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)' }}>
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
                <div className="bar-icon shrink-0"><Icon size={22} strokeWidth={active ? 2.4 : 2} /></div>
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
          hidden={isStaff || view === 'ask' || view === 'ask-customer' || isGuided || isStaffHome}
          onOpenFullPage={() => go('ask')}
        />
      </Suspense>

      {themeAnim && <ThemeTransition animTarget={animTarget} />}
      {showManagerPin && <ManagerPinPrompt onSuccess={exitStaffMode} onCancel={() => setShowManagerPin(false)} />}

      <Suspense fallback={null}>
        {showExport && !isStaff && <GlobalExport recorder={recorder} onClose={() => setShowExport(false)} />}
        {showAbout && !isStaff && <AboutPage onClose={() => setShowAbout(false)} />}
        {overlay === 'proven' && !isStaff && (
          <div className="fixed inset-0 z-[200] overflow-y-auto overflow-x-clip" style={{ background: 'var(--bg)' }}>
            <ProvenMethodsAudit onBack={() => setOverlay(null)} recorderName={recorder} />
          </div>
        )}
        {overlay === 'kitchen' && !isStaff && <KitchenTaskManager onClose={() => setOverlay(null)} />}
      </Suspense>
    </div>
  );
}

export default App;
