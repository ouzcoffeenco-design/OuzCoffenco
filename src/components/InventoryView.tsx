import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Edit3,
  Package,
  Plus,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  adjustStockApi,
  createInventoryItemApi,
  deleteInventoryItemApi,
  updateInventoryItemApi,
} from '../api.ts';
import type { InventoryCategory, InventoryItem, UserRole, WorkspaceData } from '../types.ts';
import {
  daysUntil,
  downloadCsv,
  formatCurrency,
  formatDateShort,
  getTodayIso,
} from '../utils/format.ts';

interface InventoryViewProps {
  data: WorkspaceData;
  userRole?: UserRole;
  initialAdjustItemId?: string | null;
  onClearInitialAdjust?: () => void;
  onRefresh: () => Promise<void>;
}

const CATEGORIES: InventoryCategory[] = [
  'Coffee Beans',
  'Red Cherry',
  'Green Beans',
  'Gadgets & Machines',
  'Institute Supplies',
];

export function InventoryView({
  data,
  userRole = 'admin',
  initialAdjustItemId,
  onClearInitialAdjust,
  onRefresh,
}: InventoryViewProps) {
  const { inventory, stockMovements, settings, status } = data;
  const currency = settings.currency || 'NPR';

  const [activeTab, setActiveTab] = useState<'items' | 'movements'>('items');
  const [categoryFilter, setCategoryFilter] = useState<'All' | InventoryCategory>('All');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [submitting, setSubmitting] = useState(false);

  // Add/Edit Modal State
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemCategory, setItemCategory] = useState<InventoryCategory>('Coffee Beans');
  const [unitSize, setUnitSize] = useState('250g bag');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [currentStock, setCurrentStock] = useState('0');
  const [lowStockAlert, setLowStockAlert] = useState('5');
  const [roastBatch, setRoastBatch] = useState('');
  const [roastDate, setRoastDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');

  // Stock Adjustment Modal State
  const [adjustItem, setAdjustItem] = useState<InventoryItem | null>(null);
  const [adjustMode, setAdjustMode] = useState<'add' | 'subtract' | 'set'>('add');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (initialAdjustItemId) {
      const target = inventory.find((i) => i.id === initialAdjustItemId);
      if (target) {
        setAdjustItem(target);
        setAdjustMode('add');
        setAdjustQty('5');
        setAdjustNotes('Restock');
      }
      onClearInitialAdjust?.();
    }
  }, [initialAdjustItemId, inventory, onClearInitialAdjust]);

  function openAddModal() {
    setEditingItem(null);
    setItemName('');
    setItemCategory('Coffee Beans');
    setUnitSize('250g bag');
    setPurchasePrice('');
    setSellingPrice('');
    setCurrentStock('0');
    setLowStockAlert('5');
    setRoastBatch('');
    setRoastDate('');
    setExpiryDate('');
    setShowItemModal(true);
  }

  function openEditModal(item: InventoryItem) {
    setEditingItem(item);
    setItemName(item.item_name);
    setItemCategory(item.category);
    setUnitSize(item.unit_size);
    setPurchasePrice(String(item.purchase_price));
    setSellingPrice(String(item.selling_price));
    setCurrentStock(String(item.current_stock));
    setLowStockAlert(String(item.low_stock_alert));
    setRoastBatch(item.roast_batch);
    setRoastDate(item.roast_date);
    setExpiryDate(item.expiry_date);
    setShowItemModal(true);
  }

  async function handleSaveItem(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      const payload = {
        item_name: itemName.trim(),
        category: itemCategory,
        unit_size: unitSize.trim() || '1 unit',
        purchase_price: Number(purchasePrice) || 0,
        selling_price: Number(sellingPrice) || 0,
        current_stock: Number(currentStock) || 0,
        low_stock_alert: Number(lowStockAlert) || 0,
        roast_batch: roastBatch.trim(),
        roast_date: roastDate,
        expiry_date: expiryDate,
      };
      if (editingItem) {
        await updateInventoryItemApi(editingItem.id, payload);
        setFeedback({ type: 'success', text: `Updated "${payload.item_name}" in Google Sheets.` });
      } else {
        await createInventoryItemApi(payload);
        setFeedback({ type: 'success', text: `Added "${payload.item_name}" to Google Sheets.` });
      }
      setShowItemModal(false);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save inventory item.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustItem) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      await adjustStockApi(adjustItem.id, {
        mode: adjustMode,
        quantity: Number(adjustQty) || 0,
        notes: adjustNotes.trim() || 'Manual stock adjustment',
        date: getTodayIso(),
      });
      setFeedback({
        type: 'success',
        text: `Updated stock for "${adjustItem.item_name}".`,
      });
      setAdjustItem(null);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to adjust stock.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteItem(id: string) {
    setFeedback(null);
    try {
      await deleteInventoryItemApi(id);
      setConfirmDeleteId(null);
      await onRefresh();
      setFeedback({ type: 'success', text: 'Item removed from inventory.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete item.',
      });
    }
  }

  const filteredItems = inventory.filter((item) => {
    if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
    if (lowStockOnly && item.current_stock > item.low_stock_alert) return false;
    if (inStockOnly && item.current_stock <= 0) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${item.item_name} ${item.category} ${item.unit_size} ${item.roast_batch}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const availableItems = inventory.filter(
    (item) =>
      item.current_stock > 0 &&
      (categoryFilter === 'All' || item.category === categoryFilter)
  );
  const availableUnits = availableItems.reduce((sum, i) => sum + i.current_stock, 0);
  const availableCostValue = availableItems.reduce(
    (sum, i) => sum + i.current_stock * i.purchase_price,
    0
  );
  const availableRetailValue = availableItems.reduce(
    (sum, i) => sum + i.current_stock * i.selling_price,
    0
  );

  function handleExportAvailableCsv() {
    downloadCsv(
      `ouzcoffee-available-stock-${getTodayIso()}.csv`,
      [
        'Item Name',
        'Category',
        'Unit Size',
        'Roast / Batch',
        'Expiry Date',
        'Purchase Price',
        'Selling Price',
        'Available Stock',
        'Cost Value',
      ],
      availableItems.map((item) => [
        item.item_name,
        item.category,
        item.unit_size,
        item.roast_batch,
        item.expiry_date,
        item.purchase_price,
        item.selling_price,
        item.current_stock,
        item.current_stock * item.purchase_price,
      ])
    );
  }

  const totalUnits = inventory.reduce((sum, i) => sum + i.current_stock, 0);
  const totalCostValue = inventory.reduce(
    (sum, i) => sum + i.current_stock * i.purchase_price,
    0
  );
  const lowStockCount = inventory.filter((i) => i.current_stock <= i.low_stock_alert).length;

  return (
    <div className="space-y-6">
      <div className="print:hidden space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-stone-200">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 tracking-tight">Inventory</h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Track Coffee Beans, Gadgets &amp; Machines, and Institute Supplies with automatic stock alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <div className="inline-flex items-center p-1 bg-stone-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('items')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'items'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Stock List ({inventory.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('movements')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'movements'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Stock Log ({stockMovements.length})
            </button>
          </div>

          {userRole === 'admin' && (
            <>
              <button
                type="button"
                disabled={availableItems.length === 0}
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Available Stock</span>
              </button>

              <button
                type="button"
                disabled={availableItems.length === 0}
                onClick={handleExportAvailableCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Stock</span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={!status.connected}
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Item</span>
          </button>
        </div>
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

      {/* Summary Strip */}
      <div
        className={`grid grid-cols-2 ${
          userRole === 'admin' ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
        } bg-white border border-stone-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-stone-200`}
      >
        <div className="p-4">
          <div className="text-xs text-stone-500">Total Items</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-stone-900">
            {inventory.length}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-stone-500">Total Units in Stock</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-stone-900">
            {totalUnits}
          </div>
        </div>
        {userRole === 'admin' && (
          <div className="p-4">
            <div className="text-xs text-stone-500">Stock Cost Value</div>
            <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-stone-900">
              {formatCurrency(totalCostValue, currency)}
            </div>
          </div>
        )}
        <div className="p-4">
          <div className="text-xs text-stone-500">Low-Stock Alerts</div>
          <div
            className={`mt-1 text-xl font-semibold font-mono tabular-nums ${
              lowStockCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {lowStockCount}
          </div>
        </div>
      </div>

      {activeTab === 'items' ? (
        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-stone-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center p-1 bg-stone-100 rounded-md gap-0.5">
                {(['All', ...CATEGORIES] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                      categoryFilter === cat
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setInStockOnly((v) => !v)}
                className={`px-3 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  inStockOnly
                    ? 'bg-stone-900 border-stone-900 text-white'
                    : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-50'
                }`}
              >
                In Stock Only ({inventory.filter((i) => i.current_stock > 0).length})
              </button>

              <button
                type="button"
                onClick={() => setLowStockOnly((v) => !v)}
                className={`px-3 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  lowStockOnly
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-50'
                }`}
              >
                Low Stock Only ({lowStockCount})
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search item or roast batch..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 text-sm border border-stone-300 rounded-md w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-stone-900/10"
              />
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Package className="w-6 h-6 text-stone-400 mx-auto" />
              <div className="text-sm font-medium text-stone-800">
                {inventory.length === 0 ? 'Your inventory is empty' : 'No matching items'}
              </div>
              <p className="text-xs text-stone-500">
                {inventory.length === 0
                  ? 'Add your first coffee bean pack, gadget, machine, or institute supply.'
                  : 'Try clearing your search or category filter.'}
              </p>
              {inventory.length === 0 && (
                <button
                  type="button"
                  disabled={!status.connected}
                  onClick={openAddModal}
                  className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add First Item</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                    <th className="py-2.5 px-5">Item</th>
                    <th className="py-2.5 px-4">Category &amp; Size</th>
                    <th className="py-2.5 px-4">Roast / Expiry</th>
                    <th className="py-2.5 px-4 text-right">Buy Price</th>
                    <th className="py-2.5 px-4 text-right">Sell Price</th>
                    <th className="py-2.5 px-4 text-right">Stock</th>
                    <th className="py-2.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {filteredItems.map((item) => {
                    const isLow = item.current_stock <= item.low_stock_alert;
                    const expDays = item.expiry_date ? daysUntil(item.expiry_date) : null;

                    return (
                      <tr key={item.id} className="hover:bg-stone-50/70">
                        <td className="py-3 px-5 font-medium text-stone-900">
                          <div>{item.item_name}</div>
                          {isLow && (
                            <div className="inline-flex items-center gap-1 text-xs text-amber-700 mt-0.5 font-normal">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>
                                {item.current_stock === 0
                                  ? 'Out of stock'
                                  : `Low stock (alert at ${item.low_stock_alert})`}
                              </span>
                            </div>
                          )}
                          {userRole === 'admin' && (item.created_by || item.last_edited_by) && (
                            <div className="text-[11px] font-normal text-stone-400 mt-0.5">
                              {item.created_by ? `By ${item.created_by}` : ''}
                              {item.created_by && item.last_edited_by ? ' · ' : ''}
                              {item.last_edited_by ? `Edited: ${item.last_edited_by}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-stone-600">
                          {item.category} · {item.unit_size}
                        </td>
                        <td className="py-3 px-4 text-xs text-stone-600">
                          {item.roast_batch || item.roast_date || item.expiry_date ? (
                            <div className="space-y-0.5">
                              {item.roast_batch && <div>Batch: {item.roast_batch}</div>}
                              {item.roast_date && (
                                <div className="font-mono text-stone-500">
                                  Roasted: {formatDateShort(item.roast_date)}
                                </div>
                              )}
                              {item.expiry_date && (
                                <div
                                  className={`font-mono ${
                                    expDays !== null && expDays < 0
                                      ? 'text-red-700 font-medium'
                                      : expDays !== null && expDays <= 21
                                      ? 'text-amber-700 font-medium'
                                      : 'text-stone-500'
                                  }`}
                                >
                                  Exp: {formatDateShort(item.expiry_date)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-stone-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-600 whitespace-nowrap">
                          {formatCurrency(item.purchase_price, currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-stone-900 whitespace-nowrap">
                          {formatCurrency(item.selling_price, currency)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            item.current_stock === 0
                              ? 'text-red-700'
                              : isLow
                              ? 'text-amber-700'
                              : 'text-stone-900'
                          }`}
                        >
                          {item.current_stock}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustItem(item);
                                setAdjustMode('add');
                                setAdjustQty('1');
                                setAdjustNotes('');
                              }}
                              title="Adjust stock"
                              className="px-2.5 py-1 text-xs font-medium text-stone-700 bg-stone-100 hover:bg-stone-200 rounded transition-colors inline-flex items-center gap-1"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              <span>Stock</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              aria-label="Edit item"
                              className="p-1.5 text-stone-500 hover:text-stone-900 rounded"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            {userRole === 'admin' && (
                              confirmDeleteId === item.id ? (
                                <div className="inline-flex items-center gap-1.5 pl-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteItem(item.id)}
                                    className="text-xs font-medium text-red-700 hover:underline"
                                  >
                                    Delete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="text-xs text-stone-500"
                                  >
                                    No
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  aria-label="Delete item"
                                  className="p-1.5 text-stone-400 hover:text-red-700 rounded"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
          {stockMovements.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">
              No stock movements logged yet. Sales, inventory purchases, and adjustments appear here automatically.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                    <th className="py-2.5 px-5">Date</th>
                    <th className="py-2.5 px-4">Item</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4 text-right">Change</th>
                    <th className="py-2.5 px-4 text-right">Stock After</th>
                    <th className="py-2.5 px-5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {stockMovements.slice(0, 100).map((m) => (
                    <tr key={m.id} className="hover:bg-stone-50/70">
                      <td className="py-2.5 px-5 font-mono text-xs text-stone-600 whitespace-nowrap tabular-nums">
                        {formatDateShort(m.date)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-stone-900">{m.item_name}</td>
                      <td className="py-2.5 px-4 text-xs text-stone-600">{m.movement_type}</td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                          m.quantity_change >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-stone-900">
                        {m.stock_after}
                      </td>
                      <td className="py-2.5 px-5 text-xs text-stone-500">{m.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Item Modal */}
      {showItemModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-lg w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900">
                {editingItem ? 'Edit Inventory Item' : 'Add Inventory Item'}
              </h2>
              <button
                type="button"
                onClick={() => setShowItemModal(false)}
                className="p-1 text-stone-400 hover:text-stone-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 mb-1">Item Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Ilam Single Origin Espresso Roast"
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">Category</label>
                  <select
                    value={itemCategory}
                    onChange={(e) => {
                      const next = e.target.value as InventoryCategory;
                      setItemCategory(next);
                      if (!editingItem) {
                        setUnitSize(
                          next === 'Red Cherry' || next === 'Green Beans'
                            ? '1 kg'
                            : next === 'Coffee Beans'
                            ? '250g bag'
                            : '1 unit'
                        );
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Unit / Pack Size
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 250g bag, 1kg bag, 1 unit"
                    value={unitSize}
                    onChange={(e) => setUnitSize(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Purchase Price ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    placeholder="0"
                    value={purchasePrice}
                    onChange={(e) => setPurchasePrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Selling Price ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    placeholder="0"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Current Stock
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={currentStock}
                    onChange={(e) => setCurrentStock(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Low-Stock Alert Level
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={lowStockAlert}
                    onChange={(e) => setLowStockAlert(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Roast / Batch (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Medium Roast · B-14"
                    value={roastBatch}
                    onChange={(e) => setRoastBatch(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Roast Date (optional)
                  </label>
                  <input
                    type="date"
                    value={roastDate}
                    onChange={(e) => setRoastDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Expiry Date (optional, helpful for coffee beans)
                  </label>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setShowItemModal(false)}
                  className="px-4 py-2 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : editingItem ? 'Update Item' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Stock Adjustment Modal */}
      {adjustItem && (
        <div className="fixed inset-0 z-50 bg-stone-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-lg w-full max-w-md">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900">
                Adjust Stock · {adjustItem.item_name}
              </h2>
              <button
                type="button"
                onClick={() => setAdjustItem(null)}
                className="p-1 text-stone-400 hover:text-stone-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAdjustment} className="p-5 space-y-4">
              <div className="text-xs text-stone-600">
                Current stock:{' '}
                <span className="font-mono font-semibold text-stone-900">
                  {adjustItem.current_stock}
                </span>{' '}
                ({adjustItem.unit_size})
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(['add', 'subtract', 'set'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setAdjustMode(m)}
                    className={`py-2 px-3 text-xs font-medium rounded-md border transition-colors ${
                      adjustMode === m
                        ? 'bg-stone-900 text-white border-stone-900'
                        : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                    }`}
                  >
                    {m === 'add' ? '+ Add Stock' : m === 'subtract' ? '- Deduct' : 'Set Exact'}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  {adjustMode === 'set' ? 'New Stock Count' : 'Quantity'}
                </label>
                <input
                  type="number"
                  min={adjustMode === 'set' ? '0' : '1'}
                  step="1"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Reason / Note
                </label>
                <input
                  type="text"
                  placeholder="e.g. Fresh roast batch, Damaged bag, Physical count"
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setAdjustItem(null)}
                  className="px-4 py-2 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50"
                >
                  {submitting ? 'Updating...' : 'Apply Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>

      {/* Dedicated Printable Available Stock Sheet (Admin only) */}
      {userRole === 'admin' && (
        <div className="hidden print:block space-y-5">
        <div className="pb-3 border-b border-stone-300 flex items-end justify-between">
          <div>
            <div className="text-lg font-bold text-stone-900">{settings.business_name}</div>
            <div className="text-sm font-medium text-stone-700">
              Available Stock Report · {categoryFilter === 'All' ? 'All Categories' : categoryFilter}
            </div>
          </div>
          <div className="text-right text-xs text-stone-600 font-mono">
            <div>{settings.fy_label}</div>
            <div>Printed: {formatDateShort(getTodayIso())}</div>
          </div>
        </div>

        <div className="grid grid-cols-4 border border-stone-300 rounded divide-x divide-stone-300 text-xs">
          <div className="p-3">
            <div className="text-stone-500">Available Items</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums">
              {availableItems.length}
            </div>
          </div>
          <div className="p-3">
            <div className="text-stone-500">Total Units Available</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums">
              {availableUnits}
            </div>
          </div>
          <div className="p-3">
            <div className="text-stone-500">Total Cost Value</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums">
              {formatCurrency(availableCostValue, currency)}
            </div>
          </div>
          <div className="p-3">
            <div className="text-stone-500">Total Retail Value</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums">
              {formatCurrency(availableRetailValue, currency)}
            </div>
          </div>
        </div>

        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-stone-300 bg-stone-100 font-semibold text-stone-700">
              <th className="py-2 px-2">#</th>
              <th className="py-2 px-2">Item Name</th>
              <th className="py-2 px-2">Category &amp; Size</th>
              <th className="py-2 px-2">Roast / Expiry</th>
              <th className="py-2 px-2 text-right">Buy Price</th>
              <th className="py-2 px-2 text-right">Sell Price</th>
              <th className="py-2 px-2 text-right">Available</th>
              <th className="py-2 px-2 text-right">Cost Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200">
            {availableItems.map((item, idx) => (
              <tr key={item.id}>
                <td className="py-2 px-2 font-mono text-stone-500 tabular-nums">{idx + 1}</td>
                <td className="py-2 px-2 font-medium text-stone-900">{item.item_name}</td>
                <td className="py-2 px-2 text-stone-700">
                  {item.category} · {item.unit_size}
                </td>
                <td className="py-2 px-2 text-stone-600">
                  {[
                    item.roast_batch ? `Batch ${item.roast_batch}` : '',
                    item.expiry_date ? `Exp ${formatDateShort(item.expiry_date)}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </td>
                <td className="py-2 px-2 text-right font-mono tabular-nums">
                  {formatCurrency(item.purchase_price, currency)}
                </td>
                <td className="py-2 px-2 text-right font-mono tabular-nums">
                  {formatCurrency(item.selling_price, currency)}
                </td>
                <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums">
                  {item.current_stock}
                </td>
                <td className="py-2 px-2 text-right font-mono tabular-nums">
                  {formatCurrency(item.current_stock * item.purchase_price, currency)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-stone-400 font-semibold bg-stone-50">
              <td colSpan={6} className="py-2.5 px-2 text-right">
                Total Available Stock
              </td>
              <td className="py-2.5 px-2 text-right font-mono tabular-nums">{availableUnits}</td>
              <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                {formatCurrency(availableCostValue, currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      )}
    </div>
  );
}
