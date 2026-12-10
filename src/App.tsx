import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Calculator,
  CalendarCog,
  Coffee,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import {
  fetchAuthSession,
  fetchWorkspace,
  logoutAdminApi,
  UnauthorizedError,
} from './api.ts';
import { CherryCostingView } from './components/CherryCostingView.tsx';
import { CourseFeesView } from './components/CourseFeesView.tsx';
import { CreditDuesView } from './components/CreditDuesView.tsx';
import { DashboardView, type NavTab, type SalesQuickMode } from './components/DashboardView.tsx';
import { FinancialYearSetupView } from './components/FinancialYearSetupView.tsx';
import { InventoryView } from './components/InventoryView.tsx';
import { LoginView } from './components/LoginView.tsx';
import { PurchasesView } from './components/PurchasesView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { SalaryManagementView } from './components/SalaryManagementView.tsx';
import { SalesExpensesView } from './components/SalesExpensesView.tsx';
import type { AuthSessionStatus, WorkspaceData } from './types.ts';
import { DEFAULT_SETTINGS } from './types.ts';

const EMPTY_WORKSPACE: WorkspaceData = {
  status: {
    configured: false,
    connected: false,
    missingEnvVars: [],
    sheetId: '',
    sheetTitle: '',
    serviceAccountEmail: '',
    projectId: '',
  },
  settings: { ...DEFAULT_SETTINGS },
  inventory: [],
  transactions: [],
  enrollments: [],
  stockMovements: [],
  staffList: [],
  salaryRecords: [],
  purchases: [],
  creditPayments: [],
  cherryBatches: [],
};

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [authSession, setAuthSession] = useState<AuthSessionStatus>({
    authenticated: false,
    adminConfigured: true,
  });

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [salesQuickMode, setSalesQuickMode] = useState<SalesQuickMode>('sale');
  const [restockItemId, setRestockItemId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [data, setData] = useState<WorkspaceData>(EMPTY_WORKSPACE);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);
    try {
      const workspace = await fetchWorkspace();
      setData(workspace);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        setAuthSession((prev) => ({ ...prev, authenticated: false }));
        setData(EMPTY_WORKSPACE);
        return;
      }
      setLoadError(err instanceof Error ? err.message : 'Unable to load workspace data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const session = await fetchAuthSession();
        if (!active) return;
        setAuthSession(session);
        if (session.authenticated) {
          await loadWorkspace(false);
        }
      } catch {
        if (active) {
          setAuthSession({ authenticated: false, adminConfigured: true });
        }
      } finally {
        if (active) setAuthChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadWorkspace]);

  async function handleLoginSuccess(session: AuthSessionStatus) {
    setAuthSession(session);
    setActiveTab('dashboard');
    await loadWorkspace(false);
  }

  async function handleLogout() {
    try {
      await logoutAdminApi();
    } catch {
      // ignore network error on logout; clear client state anyway
    }
    setAuthSession((prev) => ({ ...prev, authenticated: false, username: undefined }));
    setData(EMPTY_WORKSPACE);
    setLoadError(null);
    setMobileMenuOpen(false);
  }

  function handleQuickAction(mode: SalesQuickMode) {
    setSalesQuickMode(mode);
    setActiveTab('sales');
    setMobileMenuOpen(false);
  }

  function handleQuickRestock(itemId: string) {
    setRestockItemId(itemId);
    setActiveTab('inventory');
    setMobileMenuOpen(false);
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#FAF9F7] flex items-center justify-center p-4">
        <div className="text-sm text-stone-500">Checking session...</div>
      </div>
    );
  }

  if (!authSession.authenticated) {
    return (
      <LoginView
        adminConfigured={authSession.adminConfigured}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  const navItems: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'sales', label: 'Sales & Expenses', icon: Receipt },
    { id: 'credit-dues', label: 'Credit / Dues', icon: CreditCard },
    { id: 'course-fees', label: 'Course Fees', icon: BookOpen },
    { id: 'purchases', label: 'Purchases', icon: ShoppingBag },
    { id: 'inventory', label: 'Inventory', icon: Package },
    { id: 'cherry-costing', label: 'Cherry & Batch Costing', icon: Calculator },
    { id: 'salary', label: 'Salary Management', icon: Users },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'fy-setup', label: 'Financial Year Setup', icon: CalendarCog },
  ];

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-stone-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-stone-200 min-h-screen sticky top-0 h-screen">
        <div className="px-5 py-5 border-b border-stone-200 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-md bg-stone-900 text-white flex items-center justify-center shrink-0">
            <Coffee className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-stone-900 tracking-tight truncate">
              {data.settings.business_name}
            </div>
            <div className="text-xs text-stone-500 font-mono truncate">
              {data.settings.fy_label}
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-stone-900 text-white'
                    : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-stone-200 space-y-3">
          <div className="text-xs text-stone-500 space-y-0.5">
            <div className="font-medium text-stone-700 truncate">
              {data.status.connected
                ? data.status.sheetTitle || 'Google Sheet Connected'
                : 'Google Sheet Disconnected'}
            </div>
            <div className="truncate">
              {authSession.username ? `Admin: ${authSession.username}` : 'Admin session active'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Mobile Top Navigation */}
      <header className="no-print lg:hidden bg-white border-b border-stone-200 px-4 py-3 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-md bg-stone-900 text-white flex items-center justify-center shrink-0">
            <Coffee className="w-3.5 h-3.5" />
          </div>
          <span className="text-sm font-bold text-stone-900 truncate">
            {data.settings.business_name}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-label="Toggle navigation"
          className="p-2 text-stone-700 hover:bg-stone-100 rounded-md"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {mobileMenuOpen && (
        <div className="no-print lg:hidden bg-white border-b border-stone-200 px-3 py-2 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md ${
                  isActive ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50 rounded-md"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Logout</span>
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="no-print hidden lg:flex items-center justify-between gap-8 px-8 py-3.5 bg-white border-b border-stone-200">
          <div className="text-xs text-stone-500 flex items-center gap-2">
            <span>{data.settings.business_name}</span>
            <span aria-hidden="true">/</span>
            <span className="font-medium text-stone-900">{activeNavLabel}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-stone-500 font-mono">
              {data.settings.fy_label} · {data.settings.currency}
            </span>
            <button
              type="button"
              onClick={() => loadWorkspace(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Syncing...' : 'Sync Sheet'}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto print-full">
          {loadError && (
            <div className="mb-6 px-4 py-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-900">
              {loadError}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              data={data}
              loading={loading}
              onNavigate={setActiveTab}
              onQuickAction={handleQuickAction}
              onQuickRestock={handleQuickRestock}
            />
          )}

          {activeTab === 'sales' && (
            <SalesExpensesView
              data={data}
              initialMode={salesQuickMode}
              onRefresh={() => loadWorkspace(false)}
            />
          )}

          {activeTab === 'credit-dues' && (
            <CreditDuesView
              data={data}
              onRefresh={() => loadWorkspace(false)}
            />
          )}

          {activeTab === 'course-fees' && (
            <CourseFeesView
              data={data}
              onRefresh={() => loadWorkspace(false)}
            />
          )}

          {activeTab === 'purchases' && (
            <PurchasesView
              data={data}
              onRefresh={() => loadWorkspace(false)}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              data={data}
              initialAdjustItemId={restockItemId}
              onClearInitialAdjust={() => setRestockItemId(null)}
              onRefresh={() => loadWorkspace(false)}
            />
          )}

          {activeTab === 'cherry-costing' && (
            <CherryCostingView
              data={data}
              onRefresh={() => loadWorkspace(false)}
            />
          )}

          {activeTab === 'salary' && (
            <SalaryManagementView
              data={data}
              onRefresh={() => loadWorkspace(false)}
            />
          )}

          {activeTab === 'reports' && <ReportsView data={data} />}

          {activeTab === 'fy-setup' && (
            <FinancialYearSetupView
              data={data}
              onRefresh={() => loadWorkspace(false)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
