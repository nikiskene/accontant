import { MyAccount } from './pages/MyAccount';
import {Declarations} from './pages/Declarations';
import { useState, useEffect } from 'react';
import { AppProvider, useApp } from './contexts/AppContext';
import { Layout } from './components/Layout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { NewSale } from './pages/NewSale';
import { NewExpense } from './pages/NewExpense';
import { Transactions } from './pages/Transactions';
import { Trips } from './pages/Trips';
import { BankInbox } from './pages/BankInbox';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';
import { AuditLog } from './pages/AuditLog';
import { Customers } from './pages/Customers';
import { CustomerDetail } from './pages/CustomerDetail';
import { CustomerImport } from './pages/CustomerImport';
import { CompanySwitcher } from './pages/CompanySwitcher';
import { Catalog } from './pages/Catalog';
import { SalesDocuments } from './pages/SalesDocuments';
import { CompanyProfile } from './pages/CompanyProfile';
import { NewQuote } from './pages/NewQuote';
import { Suppliers } from './pages/Suppliers';
import { CompanyBanks } from './pages/CompanyBanks';
import { SalesDocumentDetail } from './pages/SalesDocumentDetail';
import { Receivables } from './pages/Receivables';
import { SupplierInvoices } from './pages/SupplierInvoices';
import { NewSupplierInvoice } from './pages/NewSupplierInvoice';
import { AustrianTaxSetup } from './pages/AustrianTaxSetup';
import { FixedAssets } from './pages/FixedAssets';
import { StatementImports } from './pages/StatementImports';
import { DocumentTemplates } from './pages/DocumentTemplates';
import { PrivateInsolvency } from './pages/PrivateInsolvency';
import { DownpaymentTracker } from './pages/DownpaymentTracker';
import { CorrectInvoice } from './pages/CorrectInvoice';
import { PersonalSpending } from './pages/PersonalSpending';

import { ReceiptScanner } from './pages/ReceiptScanner';
import { EInvoicing } from './pages/EInvoicing';
import { ReceiptInbox } from './pages/ReceiptInbox';
import { EmailIngestionSettings } from './pages/EmailIngestionSettings';
import { SamlyApp } from './pages/SamlyApp';
import { SamlyAdmin } from './pages/SamlyAdmin';
import { SamlyBugReports } from './pages/SamlyBugReports';

function Router() {
  const { user, loading } = useApp();
  const [currentPath, setCurrentPath] = useState(window.location.pathname);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const samlyDomain = /(^|\.)samly\.cc$/i.test(window.location.hostname);
  const accountantPath = ['/personal-spending','/my-account','/e-invoicing','/receipt-scanner','/companies','/dashboard','/sales-documents','/customers','/catalog','/new-quote','/correct-invoice','/company-profile','/suppliers','/company-banks','/receivables','/supplier-invoices','/new-supplier-invoice','/austrian-declaration','/austrian-tax-setup','/fixed-assets','/statement-imports','/document-templates','/new-sale','/new-expense','/transactions','/trips','/bank-inbox','/reports','/settings','/audit-log','/private-insolvency','/downpayment-tracker','/receipt-inbox','/email-ingestion','/samly-admin','/samly-bug-reports'].some(path=>currentPath===path||currentPath.startsWith(`${path}/`));
  if (/^\/schedule\/?$/.test(currentPath) || (samlyDomain && !accountantPath) || currentPath === '/samly' || currentPath.startsWith('/samly/')) return <SamlyApp />;

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Login />;
  }

  const getPage = () => {
    if (currentPath.startsWith('/sales-documents/')) return <SalesDocumentDetail id={currentPath.split('/')[2]} />;
    if (currentPath.startsWith('/customers/')) {
      const customerId = currentPath.split('/')[2];
      if (customerId === 'import') {
        return <CustomerImport />;
      }
      return <CustomerDetail customerId={customerId} />;
    }

    switch (currentPath) {
      case '/personal-spending':
        return <PersonalSpending />;
      case '/samly-admin':
        return <SamlyAdmin />;
      case '/samly-bug-reports':
        return <SamlyBugReports />;
      case '/receipt-scanner':
        return <ReceiptScanner />;
      case '/e-invoicing':
        return <EInvoicing />;
      case '/receipt-inbox':
        return <ReceiptInbox />;
      case '/email-ingestion':
        return <EmailIngestionSettings />;
      case '/dashboard':
        return <Dashboard />;
      case '/companies':
        return <CompanySwitcher />;
      case '/catalog':
        return <Catalog />;
      case '/sales-documents':
        return <SalesDocuments />;
      case '/new-quote':
        return <NewQuote />;
      case '/correct-invoice':
        return <CorrectInvoice />;
      case '/company-profile':
        return <CompanyProfile />;
      case '/suppliers':
        return <Suppliers />;
      case '/company-banks':
        return <CompanyBanks />;
      case '/receivables':
        return <Receivables />;
      case '/supplier-invoices':
        return <SupplierInvoices />;
      case '/new-supplier-invoice':
        return <NewSupplierInvoice />;
      case '/austrian-tax-setup':
        return <AustrianTaxSetup />;
      case '/austrian-declaration':
        return <Declarations />;
      case '/fixed-assets':
        return <FixedAssets />;
      case '/statement-imports':
        return <StatementImports />;
      case '/document-templates':
        return <DocumentTemplates />;
      case '/new-sale':
        return <NewSale />;
      case '/new-expense':
        return <NewExpense />;
      case '/transactions':
        return <Transactions />;
      case '/trips':
        return <Trips />;
      case '/bank-inbox':
        return <BankInbox />;
      case '/customers':
        return <Customers />;
      case '/reports':
        return <Reports />;
      case '/my-account':
        return <MyAccount />;
      case '/settings':
        return <Settings />;
      case '/audit-log':
        return <AuditLog />;
      case '/private-insolvency':
        return <PrivateInsolvency />;
      case '/downpayment-tracker':
        return <DownpaymentTracker />;
      default:
        window.history.pushState({}, '', '/companies');
        return <CompanySwitcher />;
    }
  };

  return <Layout>{getPage()}</Layout>;
}

function App() {
  return (
    <AppProvider>
      <Router />
    </AppProvider>
  );
}

export default App;
