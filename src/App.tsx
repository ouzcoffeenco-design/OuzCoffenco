import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Calculator,
  CalendarCog,
  ChevronDown,
  CreditCard,
  Landmark,
  LayoutDashboard,
  Leaf,
  LogOut,
  Menu,
  Package,
  Receipt,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  fetchAuthSession,
  fetchWorkspace,
  logoutAdminApi,
  UnauthorizedError,
} from './api.ts';
import { CashBankView } from './components/CashBankView.tsx';
import { CherryCostingView } from './components/CherryCostingView.tsx';
import { CompanyLogo } from './components/CompanyLogo.tsx';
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
import { StaffAuditView } from './components/StaffAuditView.tsx';
import type { AuthSessionStatus, SalaryRecordType, UserRole, WorkspaceData } from './types.ts';
import { DEFAULT_SETTINGS } from './types.ts';

const STAFF_ALLOWED_TABS: ReadonlyArray<NavTab> = [
  'dashboard',
  'sales',
  'purchases',
  'inventory',
  'cherry-costing',
  'course-fees',
];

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
  cashBankEntries: [],
  staffAccess: [],
  auditLogs: [],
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
  const [payrollModalTrigger, setPayrollModalTrigger] = useState<SalaryRecordType | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const [data, setData] = useState<WorkspaceData>(EMPTY_WORKSPACE);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const formattedTodayChip = useMemo(() => {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date());
  }, []);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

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
    setAuthSession((prev) => ({
      authenticated: false,
      adminConfigured: prev.adminConfigured,
    }));
    setActiveTab('dashboard');
    setData(EMPTY_WORKSPACE);
    setLoadError(null);
    setMobileMenuOpen(false);
    setMoreMenuOpen(false);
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

  function handleOpenPayrollAction(mode: SalaryRecordType) {
    setPayrollModalTrigger(mode);
    setActiveTab('salary');
    setMobileMenuOpen(false);
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] flex items-center justify-center p-4">
        <div className="text-sm text-[#78655C]">Checking session...</div>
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

  const userRole: UserRole = authSession.role === 'staff' ? 'staff' : 'admin';
  const effectiveTab: NavTab =
    userRole === 'staff' && !STAFF_ALLOWED_TABS.includes(activeTab) ? 'dashboard' : activeTab;

  const primaryNavItems: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> =
    userRole === 'staff'
      ? [
          { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
          { id: 'sales', label: 'Sales / Sale Entry', icon: Receipt },
          { id: 'purchases', label: 'Purchases', icon: ShoppingBag },
          { id: 'inventory', label: 'Inventory', icon: Package },
          { id: 'cherry-costing', label: 'Red Cherry COGS', icon: Calculator },
          { id: 'course-fees', label: 'Course Batches', icon: BookOpen },
        ]
      : [
          { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
          { id: 'purchases', label: 'Purchases', icon: ShoppingBag },
          { id: 'cherry-costing', label: 'Red Cherry COGS', icon: Calculator },
          { id: 'course-fees', label: 'Course Batches', icon: BookOpen },
          { id: 'salary', label: 'Payroll & Staff', icon: Users },
          { id: 'owner-capital', label: 'Owner Capital', icon: Landmark },
          { id: 'cash-bank', label: 'Cash & Bank', icon: Wallet },
        ];

  const secondaryNavItems: Array<{ id: NavTab; label: string; icon: typeof Receipt }> =
    userRole === 'staff'
      ? []
      : [
          { id: 'sales', label: 'Sales & Ledger', icon: Receipt },
          { id: 'credit-dues', label: 'Credit / Dues', icon: CreditCard },
          { id: 'inventory', label: 'Inventory', icon: Package },
          { id: 'reports', label: 'Reports', icon: BarChart3 },
          { id: 'fy-setup', label: 'FY Setup', icon: CalendarCog },
          { id: 'staff-audit', label: 'Staff & Audit Log', icon: ShieldCheck },
        ];

  const activeSecondaryItem = secondaryNavItems.find((item) => item.id === effectiveTab) || null;
  const userBadgeLabel =
    userRole === 'staff'
      ? `Staff: ${authSession.staffName || authSession.staffId || 'Staff'}`
      : 'Admin Workspace';

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#211410] flex flex-col">
      {/* Top Header */}
      <header className="no-print bg-white/95 backdrop-blur-xs border-b border-[#E8DFD5] sticky top-0 z-30">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8">
          {/* Row 1: Brand Signature & Workspace Chips */}
          <div className="py-3.5 flex flex-wrap items-center justify-between gap-4 border-b border-[#F2EAE1]">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="flex items-center gap-3 text-left cursor-pointer"
            >
              <CompanyLogo size="md" alt="Oujet Coffee & Co. Logo" />
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-base sm:text-lg font-bold tracking-tight text-[#211410]">
                    OUJET COFFEE &amp; CO.
                  </span>
                  <Leaf className="w-3.5 h-3.5 text-[#D95D39]" aria-hidden="true" />
                </div>
                <div className="text-[11px] font-medium text-[#78655C]">
                  Specialty Roastery &amp; Academy
                </div>
              </div>
            </button>

            {/* Right Chips & Utility Actions */}
            <div className="hidden lg:flex items-center gap-2.5 flex-wrap">
              <span className="px-3 py-1.5 text-xs font-medium text-[#5A473E] bg-[#FAF8F5] border border-[#E8DFD5] rounded-full whitespace-nowrap">
                {formattedTodayChip}
              </span>
              <span className="px-3 py-1.5 text-xs font-medium text-[#211410] bg-[#FAF8F5] border border-[#E8DFD5] rounded-full whitespace-nowrap font-mono tabular-nums">
                {data.settings.fy_label} (Shrawan 1st – Ashar last, AD)
              </span>
              <span
                title={userRole === 'staff' && authSession.staffId ? `Staff ID: ${authSession.staffId}` : undefined}
                className="px-3 py-1.5 text-xs font-semibold text-[#D95D39] bg-[#FDF2EE] border border-[#F4CFC2] rounded-full whitespace-nowrap"
              >
                {userBadgeLabel}
              </span>

              <button
                type="button"
                onClick={() => loadWorkspace(true)}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#211410] bg-white border border-[#DDD2C6] rounded-full hover:bg-[#FAF7F3] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{refreshing ? 'Syncing...' : 'Sync Sheet'}</span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#78655C] bg-white border border-[#DDD2C6] rounded-full hover:text-[#211410] hover:bg-[#FAF7F3] whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Switch User / Logout</span>
              </button>
            </div>

            {/* Mobile Controls */}
            <div className="flex lg:hidden items-center gap-2">
              <button
                type="button"
                onClick={() => loadWorkspace(true)}
                disabled={refreshing}
                aria-label="Sync Google Sheet"
                className="p-2 text-[#5A473E] bg-[#FAF8F5] border border-[#E8DFD5] rounded-lg"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Toggle navigation"
                className="p-2 text-[#211410] hover:bg-[#F3ECE4] rounded-lg"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Row 2: Horizontal Pill Navigation Bar (Desktop) */}
          <div className="hidden lg:flex items-center justify-between gap-4 py-2.5">
            <nav className="flex items-center gap-1.5 overflow-x-auto">
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = effectiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMoreMenuOpen(false);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-[#D95D39] text-white shadow-xs'
                        : 'text-[#5A473E] hover:text-[#211410] hover:bg-[#F3ECE4]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Secondary Modules Dropdown (Admin Only) */}
            {secondaryNavItems.length > 0 && (
              <div ref={moreMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full border transition-colors whitespace-nowrap cursor-pointer ${
                    activeSecondaryItem
                      ? 'bg-[#211410] text-white border-[#211410]'
                      : 'bg-[#FAF8F5] text-[#5A473E] border-[#E8DFD5] hover:text-[#211410] hover:bg-[#F3ECE4]'
                  }`}
                >
                  <span>{activeSecondaryItem ? activeSecondaryItem.label : 'Ledger & Reports'}</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {moreMenuOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white border border-[#E8DFD5] rounded-xl shadow-lg py-1.5 z-50">
                    {secondaryNavItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = effectiveTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveTab(item.id);
                            setMoreMenuOpen(false);
                          }}
                          className={`w-full flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-left transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#FDF2EE] text-[#D95D39] font-semibold'
                              : 'text-[#211410] hover:bg-[#FAF7F3]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-white border-t border-[#E8DFD5] px-4 py-3 space-y-3">
            <div className="flex flex-wrap gap-2 text-[11px] text-[#5A473E]">
              <span className="px-2.5 py-1 rounded-full bg-[#FAF8F5] border border-[#E8DFD5]">
                {formattedTodayChip}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#FAF8F5] border border-[#E8DFD5] font-mono">
                {data.settings.fy_label}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#FDF2EE] text-[#D95D39] font-semibold">
                {userBadgeLabel}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {[...primaryNavItems, ...secondaryNavItems].map((item) => {
                const Icon = item.icon;
                const isActive = effectiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg ${
                      isActive
                        ? 'bg-[#D95D39] text-white'
                        : 'text-[#5A473E] bg-[#FAF8F5] hover:bg-[#F3ECE4]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#B42318] bg-red-50 rounded-lg"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Switch User / Logout</span>
            </button>
          </div>
        )}
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-6 print-full">
        {loadError && (
          <div className="mb-6 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-900">
            {loadError}
          </div>
        )}

        {effectiveTab === 'dashboard' && (
          <DashboardView
            data={data}
            loading={loading}
            userRole={userRole}
            onNavigate={setActiveTab}
            onQuickAction={handleQuickAction}
            onQuickRestock={handleQuickRestock}
            onOpenPayrollAction={handleOpenPayrollAction}
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'sales' && (
          <SalesExpensesView
            data={data}
            userRole={userRole}
            initialMode={userRole === 'staff' ? 'sale' : salesQuickMode}
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'credit-dues' && userRole === 'admin' && (
          <CreditDuesView
            data={data}
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'course-fees' && (
          <CourseFeesView
            data={data}
            userRole={userRole}
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'purchases' && (
          <PurchasesView
            data={data}
            userRole={userRole}
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'inventory' && (
          <InventoryView
            data={data}
            userRole={userRole}
            initialAdjustItemId={restockItemId}
            onClearInitialAdjust={() => setRestockItemId(null)}
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'cherry-costing' && (
          <CherryCostingView
            data={data}
            userRole={userRole}
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'owner-capital' && userRole === 'admin' && (
          <CashBankView
            data={data}
            initialMode="owner"
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'cash-bank' && userRole === 'admin' && (
          <CashBankView
            data={data}
            initialMode="transfer"
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'salary' && userRole === 'admin' && (
          <SalaryManagementView
            data={data}
            initialPayoutMode={payrollModalTrigger}
            onClearInitialPayoutMode={() => setPayrollModalTrigger(null)}
            onOpenStaffAudit={() => setActiveTab('staff-audit')}
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'reports' && userRole === 'admin' && (
          <ReportsView
            data={data}
            onOpenStaffAudit={() => setActiveTab('staff-audit')}
          />
        )}

        {effectiveTab === 'fy-setup' && userRole === 'admin' && (
          <FinancialYearSetupView
            data={data}
            onRefresh={() => loadWorkspace(false)}
          />
        )}

        {effectiveTab === 'staff-audit' && userRole === 'admin' && (
          <StaffAuditView
            data={data}
            onRefresh={() => loadWorkspace(false)}
          />
        )}
      </main>
    </div>
  );
}
