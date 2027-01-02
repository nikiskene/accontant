import {LanguageSwitcher,useLanguage} from '../features/austria/language';
import { ReactNode, useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import {
  Camera,
  LayoutDashboard,
  Plus,
  Receipt,
  Plane,
  Inbox,
  FileText,
  Settings,
  ClipboardList,
  LogOut,
  Menu,
  X,
  AlertCircle,
  Users,
  Building2,
  Package,
  Files,
  Home,
  MoreHorizontal,
  ShoppingCart,
  ShieldCheck,
  WalletCards,
  Bug,
  type LucideIcon,
} from 'lucide-react';
import { Button } from './Button';
import { Select } from './Select';
import { supabase } from '../lib/supabase';
import { SamlyFirstUseTour } from './SamlyFirstUseTour';
import { SamlyBugReport } from './SamlyBugReport';

interface LayoutProps {
  children: ReactNode;
}

interface NavItem {
  name: string;
  icon: LucideIcon;
  path: string;
  country?: string;
  section: 'Company' | 'Sales' | 'Costs' | 'Accounting' | 'Private' | 'Samly' | 'Samly admin';
}

type SamlyFreeSetupUsage = {
  plan_code: string;
  usage: { customers: number; invoices: number; receipts: number };
};

const navItems: NavItem[] = [
  { name: 'Companies', icon: Building2, path: '/companies', section: 'Company' },
  { name: 'E-invoicing', icon: ShieldCheck, path: '/e-invoicing', country: 'AE', section: 'Company' },
  { name: 'Company Credentials', icon: Building2, path: '/company-profile', section: 'Company' },
  { name: 'Bank Details', icon: Building2, path: '/company-banks', section: 'Company' },
  { name: 'Tax Years', icon: ClipboardList, path: '/austrian-tax-setup', section: 'Company' },
  { name: 'Dashboard', icon: LayoutDashboard, path: '/dashboard', section: 'Accounting' },
  { name: 'Quotes & Invoices', icon: Files, path: '/sales-documents', section: 'Sales' },
  { name: 'Receivables', icon: Files, path: '/receivables', section: 'Sales' },
  { name: 'Products & Services', icon: Package, path: '/catalog', section: 'Sales' },
  { name: 'Customers', icon: Users, path: '/customers', section: 'Sales' },
  { name: 'Document Layouts', icon: FileText, path: '/document-templates', section: 'Sales' },
  { name: 'New Sale', icon: Plus, path: '/new-sale', section: 'Sales' },
  { name: 'Receipt Scanner', icon: Camera, path: '/receipt-scanner', section: 'Costs' },
  { name: 'Receipt Inbox', icon: Inbox, path: '/receipt-inbox', section: 'Costs' },
  { name: 'New Expense', icon: Receipt, path: '/new-expense', section: 'Costs' },
  { name: 'Trips', icon: Plane, path: '/trips', section: 'Costs' },
  { name: 'Suppliers', icon: Users, path: '/suppliers', section: 'Costs' },
  { name: 'Supplier Invoices', icon: Receipt, path: '/supplier-invoices', section: 'Costs' },
  { name: 'Bank Inbox', icon: Inbox, path: '/bank-inbox', section: 'Accounting' },
  { name: 'Statement Imports', icon: Inbox, path: '/statement-imports', section: 'Accounting' },
  { name: 'Transactions', icon: FileText, path: '/transactions', section: 'Accounting' },
  { name: 'Reports', icon: ClipboardList, path: '/reports', section: 'Accounting' },
  { name: 'Declarations', icon: ClipboardList, path: '/austrian-declaration', country: 'AT', section: 'Accounting' },
  { name: 'Fixed Assets & AfA', icon: ClipboardList, path: '/fixed-assets', country: 'AT', section: 'Accounting' },
  { name: 'Company settings', icon: Settings, path: '/settings', section: 'Accounting' },
  { name: 'Audit Log', icon: FileText, path: '/audit-log', section: 'Accounting' },
  { name: 'Downpayment tracker', icon: ShieldCheck, path: '/private-insolvency', section: 'Private' },
  { name: 'Personal Spending', icon: WalletCards, path: '/personal-spending', section: 'Private' },
  { name: 'Downpayment tracker', icon: WalletCards, path: '/downpayment-tracker', section: 'Samly' },
];

export function Layout({ children }: LayoutProps) {
  const {t}=useLanguage();
  const { user, workspace, workspaces, workspaceId, selectWorkspace, taxYears, selectedTaxYearId, setSelectedTaxYearId, hasWorkspaceAccess, signOut } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [samlyAdmin, setSamlyAdmin] = useState(false);
  const [samlyAccount, setSamlyAccount] = useState(false);
  const [samlyFreeSetup, setSamlyFreeSetup] = useState<SamlyFreeSetupUsage | null>(null);
  useEffect(() => { void supabase.rpc('is_samly_admin').then(({ data }) => setSamlyAdmin(!!data)); }, []);
  useEffect(() => {
    void supabase.rpc('samly_free_setup_usage').then(({ data, error }) => {
      if (!error && data?.plan_code) { setSamlyAccount(true); if (data.plan_code === 'free_setup' && !(data.complimentary_until && new Date(data.complimentary_until).getTime() > Date.now())) setSamlyFreeSetup(data as SamlyFreeSetupUsage); }
    });
  }, []);

  const currentPath = window.location.pathname;
  const personalSpending = currentPath === '/personal-spending';
  const nativeHost = !!(window as Window & { webkit?: { messageHandlers?: { samlySession?: unknown } } }).webkit?.messageHandlers?.samlySession;

  const handleNavigation = (path: string) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    setSidebarOpen(false);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="flex h-screen overflow-hidden">
        <aside
          className={`${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          } fixed inset-y-0 left-0 z-50 w-64 bg-black/80 text-white backdrop-blur-sm transition-transform duration-300 ease-in-out lg:translate-x-0 lg:static lg:inset-0`}
        >
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between p-4 border-b border-gray-800">
              <div>
                <div className="flex items-center gap-3">
                  <img src="https://ndktajhxihahgfdcsuij.supabase.co/storage/v1/object/public/homepage-media/samlylogo.webp" alt="Samly logo" className="h-12 w-12 rounded-lg bg-white object-contain p-1" />
                  <h1 className="text-2xl font-bold tracking-tight">samly</h1>
                </div>
              </div>
              <button
                onClick={() => setSidebarOpen(false)}
                className="lg:hidden text-gray-400 hover:text-white"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="px-4 py-2"><LanguageSwitcher/></div>
            <nav className="flex-1 overflow-y-auto p-4">
              {[...navItems, ...(samlyAdmin ? [{ name: 'Samly customers', icon: Users, path: '/samly-admin', section: 'Samly admin' as const }, { name: 'Feature requests', icon: ClipboardList, path: '/samly/feedback', section: 'Samly admin' as const }, { name: 'Bug reports', icon: Bug, path: '/samly-bug-reports', section: 'Samly admin' as const }] : [])].filter(item => (!item.country || item.country === workspace?.country) && !(samlyAccount && item.path === '/private-insolvency') && !((!samlyAccount || samlyAdmin) && item.path === '/downpayment-tracker')).map((item, index, visible) => {
                const Icon = item.icon;
                const isActive = currentPath === item.path;
                return (
                  <div key={item.path}>{(index===0||visible[index-1].section!==item.section)&&<p className="px-4 pt-4 pb-2 text-[11px] font-semibold uppercase tracking-wider text-gray-500">{item.section}</p>}<button
                    onClick={() => handleNavigation(item.path)}
                    className={`flex items-center w-full px-4 py-2.5 rounded-lg transition-colors ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'text-gray-300 hover:bg-gray-800 hover:text-white'
                    }`}
                  >
                    <Icon className="w-5 h-5 mr-3" />
                    <span className="whitespace-nowrap text-sm font-medium xl:text-base">{item.path==='/fixed-assets'?t('Anlagevermögen & AfA','Fixed Assets & AfA'):item.path==='/austrian-declaration'?t('Erklärungen','Declarations'):item.name}</span>
                  </button></div>
                );
              })}
            </nav>

            <div className="p-4 border-t border-gray-800">
              {samlyFreeSetup && <div className="mb-3 rounded-xl border border-blue-400/30 bg-blue-500/10 p-3 text-sm text-blue-50">
                <div className="flex items-center justify-between gap-2"><span className="font-semibold">Free setup</span><span className="text-xs text-blue-200">no expiry</span></div>
                <div className="mt-2 grid grid-cols-3 gap-1 text-center text-[11px] text-blue-100">
                  <span><b className="block text-sm text-white">{Math.max(0, 10 - samlyFreeSetup.usage.customers)}</b>customers</span>
                  <span><b className="block text-sm text-white">{Math.max(0, 10 - samlyFreeSetup.usage.invoices)}</b>invoices</span>
                  <span><b className="block text-sm text-white">{Math.max(0, 10 - samlyFreeSetup.usage.receipts)}</b>receipts</span>
                </div>
                <button onClick={() => handleNavigation('/samly/app')} className="mt-3 w-full rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-blue-50">Subscribe</button>
              </div>}
              <button onClick={()=>handleNavigation('/my-account')} className="mb-2 w-full rounded-lg px-4 py-3 text-left text-gray-200 hover:bg-gray-800"><span className="block font-semibold">{t('Mein Konto','My account')}</span><span className="block truncate text-xs text-gray-400">{user?.email}</span></button>
              <Button
                variant="ghost"
                className="w-full justify-start text-gray-300 hover:text-white hover:bg-gray-800"
                onClick={signOut}
              >
                <LogOut className="w-5 h-5 mr-3" />
                Sign Out
              </Button>
            </div>
          </div>
        </aside>

        <div className="flex-1 flex flex-col overflow-hidden">
          <header className="bg-white border-b border-gray-200 px-3 py-2 sm:px-4 sm:py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center">
                <button
                  onClick={() => setSidebarOpen(true)}
                  className="text-gray-600 hover:text-gray-900 lg:hidden"
                >
                  <Menu className="w-6 h-6" />
                </button>
                <div className="ml-3 flex items-center gap-2 lg:hidden">
                  <img src="https://ndktajhxihahgfdcsuij.supabase.co/storage/v1/object/public/homepage-media/samlylogo.webp" alt="Samly logo" className="h-9 w-9 rounded-md bg-white object-contain" />
                  <h2 className="text-lg font-semibold text-gray-900">samly</h2>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-3">
              {samlyAccount && user && <SamlyFirstUseTour userId={user.id} onNavigate={handleNavigation} />}
              {!personalSpending && workspaces.length > 0 && <Select value={workspaceId || ''} onChange={(e) => selectWorkspace(e.target.value)} className="max-w-[135px] sm:max-w-none sm:min-w-[210px]">
                {workspaces.map(company => <option key={company.id} value={company.id}>{company.trade_name || company.legal_name}</option>)}
              </Select>}
              {!personalSpending && currentPath!=='/austrian-declaration' && taxYears.length > 0 && (
                <div className="hidden items-center gap-2 sm:flex">
                  <span className="text-sm text-gray-600 hidden lg:inline">Tax Year:</span>
                  <Select
                    value={selectedTaxYearId || ''}
                    onChange={(e) => setSelectedTaxYearId(e.target.value)}
                    className="w-auto min-w-[120px]"
                  >
                    {taxYears.map((ty) => (
                      <option key={ty.id} value={ty.id}>
                        {ty.label}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
              </div>
            </div>
          </header>

          <main data-samly-main className={`flex-1 overflow-y-auto p-4 pb-24 sm:p-6 sm:pb-24 ${nativeHost ? 'lg:pb-24' : 'lg:pb-6'}`}>
            {!personalSpending && !hasWorkspaceAccess && (
              <div className="mb-6 bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-semibold text-red-900">No Access to Workspace</h3>
                  <p className="text-sm text-red-800 mt-1">
                    You don't have permission to access this workspace. Please contact your administrator.
                  </p>
                </div>
              </div>
            )}
            {children}
          </main>
        </div>
      </div>

      <SamlyBugReport />

      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <nav data-samly-mobile-nav aria-label="Quick navigation" className={`fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-white px-2 pb-[max(.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_16px_rgba(0,0,0,.08)] ${nativeHost ? '' : 'lg:hidden'}`}>
        {[
          { name: t('Start', 'Home'), icon: Home, path: '/dashboard' },
          { name: t('Verkauf', 'Sales'), icon: ShoppingCart, path: '/sales-documents' },
          { name: t('Scannen', 'Scan'), icon: Camera, path: '/receipt-scanner' },
          { name: t('Ausgaben', 'Costs'), icon: Receipt, path: '/new-expense' },
        ].map(item => {
          const Icon = item.icon, active = currentPath === item.path, scanner = item.path === '/receipt-scanner';
          return <button key={item.path} aria-current={active ? 'page' : undefined} aria-label={scanner ? t('Beleg scannen', 'Scan a receipt') : item.name} onClick={() => handleNavigation(item.path)} className={`flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg py-1 text-xs ${active || scanner ? 'font-semibold text-blue-700' : 'text-gray-500'}`}>
            <span className={scanner ? 'flex h-7 w-10 items-center justify-center rounded-lg bg-blue-600 text-white' : 'flex h-7 items-center'}><Icon className="h-5 w-5" /></span><span>{item.name}</span>
          </button>;
        })}
        <button onClick={()=>setSidebarOpen(true)} className="flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg py-1 text-xs text-gray-500"><span className="flex h-7 items-center"><MoreHorizontal className="h-5 w-5"/></span><span>{t('Mehr', 'More')}</span></button>
      </nav>
    </div>
  );
}
