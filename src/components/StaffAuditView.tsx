import React, { useMemo, useState } from 'react';
import {
  Activity,
  Download,
  Edit3,
  KeyRound,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import {
  createStaffAccessApi,
  deleteStaffAccessApi,
  updateStaffAccessApi,
} from '../api.ts';
import type {
  AuditActionType,
  AuditModule,
  StaffAccessAccount,
  StaffStatus,
  WorkspaceData,
} from '../types.ts';
import { downloadCsv, formatDateShort } from '../utils/format.ts';

interface StaffAuditViewProps {
  data: WorkspaceData;
  onRefresh: () => Promise<void>;
}

type AdminSubTab = 'audit' | 'roster';

const MODULES: AuditModule[] = [
  'Sales',
  'Purchases',
  'Inventory',
  'Red Cherry COGS',
  'Course Enrollment',
];

const ACTIONS: AuditActionType[] = ['Added', 'Edited', 'Deleted'];

function formatTimestamp(iso: string): string {
  if (!iso) return '—';
  const datePart = iso.slice(0, 10);
  const timeMatch = iso.match(/T(\d{2}:\d{2})/);
  return timeMatch ? `${formatDateShort(datePart)} · ${timeMatch[1]}` : formatDateShort(datePart);
}

export function StaffAuditView({ data, onRefresh }: StaffAuditViewProps) {
  const { staffAccess, auditLogs, status } = data;

  const [subTab, setSubTab] = useState<AdminSubTab>('audit');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [submitting, setSubmitting] = useState(false);

  // Audit Log Filters
  const [moduleFilter, setModuleFilter] = useState<'All' | AuditModule>('All');
  const [actionFilter, setActionFilter] = useState<'All' | AuditActionType>('All');
  const [roleFilter, setRoleFilter] = useState<'All' | 'staff' | 'admin'>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Staff Roster Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<StaffAccessAccount | null>(null);
  const [staffIdInput, setStaffIdInput] = useState('');
  const [staffNameInput, setStaffNameInput] = useState('');
  const [roleTitleInput, setRoleTitleInput] = useState('Barista');
  const [pinInput, setPinInput] = useState('');
  const [statusInput, setStatusInput] = useState<StaffStatus>('Active');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredLogs = useMemo(() => {
    return auditLogs.filter((entry) => {
      if (moduleFilter !== 'All' && entry.module !== moduleFilter) return false;
      if (actionFilter !== 'All' && entry.action_type !== actionFilter) return false;
      if (roleFilter !== 'All' && entry.actor_role !== roleFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${entry.actor_label} ${entry.actor_name} ${entry.actor_id} ${entry.module} ${entry.action_type} ${entry.record_id} ${entry.summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, moduleFilter, actionFilter, roleFilter, searchQuery]);

  const activeStaffCount = useMemo(
    () => staffAccess.filter((s) => s.status === 'Active').length,
    [staffAccess]
  );

  function openAddModal() {
    setEditingAccount(null);
    setStaffIdInput('');
    setStaffNameInput('');
    setRoleTitleInput('Barista');
    setPinInput('');
    setStatusInput('Active');
    setModalOpen(true);
  }

  function openEditModal(acc: StaffAccessAccount) {
    setEditingAccount(acc);
    setStaffIdInput(acc.staff_id);
    setStaffNameInput(acc.staff_name);
    setRoleTitleInput(acc.role_title || 'Staff');
    setPinInput('');
    setStatusInput(acc.status);
    setModalOpen(true);
  }

  async function handleSaveStaffAccess(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const normalizedId = staffIdInput.trim().toUpperCase();
    const trimmedName = staffNameInput.trim();
    const trimmedPin = pinInput.trim();

    if (!normalizedId || normalizedId.length < 2) {
      setFeedback({ type: 'error', text: 'Staff ID must be at least 2 characters (e.g. STF01).' });
      return;
    }
    if (!trimmedName) {
      setFeedback({ type: 'error', text: 'Staff Name is required.' });
      return;
    }
    if (!editingAccount && (trimmedPin.length < 4 || trimmedPin.length > 12)) {
      setFeedback({ type: 'error', text: 'PIN / Passcode must be 4–12 characters.' });
      return;
    }
    if (editingAccount && trimmedPin && (trimmedPin.length < 4 || trimmedPin.length > 12)) {
      setFeedback({ type: 'error', text: 'New PIN / Passcode must be 4–12 characters.' });
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        staff_id: normalizedId,
        staff_name: trimmedName,
        role_title: roleTitleInput.trim() || 'Staff',
        ...(trimmedPin ? { pin: trimmedPin } : {}),
        status: statusInput,
      };
      if (editingAccount) {
        await updateStaffAccessApi(editingAccount.id, payload);
        setFeedback({
          type: 'success',
          text: `Updated Staff ID ${normalizedId} (${trimmedName})${trimmedPin ? ' and reset PIN' : ''}.`,
        });
      } else {
        await createStaffAccessApi(payload);
        setFeedback({
          type: 'success',
          text: `Created Staff login ${normalizedId} (${trimmedName}) and synced to Google Sheets.`,
        });
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save staff access account.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStatus(acc: StaffAccessAccount) {
    setFeedback(null);
    setSubmitting(true);
    const nextStatus: StaffStatus = acc.status === 'Active' ? 'Inactive' : 'Active';
    try {
      await updateStaffAccessApi(acc.id, {
        staff_id: acc.staff_id,
        staff_name: acc.staff_name,
        role_title: acc.role_title,
        status: nextStatus,
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        text: `${acc.staff_id} (${acc.staff_name}) marked as ${nextStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update staff status.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteAccount(id: string, label: string) {
    setFeedback(null);
    setSubmitting(true);
    try {
      await deleteStaffAccessApi(id);
      setConfirmDeleteId(null);
      await onRefresh();
      setFeedback({
        type: 'success',
        text: `Removed Staff login ${label}. Historical audit log entries remain preserved.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove staff account.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleExportAuditCsv() {
    downloadCsv(
      `ouzcoffee-staff-audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Timestamp', 'Role', 'Actor ID', 'Actor Name', 'Action', 'Module', 'Record ID', 'Summary'],
      filteredLogs.map((l) => [
        l.timestamp,
        l.actor_role,
        l.actor_id,
        l.actor_name,
        l.action_type,
        l.module,
        l.record_id,
        l.summary,
      ])
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-3 border-b border-[#E8DFD5]">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#D95D39]" />
            <h1 className="text-xl font-bold text-[#211410] tracking-tight">
              Staff Access &amp; Audit Log
            </h1>
          </div>
          <p className="text-xs text-[#78655C] mt-0.5">
            Admin-only control for Staff ID + PIN logins and full activity tracking across Sales, Purchases, Inventory, COGS, and Enrollments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <div className="inline-flex items-center p-1 bg-[#F3ECE4] rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('audit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'audit'
                  ? 'bg-white text-[#211410] shadow-xs'
                  : 'text-[#5A473E] hover:text-[#211410]'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Audit Log ({auditLogs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('roster')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === 'roster'
                  ? 'bg-white text-[#211410] shadow-xs'
                  : 'text-[#5A473E] hover:text-[#211410]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Staff IDs &amp; PINs ({activeStaffCount}/{staffAccess.length})</span>
            </button>
          </div>

          {subTab === 'audit' ? (
            <button
              type="button"
              onClick={handleExportAuditCsv}
              disabled={filteredLogs.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#211410] bg-white border border-[#DDD2C6] rounded-lg hover:bg-[#FAF7F3] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Log CSV</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={openAddModal}
              disabled={!status.connected}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#D95D39] text-white rounded-lg hover:bg-[#C24E2D] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Staff ID &amp; PIN</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-[#EAF4EE] border-[#C5E2D1] text-[#1E5236]'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {subTab === 'audit' ? (
        <div className="bg-white border border-[#E8DFD5] rounded-xl overflow-hidden">
          {/* Filters Bar */}
          <div className="p-4 border-b border-[#EFE7DD] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value as 'All' | AuditModule)}
                className="px-3 py-1.5 text-xs font-medium border border-[#DDD2C6] rounded-lg bg-white text-[#211410]"
              >
                <option value="All">All Modules</option>
                {MODULES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value as 'All' | AuditActionType)}
                className="px-3 py-1.5 text-xs font-medium border border-[#DDD2C6] rounded-lg bg-white text-[#211410]"
              >
                <option value="All">All Actions</option>
                {ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'All' | 'staff' | 'admin')}
                className="px-3 py-1.5 text-xs font-medium border border-[#DDD2C6] rounded-lg bg-white text-[#211410]"
              >
                <option value="All">All Users (Staff &amp; Admin)</option>
                <option value="staff">Staff Actions Only</option>
                <option value="admin">Admin Actions Only</option>
              </select>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#8C7A70] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search staff ID, name, record..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 text-xs border border-[#DDD2C6] rounded-lg w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-[#D95D39]/20"
              />
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Activity className="w-6 h-6 text-[#9D8B80] mx-auto" />
              <div className="text-sm font-semibold text-[#211410]">
                {auditLogs.length === 0 ? 'No activity logged yet' : 'No matching activity records'}
              </div>
              <p className="text-xs text-[#78655C] max-w-md mx-auto">
                Every create, edit, or delete performed by Staff or Admin automatically records a timestamped entry here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EFE7DD] bg-[#FAF7F3] text-[11px] font-semibold text-[#78655C]">
                    <th className="py-2.5 px-5">Date &amp; Time (AD)</th>
                    <th className="py-2.5 px-4">User / Actor</th>
                    <th className="py-2.5 px-4">Action</th>
                    <th className="py-2.5 px-4">Module</th>
                    <th className="py-2.5 px-4">Summary &amp; Record</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F5EFE8] text-xs">
                  {filteredLogs.map((entry) => (
                    <tr key={entry.id} className="hover:bg-[#FAF7F3] transition-colors">
                      <td className="py-3 px-5 font-mono text-[#78655C] whitespace-nowrap tabular-nums">
                        {formatTimestamp(entry.timestamp)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            entry.actor_role === 'admin'
                              ? 'bg-[#211410] text-white'
                              : 'bg-[#FDF2EE] text-[#D95D39] border border-[#F4CFC2]'
                          }`}
                        >
                          {entry.actor_label}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            entry.action_type === 'Added'
                              ? 'bg-[#EAF4EE] text-[#2D724E]'
                              : entry.action_type === 'Edited'
                              ? 'bg-[#FFF4E5] text-[#B86914]'
                              : 'bg-[#FDECEC] text-[#B42318]'
                          }`}
                        >
                          {entry.action_type}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-medium text-[#211410] whitespace-nowrap">
                        {entry.module}
                      </td>
                      <td className="py-3 px-4 text-[#211410]">
                        <div>{entry.summary}</div>
                        <div className="text-[11px] font-mono text-[#8C7A70] mt-0.5">
                          Ref: {entry.record_id}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-[#FAF8F5] border border-[#E8DFD5] rounded-xl px-4 py-3 text-xs text-[#5A473E] flex items-center justify-between gap-3 flex-wrap">
            <span>
              Staff members sign in from the login screen using their <strong className="text-[#211410]">Staff ID</strong> and{' '}
              <strong className="text-[#211410]">PIN</strong>. PINs are stored as salted cryptographic hashes and cannot be revealed once saved—use Edit to reset a forgotten PIN.
            </span>
          </div>

          <div className="bg-white border border-[#E8DFD5] rounded-xl overflow-hidden">
            {staffAccess.length === 0 ? (
              <div className="p-10 text-center space-y-2.5">
                <KeyRound className="w-6 h-6 text-[#9D8B80] mx-auto" />
                <div className="text-sm font-semibold text-[#211410]">
                  No Staff IDs created yet
                </div>
                <p className="text-xs text-[#78655C] max-w-md mx-auto">
                  Add a Staff ID (for example <span className="font-mono">STF01</span>) and short 4–6 digit PIN so your barista or counter staff can record sales, purchases, inventory, and batch enrollments without seeing financial profit or payroll totals.
                </p>
                <button
                  type="button"
                  onClick={openAddModal}
                  disabled={!status.connected}
                  className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#D95D39] text-white rounded-lg hover:bg-[#C24E2D] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create First Staff ID &amp; PIN</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#EFE7DD] bg-[#FAF7F3] text-[11px] font-semibold text-[#78655C]">
                      <th className="py-2.5 px-5">Staff ID</th>
                      <th className="py-2.5 px-4">Staff Name</th>
                      <th className="py-2.5 px-4">Position / Role</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Last Updated</th>
                      <th className="py-2.5 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F5EFE8] text-xs">
                    {staffAccess.map((acc) => (
                      <tr key={acc.id} className="hover:bg-[#FAF7F3] transition-colors">
                        <td className="py-3 px-5 font-mono font-bold text-[#211410] whitespace-nowrap">
                          {acc.staff_id}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#211410]">
                          {acc.staff_name}
                        </td>
                        <td className="py-3 px-4 text-[#5A473E]">{acc.role_title || 'Staff'}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                              acc.status === 'Active'
                                ? 'bg-[#EAF4EE] text-[#2D724E]'
                                : 'bg-[#F3ECE4] text-[#78655C]'
                            }`}
                          >
                            {acc.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#78655C] whitespace-nowrap tabular-nums">
                          {formatTimestamp(acc.updated_at || acc.created_at)}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          {confirmDeleteId === acc.id ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleDeleteAccount(acc.id, acc.staff_id)}
                                className="text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-xs text-[#78655C] hover:text-[#211410] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(acc)}
                                disabled={submitting}
                                title={acc.status === 'Active' ? 'Deactivate Staff' : 'Activate Staff'}
                                className="px-2.5 py-1 text-[11px] font-medium border border-[#DDD2C6] rounded-md text-[#5A473E] hover:bg-[#FAF7F3] inline-flex items-center gap-1 cursor-pointer"
                              >
                                {acc.status === 'Active' ? (
                                  <>
                                    <UserX className="w-3 h-3 text-[#D9822B]" />
                                    <span>Deactivate</span>
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="w-3 h-3 text-[#2D724E]" />
                                    <span>Activate</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(acc)}
                                title="Edit / Reset PIN"
                                className="px-2.5 py-1 text-[11px] font-medium border border-[#DDD2C6] rounded-md text-[#211410] hover:bg-[#FAF7F3] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Edit / PIN</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(acc.id)}
                                aria-label="Delete staff access"
                                className="p-1.5 text-[#8C7A70] hover:text-red-700 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Staff Access Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[#211410]/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E8DFD5] rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#EFE7DD] flex items-center justify-between">
              <h2 className="text-base font-bold text-[#211410]">
                {editingAccount ? `Edit Staff · ${editingAccount.staff_id}` : 'Add Staff ID & PIN'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#8C7A70] hover:text-[#211410] rounded cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStaffAccess} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#5A473E] mb-1">
                    Staff ID *
                  </label>
                  <input
                    type="text"
                    required
                    value={staffIdInput}
                    onChange={(e) => setStaffIdInput(e.target.value.toUpperCase())}
                    placeholder="e.g. STF01"
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-[#DDD2C6] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5A473E] mb-1">
                    Status
                  </label>
                  <select
                    value={statusInput}
                    onChange={(e) => setStatusInput(e.target.value as StaffStatus)}
                    className="w-full px-3 py-2 text-sm border border-[#DDD2C6] rounded-lg bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5A473E] mb-1">
                  Staff Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={staffNameInput}
                  onChange={(e) => setStaffNameInput(e.target.value)}
                  placeholder="e.g. Sita Gurung"
                  className="w-full px-3 py-2 text-sm border border-[#DDD2C6] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5A473E] mb-1">
                  Position / Role
                </label>
                <input
                  type="text"
                  value={roleTitleInput}
                  onChange={(e) => setRoleTitleInput(e.target.value)}
                  placeholder="e.g. Barista, Counter Staff, Roastery Assistant"
                  className="w-full px-3 py-2 text-sm border border-[#DDD2C6] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5A473E] mb-1">
                  {editingAccount ? 'Reset PIN / Passcode (leave blank to keep current)' : 'Short PIN / Passcode (4–12 chars) *'}
                </label>
                <input
                  type="text"
                  required={!editingAccount}
                  inputMode="numeric"
                  maxLength={12}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder={editingAccount ? 'Optional new PIN (4–6 digits)' : 'e.g. 2468'}
                  className="w-full px-3 py-2 text-sm font-mono tracking-widest border border-[#DDD2C6] rounded-lg"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#EFE7DD]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5A473E] bg-white border border-[#DDD2C6] rounded-lg hover:bg-[#FAF7F3] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold bg-[#D95D39] text-white rounded-lg hover:bg-[#C24E2D] disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Saving...' : editingAccount ? 'Save Changes' : 'Create Staff Login'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
