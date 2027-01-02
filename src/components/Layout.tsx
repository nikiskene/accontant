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
  PanelLeftClose,
  PanelLeftOpen,
  ShoppingCart,
  ShieldCheck,
  WalletCards,
  Bug,
  type LucideIcon,
} from 'lucide-react';
import { SidebarHintButton, SidebarResizeHandle, useSidebarControls } from './SidebarControls';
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
  const sidebar = useSidebarControls();
  const compact = sidebar.compact;
  useEffect(() => { if (sidebar.pinned) setSidebarOpen(false); }, [sidebar.pinned]);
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
          id="samly-sidebar"
          style={{ width: sidebar.width }}
          className={`${sidebarOpen ? 'translate-x-0' : '-translate-x-full'} fixed inset-y-0 left-0 z-50 shrink-0 bg-black/80 text-white backdrop-blur-sm ${sidebar.dragging ? '' : 'transition-[width,transform] duration-200'} md:relative md:inset-auto md:translate-x-0`}
        >
          <div className="flex h-full flex-col overflow-hidden">
            <div className={`flex items-center border-b border-gray-800 ${compact ? 'justify-center px-2 py-2' : 'justify-between gap-1 px-3 py-3'}`}>
              {!compact && <div className="flex min-w-0 items-center gap-2">
                <img src="https://ndktajhxihahgfdcsuij.supabase.co/storage/v1/object/public/homepage-media/samlylogo.webp" alt="Samly logo" className="h-10 w-10 shrink-0 rounded-lg bg-white object-contain p-1" />
                <h1 className="truncate text-2xl font-bold tracking-tight">samly</h1>
              </div>}
              <SidebarHintButton compact={compact} hint={compact ? t('Navigation erweitern', 'Expand navigation') : t('Nur Symbole anzeigen', 'Collapse to icons')} aria-controls="samly-navigation" aria-expanded={!compact} onClick={sidebar.toggle} className="hidden min-h-11 min-w-11 items-center justify-center rounded-lg text-gray-300 hover:bg-gray-800 hover:text-white md:flex">
                {compact ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
              </SidebarHintButton>
              <button onClick={() => setSidebarOpen(false)} aria-label={t('Navigation schließen', 'Close navigation')} className="flex min-h-11 min-w-11 items-center justify-center text-gray-400 hover:text-white md:hidden"><X className="h-6 w-6" /></button>
            </div>
            {!compact && <div className="px-4 py-2"><LanguageSwitcher /></div>}
            <nav id="samly-navigation" aria-label={t('Hauptnavigation', 'Main navigation')} className={`flex-1 overflow-y-auto ${compact ? 'px-2 py-3' : 'p-3'}`}>
              {[...navItems, ...(samlyAdmin ? [{ name: 'Samly customers', icon: Users, path: '/samly-admin', section: 'Samly admin' as const }, { name: 'Feature requests', icon: ClipboardList, path: '/samly/feedback', section: 'Samly admin' as const }, { name: 'Bug reports', icon: Bug, path: '/samly-bug-reports', section: 'Samly admin' as const }] : [])].filter(item => (!item.country || item.country === workspace?.country) && !(samlyAccount && item.path === '/private-insolvency') && !((!samlyAccount || samlyAdmin) && item.path === '/downpayment-tracker')).map((item, index, visible) => {
                const Icon = item.icon;
                const active = currentPath === item.path || currentPath.startsWith(`${item.path}/`);
                const label = item.path === '/fixed-assets' ? t('Anlagevermögen & AfA', 'Fixed Assets & AfA') : item.path === '/austrian-declaration' ? t('Erklärungen', 'Declarations') : item.name;
                const sectionStart = index === 0 || visible[index - 1].section !== item.section;
                return <div key={item.path}>
                  {sectionStart && (compact ? <div className="mx-3 my-2 border-t border-gray-700" aria-hidden="true" /> : <p className="px-3 pb-2 pt-4 text-[11px] font-semibold uppercase tracking-wider text-gray-500">{item.section}</p>)}
                  <SidebarHintButton compact={compact} hint={label} aria-current={active ? 'page' : undefined} onClick={() => handleNavigation(item.path)} className={`flex min-h-11 w-full items-center rounded-lg transition-colors ${compact ? 'justify-center px-2' : 'gap-3 px-3 py-2.5'} ${active ? 'bg-blue-600 text-white' : 'text-gray-300 hover:bg-gray-800 hover:text-white'}`}>
                    <Icon className="h-5 w-5 shrink-0" /><span className={compact ? 'sr-only' : 'min-w-0 truncate text-sm font-medium'}>{label}</span>
                  </SidebarHintButton>
                </div>;
              })}
            </nav>
            <div className={`shrink-0 border-t border-gray-800 ${compact ? 'p-2' : 'p-3'}`}>
              {samlyFreeSetup && (compact ? <SidebarHintButton compact hint={t('Kostenloses Setup und Abo', 'Free setup and subscription')} onClick={() => handleNavigation('/samly/app')} className="mb-1 flex min-h-11 w-full items-center justify-center rounded-lg text-blue-100 hover:bg-gray-800"><WalletCards className="h-5 w-5" /></SidebarHintButton> : <div className="mb-3 rounded-xl border border-blue-400/30 bg-blue-500/10 p-3 text-sm text-blue-50">
                <div className="flex items-center justify-between gap-2"><span className="font-semibold">Free setup</span><span className="text-xs text-blue-200">no expiry</span></div>
                <div className="mt-2 grid grid-cols-3 gap-1 text-center text-[11px] text-blue-100">
                  <span><b className="block text-sm text-white">{Math.max(0, 10 - samlyFreeSetup.usage.customers)}</b>customers</span>
                  <span><b className="block text-sm text-white">{Math.max(0, 10 - samlyFreeSetup.usage.invoices)}</b>invoices</span>
                  <span><b className="block text-sm text-white">{Math.max(0, 10 - samlyFreeSetup.usage.receipts)}</b>receipts</span>
                </div>
                <button onClick={() => handleNavigation('/samly/app')} className="mt-3 w-full rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-blue-50">Subscribe</button>
              </div>)}
              <SidebarHintButton compact={compact} hint={t('Mein Konto', 'My account')} onClick={() => handleNavigation('/my-account')} className={`mb-1 flex min-h-11 w-full items-center rounded-lg text-left text-gray-200 hover:bg-gray-800 ${compact ? 'justify-center' : 'gap-3 px-3 py-2'}`}>
                <Users className="h-5 w-5 shrink-0" />{!compact && <span className="min-w-0"><span className="block truncate text-sm font-semibold">{t('Mein Konto', 'My account')}</span><span className="block truncate text-xs text-gray-400">{user?.email}</span></span>}
              </SidebarHintButton>
              <SidebarHintButton compact={compact} hint={t('Abmelden', 'Sign out')} onClick={signOut} className={`flex min-h-11 w-full items-center rounded-lg text-gray-300 hover:bg-gray-800 hover:text-white ${compact ? 'justify-center' : 'gap-3 px-3 py-2'}`}><LogOut className="h-5 w-5 shrink-0" />{!compact && <span className="text-sm">Sign Out</span>}</SidebarHintButton>
            </div>
          </div>
          <SidebarResizeHandle controls={sidebar} label={t('Navigation ziehen oder mit Pfeiltasten verkleinern / erweitern', 'Drag navigation edge or use arrow keys to resize')} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="bg-white border-b border-gray-200 px-3 py-2 sm:px-4 sm:py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center">
                <button
                  onClick={() => setSidebarOpen(true)}
                  className="text-gray-600 hover:text-gray-900 md:hidden"
                >
                  <Menu className="w-6 h-6" />
                </button>
                <div className="ml-3 flex items-center gap-2 md:hidden">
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
          className="fixed inset-0 bg-black bg-opacity-50 z-40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <nav data-samly-mobile-nav aria-label="Quick navigation" style={{ left: sidebar.pinned ? sidebar.width : 0 }} className={`fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-white px-2 pb-[max(.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_16px_rgba(0,0,0,.08)] ${nativeHost ? '' : 'lg:hidden'}`}>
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
