// src/pages/Reports.tsx

import { useEffect, useRef, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Select } from '../components/Select';

import type { ReportType } from '../utils/reportTypes';
import { startOfYearISO, todayISO } from '../utils/reportTypes';
import { runReportRpc } from '../utils/reportRpc';
import { exportRowsToCSV } from '../utils/exportCsv';
import { exportPLPdf } from '../utils/exportPLPdf';
import { exportBSPdf } from '../utils/exportBSPdf';
import {VatHistoricalReview} from '../features/receipts/VatHistoricalReview';

export function Reports() {
  const { workspaceId, workspace, workspaces, selectWorkspace, taxYearId } = useApp() as any;

  const [reportType, setReportType] = useState<ReportType>('profit_and_loss');
  const [fromDate, setFromDate] = useState(startOfYearISO());
  const [toDate, setToDate] = useState(todayISO());
  const [reportData, setReportData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [generatedPeriod,setGeneratedPeriod]=useState<{from:string;to:string}|null>(null);
  const request=useRef(0);
  useEffect(()=>{request.current++;setReportData([]);setGeneratedPeriod(null);setLoading(false);},[workspaceId,reportType,fromDate,toDate,taxYearId]);

  const disableRangeInputs = reportType === 'trial_balance';

  const loadReport = async () => {
    if (!workspaceId) return;

    const version=++request.current;
    if(reportType!=='trial_balance'&&(!fromDate||!toDate||fromDate>toDate)){alert('Choose a valid date range: From must be on or before To.');return;}
    setLoading(true);
    try {
      const rows = await runReportRpc({
        reportType,
        workspaceId,
        fromDate,
        toDate,
        taxYearId,
      });
      if(version!==request.current)return;
      setReportData(rows);setGeneratedPeriod({from:fromDate,to:toDate});
    } catch (e: any) {
      if(version!==request.current)return;
      console.error('Error loading report:', e);
      alert(`Failed to load report: ${e?.message ?? String(e)}`);
      setReportData([]);
    } finally {
      if(version===request.current)setLoading(false);
    }
  };

  const exportToPDF = async () => {
    if (!workspaceId) return;

    try {
      if (reportType === 'profit_and_loss') {
        await exportPLPdf(workspaceId, fromDate, toDate);
        return;
      }

      if (reportType === 'balance_sheet') {
        await exportBSPdf(workspaceId, toDate);
        return;
      }

      alert('PDF export is currently implemented for Profit & Loss and Balance Sheet only.');
    } catch (e: any) {
      console.error('PDF export error:', e);
      alert(`Failed to export PDF: ${e?.message ?? String(e)}`);
    }
  };

  const showPdfButton = reportType === 'profit_and_loss' || reportType === 'balance_sheet';
  const activeCompany = workspace || workspaces.find((company: any) => company.id === workspaceId);
  const currency = activeCompany?.country === 'AT' ? 'EUR' : activeCompany?.country === 'AE' ? 'AED' : activeCompany?.base_currency || '';
  const credentials = [activeCompany?.vat_trn ? `VAT / Tax No. ${activeCompany.vat_trn}` : '', activeCompany?.ct_trn ? `Corporate Tax No. ${activeCompany.ct_trn}` : ''].filter(Boolean);
  const displayHeader = (key: string) => /amount|balance|debit|credit/i.test(key) && currency ? `${key.replace(/_/g, ' ')} (${currency})` : key.replace(/_/g, ' ');

  const formatValue = (value: any, key = '') => {
    if(['code','sort_order','level','review_allocations','unconverted_allocations'].includes(key))return value==null?'-':String(value);
    if (value === null || value === undefined) return '-';
    if(key==='vat_rate')return (Number(value)*100).toLocaleString(undefined,{maximumFractionDigits:2})+'%';

    const num = Number(value);

    if (!isNaN(num) && value !== '') {
      return num.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }

    return value;
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-gray-900">Reports</h1>
        <p className="text-gray-600 mt-1">Generate financial reports and export data for {activeCompany?.legal_name || 'the selected company'}</p>
      </div>

      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          <Select label="Company" value={workspaceId || ''} onChange={(e) => { selectWorkspace(e.target.value); setReportData([]); }}>
            {workspaces.map((company: any) => <option key={company.id} value={company.id}>{company.country === 'AT' ? 'EU / Austria' : 'UAE'} — {company.legal_name}</option>)}
          </Select>
          <Select
            label="Report Type"
            value={reportType}
            onChange={(e) => {
              setReportType(e.target.value as ReportType);
              setReportData([]);
            }}
          >
            <option value="profit_and_loss">Profit &amp; Loss</option>
            <option value="balance_sheet">Balance Sheet</option>
            <option value="trial_balance">Trial Balance</option>
            <option value="vat_summary">VAT Summary</option>
            <option value="vat_review">VAT Recovery Review</option>
          </Select>

          <Input
            type="date"
            label="From Date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            disabled={disableRangeInputs}
          />

          <Input
            type="date"
            label="To Date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            disabled={disableRangeInputs}
          />

          <div className="flex items-end">
            <Button onClick={loadReport} disabled={loading || !workspaceId} className="w-full">
              {loading ? 'Loading...' : 'Generate Report'}
            </Button>
          </div>
        </div>

        {reportType === 'trial_balance' && (
          <div className="mt-3 text-sm text-gray-600">
            Trial Balance uses the selected tax year. If this is empty, expose <code>taxYearId</code> in AppContext.
          </div>
        )}
      </div>

      {reportData.length > 0 && (
        <div className="bg-white rounded-lg shadow">
          <div className="p-6 border-b border-gray-200 flex justify-between items-center">
            <div><h2 className="text-xl font-semibold text-gray-900">
              {reportType
                .split('_')
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                .join(' ')}
            </h2><p className="mt-1 text-sm font-medium text-gray-700">{activeCompany?.legal_name || 'Company details unavailable'} · Reporting currency: {currency}</p>{generatedPeriod&&<p className="text-sm text-gray-600">Period: {generatedPeriod.from} to {generatedPeriod.to}</p>}{credentials.length>0&&<p className="text-xs text-gray-500">{credentials.join(' · ')}</p>}</div>

            <div className="flex gap-2">
              {showPdfButton && (
                <Button variant="secondary" onClick={exportToPDF}>
                  Export PDF
                </Button>
              )}

              {reportType!=='vat_review'&&<Button variant="secondary" onClick={() => exportRowsToCSV(reportType, reportData, { legalName: activeCompany?.legal_name || 'Company', currency, credentials })}>
                Export CSV
              </Button>}
            </div>
          </div>

          {reportType==='vat_summary'&&<div className="px-6 py-3 bg-blue-50 text-sm text-gray-700">Receipt amounts are original document allocations converted to company currency (before private / deductibility reductions). Posted input and output VAT come separately from ledger movements, not estimated from receipt rates. A dash means no linked receipt data. Unallocated tax and unconverted receipts require review. This is not a VAT declaration.</div>}
          {reportType==='vat_review'?<VatHistoricalReview key={`${workspaceId}:${generatedPeriod?.from}:${generatedPeriod?.to}:${request.current}`} rows={reportData} legalName={activeCompany?.legal_name||'Company'} currency={currency}/>:<div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  {Object.keys(reportData[0]).map((key) => (
                    <th
                      key={key}
                      className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                    >
                      {displayHeader(key)}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody className="bg-white divide-y divide-gray-200">
                {reportData.map((row, idx) => (
                  <tr key={idx} className="hover:bg-gray-50">
                    {Object.entries(row).map(([key,value]: [string,any], i) => (
                      <td key={i} className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        {formatValue(value,key)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
        </div>
      )}

      {reportData.length === 0 && !loading && (
        <div className="bg-white rounded-lg shadow p-12 text-center text-gray-600">
          Select a report type and date range, then click Generate Report
        </div>
      )}
    </div>
  );
}

