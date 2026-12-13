import React, { useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  PackagePlus,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  createPurchaseApi,
  deletePurchaseApi,
  updatePurchaseApi,
} from '../api.ts';
import type {
  InventoryCategory,
  PaymentMethod,
  PurchaseRecord,
  UserRole,
  WorkspaceData,
} from '../types.ts';
import {
  downloadCsv,
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
  getFyMonths,
  getTodayIso,
  isWithinDateRange,
} from '../utils/format.ts';

interface PurchasesViewProps {
  data: WorkspaceData;
  userRole?: UserRole;
  onRefresh: () => Promise<void>;
}

const PURCHASE_CATEGORIES: Array<{ value: InventoryCategory; label: string }> = [
  { value: 'Coffee Beans', label: 'Coffee Beans' },
  { value: 'Red Cherry', label: 'Red Cherry' },
  { value: 'Green Beans', label: 'Green Beans' },
  { value: 'Gadgets & Machines', label: 'Coffee Gadgets & Machines' },
];

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'QR / eSewa / Khalti', 'Bank Transfer', 'Card'];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function PurchasesView({ data, userRole = 'admin', onRefresh }: PurchasesViewProps) {
  const { settings, inventory, purchases, status } = data;
  const currency = settings.currency || 'NPR';

  const fyMonths = useMemo(
    () => getFyMonths(settings.fy_start_date, settings.fy_end_date),
    [settings.fy_start_date, settings.fy_end_date]
  );

  // Entry form state
  const [itemMode, setItemMode] = useState<'existing' | 'new'>(
    inventory.length > 0 ? 'existing' : 'new'
  );
  const [purchaseDate, setPurchaseDate] = useState(getTodayIso());
  const [supplierName, setSupplierName] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [quickDirectCategory, setQuickDirectCategory] = useState<'' | 'Red Cherry' | 'Green Beans'>('');
  const [newItemName, setNewItemName] = useState('');
  const [category, setCategory] = useState<InventoryCategory>('Coffee Beans');
  const [unitSize, setUnitSize] = useState('250g bag');
  const [sellingPrice, setSellingPrice] = useState('');
  const [lowStockAlert, setLowStockAlert] = useState('5');
  const [quantity, setQuantity] = useState('1');
  const [unitCost, setUnitCost] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [costDriver, setCostDriver] = useState<'unit' | 'total'>('unit');
  const [expiryDate, setExpiryDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [notes, setNotes] = useState('');

  // Edit modal state
  const [editingPurchase, setEditingPurchase] = useState<PurchaseRecord | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editSupplier, setEditSupplier] = useState('');
  const [editItemId, setEditItemId] = useState('');
  const [editQty, setEditQty] = useState('1');
  const [editUnitCost, setEditUnitCost] = useState('');
  const [editTotalAmount, setEditTotalAmount] = useState('');
  const [editCostDriver, setEditCostDriver] = useState<'unit' | 'total'>('unit');
  const [editExpiryDate, setEditExpiryDate] = useState('');
  const [editMethod, setEditMethod] = useState<PaymentMethod>('Cash');
  const [editNotes, setEditNotes] = useState('');

  // History filters & status
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | InventoryCategory>('All');
  const [monthFilter, setMonthFilter] = useState<string>('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const selectedItem = inventory.find((i) => i.id === selectedItemId) || null;
  const activeCategory: InventoryCategory =
    itemMode === 'existing'
      ? quickDirectCategory || selectedItem?.category || category
      : category;
  const typedOrSelectedName = (
    itemMode === 'existing'
      ? quickDirectCategory
        ? newItemName
        : selectedItem?.item_name || ''
      : newItemName
  )
    .trim()
    .toLowerCase();
  const isKgCoffee =
    activeCategory === 'Red Cherry' ||
    activeCategory === 'Green Beans' ||
    typedOrSelectedName.includes('red cherry') ||
    typedOrSelectedName.includes('green bean');

  const fyPurchases = useMemo(
    () =>
      purchases.filter((p) =>
        isWithinDateRange(p.date, settings.fy_start_date, settings.fy_end_date)
      ),
    [purchases, settings.fy_start_date, settings.fy_end_date]
  );

  const currentYm = getTodayIso().slice(0, 7);
  const summaryStats = useMemo(() => {
    const totalCount = fyPurchases.length;
    const totalUnits = fyPurchases.reduce((sum, p) => sum + p.quantity, 0);
    const totalSpend = fyPurchases.reduce((sum, p) => sum + p.total_amount, 0);
    const monthSpend = fyPurchases
      .filter((p) => p.date.startsWith(currentYm))
      .reduce((sum, p) => sum + p.total_amount, 0);
    return { totalCount, totalUnits, totalSpend, monthSpend };
  }, [fyPurchases, currentYm]);

  const filteredPurchases = useMemo(() => {
    return fyPurchases.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (monthFilter !== 'All' && !p.date.startsWith(monthFilter)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${p.item_name} ${p.category} ${p.supplier_name} ${p.notes} ${p.unit_size}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fyPurchases, categoryFilter, monthFilter, searchQuery]);

  function handleQuantityChange(nextQtyStr: string) {
    setQuantity(nextQtyStr);
    const q = Math.max(0, Number(nextQtyStr) || 0);
    if (costDriver === 'unit') {
      const c = Math.max(0, Number(unitCost) || 0);
      setTotalAmount(q > 0 && c > 0 ? String(round2(q * c)) : '');
    } else {
      const t = Math.max(0, Number(totalAmount) || 0);
      setUnitCost(q > 0 && t > 0 ? String(round2(t / q)) : '');
    }
  }

  function handleUnitCostChange(nextCostStr: string) {
    setCostDriver('unit');
    setUnitCost(nextCostStr);
    const q = Math.max(0, Number(quantity) || 0);
    const c = Math.max(0, Number(nextCostStr) || 0);
    setTotalAmount(q > 0 && c > 0 ? String(round2(q * c)) : '');
  }

  function handleTotalAmountChange(nextTotalStr: string) {
    setCostDriver('total');
    setTotalAmount(nextTotalStr);
    const q = Math.max(0, Number(quantity) || 0);
    const t = Math.max(0, Number(nextTotalStr) || 0);
    setUnitCost(q > 0 && t > 0 ? String(round2(t / q)) : '');
  }

  function handleSelectExistingItem(val: string) {
    if (val === '__quick__:Red Cherry' || val === '__quick__:Green Beans') {
      const quickCat = val.replace('__quick__:', '') as 'Red Cherry' | 'Green Beans';
      setQuickDirectCategory(quickCat);
      setSelectedItemId('');
      setCategory(quickCat);
      setUnitSize('kg');
      setSellingPrice('');
      setLowStockAlert('0');
      setExpiryDate('');
      setNewItemName(quickCat);
      setCostDriver('unit');
      setUnitCost('');
      setTotalAmount('');
      return;
    }

    setQuickDirectCategory('');
    setSelectedItemId(val);
    const found = inventory.find((i) => i.id === val);
    if (found) {
      setCategory(found.category);
      const foundIsKg =
        found.category === 'Red Cherry' ||
        found.category === 'Green Beans' ||
        found.item_name.toLowerCase().includes('red cherry') ||
        found.item_name.toLowerCase().includes('green bean');
      setUnitSize(foundIsKg ? 'kg' : found.unit_size);
      if (foundIsKg) {
        setExpiryDate('');
      }
      const costStr = found.purchase_price > 0 ? String(found.purchase_price) : '';
      setUnitCost(costStr);
      setCostDriver('unit');
      const q = Math.max(0, Number(quantity) || 0);
      const c = Math.max(0, Number(costStr) || 0);
      setTotalAmount(q > 0 && c > 0 ? String(round2(q * c)) : '');
    } else {
      setUnitCost('');
      setTotalAmount('');
      setCostDriver('unit');
    }
  }

  async function handleSavePurchase(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const qtyNum = Number(quantity) || 0;
    const unitCostNum = Number(unitCost) || 0;
    const totalNum = Number(totalAmount) || qtyNum * unitCostNum;

    if (qtyNum <= 0) {
      setFeedback({ type: 'error', text: 'Quantity purchased must be greater than zero.' });
      return;
    }
    if (totalNum <= 0) {
      setFeedback({ type: 'error', text: 'Total purchase amount must be greater than zero.' });
      return;
    }

    const isDirectQuick = itemMode === 'existing' && quickDirectCategory !== '';
    const effectiveCategory = isDirectQuick ? quickDirectCategory : category;
    const effectiveItemName =
      itemMode === 'new' || isDirectQuick
        ? newItemName.trim() || (isDirectQuick ? quickDirectCategory : '')
        : undefined;

    setSubmitting(true);
    try {
      const saved = await createPurchaseApi({
        date: purchaseDate,
        fy_label: settings.fy_label,
        supplier_name: supplierName.trim(),
        item_id: itemMode === 'existing' && !isDirectQuick ? selectedItemId : undefined,
        item_name: effectiveItemName,
        category: effectiveCategory,
        unit_size: isKgCoffee
          ? 'kg'
          : itemMode === 'new'
          ? unitSize.trim() || '250g bag'
          : undefined,
        selling_price: isKgCoffee ? 0 : itemMode === 'new' ? Number(sellingPrice) || 0 : undefined,
        low_stock_alert: isKgCoffee ? 0 : itemMode === 'new' ? Number(lowStockAlert) || 5 : undefined,
        quantity: qtyNum,
        unit_cost: unitCostNum > 0 ? unitCostNum : round2(totalNum / qtyNum),
        total_amount: totalNum,
        expiry_date: isKgCoffee ? '' : expiryDate,
        payment_method: paymentMethod,
        notes: notes.trim(),
      });

      await onRefresh();
      setSelectedItemId('');
      setQuickDirectCategory('');
      setNewItemName('');
      setSellingPrice('');
      setQuantity('1');
      setUnitCost('');
      setTotalAmount('');
      setCostDriver('unit');
      setExpiryDate('');
      setNotes('');
      if (itemMode === 'new') {
        setItemMode('existing');
      }
      setFeedback({
        type: 'success',
        text:
          saved.category === 'Red Cherry'
            ? `Recorded Red Cherry purchase of ${saved.quantity} kg${
                saved.supplier_name ? ` from ${saved.supplier_name}` : ''
              } (${formatCurrency(
                saved.total_amount,
                currency
              )}). Synced to Inventory, Expenses, and ready in Red Cherry COGS Calculator.`
            : `Recorded purchase of ${saved.quantity} × ${saved.item_name} (${formatCurrency(
                saved.total_amount,
                currency
              )}). Inventory stock updated and synced to Expenses.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to record purchase.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function openEditModal(rec: PurchaseRecord) {
    setEditingPurchase(rec);
    setEditDate(rec.date);
    setEditSupplier(rec.supplier_name);
    setEditItemId(rec.item_id);
    setEditQty(String(rec.quantity));
    setEditUnitCost(String(rec.unit_cost));
    setEditTotalAmount(String(rec.total_amount));
    setEditCostDriver('unit');
    setEditExpiryDate(rec.expiry_date);
    setEditMethod(
      PAYMENT_METHODS.includes(rec.payment_method as PaymentMethod)
        ? (rec.payment_method as PaymentMethod)
        : 'Cash'
    );
    setEditNotes(rec.notes);
  }

  function handleEditQtyChange(nextQtyStr: string) {
    setEditQty(nextQtyStr);
    const q = Math.max(0, Number(nextQtyStr) || 0);
    if (editCostDriver === 'unit') {
      const c = Math.max(0, Number(editUnitCost) || 0);
      setEditTotalAmount(q > 0 && c > 0 ? String(round2(q * c)) : '');
    } else {
      const t = Math.max(0, Number(editTotalAmount) || 0);
      setEditUnitCost(q > 0 && t > 0 ? String(round2(t / q)) : '');
    }
  }

  function handleEditUnitCostChange(nextCostStr: string) {
    setEditCostDriver('unit');
    setEditUnitCost(nextCostStr);
    const q = Math.max(0, Number(editQty) || 0);
    const c = Math.max(0, Number(nextCostStr) || 0);
    setEditTotalAmount(q > 0 && c > 0 ? String(round2(q * c)) : '');
  }

  function handleEditTotalChange(nextTotalStr: string) {
    setEditCostDriver('total');
    setEditTotalAmount(nextTotalStr);
    const q = Math.max(0, Number(editQty) || 0);
    const t = Math.max(0, Number(nextTotalStr) || 0);
    setEditUnitCost(q > 0 && t > 0 ? String(round2(t / q)) : '');
  }

  async function handleUpdatePurchase(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPurchase) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      const q = Number(editQty) || 0;
      const c = Number(editUnitCost) || 0;
      const t = Number(editTotalAmount) || q * c;
      const editIsKg =
        editingPurchase.category === 'Red Cherry' ||
        editingPurchase.category === 'Green Beans' ||
        editingPurchase.item_name.toLowerCase().includes('red cherry') ||
        editingPurchase.item_name.toLowerCase().includes('green bean');
      await updatePurchaseApi(editingPurchase.id, {
        date: editDate,
        fy_label: settings.fy_label,
        supplier_name: editSupplier.trim(),
        item_id: editItemId || editingPurchase.item_id,
        quantity: q,
        unit_cost: c > 0 ? c : round2(t / q),
        total_amount: t,
        expiry_date: editIsKg ? '' : editExpiryDate,
        payment_method: editMethod,
        notes: editNotes.trim(),
      });
      setEditingPurchase(null);
      await onRefresh();
      setFeedback({
        type: 'success',
        text: 'Purchase updated. Inventory stock count and linked expense record synchronized.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update purchase.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeletePurchase(id: string) {
    setFeedback(null);
    setSubmitting(true);
    try {
      await deletePurchaseApi(id);
      setConfirmDeleteId(null);
      await onRefresh();
      setFeedback({
        type: 'success',
        text: 'Purchase deleted. Inventory stock and linked expense entry were reversed.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete purchase.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleExportCsv() {
    downloadCsv(
      `ouzcoffee-purchases-${settings.fy_label.replace(/\s+/g, '_')}.csv`,
      [
        'Date',
        'Month',
        'Item',
        'Category',
        'Unit Size',
        'Supplier',
        'Quantity',
        'Unit Cost',
        'Total Amount',
        'Expiry Date',
        'Payment Method',
        'Notes',
      ],
      filteredPurchases.map((p) => [
        p.date,
        p.month,
        p.item_name,
        p.category,
        p.unit_size,
        p.supplier_name,
        p.quantity,
        p.unit_cost,
        p.total_amount,
        p.expiry_date,
        p.payment_method,
        p.notes,
      ])
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-stone-200">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
            Purchases &amp; Stock Restocks
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Record stock restocks or new inventory items—updates Current Stock and Expenses (Inventory / Stock Purchases) automatically · {settings.fy_label}
          </p>
        </div>

        {userRole === 'admin' && (
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredPurchases.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 self-start sm:self-auto whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Purchases CSV</span>
          </button>
        )}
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

      {/* 4-Column Summary Strip (Admin only) */}
      {userRole === 'admin' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-stone-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">{settings.fy_label} Purchases</div>
            <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
              {summaryStats.totalCount}
            </div>
            <div className="mt-1.5 text-xs text-stone-500">Logged in Purchases tab</div>
          </div>

          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">Units Restocked</div>
            <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
              {summaryStats.totalUnits}
            </div>
            <div className="mt-1.5 text-xs text-stone-500">Added to Inventory stock</div>
          </div>

          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">{settings.fy_label} Purchase Spend</div>
            <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
              {formatCurrency(summaryStats.totalSpend, currency)}
            </div>
            <div className="mt-1.5 text-xs text-stone-500">Synced to Expenses</div>
          </div>

          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">
              {formatMonthLabel(currentYm)} Purchases
            </div>
            <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
              {formatCurrency(summaryStats.monthSpend, currency)}
            </div>
            <div className="mt-1.5 text-xs text-stone-500">Category: Inventory / Stock Purchases</div>
          </div>
        </div>
      )}

      {/* Purchase Entry Form */}
      <div className="bg-white border border-stone-200 rounded-lg p-5">
        <form onSubmit={handleSavePurchase} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-stone-900">Record Purchase / Restock</h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Choose an existing inventory item to restock or create a brand-new item inline.
              </p>
            </div>

            <div className="inline-flex items-center p-1 bg-stone-100 border border-stone-200 rounded-md">
              <button
                type="button"
                onClick={() => setItemMode('existing')}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  itemMode === 'existing'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Select Type / Restock Item
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemMode('new');
                  setSelectedItemId('');
                  setQuickDirectCategory('');
                }}
                className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  itemMode === 'new'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <PackagePlus className="w-3.5 h-3.5" />
                <span>Add New Item &amp; Purchase</span>
              </button>
            </div>
          </div>

          {/* Row 1: Date, Supplier, Item Selection / New Item */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Purchase Date (AD)
              </label>
              <input
                type="date"
                required
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                {isKgCoffee ? 'Supplier / Farm Name (optional)' : 'Supplier / Vendor Name (optional)'}
              </label>
              <input
                type="text"
                placeholder={isKgCoffee ? 'e.g. Puff, Sindhupalchok Farm' : 'e.g. Himalayan Roasters, Puff'}
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
              />
            </div>

            {itemMode === 'existing' ? (
              <>
                <div className={quickDirectCategory ? '' : 'sm:col-span-2'}>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Item / Purchase Type
                    {selectedItem
                      ? ` · Stock: ${selectedItem.current_stock} (${selectedItem.category})`
                      : quickDirectCategory
                      ? ` · ${quickDirectCategory} (kg)`
                      : ''}
                  </label>
                  <select
                    required={!quickDirectCategory}
                    value={quickDirectCategory ? `__quick__:${quickDirectCategory}` : selectedItemId}
                    onChange={(e) => handleSelectExistingItem(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    <option value="">-- Choose Red Cherry, Green Beans, or existing item --</option>
                    <optgroup label="Direct Raw Coffee Purchase (kg)">
                      <option value="__quick__:Red Cherry">Red Cherry (Fresh Cherry · kg)</option>
                      <option value="__quick__:Green Beans">Green Beans (Parchment/Green · kg)</option>
                    </optgroup>
                    {inventory.length > 0 && (
                      <optgroup label="Existing Inventory Items (Restock)">
                        {inventory.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.item_name} · {item.unit_size} [{item.category}] (Stock: {item.current_stock})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                {quickDirectCategory && (
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Lot / Item Name
                    </label>
                    <input
                      type="text"
                      required
                      value={newItemName}
                      onChange={(e) => setNewItemName(e.target.value)}
                      placeholder={`e.g. ${quickDirectCategory}`}
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                    />
                  </div>
                )}
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const next = e.target.value as InventoryCategory;
                      setCategory(next);
                      if (next === 'Red Cherry' || next === 'Green Beans') {
                        setUnitSize('kg');
                        setSellingPrice('');
                        setLowStockAlert('0');
                        setExpiryDate('');
                        if (
                          !newItemName.trim() ||
                          newItemName.trim() === 'Red Cherry' ||
                          newItemName.trim() === 'Green Beans'
                        ) {
                          setNewItemName(next);
                        }
                      } else if (next === 'Coffee Beans') {
                        setUnitSize('250g bag');
                        if (lowStockAlert === '0') setLowStockAlert('5');
                      } else {
                        setUnitSize('1 unit');
                        if (lowStockAlert === '0') setLowStockAlert('5');
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {PURCHASE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Item / Lot Name
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={
                      category === 'Red Cherry'
                        ? 'e.g. Red Cherry'
                        : category === 'Green Beans'
                        ? 'e.g. Green Beans'
                        : 'e.g. Ethiopia Yirgacheffe 250g'
                    }
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
              </>
            )}
          </div>

          {/* Extra fields when adding new non-cherry/non-green-bean item inline */}
          {itemMode === 'new' && !isKgCoffee && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-stone-100">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Unit / Pack Size
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 250g bag, 1kg, 1 unit"
                  value={unitSize}
                  onChange={(e) => setUnitSize(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Selling Price ({currency}, optional)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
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
                  value={lowStockAlert}
                  onChange={(e) => setLowStockAlert(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>
            </div>
          )}

          {/* Row 2: Quantity, Unit Cost / Rate per kg, Total Amount, and optional Expiry Date */}
          <div
            className={`grid grid-cols-1 gap-4 ${
              isKgCoffee ? 'sm:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4'
            }`}
          >
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                {isKgCoffee ? 'Quantity (kg)' : 'Quantity Purchased'}
              </label>
              <input
                type="number"
                min="0.01"
                step="any"
                required
                value={quantity}
                onChange={(e) => handleQuantityChange(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                {isKgCoffee ? `Rate per kg (${currency})` : `Unit Purchase Cost (${currency})`}
              </label>
              <input
                type="number"
                min="0"
                step="any"
                required
                placeholder="0"
                value={unitCost}
                onChange={(e) => handleUnitCostChange(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Total Purchase Amount ({currency})
              </label>
              <input
                type="number"
                min="1"
                step="any"
                required
                placeholder="0"
                value={totalAmount}
                onChange={(e) => handleTotalAmountChange(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono font-semibold tabular-nums border border-stone-900 rounded-md"
              />
            </div>

            {!isKgCoffee && (
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Expiry Date (optional, for beans)
                </label>
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                />
              </div>
            )}
          </div>

          {/* Row 3: Payment Method & Note */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Note / Bill Reference (optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Bill #408, Harvest Lot 1"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
              />
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-stone-100">
            <span className="text-xs text-stone-500">
              {activeCategory === 'Red Cherry'
                ? 'Adds Red Cherry stock (kg) to Inventory, logs 1 expense, and appears in Red Cherry COGS Calculator.'
                : 'Automatically adds stock to Inventory and logs 1 expense under Inventory / Stock Purchases.'}
            </span>
            <button
              type="submit"
              disabled={submitting || !status.connected}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>{submitting ? 'Saving Purchase...' : 'Save Purchase'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Purchase History Table */}
      <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-stone-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap items-center p-1 bg-stone-100 rounded-md gap-0.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('All')}
                className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === 'All'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                All
              </button>
              {PURCHASE_CATEGORIES.map((cat) => (
                <button
                  key={cat.value}
                  type="button"
                  onClick={() => setCategoryFilter(cat.value)}
                  className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                    categoryFilter === cat.value
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-stone-300 rounded-md bg-white text-stone-800"
            >
              <option value="All">All Months ({settings.fy_label})</option>
              {fyMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search item, supplier, bill #..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-3 py-1.5 text-sm border border-stone-300 rounded-md w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-stone-900/10"
            />
          </div>
        </div>

        {filteredPurchases.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <ShoppingBag className="w-6 h-6 text-stone-400 mx-auto" />
            <div className="text-sm font-medium text-stone-800">
              {fyPurchases.length === 0 ? 'No purchases recorded in this Financial Year' : 'No matching purchases'}
            </div>
            <p className="text-xs text-stone-500">
              {fyPurchases.length === 0
                ? 'Use the form above to record your first coffee bean restock, gadget purchase, or institute supply.'
                : 'Try clearing your search or category/month filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                  <th className="py-2.5 px-5">Date (AD)</th>
                  <th className="py-2.5 px-4">Item &amp; Category</th>
                  <th className="py-2.5 px-4">Supplier</th>
                  <th className="py-2.5 px-4 text-right">Qty</th>
                  <th className="py-2.5 px-4 text-right">Unit Cost</th>
                  <th className="py-2.5 px-4 text-right">Total Amount</th>
                  <th className="py-2.5 px-4">Expiry / Note</th>
                  <th className="py-2.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {filteredPurchases.map((rec) => (
                  <tr key={rec.id} className="hover:bg-stone-50/70 transition-colors">
                    <td className="py-3 px-5 font-mono text-xs text-stone-600 whitespace-nowrap tabular-nums">
                      {formatDateShort(rec.date)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-stone-900">{rec.item_name}</div>
                      <div className="text-xs text-stone-500">
                        {rec.category} · {rec.unit_size}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-stone-700">
                      {rec.supplier_name || <span className="text-stone-400">—</span>}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-stone-900 whitespace-nowrap">
                      +{rec.quantity}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-600 whitespace-nowrap">
                      {formatCurrency(rec.unit_cost, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-stone-900 whitespace-nowrap">
                      {formatCurrency(rec.total_amount, currency)}
                    </td>
                    <td className="py-3 px-4 text-xs text-stone-500 max-w-xs">
                      <div className="truncate">
                        {[
                          rec.expiry_date ? `Exp ${formatDateShort(rec.expiry_date)}` : '',
                          rec.payment_method,
                          rec.notes,
                        ]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </div>
                      {userRole === 'admin' && (rec.created_by || rec.last_edited_by) && (
                        <div className="text-[11px] text-stone-400 mt-0.5 truncate">
                          {rec.created_by ? `By ${rec.created_by}` : ''}
                          {rec.created_by && rec.last_edited_by ? ' · ' : ''}
                          {rec.last_edited_by ? `Edited: ${rec.last_edited_by}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      {userRole === 'admin' && confirmDeleteId === rec.id ? (
                        <div className="inline-flex items-center gap-2 text-xs">
                          <span className="text-stone-500">Reverse stock &amp; expense?</span>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleDeletePurchase(rec.id)}
                            className="font-semibold text-red-700 hover:underline"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-stone-500 hover:text-stone-800"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(rec)}
                            aria-label="Edit purchase"
                            className="p-1.5 text-stone-500 hover:text-stone-900 rounded"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {userRole === 'admin' && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(rec.id)}
                              aria-label="Delete purchase"
                              className="p-1.5 text-stone-400 hover:text-red-700 rounded"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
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

      {/* Edit Purchase Modal */}
      {editingPurchase && (
        <div className="fixed inset-0 z-50 bg-stone-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-lg w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900">
                Edit Purchase · {editingPurchase.item_name}
              </h2>
              <button
                type="button"
                onClick={() => setEditingPurchase(null)}
                className="p-1 text-stone-400 hover:text-stone-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdatePurchase} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Purchase Date (AD)
                  </label>
                  <input
                    type="date"
                    required
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Supplier / Vendor Name
                  </label>
                  <input
                    type="text"
                    value={editSupplier}
                    onChange={(e) => setEditSupplier(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Inventory Item
                  </label>
                  <select
                    value={editItemId}
                    onChange={(e) => setEditItemId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {inventory.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.item_name} · {item.unit_size} (Current Stock: {item.current_stock})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    {editingPurchase.category === 'Red Cherry' ||
                    editingPurchase.category === 'Green Beans'
                      ? 'Quantity (kg)'
                      : 'Quantity Purchased'}
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={editQty}
                    onChange={(e) => handleEditQtyChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    {editingPurchase.category === 'Red Cherry' ||
                    editingPurchase.category === 'Green Beans'
                      ? `Rate per kg (${currency})`
                      : `Unit Cost (${currency})`}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={editUnitCost}
                    onChange={(e) => handleEditUnitCostChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Total Amount ({currency})
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={editTotalAmount}
                    onChange={(e) => handleEditTotalChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono font-semibold tabular-nums border border-stone-900 rounded-md"
                  />
                </div>

                {editingPurchase.category !== 'Red Cherry' &&
                  editingPurchase.category !== 'Green Beans' &&
                  !editingPurchase.item_name.toLowerCase().includes('red cherry') &&
                  !editingPurchase.item_name.toLowerCase().includes('green bean') && (
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Expiry Date (optional)
                      </label>
                      <input
                        type="date"
                        value={editExpiryDate}
                        onChange={(e) => setEditExpiryDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                      />
                    </div>
                  )}

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={editMethod}
                    onChange={(e) => setEditMethod(e.target.value as PaymentMethod)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Note / Bill Reference
                  </label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setEditingPurchase(null)}
                  className="px-4 py-2 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50"
                >
                  {submitting ? 'Updating...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
