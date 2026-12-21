import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { AppDataProvider, useAppData } from './context/AppDataContext';
import { FocusProvider } from './context/FocusContext';
import { MultiplayerProvider, useMultiplayer } from './context/MultiplayerContext';
import { BottomNav } from './components/BottomNav';
import { FloatingFocusPill } from './components/FloatingFocusPill';
import { FocusFinishModal } from './components/FocusFinishModal';
import { UpdateModal } from './components/UpdateModal';
import { CoopApprovalBanner } from './components/multiplayer/CoopApprovalBanner';
import { useAppUpdater } from './hooks/useAppUpdater';
import { TodayPage } from './pages/TodayPage';
import { FocusPage } from './pages/FocusPage';
import { MultiplayerPage } from './pages/MultiplayerPage';
import { ReviewPage } from './pages/ReviewPage';
import { ProfilePage } from './pages/ProfilePage';

function AppShell() {
  const { ready, activeTab, setActiveTab, settings, toast } = useAppData();
  const mp = useMultiplayer();
  const updater = useAppUpdater(toast);
  const mpEnabled = Boolean(settings.multiplayerEnabled);

  useEffect(() => {
    if (!mpEnabled && activeTab === 'multiplayer') {
      setActiveTab('profile');
    }
  }, [activeTab, mpEnabled, setActiveTab]);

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
        {activeTab === 'multiplayer' && mpEnabled && <MultiplayerPage />}
        {activeTab === 'review' && <ReviewPage />}
        {activeTab === 'profile' && (
          <ProfilePage
            autoUpdateEnabled={updater.autoUpdateEnabled}
            onToggleAutoUpdate={updater.toggleAutoUpdate}
            checkingUpdate={updater.checkingUpdate}
            latestRelease={updater.latestRelease}
            onCheckUpdate={() => void updater.manualCheckUpdate()}
            onOpenUpdaterPanel={() => void updater.openUpdaterPanel()}
          />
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
