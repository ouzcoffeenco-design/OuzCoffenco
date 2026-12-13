import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  RefreshCw,
} from 'lucide-react';
import { initGoogleSheet, saveSettings } from '../api.ts';
import type { FyPreset, WorkspaceData } from '../types.ts';
import { FY_PRESETS } from '../types.ts';
import { formatDateShort } from '../utils/format.ts';

interface FinancialYearSetupViewProps {
  data: WorkspaceData;
  onRefresh: () => Promise<void>;
}

export function FinancialYearSetupView({ data, onRefresh }: FinancialYearSetupViewProps) {
  const { status, settings } = data;

  const [fyLabel, setFyLabel] = useState(settings.fy_label);
  const [fyStartDate, setFyStartDate] = useState(settings.fy_start_date);
  const [fyEndDate, setFyEndDate] = useState(settings.fy_end_date);
  const [currency, setCurrency] = useState(settings.currency);
  const [businessName, setBusinessName] = useState(settings.business_name);
  const [openingCash, setOpeningCash] = useState(String(settings.opening_cash_balance ?? 0));
  const [openingBank, setOpeningBank] = useState(String(settings.opening_bank_balance ?? 0));

  const [saving, setSaving] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    setFyLabel(settings.fy_label);
    setFyStartDate(settings.fy_start_date);
    setFyEndDate(settings.fy_end_date);
    setCurrency(settings.currency);
    setBusinessName(settings.business_name);
    setOpeningCash(String(settings.opening_cash_balance ?? 0));
    setOpeningBank(String(settings.opening_bank_balance ?? 0));
  }, [settings]);

  function applyPreset(preset: FyPreset) {
    setFyLabel(preset.label);
    setFyStartDate(preset.startDate);
    setFyEndDate(preset.endDate);
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const parsedOpenCash = Number(openingCash || 0);
      const parsedOpenBank = Number(openingBank || 0);
      await saveSettings({
        fy_label: fyLabel.trim(),
        fy_start_date: fyStartDate,
        fy_end_date: fyEndDate,
        currency: currency.trim() || 'NPR',
        business_name: businessName.trim() || 'OuzCoffee&Co.',
        working_days: settings.working_days ?? 26,
        opening_cash_balance: Number.isFinite(parsedOpenCash) ? parsedOpenCash : 0,
        opening_bank_balance: Number.isFinite(parsedOpenBank) ? parsedOpenBank : 0,
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        text: 'Financial Year settings saved to the Settings tab in Google Sheets.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save settings.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifyAndInit() {
    setFeedback(null);
    setInitializing(true);
    try {
      await initGoogleSheet();
      await onRefresh();
      setFeedback({
        type: 'success',
        text: 'Connected to Google Sheets and verified all 8 required tabs (Settings, Inventory, Transactions, Enrollments, Stock_Movements, Staff_List, Salary_Records, Purchases).',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to initialize Google Sheet.',
      });
    } finally {
      setInitializing(false);
    }
  }

  async function copyServiceEmail() {
    if (!status.serviceAccountEmail) return;
    try {
      await navigator.clipboard.writeText(status.serviceAccountEmail);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // ignore clipboard denial
    }
  }

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-stone-200">
        <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
          Financial Year &amp; Google Sheet Setup
        </h1>
        <p className="text-xs text-stone-500 mt-0.5">
          Each financial year (Shrawan 1st to Ashar Last in AD) uses its own Google Sheet file.
        </p>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-md border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Active Google Sheet Connection Panel */}
      <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {status.connected ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            )}
            <div>
              <h2 className="text-sm font-semibold text-stone-900">
                {status.connected ? 'Connected to Google Sheets' : 'Google Sheets Connection Needed'}
              </h2>
              <p className="text-xs text-stone-500">
                {status.connected
                  ? `Active workbook: ${status.sheetTitle}`
                  : status.error || 'Add your Service Account and Sheet ID environment variables.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleVerifyAndInit}
            disabled={initializing || !status.configured}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${initializing ? 'animate-spin' : ''}`} />
            <span>{initializing ? 'Checking...' : 'Verify & Initialize Sheet Tabs'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-stone-100 text-xs">
          <div>
            <div className="text-stone-500 mb-1">Active Google Sheet ID (GOOGLE_SHEETS_ID)</div>
            <div className="font-mono text-stone-900 bg-stone-50 border border-stone-200 rounded px-3 py-2 break-all">
              {status.sheetId || 'Not configured'}
            </div>
          </div>

          <div>
            <div className="text-stone-500 mb-1">
              Service Account Email (share new Sheets with this email)
            </div>
            <div className="flex items-center justify-between gap-2 font-mono text-stone-900 bg-stone-50 border border-stone-200 rounded px-3 py-2">
              <span className="truncate">{status.serviceAccountEmail || 'Not configured'}</span>
              {status.serviceAccountEmail && (
                <button
                  type="button"
                  onClick={copyServiceEmail}
                  className="inline-flex items-center gap-1 text-stone-600 hover:text-stone-900 shrink-0"
                >
                  {copiedEmail ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedEmail ? 'Copied' : 'Copy'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {status.missingEnvVars.length > 0 && (
          <div className="bg-stone-50 border border-stone-200 rounded-md p-4 text-xs text-stone-700 space-y-1.5">
            <div className="font-semibold text-stone-900">Required Environment Secrets</div>
            <p>
              Open <strong>Settings → Secrets</strong> and add these 4 server environment variables:
            </p>
            <div className="font-mono text-stone-800 grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1">
              <div>• GOOGLE_PROJECT_ID</div>
              <div>• GOOGLE_CLIENT_EMAIL</div>
              <div>• GOOGLE_PRIVATE_KEY</div>
              <div>• GOOGLE_SHEETS_ID</div>
            </div>
          </div>
        )}
      </div>

      {/* Financial Year Configuration Form */}
      <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-stone-900">
            Active Financial Year Dates (Shrawan 1st to Ashar Last, in AD)
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            Select a Nepali fiscal year preset or customize the exact AD dates for your active Google Sheet.
          </p>
        </div>

        {/* Presets */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {FY_PRESETS.map((preset) => {
            const isSelected =
              fyLabel === preset.label &&
              fyStartDate === preset.startDate &&
              fyEndDate === preset.endDate;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`text-left p-3.5 rounded-md border transition-colors ${
                  isSelected
                    ? 'border-stone-900 bg-stone-50'
                    : 'border-stone-200 bg-white hover:bg-stone-50'
                }`}
              >
                <div className="text-sm font-semibold text-stone-900">{preset.label}</div>
                <div className="text-xs font-mono tabular-nums text-stone-700 mt-1">
                  {formatDateShort(preset.startDate)} – {formatDateShort(preset.endDate)}
                </div>
                <div className="text-xs text-stone-500 mt-1">{preset.note}</div>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4 pt-2 border-t border-stone-100">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Financial Year Label
              </label>
              <input
                type="text"
                required
                value={fyLabel}
                onChange={(e) => setFyLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Start Date (Shrawan 1st, AD)
              </label>
              <input
                type="date"
                required
                value={fyStartDate}
                onChange={(e) => setFyStartDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                End Date (Ashar Last, AD)
              </label>
              <input
                type="date"
                required
                value={fyEndDate}
                onChange={(e) => setFyEndDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">Currency</label>
              <input
                type="text"
                required
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Business Name
              </label>
              <input
                type="text"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Opening Cash ({currency || 'NPR'})
              </label>
              <input
                type="number"
                step="any"
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Opening Bank ({currency || 'NPR'})
              </label>
              <input
                type="number"
                step="any"
                value={openingBank}
                onChange={(e) => setOpeningBank(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
              />
            </div>
          </div>

          <div className="flex items-center justify-end">
            <button
              type="submit"
              disabled={saving || !status.connected}
              className="px-5 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Financial Year Settings'}
            </button>
          </div>
        </form>
      </div>

      {/* Separate File Per Financial Year Workflow Instructions */}
      <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-stone-900">
          <FileSpreadsheet className="w-4 h-4 text-stone-700" />
          <span>How to Switch to a New Google Sheet File on Shrawan 1st</span>
        </div>

        <ol className="space-y-2.5 text-sm text-stone-700 list-decimal list-inside">
          <li>
            <strong>Close &amp; Archive the Ending Year (Ashar Last):</strong> Open{' '}
            <em>Reports → Annual Report</em> to review, print, or export your completed year. Leave the current Google Sheet untouched—it remains your permanent archive for that financial year.
          </li>
          <li>
            <strong>Create a Brand-New Google Sheet:</strong> In Google Drive, create a blank Google Sheet named for the new year (for example, <span className="font-mono text-xs bg-stone-100 px-1.5 py-0.5 rounded">OuzCoffee&amp;Co. - FY 2084-85</span>).
          </li>
          <li>
            <strong>Share With Service Account:</strong> Click <em>Share</em> in Google Sheets and grant <strong>Editor</strong> access to{' '}
            <span className="font-mono text-xs bg-stone-100 px-1.5 py-0.5 rounded">
              {status.serviceAccountEmail || 'your GOOGLE_CLIENT_EMAIL'}
            </span>.
          </li>
          <li>
            <strong>Update GOOGLE_SHEETS_ID:</strong> Copy the spreadsheet ID from the new sheet&apos;s URL and update{' '}
            <span className="font-mono text-xs bg-stone-100 px-1.5 py-0.5 rounded">GOOGLE_SHEETS_ID</span> in Settings → Secrets.
          </li>
          <li>
            <strong>Initialize &amp; Set Dates:</strong> Click <em>Verify &amp; Initialize Sheet Tabs</em> above to auto-create all tabs and headers, then select the new Shrawan 1st – Ashar Last AD dates and save. Optionally carry over your opening inventory counts into the new sheet.
          </li>
        </ol>
      </div>
    </div>
  );
}
