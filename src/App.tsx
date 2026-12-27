import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useStore } from './hooks/useStore';
import { LoginScreen } from './features/auth/LoginScreen';
import { logout, saveAppData, isAuthError } from './api/drive';
import { SalesScreen } from './features/sales/SalesScreen';
import { ExpensesScreen } from './features/expenses/ExpensesScreen';
import { PurchasesScreen } from './features/purchases/PurchasesScreen';
import { InventoryScreen } from './features/inventory/InventoryScreen';
import { SettingsScreen } from './features/settings/SettingsScreen';
import { ReportsScreen } from './features/reports/ReportsScreen';
import { BlueReturnScreen } from './features/reports/BlueReturnScreen';
import { ShortcutHelpModal } from './components/ShortcutHelpModal';
import { createNewYearData } from './utils/bookkeeping';
import { createDemoAppData, isDemoMode } from './utils/demoData';
import { MobileEntryScreen } from './features/mobile/MobileEntryScreen';

const ALL_TABS = [
  { id: 'settings', label: '開始仕訳' },
  { id: 'sales', label: '売上' },
  { id: 'expenses', label: '費用' },
  { id: 'purchases', label: '仕入', inventoryOnly: true },
  { id: 'inventory', label: '棚卸', inventoryOnly: true },
  { id: 'reports', label: '帳票' },
  { id: 'blue-return', label: '青色申告' },
] as const;

const VALID_TAB_IDS: string[] = ALL_TABS.map((t) => t.id);

// デモモードでは帳票・青色申告タブをぼかして、ログインしないと見られないようにする
function DemoLocked({ onLogin, children }: { onLogin: () => void; children: React.ReactNode }) {
  return (
    <div className="relative">
      <div className="blur-md select-none pointer-events-none" aria-hidden="true">
        {children}
      </div>
      <div className="absolute inset-0 flex items-start justify-center pt-24">
        <div className="bg-white/95 border border-gray-200 rounded-lg shadow-lg px-6 py-5 text-center mx-4">
          <p className="text-sm text-gray-700 mb-3">この画面はログイン後にご覧いただけます。</p>
          <button
            onClick={onLogin}
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-5 py-2.5 rounded transition-colors"
          >
            ログインして見る（無料）
          </button>
        </div>
      </div>
    </div>
  );
}

