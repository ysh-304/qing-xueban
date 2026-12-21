import { Suspense, lazy, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { AppDataProvider, useAppData } from './context/AppDataContext';
import { FocusProvider, useFocus } from './context/FocusContext';
import { MultiplayerProvider, useMultiplayer } from './context/MultiplayerContext';
import { BottomNav } from './components/BottomNav';
import { FloatingFocusPill } from './components/FloatingFocusPill';
import { FocusFinishModal } from './components/FocusFinishModal';
import { UpdateModal } from './components/UpdateModal';
import { CoopApprovalBanner } from './components/multiplayer/CoopApprovalBanner';
import { useAppUpdater } from './hooks/useAppUpdater';
import { TodayPage } from './pages/TodayPage';
import { FocusPage } from './pages/FocusPage';

const MultiplayerPage = lazy(() =>
  import('./pages/MultiplayerPage').then((m) => ({ default: m.MultiplayerPage })),
);
const ReviewPage = lazy(() =>
  import('./pages/ReviewPage').then((m) => ({ default: m.ReviewPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);

function PageLoadingFallback() {
  return (
    <div className="flex min-h-[45vh] flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
      <Loader2 className="h-6 w-6 animate-spin text-blue-700 dark:text-sky-400" />
      <p className="text-xs font-medium">正在按需加载页面…</p>
    </div>
  );
}

function AppShell() {
  const { ready, activeTab, setActiveTab, settings, toast } = useAppData();
  const { active, togglePause, finishNow, openAbandonModal, unlockActiveByApproval } = useFocus();
  const mp = useMultiplayer();
  const updater = useAppUpdater(toast);
  const mpEnabled = Boolean(settings.multiplayerEnabled);

  useEffect(() => {
    if (!mpEnabled && activeTab === 'multiplayer') {
      setActiveTab('profile');
    }
  }, [activeTab, mpEnabled, setActiveTab]);

  // 全局消费队友审批通过结果：无论用户当前位于哪个 Tab 均即时生效
  useEffect(() => {
    const approved = mp.approvedUnlockRequest;
    if (!approved || approved.action === 'leave_room' || !active || approved.sessionId !== active.sessionId) return;
    mp.consumeApprovedUnlock(approved.id);
    if (approved.action === 'pause') {
      if (active.isRunning) togglePause();
      setActiveTab('focus');
    } else if (approved.action === 'finish') {
      finishNow();
    } else {
      unlockActiveByApproval();
      setActiveTab('focus');
      openAbandonModal();
    }
  }, [
    active,
    finishNow,
    mp.approvedUnlockRequest,
    mp.consumeApprovedUnlock,
    openAbandonModal,
    setActiveTab,
    togglePause,
    unlockActiveByApproval,
  ]);

  if (!ready) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F5F7FB] text-slate-600 dark:bg-[#0F172A] dark:text-slate-300">
        <Loader2 className="h-7 w-7 animate-spin text-blue-700 dark:text-sky-400" />
        <p className="text-xs font-medium">正在加载本地学习数据…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F7FB] pt-safe text-slate-900 dark:bg-[#0F172A] dark:text-slate-100">
      <FloatingFocusPill />
      <CoopApprovalBanner />
      <main className="mx-auto max-w-2xl px-4 pb-24 pt-3">
        {activeTab === 'today' && <TodayPage />}
        {activeTab === 'focus' && <FocusPage />}
        {activeTab === 'multiplayer' && mpEnabled && (
          <Suspense fallback={<PageLoadingFallback />}>
            <MultiplayerPage />
          </Suspense>
        )}
        {activeTab === 'review' && (
          <Suspense fallback={<PageLoadingFallback />}>
            <ReviewPage />
          </Suspense>
        )}
        {activeTab === 'profile' && (
          <Suspense fallback={<PageLoadingFallback />}>
            <ProfilePage
              autoUpdateEnabled={updater.autoUpdateEnabled}
              onToggleAutoUpdate={updater.toggleAutoUpdate}
              checkingUpdate={updater.checkingUpdate}
              latestRelease={updater.latestRelease}
              onCheckUpdate={() => void updater.manualCheckUpdate()}
              onOpenUpdaterPanel={() => void updater.openUpdaterPanel()}
            />
          </Suspense>
        )}
      </main>
      <BottomNav
        hasAppUpdate={Boolean(updater.latestRelease?.hasUpdate)}
        multiplayerEnabled={mpEnabled}
        multiplayerUnread={mp.unreadCount}
        multiplayerOnline={mp.connectionState === 'connected'}
      />
      <FocusFinishModal />
      <UpdateModal
        open={updater.updateModalOpen}
        info={updater.latestRelease}
        onClose={() => updater.setUpdateModalOpen(false)}
        onNotify={toast}
        onIgnoreThisVersion={updater.ignoreVersion}
      />
    </div>
  );
}

export default function App() {
  return (
    <AppDataProvider>
      <FocusProvider>
        <MultiplayerProvider>
          <AppShell />
        </MultiplayerProvider>
      </FocusProvider>
    </AppDataProvider>
  );
}
