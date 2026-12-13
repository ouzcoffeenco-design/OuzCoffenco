import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Calculator,
  Check,
  PackageCheck,
  RotateCcw,
  Search,
  Sprout,
  Trash2,
  X,
} from 'lucide-react';
import {
  createCherryBatchApi,
  deleteCherryBatchApi,
  pushCogsToInventoryApi,
  updateCherryBatchApi,
} from '../api.ts';
import type {
  CherryBatch,
  CherryStage,
  PaymentMethod,
  UserRole,
  WorkspaceData,
} from '../types.ts';
import {
  formatCurrency,
  formatDateShort,
  getTodayIso,
  isWithinDateRange,
} from '../utils/format.ts';

interface CherryCostingViewProps {
  data: WorkspaceData;
  userRole?: UserRole;
  onRefresh: () => Promise<void>;
}

const PROCESS_METHODS = ['Natural', 'Washed', 'Anaerobic', 'Yeast', 'Carbonic', 'Custom'] as const;
const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'QR / eSewa / Khalti', 'Bank Transfer', 'Card'];
const BAG_PRESETS = [250, 500, 1000] as const;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function defaultDateInFy(start: string, end: string): string {
  const today = getTodayIso();
  if (isWithinDateRange(today, start, end)) return today;
  return start || today;
}

function toInputStr(n: number): string {
  return n > 0 ? String(round2(n)) : '';
}