function App() {
  const isAuthenticated = useStore((state) => state.isAuthenticated);
  const userEmail = useStore((state) => state.userEmail);
  const setIsAuthenticated = useStore((state) => state.setIsAuthenticated);
  const currentYear = useStore((state) => state.currentYear);
  const setCurrentYear = useStore((state) => state.setCurrentYear);
  const appData = useStore((state) => state.appData);
  const setAppData = useStore((state) => state.setAppData);

  const [activeTab, setActiveTab] = useState(() => {
    const hash = window.location.hash.replace('#', '');
    return VALID_TAB_IDS.includes(hash) ? hash : 'sales';
  });

  const isDemo = useMemo(() => isDemoMode(), []);
  // スマホ用入力ページ: ?mobile=1 / /mobile で明示、?mobile=0 でPC版。
  // 指定がなければ、スマホ幅ではスマホ用ページを既定にする（選択は端末に保存）
  const isMobile = useMemo(() => {
    const param = new URLSearchParams(window.location.search).get('mobile');
    if (param === '1' || window.location.pathname === '/mobile') {
      localStorage.setItem('donburi-view', 'mobile');
      return true;
    }
    if (param === '0') {
      localStorage.setItem('donburi-view', 'pc');
      return false;
    }
    const saved = localStorage.getItem('donburi-view');
    if (saved === 'mobile') return true;
    if (saved === 'pc') return false;
    return window.matchMedia('(max-width: 768px)').matches;
  }, []);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved' | 'error'>('saved');
  const [saveAuthError, setSaveAuthError] = useState(false);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const isInitialLoad = useRef(true);
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visibleTabs = ALL_TABS;

  // デモモード（?demo=1）: サンプルデータでログイン済み状態にする。Driveへは保存しない
  useEffect(() => {
    if (!isDemo || appData) return;
    setAppData(createDemoAppData());
    setCurrentYear(new Date().getFullYear().toString());
    setIsAuthenticated(true, 'デモモード');
  }, [isDemo, appData, setAppData, setCurrentYear, setIsAuthenticated]);

  // 未作成の年度を選択した際、どのタブにいても前年から設定・期首残高を自動繰越して初期化する
  useEffect(() => {
    if (!appData || appData.years[currentYear]) return;
    const prevYearStr = String(parseInt(currentYear, 10) - 1);
    const prevYearData = appData.years[prevYearStr];
    const initialized = createNewYearData(prevYearData, prevYearStr);
    setAppData({
      ...appData,
      years: {
        ...appData.years,
        [currentYear]: initialized,
      },
    });
  }, [appData, currentYear, setAppData]);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace('#', '');
      if (VALID_TAB_IDS.includes(hash)) {
        setActiveTab(hash);
      } else if (!hash) {
        setActiveTab('sales');
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleTabClick = useCallback((tabId: string) => {
    setActiveTab(tabId);
    window.location.hash = tabId;
  }, []);

  const handleLogout = () => {
    if (isDemo) {
      window.location.href = window.location.pathname;
      return;
    }
    logout();
    setIsAuthenticated(false);
  };

  const doSave = useCallback(async (data: NonNullable<typeof appData>) => {
    if (isDemo) {
      setSaveStatus('saved');
      return;
    }
    setSaveStatus('saving');
    try {
      await saveAppData(data);
      setSaveAuthError(false);
      setSaveStatus('saved');
    } catch (error) {
      console.error('自動保存に失敗しました:', error);
      setSaveAuthError(isAuthError(error));
      setSaveStatus('error');
    }
  }, [isDemo]);

  useEffect(() => {
    if (!appData || isDemo) return;

    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      return;
    }

    setSaveStatus('unsaved');

    if (autoSaveTimer.current) {
      clearTimeout(autoSaveTimer.current);
    }

    autoSaveTimer.current = setTimeout(() => {
      void doSave(appData);
    }, 3000);

    return () => {
      if (autoSaveTimer.current) {
        clearTimeout(autoSaveTimer.current);
      }
    };
  }, [appData, doSave, isDemo]);

  // グローバルキーボードショートカット（Alt+1..7 タブ切替 / Alt+S 即時保存 / ? ヘルプ）
  useEffect(() => {
    if (!isAuthenticated) return;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;

      // Alt + 1..7 で表示タブ切替
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
        const idx = parseInt(e.key, 10) - 1;
        if (idx >= 0 && idx < visibleTabs.length) {
          e.preventDefault();
          handleTabClick(visibleTabs[idx].id);
        }
        return;
      }

      // Alt + S で即時保存
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (appData) {
          if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
          void doSave(appData);
        }
        return;
      }

      // 入力欄の外で '?' を押すとショートカット一覧を開く
      const target = e.target as HTMLElement | null;
      const isEditingField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (!isEditingField && !e.ctrlKey && !e.altKey && !e.metaKey && e.key === '?') {
        e.preventDefault();
        setShowShortcutHelp((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isAuthenticated, visibleTabs, handleTabClick, appData, doSave]);

  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  // 現在年を中心に前後3年 + 保存済みデータの年 + 選択中の年
  const thisYear = new Date().getFullYear();
  const yearSet = new Set<number>();
  for (let y = thisYear - 3; y <= thisYear + 3; y++) yearSet.add(y);
  Object.keys(appData?.years ?? {}).forEach((k) => {
    if (/^\d{4}$/.test(k)) yearSet.add(Number(k));
  });
  if (/^\d{4}$/.test(currentYear)) yearSet.add(Number(currentYear));
  const yearOptions = Array.from(yearSet).sort((a, b) => b - a).map(String);

  const renderSaveStatus = () => {
    if (isDemo) {
      return (
        <span className="text-orange-600 text-xs sm:text-sm font-medium whitespace-nowrap">
          デモ（保存されません）
        </span>
      );
    }
    switch (saveStatus) {
      case 'saved':
        return (
          <span className="text-green-600 text-xs sm:text-sm font-medium flex items-center whitespace-nowrap">
            保存済み
          </span>
        );
      case 'saving':
        return (
          <span className="text-blue-600 text-xs sm:text-sm font-medium flex items-center whitespace-nowrap">
            保存中...
          </span>
        );
      case 'unsaved':
        return (
          <button
            type="button"
            onClick={() => {
              if (appData) {
                if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
                void doSave(appData);
              }
            }}
            className="text-gray-500 hover:text-blue-600 text-xs sm:text-sm font-medium flex items-center whitespace-nowrap underline-offset-2 hover:underline"
            title="クリックまたは Alt+S で今すぐ保存"
          >
            未保存
          </button>
        );
      case 'error':
        return (
          <span className="text-red-600 text-xs sm:text-sm font-medium flex items-center gap-1 whitespace-nowrap">
            <span>{saveAuthError ? '期限切れ' : '保存失敗'}</span>
            {saveAuthError ? (
              <button onClick={handleLogout} className="underline whitespace-nowrap py-1">
                再ログイン
              </button>
            ) : (
              <button
                onClick={() => appData && void doSave(appData)}
                className="underline whitespace-nowrap py-1"
              >
                再試行
              </button>
            )}
          </span>
        );
      default:
        return null;
    }
  };

  if (isMobile && !isDemo) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <header className="bg-white border-b border-gray-200 no-print">
          <div className="max-w-md mx-auto px-4 py-3 flex items-center justify-between">
            <span className="font-bold text-gray-800">どんぶり帳簿</span>
            <div className="flex items-center gap-3">
              {renderSaveStatus()}
              <a href="/?mobile=0" className="text-sm font-medium text-gray-500 hover:text-gray-700">
                PC版
              </a>
              <button
                onClick={handleLogout}
                className="text-sm font-medium text-gray-500 hover:text-gray-700"
              >
                ログアウト
              </button>
            </div>
          </div>
        </header>
        <main className="px-4 py-4 flex-grow w-full">
          <MobileEntryScreen />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {showShortcutHelp && <ShortcutHelpModal onClose={() => setShowShortcutHelp(false)} />}

      <header className="bg-white shadow-sm border-b border-gray-200 sticky top-0 z-20 no-print">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 min-h-14 sm:h-16 py-2 sm:py-0 flex flex-wrap justify-between items-center gap-2">
          <div className="flex items-center shrink-0">
            <h1 className="text-base sm:text-xl font-bold text-gray-900 whitespace-nowrap">
              どんぶり帳簿
            </h1>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <div className="flex items-center space-x-2">
              <label
                htmlFor="year-select"
                className="text-sm font-medium text-gray-700 hidden sm:block"
              >
                年度:
              </label>
              <select
                id="year-select"
                aria-label="年度"
                value={currentYear}
                onChange={(e) => setCurrentYear(e.target.value)}
                className="block pl-2.5 pr-7 sm:pl-3 sm:pr-8 py-1.5 min-h-[38px] sm:min-h-0 text-sm border-gray-300 focus:outline-none focus:ring-blue-500 focus:border-blue-500 rounded-md border bg-white"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}年
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowShortcutHelp(true)}
              className="hidden md:inline-flex items-center gap-1 text-xs font-medium text-gray-600 hover:text-blue-700 bg-gray-100 hover:bg-blue-50 px-2.5 py-1.5 rounded border border-gray-200 transition-colors"
              title="キーボードショートカット一覧 (?)"
            >
              <span className="font-mono font-bold">?</span>
              <span>ショートカット</span>
            </button>

            <div className="sm:min-w-20 flex justify-end">{renderSaveStatus()}</div>

            <div className="text-sm text-gray-500 hidden lg:block">{userEmail}</div>
            <button
              onClick={handleLogout}
              className="text-xs sm:text-sm font-medium text-gray-500 hover:text-gray-700 focus:outline-none whitespace-nowrap py-1.5 px-1.5 sm:px-0 min-h-[38px] sm:min-h-0 flex items-center"
            >
              {isDemo ? 'デモを終了' : 'ログアウト'}
            </button>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 overflow-x-auto no-scrollbar">
          <nav className="flex gap-1 sm:gap-8" aria-label="Tabs">
            {visibleTabs.map((tab, idx) => (
              <button
                key={tab.id}
                onClick={() => handleTabClick(tab.id)}
                title={`${tab.label} (Alt+${idx + 1})`}
                className={`
                  whitespace-nowrap shrink-0 py-3 px-2.5 sm:px-1 min-h-[44px] flex items-center gap-1.5 border-b-2 font-medium text-sm transition-colors
                  ${
                    activeTab === tab.id
                      ? 'border-blue-500 text-blue-600'
                      : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                  }
                `}
              >
                <span>{tab.label}</span>
              </button>
            ))}
          </nav>
        </div>
      </header>

      {isDemo && (
        <div className="bg-orange-100 border-b border-orange-200 text-orange-800 text-sm text-center px-4 py-2 no-print">
          デモモードです。サンプルデータで操作できます。入力内容は保存されません。
        </div>
      )}

      <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 flex-grow w-full">
        {activeTab === 'sales' && <SalesScreen />}
        {activeTab === 'expenses' && <ExpensesScreen />}
        {activeTab === 'purchases' && <PurchasesScreen />}
        {activeTab === 'inventory' && <InventoryScreen />}
        {activeTab === 'reports' &&
          (isDemo ? (
            <DemoLocked onLogin={handleLogout}>
              <ReportsScreen />
            </DemoLocked>
          ) : (
            <ReportsScreen />
          ))}
        {activeTab === 'blue-return' &&
          (isDemo ? (
            <DemoLocked onLogin={handleLogout}>
              <BlueReturnScreen />
            </DemoLocked>
          ) : (
            <BlueReturnScreen />
          ))}
        {activeTab === 'settings' && <SettingsScreen />}
      </main>

      <footer className="bg-white border-t border-gray-200 mt-auto no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col md:flex-row justify-between items-center space-y-4 md:space-y-0 text-sm text-gray-500">
          <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            <a href="/manual.html" className="hover:text-gray-900 hover:underline">
              操作マニュアル
            </a>
            <a href="/terms.html" className="hover:text-gray-900 hover:underline">
              利用規約
            </a>
            <a href="/privacy.html" className="hover:text-gray-900 hover:underline">
              プライバシーポリシー
            </a>
            <a href="/legal-basis.html" className="hover:text-gray-900 hover:underline">
              法的根拠
            </a>
          </div>
          <div>&copy; {new Date().getFullYear()} どんぶり帳簿</div>
        </div>
      </footer>
    </div>
  );
}

export default App;