function stageTextClass(stage: CherryStage): string {
  switch (stage) {
    case 'Roasted/Completed':
      return 'text-emerald-700 font-semibold';
    case 'Parchment/Green Ready':
      return 'text-stone-900 font-semibold';
    case 'Processing/Drying':
      return 'text-amber-700 font-medium';
    default:
      return 'text-stone-600 font-medium';
  }
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function formatKg(n: number): string {
  return String(round3(Math.max(0, n)));
}

export function CherryCostingView({ data, userRole = 'admin', onRefresh }: CherryCostingViewProps) {
  const { settings, inventory, purchases, cherryBatches, stockMovements } = data;
  const currency = settings.currency || 'NPR';
  const defaultDate = useMemo(
    () => defaultDateInFy(settings.fy_start_date, settings.fy_end_date),
    [settings.fy_start_date, settings.fy_end_date]
  );

  // Active FY Red Cherry purchases (and other Coffee Beans purchases as fallback optgroup)
  const { redCherryPurchases, otherCoffeePurchases, allSelectablePurchases } = useMemo(() => {
    const fyPurchases = purchases.filter((p) =>
      isWithinDateRange(p.date, settings.fy_start_date, settings.fy_end_date)
    );
    const cherry: typeof fyPurchases = [];
    const otherBeans: typeof fyPurchases = [];
    for (const p of fyPurchases) {
      const isRedCherry =
        p.category === 'Red Cherry' ||
        /cherry/i.test(p.item_name) ||
        /cherry/i.test(p.notes) ||
        /cherry/i.test(p.unit_size);
      if (isRedCherry) {
        cherry.push(p);
      } else if (p.category === 'Coffee Beans' || p.category === 'Green Beans') {
        otherBeans.push(p);
      }
    }
    return {
      redCherryPurchases: cherry,
      otherCoffeePurchases: otherBeans,
      allSelectablePurchases: [...cherry, ...otherBeans],
    };
  }, [purchases, settings.fy_start_date, settings.fy_end_date]);

  // Track already-used fresh cherry weight (kg) per purchase across saved batches & direct inventory pushes
  const usedWeightByPurchaseId = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of cherryBatches) {
      const matchFromNotes = b.notes ? /From Purchase (PUR-[A-Za-z0-9_-]+)/i.exec(b.notes) : null;
      const pid = (b.purchase_id || (matchFromNotes ? matchFromNotes[1] : '')).trim();
      if (!pid) continue;
      const used = Math.max(0, b.cherry_weight_kg);
      if (used > 0) {
        map.set(pid, round3((map.get(pid) || 0) + used));
      }
    }
    for (const m of stockMovements) {
      if (!m.notes) continue;
      const match = /\[Purchase:\s*([^\s|\]]+)\s*\|\s*CherryUsed:\s*([0-9.]+)\s*kg\]/i.exec(
        m.notes
      );
      if (!match) continue;
      const pid = match[1].trim();
      const used = Math.max(0, Number(match[2]) || 0);
      if (pid && used > 0) {
        map.set(pid, round3((map.get(pid) || 0) + used));
      }
    }
    return map;
  }, [cherryBatches, stockMovements]);

  const purchaseStatsById = useMemo(() => {
    const map = new Map<
      string,
      { purchasedKg: number; usedKg: number; remainingKg: number }
    >();
    for (const p of allSelectablePurchases) {
      const purchasedKg = Math.max(0, p.quantity);
      const usedKg = Math.max(0, usedWeightByPurchaseId.get(p.id) || 0);
      const remainingKg = Math.max(0, round3(purchasedKg - usedKg));
      map.set(p.id, { purchasedKg, usedKg, remainingKg });
    }
    return map;
  }, [allSelectablePurchases, usedWeightByPurchaseId]);

  const availableRedCherryPurchases = useMemo(
    () =>
      redCherryPurchases.filter(
        (p) => (purchaseStatsById.get(p.id)?.remainingKg ?? p.quantity) > 0.0001
      ),
    [redCherryPurchases, purchaseStatsById]
  );

  const availableOtherCoffeePurchases = useMemo(
    () =>
      otherCoffeePurchases.filter(
        (p) => (purchaseStatsById.get(p.id)?.remainingKg ?? p.quantity) > 0.0001
      ),
    [otherCoffeePurchases, purchaseStatsById]
  );

  const consumedPurchasesCount =
    allSelectablePurchases.length -
    (availableRedCherryPurchases.length + availableOtherCoffeePurchases.length);

  // =========================================================
  // CALCULATOR STATE
  // =========================================================
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<string>('');
  const [loadedBatchId, setLoadedBatchId] = useState<string>('');
  const [calcBatchLabel, setCalcBatchLabel] = useState<string>('Custom Calculation');
  const [calcSupplier, setCalcSupplier] = useState<string>('');
  const [calcDate, setCalcDate] = useState<string>(defaultDate);
  const [calcProcessMethod, setCalcProcessMethod] = useState<string>('Natural');
  const [calcCustomMethod, setCalcCustomMethod] = useState<string>('');

  // Weights (kg)
  const [cherryWeightStr, setCherryWeightStr] = useState<string>('');
  const [greenOutputStr, setGreenOutputStr] = useState<string>('');
  const [roastSentStr, setRoastSentStr] = useState<string>('');
  const [roastSentManual, setRoastSentManual] = useState<boolean>(false);
  const [roastedOutputStr, setRoastedOutputStr] = useState<string>('');

  // Costs (Two-way synced for Cherry Cost and Roasting Fee)
  const [cherryRateStr, setCherryRateStr] = useState<string>('');
  const [cherryTotalStr, setCherryTotalStr] = useState<string>('');
  const [cherryDriver, setCherryDriver] = useState<'rate' | 'total'>('rate');

  const [processingCostStr, setProcessingCostStr] = useState<string>('');
  const [dryingHullingCostStr, setDryingHullingCostStr] = useState<string>('');

  const [roastingRateStr, setRoastingRateStr] = useState<string>('100');
  const [roastingFeeStr, setRoastingFeeStr] = useState<string>('');
  const [roastDriver, setRoastDriver] = useState<'rate' | 'total'>('rate');

  const [packagingCostStr, setPackagingCostStr] = useState<string>('');

  // Retail Bag & Margin Simulator
  const [bagWeightStr, setBagWeightStr] = useState<string>('250');
  const [targetSellingPriceStr, setTargetSellingPriceStr] = useState<string>('');
  const [overrideAllocationLimit, setOverrideAllocationLimit] = useState<boolean>(false);

  const selectedPurchase = useMemo(
    () => allSelectablePurchases.find((p) => p.id === selectedPurchaseId) || null,
    [allSelectablePurchases, selectedPurchaseId]
  );
  const selectedPurchaseStats = useMemo(() => {
    if (!selectedPurchase) return null;
    return (
      purchaseStatsById.get(selectedPurchase.id) || {
        purchasedKg: Math.max(0, selectedPurchase.quantity),
        usedKg: 0,
        remainingKg: Math.max(0, selectedPurchase.quantity),
      }
    );
  }, [selectedPurchase, purchaseStatsById]);
  const availableForCurrentEntryKg = useMemo(() => {
    if (!selectedPurchase || !selectedPurchaseStats) return null;
    const loadedBatch = loadedBatchId
      ? cherryBatches.find((b) => b.id === loadedBatchId) || null
      : null;
    const ownBatchWeight =
      loadedBatch &&
      (loadedBatch.purchase_id === selectedPurchase.id ||
        (loadedBatch.notes && loadedBatch.notes.includes(`From Purchase ${selectedPurchase.id}`)))
        ? Math.max(0, loadedBatch.cherry_weight_kg)
        : 0;
    return round3(selectedPurchaseStats.remainingKg + ownBatchWeight);
  }, [selectedPurchase, selectedPurchaseStats, loadedBatchId, cherryBatches]);

  // Saved Batches table filters & feedback
  const [batchSearch, setBatchSearch] = useState<string>('');
  const [stageFilter, setStageFilter] = useState<'All' | CherryStage>('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Push Cost to Batch / Inventory Modal
  const [showPushModal, setShowPushModal] = useState<boolean>(false);
  const [pushMode, setPushMode] = useState<'create_batch' | 'update_batch' | 'push_inventory'>(
    'create_batch'
  );
  const [pushDate, setPushDate] = useState<string>(defaultDate);
  const [pushBatchId, setPushBatchId] = useState<string>('');
  const [pushBatchName, setPushBatchName] = useState<string>('');
  const [pushSupplier, setPushSupplier] = useState<string>('');
  const [pushMethodChoice, setPushMethodChoice] = useState<string>('Natural');
  const [pushCustomMethod, setPushCustomMethod] = useState<string>('');
  const [pushPaymentMethod, setPushPaymentMethod] = useState<PaymentMethod>('Cash');
  const [pushNotes, setPushNotes] = useState<string>('');
  const [pushSyncExpense, setPushSyncExpense] = useState<boolean>(true);
  const [pushIncludeCherryCost, setPushIncludeCherryCost] = useState<boolean>(false);

  const coffeeBeanInventory = useMemo(
    () => inventory.filter((item) => item.category === 'Coffee Beans'),
    [inventory]
  );
  const [pushInvMode, setPushInvMode] = useState<'existing' | 'new'>(
    coffeeBeanInventory.length > 0 ? 'existing' : 'new'
  );
  const [pushInvId, setPushInvId] = useState<string>('');
  const [pushInvNewName, setPushInvNewName] = useState<string>('');
  const [pushInvBasis, setPushInvBasis] = useState<'bag' | 'kg'>('bag');
  const [pushAddStockUnits, setPushAddStockUnits] = useState<string>('0');
  const [pushInvLowAlert, setPushInvLowAlert] = useState<string>('5');

  // =========================================================
  // TWO-WAY SYNC HANDLERS
  // =========================================================
  function handleCherryWeightChange(val: string) {
    setCherryWeightStr(val);
    const w = Math.max(0, Number(val) || 0);
    if (cherryDriver === 'rate') {
      const rate = Math.max(0, Number(cherryRateStr) || 0);
      setCherryTotalStr(w > 0 && rate > 0 ? String(round2(w * rate)) : '');
    } else {
      const total = Math.max(0, Number(cherryTotalStr) || 0);
      setCherryRateStr(w > 0 && total > 0 ? String(round2(total / w)) : '');
    }
  }

  function handleCherryRateChange(val: string) {
    setCherryDriver('rate');
    setCherryRateStr(val);
    const w = Math.max(0, Number(cherryWeightStr) || 0);
    const rate = Math.max(0, Number(val) || 0);
    setCherryTotalStr(w > 0 && rate > 0 ? String(round2(w * rate)) : '');
  }

  function handleCherryTotalChange(val: string) {
    setCherryDriver('total');
    setCherryTotalStr(val);
    const w = Math.max(0, Number(cherryWeightStr) || 0);
    const total = Math.max(0, Number(val) || 0);
    setCherryRateStr(w > 0 && total > 0 ? String(round2(total / w)) : '');
  }

  function syncRoastWithSent(nextSentStr: string, driver: 'rate' | 'total', rateStr: string, feeStr: string) {
    const sent = Math.max(0, Number(nextSentStr) || 0);
    if (driver === 'rate') {
      const rate = Math.max(0, Number(rateStr) || 0);
      setRoastingFeeStr(sent > 0 && rate > 0 ? String(round2(sent * rate)) : '');
    } else {
      const fee = Math.max(0, Number(feeStr) || 0);
      setRoastingRateStr(sent > 0 && fee > 0 ? String(round2(fee / sent)) : rateStr);
    }
  }

  function handleGreenOutputChange(val: string) {
    setGreenOutputStr(val);
    if (!roastSentManual) {
      setRoastSentStr(val);
      syncRoastWithSent(val, roastDriver, roastingRateStr, roastingFeeStr);
    }
  }

  function handleRoastSentChange(val: string) {
    setRoastSentManual(val.trim() !== '');
    setRoastSentStr(val);
    syncRoastWithSent(val, roastDriver, roastingRateStr, roastingFeeStr);
  }

  function handleRoastingRateChange(val: string) {
    setRoastDriver('rate');
    setRoastingRateStr(val);
    const sent = Math.max(0, Number(roastSentStr) || 0);
    const rate = Math.max(0, Number(val) || 0);
    setRoastingFeeStr(sent > 0 && rate > 0 ? String(round2(sent * rate)) : '');
  }

  function handleRoastingFeeChange(val: string) {
    setRoastDriver('total');
    setRoastingFeeStr(val);
    const sent = Math.max(0, Number(roastSentStr) || 0);
    const fee = Math.max(0, Number(val) || 0);
    if (sent > 0 && fee >= 0) {
      setRoastingRateStr(fee > 0 ? String(round2(fee / sent)) : '0');
    }
  }

  // =========================================================
  // PRESET SCENARIOS, SELECT PURCHASE & LOAD FROM BATCH
  // =========================================================
  function handleReset() {
    setSelectedPurchaseId('');
    setLoadedBatchId('');
    setCalcBatchLabel('Custom Calculation');
    setCalcSupplier('');
    setCalcDate(defaultDate);
    setCalcProcessMethod('Natural');
    setCalcCustomMethod('');
    setCherryWeightStr('');
    setGreenOutputStr('');
    setRoastSentStr('');
    setRoastSentManual(false);
    setRoastedOutputStr('');
    setCherryRateStr('');
    setCherryTotalStr('');
    setCherryDriver('rate');
    setProcessingCostStr('');
    setDryingHullingCostStr('');
    setRoastingRateStr('100');
    setRoastingFeeStr('');
    setRoastDriver('rate');
    setPackagingCostStr('');
    setBagWeightStr('250');
    setTargetSellingPriceStr('');
    setOverrideAllocationLimit(false);
    setFeedback(null);
  }

  function handleSelectPurchase(purchaseId: string) {
    setSelectedPurchaseId(purchaseId);
    setOverrideAllocationLimit(false);
    setFeedback(null);
    if (!purchaseId) {
      if (loadedBatchId) setLoadedBatchId('');
      if (calcBatchLabel !== 'Custom Calculation') setCalcBatchLabel('Custom Calculation');
      return;
    }

    const p = allSelectablePurchases.find((x) => x.id === purchaseId);
    if (!p) return;

    const stats = purchaseStatsById.get(p.id);
    const remainingKg = stats ? stats.remainingKg : Math.max(0, p.quantity);
    const origQty = Math.max(0, p.quantity);
    const rate =
      p.unit_cost > 0 ? p.unit_cost : origQty > 0 ? round2(p.total_amount / origQty) : 0;
    const allocTotal =
      remainingKg >= origQty && origQty > 0
        ? Math.max(0, p.total_amount)
        : round2(remainingKg * rate);

    setLoadedBatchId('');
    setCalcSupplier(p.supplier_name || '');
    setCalcDate(p.date || defaultDate);
    setCalcBatchLabel(
      p.supplier_name ? `${p.item_name} — ${p.supplier_name}` : p.item_name
    );

    setCherryWeightStr(toInputStr(remainingKg));
    setCherryRateStr(toInputStr(rate));
    setCherryTotalStr(toInputStr(allocTotal));
    const exactMatch =
      remainingKg > 0 && rate > 0 && Math.abs(remainingKg * rate - allocTotal) < 0.01;
    setCherryDriver(exactMatch ? 'rate' : 'total');
  }

  function applySampleScenario(type: 'natural' | 'washed') {
    setSelectedPurchaseId('');
    setLoadedBatchId('');
    setOverrideAllocationLimit(false);
    setRoastSentManual(false);
    setCherryDriver('rate');
    setRoastDriver('rate');
    setCalcDate(defaultDate);
    setCalcCustomMethod('');

    if (type === 'natural') {
      setCalcBatchLabel('Sample Natural 100kg');
      setCalcSupplier('Sample Farm');
      setCalcProcessMethod('Natural');
      setCherryWeightStr('100');
      setCherryRateStr('135');
      setCherryTotalStr('13500');
      setProcessingCostStr('800');
      setDryingHullingCostStr('1500');
      setGreenOutputStr('20');
      setRoastSentStr('20');
      setRoastingRateStr('100');
      setRoastingFeeStr('2000');
      setRoastedOutputStr('16.8');
      setPackagingCostStr('2400');
      setBagWeightStr('250');
      setTargetSellingPriceStr('1650');
    } else {
      setCalcBatchLabel('Sample Washed 100kg');
      setCalcSupplier('Sample Farm');
      setCalcProcessMethod('Washed');
      setCherryWeightStr('100');
      setCherryRateStr('140');
      setCherryTotalStr('14000');
      setProcessingCostStr('1800');
      setDryingHullingCostStr('1400');
      setGreenOutputStr('18');
      setRoastSentStr('18');
      setRoastingRateStr('100');
      setRoastingFeeStr('1800');
      setRoastedOutputStr('15.3');
      setPackagingCostStr('2200');
      setBagWeightStr('250');
      setTargetSellingPriceStr('1750');
    }
    setFeedback(null);
  }

  function handleLoadFromBatch(batchId: string) {
    setLoadedBatchId(batchId);
    setOverrideAllocationLimit(false);
    if (!batchId) return;
    const b = cherryBatches.find((x) => x.id === batchId);
    if (!b) return;

    const matchFromNotes = b.notes ? /From Purchase (PUR-[A-Za-z0-9_-]+)/i.exec(b.notes) : null;
    setSelectedPurchaseId(b.purchase_id || (matchFromNotes ? matchFromNotes[1] : ''));
    setCalcBatchLabel(b.batch_name);
    setCalcSupplier(b.supplier_name || '');
    setCalcDate(b.date || defaultDate);

    const m = b.process_method || 'Natural';
    if (PROCESS_METHODS.includes(m as typeof PROCESS_METHODS[number]) && m !== 'Custom') {
      setCalcProcessMethod(m);
      setCalcCustomMethod('');
    } else {
      setCalcProcessMethod('Custom');
      setCalcCustomMethod(m);
    }

    setCherryWeightStr(toInputStr(b.cherry_weight_kg));
    setGreenOutputStr(toInputStr(b.green_output_kg));
    const sentKg = b.roasted_weight_sent_kg > 0 ? b.roasted_weight_sent_kg : b.green_output_kg;
    setRoastSentStr(toInputStr(sentKg));
    setRoastSentManual(b.roasted_weight_sent_kg > 0 && b.roasted_weight_sent_kg !== b.green_output_kg);
    setRoastedOutputStr(toInputStr(b.roasted_output_kg));

    setCherryTotalStr(toInputStr(b.cherry_cost));
    setCherryRateStr(
      b.cherry_weight_kg > 0 && b.cherry_cost > 0
        ? String(round2(b.cherry_cost / b.cherry_weight_kg))
        : ''
    );
    setCherryDriver('total');

    setProcessingCostStr(toInputStr(b.processing_cost));
    setDryingHullingCostStr(toInputStr(b.drying_hulling_cost));

    const rRate = b.roasting_rate_per_kg > 0 ? b.roasting_rate_per_kg : 100;
    setRoastingRateStr(String(round2(rRate)));
    setRoastingFeeStr(toInputStr(b.roasting_fee));
    setRoastDriver(b.roasting_fee > 0 ? 'total' : 'rate');

    setPackagingCostStr(toInputStr(b.packaging_cost));
    setBagWeightStr(String(b.bag_weight_g > 0 ? b.bag_weight_g : 250));
    setTargetSellingPriceStr(toInputStr(b.target_selling_price));
    setFeedback(null);
  }

  // =========================================================
  // LIVE STAGE-AWARE COGS & YIELD / MARGIN CALCULATIONS
  // =========================================================
  const calc = useMemo(() => {
    const cherryKg = Math.max(0, Number(cherryWeightStr) || 0);
    const greenKg = Math.max(0, Number(greenOutputStr) || 0);
    const roastSentKg = Math.max(0, Number(roastSentStr) || 0);
    const roastedKg = Math.max(0, Number(roastedOutputStr) || 0);

    const cherryCost = Math.max(0, Number(cherryTotalStr) || 0);
    const processingCost = Math.max(0, Number(processingCostStr) || 0);
    const dryingHullingCost = Math.max(0, Number(dryingHullingCostStr) || 0);
    const roastingRate = Math.max(0, Number(roastingRateStr) || 0);
    const roastingFee = Math.max(0, Number(roastingFeeStr) || 0);
    const packagingCost = Math.max(0, Number(packagingCostStr) || 0);

    const additionalCosts = round2(
      processingCost + dryingHullingCost + roastingFee + packagingCost
    );
    const totalBatchCost = round2(cherryCost + additionalCosts);

    // Exact Stage-Aware Denominator Priority:
    // 1) Roasted Output (kg) > 0
    // 2) Dried / Green Output (kg) > 0
    // 3) Fresh Red Cherry Weight (kg)
    let activeWeightKg = 0;
    let activeStageLabel = 'Enter Weight (kg)';
    let activeStage: CherryStage = 'Fresh Cherry';

    if (roastedKg > 0) {
      activeWeightKg = roastedKg;
      activeStageLabel = 'Roasted Output';
      activeStage = 'Roasted/Completed';
    } else if (greenKg > 0) {
      activeWeightKg = greenKg;
      activeStageLabel = 'Dried / Green Output';
      activeStage = 'Parchment/Green Ready';
    } else if (cherryKg > 0) {
      activeWeightKg = cherryKg;
      activeStageLabel = 'Fresh Red Cherry';
      activeStage = 'Fresh Cherry';
    }

    const costPerKg = activeWeightKg > 0 ? round2(totalBatchCost / activeWeightKg) : 0;
    const bagWeightG = Math.max(1, Number(bagWeightStr) || 250);
    const costPerBag = round2((costPerKg * bagWeightG) / 1000);

    // Yields & Weight Loss
    const hasCherryToGreen = cherryKg > 0 && greenKg > 0;
    const cherryToGreenYieldPct = hasCherryToGreen ? round2((greenKg / cherryKg) * 100) : null;
    const cherryToGreenRatio = hasCherryToGreen ? round2(cherryKg / greenKg) : null;

    const hasRoastLoss = roastSentKg > 0 && roastedKg > 0;
    const roastLossKg = hasRoastLoss ? Math.round((roastSentKg - roastedKg) * 1000) / 1000 : null;
    const roastLossPct =
      hasRoastLoss && roastLossKg !== null ? round2((roastLossKg / roastSentKg) * 100) : null;
    const roastYieldPct = hasRoastLoss ? round2((roastedKg / roastSentKg) * 100) : null;

    // Retail Bags & Margin Simulator
    const exactBags = activeWeightKg > 0 ? (activeWeightKg * 1000) / bagWeightG : 0;
    const estimatedBags = Math.floor(exactBags);
    const targetPrice = Math.max(0, Number(targetSellingPriceStr) || 0);
    const hasTargetPrice = targetPrice > 0;
    const profitPerBag = hasTargetPrice ? round2(targetPrice - costPerBag) : 0;
    const grossMarginPct = hasTargetPrice ? round2(((targetPrice - costPerBag) / targetPrice) * 100) : 0;
    const projectedRevenue = hasTargetPrice ? round2(estimatedBags * targetPrice) : 0;
    const projectedProfit = hasTargetPrice ? round2(estimatedBags * profitPerBag) : 0;

    return {
      cherryKg,
      greenKg,
      roastSentKg,
      roastedKg,
      cherryCost,
      processingCost,
      dryingHullingCost,
      roastingRate,
      roastingFee,
      packagingCost,
      additionalCosts,
      totalBatchCost,
      activeWeightKg,
      activeStageLabel,
      activeStage,
      costPerKg,
      bagWeightG,
      costPerBag,
      hasCherryToGreen,
      cherryToGreenYieldPct,
      cherryToGreenRatio,
      hasRoastLoss,
      roastLossKg,
      roastLossPct,
      roastYieldPct,
      exactBags,
      estimatedBags,
      targetPrice,
      hasTargetPrice,
      profitPerBag,
      grossMarginPct,
      projectedRevenue,
      projectedProfit,
    };
  }, [
    cherryWeightStr,
    greenOutputStr,
    roastSentStr,
    roastedOutputStr,
    cherryTotalStr,
    processingCostStr,
    dryingHullingCostStr,
    roastingRateStr,
    roastingFeeStr,
    packagingCostStr,
    bagWeightStr,
    targetSellingPriceStr,
  ]);

  // =========================================================
  // PUSH COST MODAL HANDLERS
  // =========================================================
  function openPushModal() {
    setFeedback(null);
    const activeMethodLabel =
      calcProcessMethod === 'Custom'
        ? calcCustomMethod.trim() || 'Custom'
        : calcProcessMethod;

    if (loadedBatchId) {
      const existing = cherryBatches.find((b) => b.id === loadedBatchId);
      setPushMode('update_batch');
      setPushBatchId(loadedBatchId);
      setPushDate(calcDate || existing?.date || defaultDate);
      setPushBatchName(
        calcBatchLabel && calcBatchLabel !== 'Custom Calculation'
          ? calcBatchLabel
          : existing?.batch_name || ''
      );
      setPushSupplier(calcSupplier || existing?.supplier_name || '');
      const m = activeMethodLabel || existing?.process_method || 'Natural';
      if (PROCESS_METHODS.includes(m as typeof PROCESS_METHODS[number]) && m !== 'Custom') {
        setPushMethodChoice(m);
        setPushCustomMethod('');
      } else {
        setPushMethodChoice('Custom');
        setPushCustomMethod(m);
      }
      setPushNotes(existing?.notes || '');
      setPushSyncExpense(true);
      setPushIncludeCherryCost(false);
    } else {
      setPushMode('create_batch');
      setPushBatchId(cherryBatches[0]?.id || '');
      setPushDate(calcDate || defaultDate);
      setPushBatchName(
        calcBatchLabel && calcBatchLabel !== 'Custom Calculation' ? calcBatchLabel : ''
      );
      setPushSupplier(calcSupplier || '');
      if (
        PROCESS_METHODS.includes(activeMethodLabel as typeof PROCESS_METHODS[number]) &&
        activeMethodLabel !== 'Custom'
      ) {
        setPushMethodChoice(activeMethodLabel);
        setPushCustomMethod('');
      } else {
        setPushMethodChoice('Custom');
        setPushCustomMethod(activeMethodLabel);
      }
      setPushNotes(selectedPurchase ? `From Purchase ${selectedPurchase.id}` : '');
      setPushSyncExpense(true);
      setPushIncludeCherryCost(false);
    }

    setPushInvMode(coffeeBeanInventory.length > 0 ? 'existing' : 'new');
    setPushInvId(coffeeBeanInventory[0]?.id || '');
    setPushInvNewName(
      calcBatchLabel && calcBatchLabel !== 'Custom Calculation'
        ? `${calcBatchLabel} (${activeMethodLabel})`
        : ''
    );
    setPushInvBasis(calc.bagWeightG === 1000 ? 'kg' : 'bag');
    setPushAddStockUnits('0');
    setPushInvLowAlert('5');
    setShowPushModal(true);
  }

  const isOverAllocated =
    selectedPurchase !== null &&
    availableForCurrentEntryKg !== null &&
    !overrideAllocationLimit &&
    calc.cherryKg > availableForCurrentEntryKg + 0.0001;

  async function handleSubmitPush(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (calc.activeWeightKg <= 0) {
      setFeedback({
        type: 'error',
        text: 'Enter at least one weight (kg) in the calculator before pushing.',
      });
      return;
    }

    if (isOverAllocated && selectedPurchase && availableForCurrentEntryKg !== null) {
      setFeedback({
        type: 'error',
        text: `Entered cherry weight (${formatKg(calc.cherryKg)} kg) exceeds remaining ${formatKg(availableForCurrentEntryKg)} kg from ${selectedPurchase.item_name}. Lower the weight or enable manual override.`,
      });
      return;
    }

    setSubmitting(true);
    try {
      const method =
        pushMethodChoice === 'Custom'
          ? pushCustomMethod.trim() || 'Custom'
          : pushMethodChoice;

      if (pushMode === 'create_batch') {
        if (!pushBatchName.trim()) {
          throw new Error('Batch Name is required.');
        }
        const created = await createCherryBatchApi({
          date: pushDate,
          fy_label: settings.fy_label,
          batch_name: pushBatchName.trim(),
          supplier_name: pushSupplier.trim(),
          process_method: method,
          stage: calc.activeStage,
          cherry_weight_kg: calc.cherryKg,
          green_output_kg: calc.greenKg,
          roasted_weight_sent_kg: calc.roastSentKg,
          roasted_output_kg: calc.roastedKg,
          cherry_cost: calc.cherryCost,
          processing_cost: calc.processingCost,
          drying_hulling_cost: calc.dryingHullingCost,
          roasting_rate_per_kg: calc.roastingRate,
          roasting_fee: calc.roastingFee,
          packaging_cost: calc.packagingCost,
          bag_weight_g: calc.bagWeightG,
          target_selling_price: calc.targetPrice,
          payment_method: pushPaymentMethod,
          notes: pushNotes.trim(),
          sync_expense: pushSyncExpense,
          include_cherry_cost: !selectedPurchaseId && pushIncludeCherryCost,
          purchase_id: selectedPurchaseId || undefined,
        });
        setLoadedBatchId(created.id);
        setShowPushModal(false);
        const syncedExtra = pushSyncExpense && calc.additionalCosts > 0;
        setFeedback({
          type: 'success',
          text: syncedExtra
            ? `Saved batch "${created.batch_name}" (${formatCurrency(created.cost_per_kg, currency)}/kg) and logged ${formatCurrency(calc.additionalCosts, currency)} to Red Cherry Expenses.`
            : `Saved batch "${created.batch_name}" (${formatCurrency(created.cost_per_kg, currency)}/kg · ${formatCurrency(created.cost_per_bag, currency)}/${created.bag_weight_g}g bag).`,
        });
      } else if (pushMode === 'update_batch') {
        if (!pushBatchId) {
          throw new Error('Select a Red Cherry batch to update.');
        }
        const target = cherryBatches.find((b) => b.id === pushBatchId);
        const linkedPurchaseId = selectedPurchaseId || target?.purchase_id || '';
        const updated = await updateCherryBatchApi(pushBatchId, {
          date: pushDate || target?.date || defaultDate,
          fy_label: target?.fy_label || settings.fy_label,
          batch_name: pushBatchName.trim() || target?.batch_name || 'Red Cherry Batch',
          supplier_name: pushSupplier.trim(),
          process_method: method,
          stage: calc.activeStage,
          cherry_weight_kg: calc.cherryKg,
          green_output_kg: calc.greenKg,
          roasted_weight_sent_kg: calc.roastSentKg,
          roasted_output_kg: calc.roastedKg,
          cherry_cost: calc.cherryCost,
          processing_cost: calc.processingCost,
          drying_hulling_cost: calc.dryingHullingCost,
          roasting_rate_per_kg: calc.roastingRate,
          roasting_fee: calc.roastingFee,
          packaging_cost: calc.packagingCost,
          bag_weight_g: calc.bagWeightG,
          target_selling_price: calc.targetPrice,
          payment_method: pushPaymentMethod,
          notes: pushNotes.trim(),
          sync_expense: pushSyncExpense,
          include_cherry_cost: !linkedPurchaseId && pushIncludeCherryCost,
          purchase_id: linkedPurchaseId,
        });
        setLoadedBatchId(updated.id);
        setShowPushModal(false);
        setFeedback({
          type: 'success',
          text:
            pushSyncExpense && calc.additionalCosts > 0
              ? `Updated "${updated.batch_name}" COGS (${formatCurrency(updated.cost_per_kg, currency)}/kg) and synced Red Cherry Expenses without duplicates.`
              : `Updated "${updated.batch_name}" COGS (${formatCurrency(updated.cost_per_kg, currency)}/kg · ${formatCurrency(updated.cost_per_bag, currency)}/${updated.bag_weight_g}g bag).`,
        });
      } else {
        // Push cost to Coffee Beans Inventory (never creates duplicate expense)
        if (pushInvMode === 'existing' && !pushInvId) {
          throw new Error('Select a Coffee Beans inventory item.');
        }
        if (pushInvMode === 'new' && !pushInvNewName.trim()) {
          throw new Error('Enter a name for the new Coffee Beans SKU.');
        }
        const unitCost = pushInvBasis === 'kg' ? calc.costPerKg : calc.costPerBag;
        const unitLabel =
          pushInvBasis === 'kg'
            ? '1 kg'
            : calc.bagWeightG === 1000
            ? '1 kg'
            : `${calc.bagWeightG}g bag`;

        const savedItem = await pushCogsToInventoryApi({
          inventory_item_id: pushInvMode === 'existing' ? pushInvId : undefined,
          item_name: pushInvMode === 'new' ? pushInvNewName.trim() : undefined,
          unit_size: pushInvMode === 'new' ? unitLabel : undefined,
          purchase_price: unitCost,
          selling_price: calc.hasTargetPrice ? calc.targetPrice : undefined,
          add_stock_units: Math.max(0, Number(pushAddStockUnits) || 0),
          low_stock_alert: Math.max(0, Number(pushInvLowAlert) || 5),
          roast_batch:
            loadedBatchId ||
            (calcBatchLabel && calcBatchLabel !== 'Custom Calculation' ? calcBatchLabel : ''),
          roast_date: pushDate,
          notes: pushNotes.trim() || `COGS pushed from Red Cherry Calculator (${unitLabel})`,
          ...(!loadedBatchId && selectedPurchaseId && calc.cherryKg > 0
            ? {
                purchase_id: selectedPurchaseId,
                cherry_weight_used_kg: calc.cherryKg,
              }
            : {}),
        });

        if (
          !loadedBatchId &&
          selectedPurchaseId &&
          availableForCurrentEntryKg !== null &&
          calc.cherryKg >= availableForCurrentEntryKg - 0.0001
        ) {
          setSelectedPurchaseId('');
        }
        setShowPushModal(false);
        setFeedback({
          type: 'success',
          text: `Updated "${savedItem.item_name}" purchase cost to ${formatCurrency(savedItem.purchase_price, currency)} (zero duplicate expense logged).`,
        });
      }

      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to push cost.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteBatch(id: string) {
    setFeedback(null);
    setSubmitting(true);
    try {
      await deleteCherryBatchApi(id);
      setConfirmDeleteId(null);
      if (loadedBatchId === id) setLoadedBatchId('');
      setFeedback({ type: 'success', text: 'Red Cherry batch deleted.' });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete batch.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const filteredBatches = useMemo(() => {
    return cherryBatches.filter((b) => {
      if (stageFilter !== 'All' && b.stage !== stageFilter) return false;
      if (batchSearch.trim()) {
        const q = batchSearch.toLowerCase();
        const hay = `${b.batch_name} ${b.supplier_name} ${b.process_method} ${b.stage} ${b.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [cherryBatches, stageFilter, batchSearch]);

  const costParts = [
    { label: 'Fresh Red Cherry', val: calc.cherryCost },
    { label: 'Processing & Depulping', val: calc.processingCost },
    { label: 'Drying & Hulling', val: calc.dryingHullingCost },
    { label: 'Outsourced Roasting', val: calc.roastingFee },
    { label: 'Packaging (Bags/Labels)', val: calc.packagingCost },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 pb-2 border-b border-stone-200">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
            Coffee Cherry &amp; Batch Costing
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Interactive Red Cherry COGS Calculator, yield &amp; roast loss simulator, and margin planner for{' '}
            <span className="font-mono text-stone-700">{settings.fy_label}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => applySampleScenario('natural')}
            className="px-3 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 whitespace-nowrap shrink-0"
          >
            Sample Natural 100kg
          </button>
          <button
            type="button"
            onClick={() => applySampleScenario('washed')}
            className="px-3 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 whitespace-nowrap shrink-0"
          >
            Sample Washed 100kg
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-600 bg-white border border-stone-300 rounded-md hover:bg-stone-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to 0</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-md border text-sm flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline opacity-80 hover:opacity-100 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ========================================================= */}
      {/* RED CHERRY COGS CALCULATOR (2-COLUMN WORKSPACE)           */}
      {/* ========================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: INPUTS */}
        <div className="lg:col-span-7 bg-white border border-stone-200 rounded-lg divide-y divide-stone-100">
          {/* Toolbar: Load from Saved Batch */}
          <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-stone-700 shrink-0" />
              <h2 className="text-sm font-semibold text-stone-900">
                Red Cherry COGS Calculator
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="load-batch-select" className="text-xs text-stone-500 whitespace-nowrap">
                Load Saved Batch:
              </label>
              <select
                id="load-batch-select"
                value={loadedBatchId}
                onChange={(e) => handleLoadFromBatch(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-stone-300 rounded-md bg-white max-w-[230px] truncate"
              >
                <option value="">
                  {cherryBatches.length === 0 ? 'No saved batches yet' : 'Select saved batch...'}
                </option>
                {cherryBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batch_name} · {b.process_method} · {b.stage}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 01. Purchase Lot Dropdown & Editable Lot Details */}
          <div className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-stone-800">
                01. Select Purchased Red Cherry Lot / Entry
              </div>
              <span className="text-[11px] text-stone-500">
                Pulls {settings.fy_label} Red Cherry purchases from Purchases tab
              </span>
            </div>

            <div>
              <select
                id="select-cherry-purchase"
                value={selectedPurchaseId}
                onChange={(e) => handleSelectPurchase(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
              >
                <option value="">Manual / Custom Entry (Simulate without purchase)</option>
                {availableRedCherryPurchases.length > 0 && (
                  <optgroup label={`Available Red Cherry Purchases (${settings.fy_label})`}>
                    {availableRedCherryPurchases.map((p) => {
                      const stats = purchaseStatsById.get(p.id);
                      const remainingKg = stats ? stats.remainingKg : p.quantity;
                      const isPartial = remainingKg < p.quantity - 0.0001;
                      const rate =
                        p.unit_cost > 0
                          ? p.unit_cost
                          : p.quantity > 0
                          ? round2(p.total_amount / p.quantity)
                          : 0;
                      return (
                        <option key={p.id} value={p.id}>
                          {formatDateShort(p.date)} · {p.supplier_name || 'No Supplier'} ·{' '}
                          {p.item_name} · {formatKg(remainingKg)} kg{' '}
                          {isPartial ? `left (of ${formatKg(p.quantity)} kg)` : 'available'} @{' '}
                          {formatCurrency(rate, currency)}/kg · Total{' '}
                          {formatCurrency(p.total_amount, currency)}
                        </option>
                      );
                    })}
                  </optgroup>
                )}
                {availableOtherCoffeePurchases.length > 0 && (
                  <optgroup label={`Other Available Coffee / Green Beans (${settings.fy_label})`}>
                    {availableOtherCoffeePurchases.map((p) => {
                      const stats = purchaseStatsById.get(p.id);
                      const remainingKg = stats ? stats.remainingKg : p.quantity;
                      const isPartial = remainingKg < p.quantity - 0.0001;
                      const rate =
                        p.unit_cost > 0
                          ? p.unit_cost
                          : p.quantity > 0
                          ? round2(p.total_amount / p.quantity)
                          : 0;
                      return (
                        <option key={p.id} value={p.id}>
                          {formatDateShort(p.date)} · {p.supplier_name || 'No Supplier'} ·{' '}
                          {p.item_name} · {formatKg(remainingKg)} kg{' '}
                          {isPartial ? `left (of ${formatKg(p.quantity)} kg)` : 'available'} @{' '}
                          {formatCurrency(rate, currency)}/kg · Total{' '}
                          {formatCurrency(p.total_amount, currency)}
                        </option>
                      );
                    })}
                  </optgroup>
                )}
                {loadedBatchId &&
                  selectedPurchase &&
                  selectedPurchaseStats &&
                  selectedPurchaseStats.remainingKg <= 0.0001 && (
                    <optgroup label="Loaded Batch Purchase (Fully Allocated)">
                      <option value={selectedPurchase.id} disabled>
                        {formatDateShort(selectedPurchase.date)} ·{' '}
                        {selectedPurchase.supplier_name || 'No Supplier'} ·{' '}
                        {selectedPurchase.item_name} · 0 kg left (of{' '}
                        {formatKg(selectedPurchase.quantity)} kg) — Fully Used
                      </option>
                    </optgroup>
                  )}
              </select>

              {selectedPurchase && selectedPurchaseStats ? (
                <div className="mt-1.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-3 py-2 space-y-1">
                  <div>
                    Auto-filled from Purchase <span className="font-mono">{selectedPurchase.id}</span> (
                    {formatDateShort(selectedPurchase.date)}
                    {selectedPurchase.supplier_name ? ` · ${selectedPurchase.supplier_name}` : ''}).
                    Original {formatCurrency(selectedPurchase.total_amount, currency)} purchase is
                    already logged in Purchases and will not be double-counted.
                  </div>
                  <div className="font-mono tabular-nums text-[11px] text-emerald-900">
                    Purchased: {formatKg(selectedPurchaseStats.purchasedKg)} kg · Used:{' '}
                    {formatKg(selectedPurchaseStats.usedKg)} kg · Remaining available:{' '}
                    <span className="font-semibold">
                      {formatKg(availableForCurrentEntryKg ?? selectedPurchaseStats.remainingKg)} kg
                    </span>
                  </div>
                </div>
              ) : availableRedCherryPurchases.length === 0 &&
                availableOtherCoffeePurchases.length === 0 ? (
                <p className="mt-1.5 text-[11px] text-stone-500">
                  {consumedPurchasesCount > 0
                    ? `All ${consumedPurchasesCount} recorded coffee purchase(s) in ${settings.fy_label} are 100% allocated to batches/inventory. Record a new Red Cherry purchase or enter custom values below.`
                    : `No Red Cherry purchases recorded in ${settings.fy_label} yet. Record one in the Purchases tab to auto-fill here, or enter values manually below.`}
                </p>
              ) : consumedPurchasesCount > 0 ? (
                <p className="mt-1.5 text-[11px] text-stone-500">
                  {consumedPurchasesCount} fully allocated purchase(s) (0 kg remaining) hidden from
                  available stock.
                </p>
              ) : null}
            </div>

            {/* Editable Supplier, Purchase Date, Batch Name, Processing Method */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Supplier / Farm Name
                </label>
                <input
                  type="text"
                  value={calcSupplier}
                  onChange={(e) => setCalcSupplier(e.target.value)}
                  placeholder="e.g. Puff"
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Purchase Date (AD)
                </label>
                <input
                  type="date"
                  value={calcDate}
                  onChange={(e) => setCalcDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Processing Method
                </label>
                <select
                  value={calcProcessMethod}
                  onChange={(e) => setCalcProcessMethod(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  {PROCESS_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                {calcProcessMethod === 'Custom' && (
                  <input
                    type="text"
                    value={calcCustomMethod}
                    onChange={(e) => setCalcCustomMethod(e.target.value)}
                    placeholder="Custom method..."
                    className="mt-1.5 w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-md"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Lot / Batch Label
                </label>
                <input
                  type="text"
                  value={calcBatchLabel === 'Custom Calculation' ? '' : calcBatchLabel}
                  onChange={(e) =>
                    setCalcBatchLabel(e.target.value.trim() ? e.target.value : 'Custom Calculation')
                  }
                  placeholder="e.g. Puff Red Cherry Lot"
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>
            </div>
          </div>

          {/* 02. Stage-Aware Weights */}
          <div className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-stone-800">
                02. Batch Weights by Stage (kg)
              </div>
              <div className="text-xs text-stone-500">
                Active denominator:{' '}
                <span className="font-medium text-stone-900">{calc.activeStageLabel}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Fresh Red Cherry (kg)
                </label>
                <input
                  type="number"
                  min="0"
                  max={
                    availableForCurrentEntryKg !== null && !overrideAllocationLimit
                      ? availableForCurrentEntryKg
                      : undefined
                  }
                  step="any"
                  value={cherryWeightStr}
                  onChange={(e) => handleCherryWeightChange(e.target.value)}
                  placeholder="0"
                  className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded-md ${
                    isOverAllocated ? 'border-amber-500 bg-amber-50/40' : 'border-stone-300'
                  }`}
                />
                {availableForCurrentEntryKg !== null && (
                  <div className="mt-1 text-[11px] text-stone-500 space-y-1">
                    {isOverAllocated ? (
                      <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1.5 space-y-1">
                        <div>
                          Exceeds remaining {formatKg(availableForCurrentEntryKg)} kg stock.
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleCherryWeightChange(String(availableForCurrentEntryKg))
                            }
                            className="font-medium underline text-stone-900"
                          >
                            Use {formatKg(availableForCurrentEntryKg)} kg
                          </button>
                          <label className="inline-flex items-center gap-1 cursor-pointer text-stone-700">
                            <input
                              type="checkbox"
                              checked={overrideAllocationLimit}
                              onChange={(e) => setOverrideAllocationLimit(e.target.checked)}
                              className="rounded border-stone-300"
                            />
                            <span>Allow override</span>
                          </label>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-1 font-mono tabular-nums">
                        <span>Max: {formatKg(availableForCurrentEntryKg)} kg</span>
                        {overrideAllocationLimit && (
                          <label className="inline-flex items-center gap-1 cursor-pointer font-sans text-stone-600">
                            <input
                              type="checkbox"
                              checked={overrideAllocationLimit}
                              onChange={(e) => setOverrideAllocationLimit(e.target.checked)}
                              className="rounded border-stone-300"
                            />
                            <span>Override on</span>
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Dried / Green Output (kg)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={greenOutputStr}
                  onChange={(e) => handleGreenOutputChange(e.target.value)}
                  placeholder="0 (if fresh)"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Sent to Roaster (kg)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={roastSentStr}
                  onChange={(e) => handleRoastSentChange(e.target.value)}
                  placeholder="Auto from green"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Roasted Output (kg)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={roastedOutputStr}
                  onChange={(e) => setRoastedOutputStr(e.target.value)}
                  placeholder="0 (if green)"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>
            </div>
          </div>

          {/* 03. End-to-End Batch Costs */}
          <div className="p-4 sm:p-5 space-y-4">
            <div className="text-xs font-semibold text-stone-800">
              03. Batch Cost Inputs ({currency})
            </div>

            {/* Fresh Red Cherry Rate <-> Total */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Fresh Cherry Rate / kg
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={cherryRateStr}
                  onChange={(e) => handleCherryRateChange(e.target.value)}
                  placeholder="Rate per kg"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Total Fresh Cherry Cost
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={cherryTotalStr}
                  onChange={(e) => handleCherryTotalChange(e.target.value)}
                  placeholder="Rate × Cherry kg"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>
            </div>

            {/* Processing, Drying/Hulling, Packaging */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Processing &amp; Depulping
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={processingCostStr}
                  onChange={(e) => setProcessingCostStr(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Drying &amp; Hulling
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={dryingHullingCostStr}
                  onChange={(e) => setDryingHullingCostStr(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Packaging (Bags/Labels)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={packagingCostStr}
                  onChange={(e) => setPackagingCostStr(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>
            </div>

            {/* Outsourced Roasting Rate <-> Total */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Outsourced Roasting Rate / kg
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={roastingRateStr}
                  onChange={(e) => handleRoastingRateChange(e.target.value)}
                  placeholder="100"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Total Outsourced Roasting Fee
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={roastingFeeStr}
                  onChange={(e) => handleRoastingFeeChange(e.target.value)}
                  placeholder="Rate × Sent kg"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>
            </div>
          </div>

          {/* 04. Retail Bag Size & Target Selling Price */}
          <div className="p-4 sm:p-5 space-y-3">
            <div className="text-xs font-semibold text-stone-800">
              04. Retail Bag &amp; Selling Price Simulator
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5">
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Bag Weight Preset
                </label>
                <div className="flex items-center p-1 bg-stone-100 rounded-md gap-1">
                  {BAG_PRESETS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setBagWeightStr(String(g))}
                      className={`flex-1 px-2 py-1.5 text-xs font-medium font-mono rounded transition-colors whitespace-nowrap ${
                        Number(bagWeightStr) === g
                          ? 'bg-white text-stone-900 shadow-xs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      {g}g
                    </button>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Custom Bag (g)
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={bagWeightStr}
                  onChange={(e) => setBagWeightStr(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Target Selling Price / Bag ({currency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={targetSellingPriceStr}
                  onChange={(e) => setTargetSellingPriceStr(e.target.value)}
                  placeholder="Enter target price"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: LIVE COGS, YIELDS & MARGIN OUTPUT */}
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-lg divide-y divide-stone-100">
          {/* Primary COGS Summary */}
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 text-xs text-stone-500">
              <span className="truncate">
                {calcBatchLabel}
                {calcSupplier && !calcBatchLabel.includes(calcSupplier) ? ` · ${calcSupplier}` : ''}
                {' · '}
                {calcProcessMethod === 'Custom'
                  ? calcCustomMethod.trim() || 'Custom'
                  : calcProcessMethod}
              </span>
              <span className="font-mono tabular-nums shrink-0">
                {calc.activeStageLabel} · {calc.activeWeightKg.toFixed(2)} kg
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-4">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-xs font-medium text-stone-600">Total Batch Cost</span>
                <span className="text-2xl font-bold font-mono tabular-nums text-stone-900">
                  {formatCurrency(calc.totalBatchCost, currency)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-3 border-t border-stone-100">
                <div>
                  <div className="text-xs text-stone-500">Cost per kg</div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-stone-900">
                    {formatCurrency(calc.costPerKg, currency)}
                  </div>
                  <div className="text-[11px] text-stone-400">
                    on {calc.activeWeightKg.toFixed(2)} kg
                  </div>
                </div>

                <div>
                  <div className="text-xs text-stone-500">
                    Cost per {calc.bagWeightG}g Bag
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-stone-900">
                    {formatCurrency(calc.costPerBag, currency)}
                  </div>
                  <div className="text-[11px] text-stone-400 font-mono tabular-nums">
                    {calc.estimatedBags} full bags est.
                  </div>
                </div>
              </div>
            </div>

            {/* Cost Breakdown Bar & Lines */}
            <div className="pt-3 border-t border-stone-100 space-y-1.5 text-xs">
              {costParts.map((part) => {
                const share =
                  calc.totalBatchCost > 0 ? Math.round((part.val / calc.totalBatchCost) * 100) : 0;
                return (
                  <div key={part.label} className="flex items-center justify-between gap-2">
                    <span className="text-stone-600">{part.label}</span>
                    <span className="font-mono tabular-nums text-stone-800">
                      {formatCurrency(part.val, currency)}
                      {calc.totalBatchCost > 0 && (
                        <span className="text-stone-400 ml-1.5">({share}%)</span>
                      )}
                    </span>
                  </div>
                );
              })}

              {selectedPurchase && (
                <div className="pt-2 mt-2 border-t border-stone-100 flex items-center justify-between gap-2 text-[11px] text-stone-500">
                  <span>Cherry already in Purchases</span>
                  <span className="font-mono tabular-nums">
                    New stage costs: {formatCurrency(calc.additionalCosts, currency)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Yield & Roast Weight Loss Readout */}
          <div className="p-5 space-y-3">
            <div className="text-xs font-semibold text-stone-800">
              Yield &amp; Outsourced Roast Loss
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-stone-600">Cherry-to-Green Yield</span>
                {calc.hasCherryToGreen && calc.cherryToGreenYieldPct !== null ? (
                  <span className="font-mono tabular-nums font-semibold text-stone-900">
                    {calc.cherryToGreenYieldPct.toFixed(2)}% ({calc.cherryToGreenRatio?.toFixed(2)} : 1)
                  </span>
                ) : (
                  <span className="text-stone-400">Enter cherry &amp; green kg</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-stone-600">Roast Weight Loss</span>
                {calc.hasRoastLoss && calc.roastLossKg !== null ? (
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      calc.roastLossKg < 0 ? 'text-amber-700' : 'text-stone-900'
                    }`}
                  >
                    {calc.roastLossKg < 0
                      ? 'Output > Sent kg'
                      : `${calc.roastLossKg.toFixed(2)} kg (${calc.roastLossPct?.toFixed(2)}%)`}
                  </span>
                ) : (
                  <span className="text-stone-400">Enter sent &amp; roasted kg</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-stone-600">Roast Yield</span>
                {calc.hasRoastLoss && calc.roastYieldPct !== null ? (
                  <span className="font-mono tabular-nums font-semibold text-emerald-700">
                    {calc.roastYieldPct.toFixed(2)}%
                  </span>
                ) : (
                  <span className="text-stone-400">—</span>
                )}
              </div>
            </div>
          </div>

          {/* Retail Margin Simulator */}
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-stone-800">
                Retail Bag Margin Simulator
              </span>
              <span className="text-xs font-mono tabular-nums text-stone-500">
                {calc.exactBags > 0 ? `${calc.exactBags.toFixed(1)} bags total` : '0 bags'}
              </span>
            </div>

            {calc.hasTargetPrice ? (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-600">
                    {calc.profitPerBag >= 0 ? 'Profit per Bag' : 'Loss per Bag'}
                  </span>
                  <span
                    className={`font-mono tabular-nums font-bold text-sm ${
                      calc.profitPerBag >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatCurrency(calc.profitPerBag, currency)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-600">Gross Margin</span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      calc.grossMarginPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {calc.grossMarginPct.toFixed(1)}%
                  </span>
                </div>

                <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
                  <span className="text-stone-600">
                    Projected Revenue ({calc.estimatedBags} bags)
                  </span>
                  <span className="font-mono tabular-nums font-medium text-stone-900">
                    {formatCurrency(calc.projectedRevenue, currency)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-600">Projected Batch Profit</span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      calc.projectedProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatCurrency(calc.projectedProfit, currency)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-xs text-stone-500">
                Enter a Target Selling Price / Bag on the left to simulate profit per bag and gross margin %.
              </div>
            )}

            <div className="pt-3 border-t border-stone-100">
              <button
                type="button"
                onClick={openPushModal}
                disabled={calc.activeWeightKg <= 0}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-stone-900 rounded-md hover:bg-stone-800 disabled:opacity-40 transition-colors"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Push Cost to Batch / Inventory</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* SAVED RED CHERRY BATCHES LIST (LOAD OR MANAGE)            */}
      {/* ========================================================= */}
      <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-stone-900">
              Saved Red Cherry Batches ({filteredBatches.length})
            </h3>
            <p className="text-xs text-stone-500">
              Click Load to bring any batch into the COGS Calculator, adjust values, and push updated costs back without double-counting.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={batchSearch}
                onChange={(e) => setBatchSearch(e.target.value)}
                placeholder="Search batch or process..."
                className="pl-8 pr-3 py-1.5 text-xs border border-stone-300 rounded-md w-48"
              />
            </div>

            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value as 'All' | CherryStage)}
              className="px-2.5 py-1.5 text-xs border border-stone-300 rounded-md bg-white"
            >
              <option value="All">All Stages</option>
              <option value="Fresh Cherry">Fresh Cherry</option>
              <option value="Processing/Drying">Processing/Drying</option>
              <option value="Parchment/Green Ready">Parchment/Green Ready</option>
              <option value="Roasted/Completed">Roasted/Completed</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                <th className="py-2.5 px-4">Date &amp; Batch</th>
                <th className="py-2.5 px-4">Process · Stage</th>
                <th className="py-2.5 px-4 text-right">Weights (kg)</th>
                <th className="py-2.5 px-4 text-right">Total Cost</th>
                <th className="py-2.5 px-4 text-right">Cost / kg &amp; Bag</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredBatches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-sm text-stone-500">
                    No Red Cherry batches saved yet. Calculate a batch above and click{' '}
                    <span className="font-medium text-stone-800">Push Cost to Batch / Inventory</span>{' '}
                    to save it to Google Sheets.
                  </td>
                </tr>
              ) : (
                filteredBatches.map((batch) => {
                  const isLoaded = loadedBatchId === batch.id;
                  return (
                    <tr
                      key={batch.id}
                      className={`hover:bg-stone-50/80 align-top ${
                        isLoaded ? 'bg-stone-50' : ''
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-stone-900">
                          {batch.batch_name}
                          {isLoaded && (
                            <span className="ml-2 text-[11px] text-emerald-700 font-medium">
                              Loaded
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-stone-500 font-mono tabular-nums mt-0.5">
                          {formatDateShort(batch.date)}
                          {batch.supplier_name ? ` · ${batch.supplier_name}` : ''}
                        </div>
                        {userRole === 'admin' && (batch.created_by || batch.last_edited_by) && (
                          <div className="text-[11px] text-stone-400 mt-0.5">
                            {batch.created_by ? `By ${batch.created_by}` : ''}
                            {batch.created_by && batch.last_edited_by ? ' · ' : ''}
                            {batch.last_edited_by ? `Edited: ${batch.last_edited_by}` : ''}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-xs">
                        <div className="font-medium text-stone-800">{batch.process_method}</div>
                        <div className={`mt-0.5 ${stageTextClass(batch.stage)}`}>
                          {batch.stage}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-stone-700">
                        <div>Cherry: {batch.cherry_weight_kg.toFixed(2)}</div>
                        <div>
                          Green:{' '}
                          {batch.green_output_kg > 0 ? batch.green_output_kg.toFixed(2) : '—'}
                        </div>
                        <div>
                          Roasted:{' '}
                          {batch.roasted_output_kg > 0 ? batch.roasted_output_kg.toFixed(2) : '—'}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                        <div className="font-semibold text-stone-900">
                          {formatCurrency(batch.total_cost, currency)}
                        </div>
                        <div className="text-[11px] text-stone-500 mt-0.5">
                          {batch.purchase_id
                            ? batch.transaction_id
                              ? 'Purchase + Red Cherry Expenses'
                              : 'Linked Purchase · No extra costs'
                            : batch.transaction_id
                            ? 'Synced → Red Cherry Expenses'
                            : 'Cost estimate only'}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                        <div className="font-semibold text-stone-900">
                          {formatCurrency(batch.cost_per_kg, currency)} / kg
                        </div>
                        <div className="text-stone-500 mt-0.5">
                          {formatCurrency(batch.cost_per_bag, currency)} / {batch.bag_weight_g}g
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleLoadFromBatch(batch.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded hover:bg-stone-100"
                          >
                            <Sprout className="w-3 h-3" />
                            <span>Load</span>
                          </button>

                          {userRole === 'admin' && (
                            confirmDeleteId === batch.id ? (
                              <span className="inline-flex items-center gap-1 text-xs">
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleDeleteBatch(batch.id)}
                                  className="px-2 py-1 text-white bg-red-600 rounded hover:bg-red-700"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-1 text-stone-600 hover:text-stone-900"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(batch.id)}
                                className="p-1.5 text-stone-400 hover:text-red-600 rounded hover:bg-red-50"
                                title="Delete batch"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ========================================================= */}
      {/* MODAL: PUSH COST TO BATCH / INVENTORY                     */}
      {/* ========================================================= */}
      {showPushModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-lg max-w-lg w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-200">
              <div>
                <h3 className="text-base font-semibold text-stone-900">
                  Push Cost to Batch / Inventory
                </h3>
                <p className="text-xs text-stone-500 mt-0.5 font-mono tabular-nums">
                  Total {formatCurrency(calc.totalBatchCost, currency)} ·{' '}
                  {formatCurrency(calc.costPerKg, currency)}/kg ·{' '}
                  {formatCurrency(calc.costPerBag, currency)}/{calc.bagWeightG}g bag
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPushModal(false)}
                className="p-1 text-stone-400 hover:text-stone-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target Destination Switcher */}
            <div className="grid grid-cols-3 gap-1 p-1 bg-stone-100 rounded-md text-xs">
              <button
                type="button"
                onClick={() => setPushMode('create_batch')}
                className={`py-1.5 px-2 font-medium rounded transition-colors ${
                  pushMode === 'create_batch'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                New Cherry Batch
              </button>
              <button
                type="button"
                disabled={cherryBatches.length === 0}
                onClick={() => {
                  setPushMode('update_batch');
                  if (!pushBatchId && cherryBatches[0]) setPushBatchId(cherryBatches[0].id);
                }}
                className={`py-1.5 px-2 font-medium rounded transition-colors disabled:opacity-40 ${
                  pushMode === 'update_batch'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Update Batch
              </button>
              <button
                type="button"
                onClick={() => setPushMode('push_inventory')}
                className={`py-1.5 px-2 font-medium rounded transition-colors ${
                  pushMode === 'push_inventory'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Coffee Beans SKU
              </button>
            </div>

            <form onSubmit={handleSubmitPush} className="space-y-4">
              {isOverAllocated && selectedPurchase && availableForCurrentEntryKg !== null && (
                <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md p-3 space-y-1.5">
                  <div>
                    Entered cherry weight (<span className="font-mono">{formatKg(calc.cherryKg)} kg</span>)
                    exceeds the remaining{' '}
                    <span className="font-mono font-semibold">
                      {formatKg(availableForCurrentEntryKg)} kg
                    </span>{' '}
                    from <span className="font-medium">{selectedPurchase.item_name}</span>.
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleCherryWeightChange(String(availableForCurrentEntryKg))}
                      className="font-medium underline text-stone-900"
                    >
                      Use remaining {formatKg(availableForCurrentEntryKg)} kg
                    </button>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-stone-800">
                      <input
                        type="checkbox"
                        checked={overrideAllocationLimit}
                        onChange={(e) => setOverrideAllocationLimit(e.target.checked)}
                        className="rounded border-stone-300"
                      />
                      <span>Allow manual override</span>
                    </label>
                  </div>
                </div>
              )}

              {pushMode === 'push_inventory' ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-stone-700">
                      Target Coffee Beans Item
                    </span>
                    <div className="inline-flex border border-stone-300 rounded overflow-hidden text-xs">
                      <button
                        type="button"
                        onClick={() => setPushInvMode('existing')}
                        className={`px-2.5 py-1 ${
                          pushInvMode === 'existing'
                            ? 'bg-stone-900 text-white'
                            : 'bg-white text-stone-700'
                        }`}
                      >
                        Existing SKU
                      </button>
                      <button
                        type="button"
                        onClick={() => setPushInvMode('new')}
                        className={`px-2.5 py-1 ${
                          pushInvMode === 'new'
                            ? 'bg-stone-900 text-white'
                            : 'bg-white text-stone-700'
                        }`}
                      >
                        New SKU
                      </button>
                    </div>
                  </div>

                  {pushInvMode === 'existing' ? (
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Select Coffee Beans Item *
                      </label>
                      <select
                        required
                        value={pushInvId}
                        onChange={(e) => setPushInvId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                      >
                        <option value="">Choose Coffee Beans SKU...</option>
                        {coffeeBeanInventory.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.item_name} ({item.unit_size} · {item.current_stock} in stock)
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        New Coffee Beans Item Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={pushInvNewName}
                        onChange={(e) => setPushInvNewName(e.target.value)}
                        placeholder="e.g. Natural Red Cherry Roast"
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Cost Basis to Push
                      </label>
                      <select
                        value={pushInvBasis}
                        onChange={(e) => setPushInvBasis(e.target.value as 'bag' | 'kg')}
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                      >
                        <option value="bag">
                          Per {calc.bagWeightG}g Bag ({formatCurrency(calc.costPerBag, currency)})
                        </option>
                        <option value="kg">
                          Per 1 kg ({formatCurrency(calc.costPerKg, currency)})
                        </option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Add Units to Stock (Optional)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={pushAddStockUnits}
                        onChange={(e) => setPushAddStockUnits(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                      />
                      <div className="text-[11px] text-stone-500 mt-1">
                        Leave 0 to update unit cost &amp; price only (est. {calc.estimatedBags} bags).
                      </div>
                    </div>
                  </div>

                  {pushInvMode === 'new' && (
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Low-Stock Alert Level
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={pushInvLowAlert}
                        onChange={(e) => setPushInvLowAlert(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                      />
                    </div>
                  )}

                  <div className="text-xs text-stone-600 bg-stone-50 border border-stone-200 rounded-md p-3">
                    Updates <span className="font-medium text-stone-900">Purchase Price</span>
                    {calc.hasTargetPrice ? (
                      <>
                        {' '}
                        and sets <span className="font-medium text-stone-900">Selling Price</span> to{' '}
                        <span className="font-mono">{formatCurrency(calc.targetPrice, currency)}</span>
                      </>
                    ) : null}{' '}
                    in Inventory without adding any duplicate expense row.
                  </div>
                </>
              ) : (
                <>
                  {pushMode === 'update_batch' && (
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Select Red Cherry Batch to Update *
                      </label>
                      <select
                        required
                        value={pushBatchId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setPushBatchId(id);
                          const found = cherryBatches.find((b) => b.id === id);
                          if (found) {
                            setPushBatchName(found.batch_name);
                            setPushSupplier(found.supplier_name);
                            setPushDate(found.date);
                            setPushSyncExpense(true);
                          }
                        }}
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                      >
                        {cherryBatches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.batch_name} ({formatDateShort(b.date)} · {b.stage})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Date (AD) *
                      </label>
                      <input
                        type="date"
                        required
                        min={settings.fy_start_date}
                        max={settings.fy_end_date}
                        value={pushDate}
                        onChange={(e) => setPushDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Batch / Lot Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={pushBatchName}
                        onChange={(e) => setPushBatchName(e.target.value)}
                        placeholder="e.g. Sindhupalchok Lot #04"
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Farm / Supplier (Optional)
                      </label>
                      <input
                        type="text"
                        value={pushSupplier}
                        onChange={(e) => setPushSupplier(e.target.value)}
                        placeholder="Optional supplier"
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Processing Method
                      </label>
                      <select
                        value={pushMethodChoice}
                        onChange={(e) => setPushMethodChoice(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                      >
                        {PROCESS_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                      {pushMethodChoice === 'Custom' && (
                        <input
                          type="text"
                          value={pushCustomMethod}
                          onChange={(e) => setPushCustomMethod(e.target.value)}
                          placeholder="Custom method..."
                          className="mt-2 w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-md"
                        />
                      )}
                    </div>
                  </div>

                  {selectedPurchase && (
                    <div className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md p-3">
                      Linked Purchase <span className="font-mono">{selectedPurchase.id}</span>:{' '}
                      {selectedPurchase.item_name} (
                      {formatCurrency(selectedPurchase.total_amount, currency)}) is already logged
                      in <span className="font-medium">Purchases</span> and will not be re-logged.
                    </div>
                  )}

                  <div className="space-y-2.5 bg-stone-50 border border-stone-200 rounded-md p-3">
                    <label className="flex items-start gap-2.5 text-xs text-stone-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pushSyncExpense}
                        onChange={(e) => setPushSyncExpense(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300"
                      />
                      <span>
                        <span className="font-medium text-stone-900">
                          Auto-record additional batch costs (
                          {formatCurrency(calc.additionalCosts, currency)}) under &ldquo;Red Cherry
                          Expenses&rdquo;
                        </span>
                        <span className="block text-stone-500 mt-0.5">
                          Logs non-zero Processing &amp; Depulping, Drying &amp; Hulling, Packaging,
                          and Outsourced Roasting fees tagged with AD date, {settings.fy_label},
                          month, and batch ref. Updates in-place on edits (no duplicates).
                        </span>
                      </span>
                    </label>

                    {pushSyncExpense && calc.additionalCosts > 0 && (
                      <div className="pl-6 space-y-1 text-[11px] font-mono tabular-nums text-stone-600">
                        {calc.processingCost > 0 && (
                          <div className="flex justify-between">
                            <span>Processing &amp; Depulping</span>
                            <span>{formatCurrency(calc.processingCost, currency)}</span>
                          </div>
                        )}
                        {calc.dryingHullingCost > 0 && (
                          <div className="flex justify-between">
                            <span>Drying &amp; Hulling</span>
                            <span>{formatCurrency(calc.dryingHullingCost, currency)}</span>
                          </div>
                        )}
                        {calc.packagingCost > 0 && (
                          <div className="flex justify-between">
                            <span>Packaging (Bags/Labels)</span>
                            <span>{formatCurrency(calc.packagingCost, currency)}</span>
                          </div>
                        )}
                        {calc.roastingFee > 0 && (
                          <div className="flex justify-between">
                            <span>Outsourced Roasting Fee</span>
                            <span>{formatCurrency(calc.roastingFee, currency)}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {!selectedPurchase &&
                      !(
                        pushMode === 'update_batch' &&
                        cherryBatches.find((b) => b.id === pushBatchId)?.purchase_id
                      ) &&
                      calc.cherryCost > 0 &&
                      pushSyncExpense && (
                        <label className="flex items-start gap-2.5 pt-1 border-t border-stone-200 text-xs text-stone-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pushIncludeCherryCost}
                            onChange={(e) => setPushIncludeCherryCost(e.target.checked)}
                            className="mt-0.5 rounded border-stone-300"
                          />
                          <span>
                            <span className="font-medium text-stone-900">
                              Also log Fresh Red Cherry cost (
                              {formatCurrency(calc.cherryCost, currency)})
                            </span>
                            <span className="block text-stone-500 mt-0.5">
                              Leave unchecked if this cherry lot was already recorded in Purchases.
                            </span>
                          </span>
                        </label>
                      )}

                    {pushSyncExpense &&
                      (calc.additionalCosts > 0 ||
                        (!selectedPurchase && pushIncludeCherryCost && calc.cherryCost > 0)) && (
                        <div className="pt-1">
                          <label className="block text-xs font-medium text-stone-600 mb-1">
                            Payment Method
                          </label>
                          <select
                            value={pushPaymentMethod}
                            onChange={(e) => setPushPaymentMethod(e.target.value as PaymentMethod)}
                            className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-md bg-white"
                          >
                            {PAYMENT_METHODS.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={pushNotes}
                  onChange={(e) => setPushNotes(e.target.value)}
                  placeholder="Optional batch or costing note..."
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setShowPushModal(false)}
                  className="px-3 py-2 text-xs font-medium text-stone-700 border border-stone-300 rounded-md hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || isOverAllocated}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-stone-900 rounded-md hover:bg-stone-800 disabled:opacity-50"
                >
                  {pushMode === 'push_inventory' ? (
                    <PackageCheck className="w-3.5 h-3.5" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {submitting
                      ? 'Saving...'
                      : pushMode === 'create_batch'
                      ? 'Save New Batch'
                      : pushMode === 'update_batch'
                      ? 'Update Batch Cost'
                      : 'Update Inventory Cost'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
