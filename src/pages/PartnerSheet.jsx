import React, { useState, useEffect, useMemo } from 'react';
import {
  getPartnerLedger,
  getUniquePartners,
  getAllPartnerMonthlyAdjustments,
  addPartnerMonthlyExpense,
  addPartnerMonthlyExpensesBulk,
  deletePartnerMonthlyAdjustment,
  deletePartnerLedgerEntry,
  savePartnerCarryForward,
  recordPartnerPayment
} from '../lib/api';
import {
  Search,
  Calendar,
  CalendarDays,
  RotateCcw,
  Download,
  Printer,
  Plus,
  Trash2,
  User,
  FileText,
  AlertCircle,
  CheckCircle2,
  Clock,
  Save,
  ArrowLeft,
  ChevronRight,
  TrendingUp,
  Receipt,
  CreditCard,
  Building2,
  Sparkles,
  X
} from 'lucide-react';
import * as XLSX from 'xlsx';

// Format YYYY-MM-DD -> DD-MM-YYYY
const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('T')[0].split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  const d = new Date(dateStr);
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
};

// Format YYYY-MM -> Short Month Name Year (e.g. Oct 2026)
const formatShortMonth = (mStr) => {
  if (!mStr) return '';
  const [y, m] = mStr.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'short', year: 'numeric' });
};

// Format YYYY-MM -> Month Name Year (e.g. October 2026)
const formatMonthName = (mStr) => {
  if (!mStr) return '';
  const [y, m] = mStr.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleString('en-IN', { month: 'long', year: 'numeric' });
};

// Adjacent month helpers (YYYY-MM)
const getPreviousMonthStr = (mStr) => {
  if (!mStr) return '';
  const [y, m] = mStr.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const getNextMonthStr = (mStr) => {
  if (!mStr) return '';
  const [y, m] = mStr.split('-').map(Number);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const isCarryForwardRow = (row) => Boolean(row?.description && row.description.startsWith('C/F:'));

const PartnerSheet = () => {
  // Partner selection
  const [uniquePartners, setUniquePartners] = useState([]);
  const [selectedPartner, setSelectedPartner] = useState('');

  // Data states
  const [rawLedgerEntries, setRawLedgerEntries] = useState([]);
  const [rawAdjustments, setRawAdjustments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // View state: null = Level 1 (Scorecard Overview), "YYYY-MM" = Level 2 (Month Statement)
  const [activeViewMonth, setActiveViewMonth] = useState(null);

  // Add Expense / Fixed Item Modal State
  const [showAddExpenseModal, setShowAddExpenseModal] = useState(false);
  const [newExpenseDesc, setNewExpenseDesc] = useState('');
  const [newExpenseAmount, setNewExpenseAmount] = useState('');
  const [savingExpense, setSavingExpense] = useState(false);

  // Bottom C/F (Carried Forward) inline editor state for active month
  const [cfTypeDraft, setCfTypeDraft] = useState('none'); // 'none' | 'short' | 'excess'
  const [cfAmountDraft, setCfAmountDraft] = useState('');
  const [savingCf, setSavingCf] = useState(false);
  const [cfSuccessMsg, setCfSuccessMsg] = useState('');

  // Payment Recording Modal State
  const [showAddPaymentForm, setShowAddPaymentForm] = useState(false);
  const [newPaymentDate, setNewPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [newPaymentAmount, setNewPaymentAmount] = useState('');
  const [newPaymentMode, setNewPaymentMode] = useState('');
  const [newPaymentTargetMonth, setNewPaymentTargetMonth] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  // Deleting busy state
  const [deletingId, setDeletingId] = useState(null);

  // Receipt to Month Mapping (for ledger receipts)
  const [paymentTargetMap, setPaymentTargetMap] = useState({});

  // Search filter in unified expenses table
  const [voucherSearch, setVoucherSearch] = useState('');

  // Initial load
  useEffect(() => {
    fetchPartners();
  }, []);

  // Load saved payment-month mappings from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('partner_payment_month_targets');
      if (saved) setPaymentTargetMap(JSON.parse(saved));
    } catch (e) {}
  }, []);

  const savePaymentTargetMapping = (id, targetMonth) => {
    const updated = { ...paymentTargetMap, [id]: targetMonth };
    setPaymentTargetMap(updated);
    try {
      localStorage.setItem('partner_payment_month_targets', JSON.stringify(updated));
    } catch (e) {}
  };

  const fetchPartners = async () => {
    try {
      const partners = await getUniquePartners();
      setUniquePartners(partners);
      if (partners.length > 0 && !selectedPartner) {
        setSelectedPartner(partners[0]);
      }
    } catch (err) {
      console.error('Failed to load partners', err);
    }
  };

  useEffect(() => {
    if (selectedPartner) {
      loadPartnerData(selectedPartner);
    } else {
      setRawLedgerEntries([]);
      setRawAdjustments([]);
    }
  }, [selectedPartner]);

  const loadPartnerData = async (partner) => {
    try {
      setLoading(true);
      setError(null);

      const [ledgerData, adjData] = await Promise.all([
        getPartnerLedger(partner, { columns: 'id, date, description, expense, receipt, settlement_month' }),
        getAllPartnerMonthlyAdjustments(partner)
      ]);

      setRawLedgerEntries(ledgerData || []);
      setRawAdjustments(adjData || []);
    } catch (err) {
      console.error(err);
      setError('Failed to load partner statement records.');
    } finally {
      setLoading(false);
    }
  };

  // Extract all distinct months (YYYY-MM) present in transactions, adjustments, or C/F target months
  const availableMonths = useMemo(() => {
    const set = new Set();
    rawLedgerEntries.forEach(r => {
      if (r.date) set.add(r.date.slice(0, 7));
    });
    rawAdjustments.forEach(a => {
      if (a.month_year) {
        set.add(a.month_year);
        if (isCarryForwardRow(a) && (Number(a.payment) > 0 || Number(a.receipt) > 0)) {
          set.add(getNextMonthStr(a.month_year));
        }
      }
    });

    const now = new Date();
    const currM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    set.add(currM);
    if (activeViewMonth) set.add(activeViewMonth);

    return Array.from(set).sort().reverse();
  }, [rawLedgerEntries, rawAdjustments, activeViewMonth]);

  // Compute unified month-by-month scorecards (B/F only if explicitly carried forward from previous month's C/F)
  const monthlyScorecards = useMemo(() => {
    if (!selectedPartner) return [];

    return availableMonths.map(month => {
      const prevMonth = getPreviousMonthStr(month);
      const nextMonth = getNextMonthStr(month);

      // 1. Top B/F (Brought Forward from immediate previous month's bottom C/F)
      const prevCfRow = rawAdjustments.find(
        a => a.month_year === prevMonth && isCarryForwardRow(a)
      );
      let bfType = 'none'; // 'none' | 'short' | 'excess'
      let bfRawAmount = 0;
      let bfSignedAmount = 0; // impact on current month's payable (+ for short B/F, - for excess B/F)

      if (prevCfRow) {
        if (Number(prevCfRow.receipt) > 0) {
          bfType = 'short';
          bfRawAmount = Number(prevCfRow.receipt);
          bfSignedAmount = bfRawAmount;
        } else if (Number(prevCfRow.payment) > 0) {
          bfType = 'excess';
          bfRawAmount = Number(prevCfRow.payment);
          bfSignedAmount = -bfRawAmount;
        }
      }

      // 2. Middle Rows: Unified Expenses (Ledger Vouchers + Monthly Fixed/Custom Adjustments)
      const monthVouchers = rawLedgerEntries
        .filter(r => r.date && r.date.startsWith(month) && Number(r.expense) > 0)
        .map(v => ({
          id: v.id,
          source: 'ledger',
          dateLabel: formatDate(v.date),
          description: v.description || '-',
          amount: Number(v.expense) || 0,
          canDelete: false
        }));

      const monthAdjustments = rawAdjustments
        .filter(a => a.month_year === month && !isCarryForwardRow(a) && Number(a.payment) > 0)
        .map(a => ({
          id: a.id,
          source: 'adjustment',
          dateLabel: 'Monthly / Fixed',
          description: a.description || 'Monthly Entitlement',
          amount: Number(a.payment) || 0,
          canDelete: true
        }));

      const expenseItems = [...monthVouchers, ...monthAdjustments];
      const baseExpensesTotal = expenseItems.reduce((s, item) => s + item.amount, 0);

      // 3. Bottom C/F (Carried Forward to next month — explicitly entered at bottom of current month)
      const currCfRow = rawAdjustments.find(
        a => a.month_year === month && isCarryForwardRow(a)
      );
      let cfType = 'none';
      let cfRawAmount = 0;
      let cfSignedAmount = 0; // impact on current month's payable (- for short C/F moved out, + for excess C/F moved out)

      if (currCfRow) {
        if (Number(currCfRow.receipt) > 0) {
          cfType = 'short';
          cfRawAmount = Number(currCfRow.receipt);
          cfSignedAmount = -cfRawAmount;
        } else if (Number(currCfRow.payment) > 0) {
          cfType = 'excess';
          cfRawAmount = Number(currCfRow.payment);
          cfSignedAmount = cfRawAmount;
        }
      }

      // Gross Net Payable for this month = B/F + Monthly Expenses & Entitlements + C/F Adjustment
      const totalPayable = bfSignedAmount + baseExpensesTotal + cfSignedAmount;

      // 4. Company Disbursements & Settlements Remitted (Receipts)
      const ledgerReceipts = rawLedgerEntries.filter(r => {
        if (Number(r.receipt) <= 0) return false;
        const targetMonth = paymentTargetMap[r.id] || r.settlement_month || (r.date ? r.date.slice(0, 7) : '');
        return targetMonth === month;
      });

      const adjReceipts = rawAdjustments.filter(
        a => a.month_year === month && !isCarryForwardRow(a) && Number(a.receipt) > 0
      );

      const payments = [
        ...ledgerReceipts.map(r => ({
          id: r.id,
          source: 'ledger',
          date: r.date,
          description: r.description || 'Reimbursement / Remittance',
          amount: Number(r.receipt) || 0
        })),
        ...adjReceipts.map(a => ({
          id: a.id,
          source: 'adjustment',
          date: a.created_at ? a.created_at.split('T')[0] : '',
          description: a.description || 'Disbursement',
          amount: Number(a.receipt) || 0
        }))
      ];

      const totalPaid = payments.reduce((s, p) => s + p.amount, 0);
      const netBalance = totalPayable - totalPaid;

      return {
        month,
        monthName: formatMonthName(month),
        prevMonthName: formatMonthName(prevMonth),
        nextMonthName: formatMonthName(nextMonth),
        bfType,
        bfRawAmount,
        bfSignedAmount,
        cfType,
        cfRawAmount,
        cfSignedAmount,
        expenseCount: expenseItems.length,
        expenseItems,
        fixedAdjustmentCount: monthAdjustments.length,
        fixedAdjustmentsRaw: rawAdjustments.filter(
          a => a.month_year === month && !isCarryForwardRow(a) && Number(a.payment) > 0
        ),
        baseExpensesTotal,
        totalPayable,
        totalPaid,
        netBalance,
        status: netBalance === 0 ? 'settled' : (netBalance > 0 ? 'pending' : 'advance'),
        payments
      };
    });
  }, [selectedPartner, availableMonths, rawLedgerEntries, rawAdjustments, paymentTargetMap]);

  // Overall summary across all periods
  const overallSummary = useMemo(() => {
    let expenses = 0;
    let paid = 0;
    let pending = 0;

    monthlyScorecards.forEach(m => {
      expenses += m.baseExpensesTotal;
      paid += m.totalPaid;
      if (m.netBalance > 0) pending += m.netBalance;
    });

    return { expenses, paid, pending };
  }, [monthlyScorecards]);

  // Active month scorecard item
  const currentMonthData = useMemo(() => {
    if (!activeViewMonth) return null;
    return monthlyScorecards.find(m => m.month === activeViewMonth) || null;
  }, [activeViewMonth, monthlyScorecards]);

  // Sync C/F inline draft whenever active month updates
  useEffect(() => {
    if (currentMonthData) {
      setCfTypeDraft(currentMonthData.cfType || 'none');
      setCfAmountDraft(currentMonthData.cfRawAmount > 0 ? String(currentMonthData.cfRawAmount) : '');
      setCfSuccessMsg('');
    }
  }, [currentMonthData]);

  // Filtered middle expense items
  const filteredExpenseItems = useMemo(() => {
    if (!currentMonthData) return [];
    if (!voucherSearch.trim()) return currentMonthData.expenseItems;
    const q = voucherSearch.toLowerCase();
    return currentMonthData.expenseItems.filter(item =>
      (item.description && item.description.toLowerCase().includes(q)) ||
      (item.dateLabel && item.dateLabel.toLowerCase().includes(q)) ||
      String(item.amount).includes(q)
    );
  }, [currentMonthData, voucherSearch]);

  // Add Expense / Fixed Item Handler
  const handleAddMonthlyExpense = async (e) => {
    e.preventDefault();
    if (!newExpenseDesc.trim()) {
      alert('Please enter an expense or entitlement description.');
      return;
    }
    if (!newExpenseAmount || Number(newExpenseAmount) <= 0) {
      alert('Please enter a valid positive amount.');
      return;
    }

    try {
      setSavingExpense(true);
      await addPartnerMonthlyExpense({
        partnerName: selectedPartner,
        monthYear: activeViewMonth,
        description: newExpenseDesc.trim(),
        amount: newExpenseAmount
      });
      await loadPartnerData(selectedPartner);
      setShowAddExpenseModal(false);
      setNewExpenseDesc('');
      setNewExpenseAmount('');
    } catch (err) {
      console.error(err);
      alert('Failed to add expense item: ' + (err.message || 'Error'));
    } finally {
      setSavingExpense(false);
    }
  };

  // Auto-fill Fixed Salary/EMI from previous available month
  const handleAutoFillFromPrevious = async () => {
    const prevWithFixed = monthlyScorecards.find(
      m => m.month !== activeViewMonth && m.fixedAdjustmentCount > 0
    );
    if (!prevWithFixed) {
      alert('No previous settlement period contains Salary / EMI items to copy.');
      return;
    }
    const itemsToCopy = prevWithFixed.fixedAdjustmentsRaw.map(f => ({
      description: f.description,
      amount: Number(f.payment) || 0
    }));
    if (!window.confirm(`Copy ${itemsToCopy.length} fixed item(s) from ${prevWithFixed.monthName} into ${currentMonthData.monthName}?`)) {
      return;
    }
    try {
      setSavingExpense(true);
      await addPartnerMonthlyExpensesBulk(selectedPartner, activeViewMonth, itemsToCopy);
      await loadPartnerData(selectedPartner);
    } catch (err) {
      console.error(err);
      alert('Failed to copy previous fixed items: ' + (err.message || 'Error'));
    } finally {
      setSavingExpense(false);
    }
  };

  // Delete an expense/fixed item from partner_monthly_adjustments
  const handleDeleteMonthlyExpense = async (item) => {
    if (!window.confirm(`Delete "${item.description}" (₹ ${item.amount.toLocaleString('en-IN')}) from ${currentMonthData.monthName}?`)) {
      return;
    }
    try {
      setDeletingId(item.id);
      await deletePartnerMonthlyAdjustment(item.id);
      await loadPartnerData(selectedPartner);
    } catch (err) {
      console.error(err);
      alert('Failed to delete expense entry: ' + (err.message || 'Error'));
    } finally {
      setDeletingId(null);
    }
  };

  // Save Bottom C/F (Carried Forward to Next Month)
  const handleSaveCarryForward = async () => {
    if (!selectedPartner || !activeViewMonth) return;
    if (cfTypeDraft !== 'none' && (!cfAmountDraft || Number(cfAmountDraft) <= 0)) {
      alert('Please enter a valid C/F amount greater than 0, or choose "None".');
      return;
    }
    try {
      setSavingCf(true);
      await savePartnerCarryForward({
        partnerName: selectedPartner,
        monthYear: activeViewMonth,
        cfType: cfTypeDraft,
        amount: cfTypeDraft === 'none' ? 0 : Number(cfAmountDraft)
      });
      await loadPartnerData(selectedPartner);
      setCfSuccessMsg(
        cfTypeDraft === 'none'
          ? 'Carry-forward cleared.'
          : `Saved C/F to ${currentMonthData.nextMonthName} successfully.`
      );
      setTimeout(() => setCfSuccessMsg(''), 4000);
    } catch (err) {
      console.error(err);
      alert('Failed to save Carry Forward: ' + (err.message || 'Error'));
    } finally {
      setSavingCf(false);
    }
  };

  // Record Disbursement (Receipt) Handler
  const handleSavePayment = async (e) => {
    e.preventDefault();
    if (!newPaymentAmount || Number(newPaymentAmount) <= 0) {
      alert('Please enter a valid disbursement amount.');
      return;
    }
    const target = newPaymentTargetMonth || activeViewMonth;
    if (!target) {
      alert('Please select a target settlement period.');
      return;
    }

    try {
      setSavingPayment(true);
      await recordPartnerPayment({
        partnerName: selectedPartner,
        targetMonth: target,
        paymentDate: newPaymentDate,
        amount: newPaymentAmount,
        mode: newPaymentMode
      });

      await loadPartnerData(selectedPartner);
      setShowAddPaymentForm(false);
      setNewPaymentAmount('');
      setNewPaymentMode('');
      alert(`Disbursement of ₹${Number(newPaymentAmount).toLocaleString('en-IN')} recorded for ${formatMonthName(target)}.`);
    } catch (err) {
      console.error(err);
      alert('Failed to record disbursement: ' + (err.message || 'Error'));
    } finally {
      setSavingPayment(false);
    }
  };

  // Delete Disbursement / Receipt Entry Handler
  const handleDeleteDisbursement = async (p) => {
    const sourceLabel = p.source === 'ledger' ? 'Partner Ledger' : 'Monthly Settlement';
    if (!window.confirm(
      `Are you sure you want to permanently delete this ${sourceLabel} disbursement?\n\n` +
      `Date: ${formatDate(p.date)}\n` +
      `Details: ${p.description}\n` +
      `Amount: ₹ ${p.amount.toLocaleString('en-IN')}`
    )) {
      return;
    }

    try {
      setDeletingId(p.id);
      if (p.source === 'adjustment') {
        await deletePartnerMonthlyAdjustment(p.id);
      } else {
        await deletePartnerLedgerEntry(p.id);
      }
      await loadPartnerData(selectedPartner);
    } catch (err) {
      console.error(err);
      alert('Failed to delete disbursement entry: ' + (err.message || 'Error'));
    } finally {
      setDeletingId(null);
    }
  };

  // Excel Export for a specific month (Unified 2-Section Layout)
  const exportMonthToExcel = (scorecard) => {
    if (!scorecard) return;

    const wsData = [
      ['DKPT EXPORTS PVT LTD'],
      [`Partner Monthly Settlement Statement - ${selectedPartner}`],
      [`Settlement Period: ${scorecard.monthName} (${scorecard.month})`],
      [`Generated On: ${new Date().toLocaleDateString('en-IN')} ${new Date().toLocaleTimeString('en-IN')}`],
      [],
      ['1. OPERATING EXPENSES & MONTHLY ENTITLEMENTS'],
      ['Date / Category', 'Description / Expense Head', 'Amount (₹)']
    ];

    // Top B/F row
    const bfDesc = scorecard.bfType === 'short'
      ? `Add: B/F from ${scorecard.prevMonthName} (Short / Due Brought Forward)`
      : (scorecard.bfType === 'excess'
          ? `Less: B/F from ${scorecard.prevMonthName} (Excess Paid Brought Forward)`
          : `B/F from ${scorecard.prevMonthName} (Nil)`);
    wsData.push(['B/F (Opening)', bfDesc, scorecard.bfSignedAmount]);

    // Middle expense rows
    if (scorecard.expenseItems.length === 0) {
      wsData.push(['-', 'No operating expenses or entitlements recorded', 0]);
    } else {
      scorecard.expenseItems.forEach(item => {
        wsData.push([item.dateLabel, item.description, item.amount]);
      });
    }

    // Bottom C/F row
    const cfDesc = scorecard.cfType === 'short'
      ? `Less: C/F to ${scorecard.nextMonthName} (Short / Due Carried Forward)`
      : (scorecard.cfType === 'excess'
          ? `Add: C/F to ${scorecard.nextMonthName} (Excess Paid Carried Forward)`
          : `C/F to ${scorecard.nextMonthName} (Nil)`);
    wsData.push(['C/F (Closing)', cfDesc, scorecard.cfSignedAmount]);

    wsData.push(['Net Operating Expenses & Entitlements (After B/F & C/F)', '', scorecard.totalPayable]);
    wsData.push([]);

    wsData.push(['2. COMPANY DISBURSEMENTS & SETTLEMENTS REMITTED']);
    wsData.push(['Disbursement Date', 'Payment Mode / Bank Reference', 'Amount Remitted (₹)']);
    if (scorecard.payments.length === 0) {
      wsData.push(['-', 'No disbursements remitted for this period', 0]);
    } else {
      scorecard.payments.forEach(p => {
        wsData.push([formatDate(p.date), p.description, p.amount]);
      });
    }
    wsData.push(['Subtotal Disbursements Remitted', '', scorecard.totalPaid]);
    wsData.push([]);

    wsData.push(['=============================================']);
    wsData.push(['NET AMOUNT PAYABLE (Expenses + B/F + C/F)', scorecard.totalPayable]);
    wsData.push(['TOTAL DISBURSED BY COMPANY', scorecard.totalPaid]);
    wsData.push([
      scorecard.netBalance > 0
        ? 'NET BALANCE PAYABLE (DUE TO PARTNER)'
        : (scorecard.netBalance === 0 ? 'SETTLEMENT STATUS: FULLY SETTLED' : 'NET ADVANCE BALANCE (EXCESS REMITTED)'),
      Math.abs(scorecard.netBalance)
    ]);
    wsData.push([]);
    wsData.push(['Signatures:']);
    wsData.push([`Partner Signature: ${selectedPartner}`, '', 'Authorized Signatory: RAJIV PAL (For DKPT EXPORTS PVT LTD)']);

    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Monthly Settlement');
    const safePartner = selectedPartner ? selectedPartner.replace(/\s+/g, '_') : 'Partner';
    XLSX.writeFile(wb, `DKPT_EXPORTS_${safePartner}_${scorecard.month}_Settlement.xlsx`);
  };

  // Dedicated Print / Save as PDF handler
  const handlePrintOrPDF = () => {
    const originalTitle = document.title;
    const safePartner = selectedPartner ? selectedPartner.replace(/\s+/g, '_') : 'Partner';
    const safeMonth = currentMonthData?.month || 'Period';
    document.title = `DKPT_EXPORTS_${safePartner}_Settlement_${safeMonth}`;
    window.print();
    setTimeout(() => {
      document.title = originalTitle;
    }, 1500);
  };

  return (
    <div className="partner-sheet-container" style={{ maxWidth: '1280px', margin: '0 auto', paddingBottom: '3rem' }}>

      {/* ========================================================================= */}
      {/* MAIN TOP BAR (PARTNER SELECTOR & REFRESH)                                */}
      {/* ========================================================================= */}
      <div className="glass-card no-print" style={{ marginBottom: '1.25rem', padding: '1rem 1.25rem', background: '#ffffff', border: '1px solid #e2e8f0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: 'linear-gradient(135deg, #1e40af 0%, #3b82f6 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
              <Building2 size={20} />
            </div>
            <div>
              <h1 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', margin: 0, letterSpacing: '-0.02em' }}>
                Partners Settlement & Ledger Statement
              </h1>
              <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0.15rem 0 0 0' }}>
                DKPT EXPORTS PVT LTD — Unified monthly operating expenses, entitlements & disbursements
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: '#f8fafc', padding: '0.35rem 0.75rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1' }}>
              <User size={16} style={{ color: '#2563eb' }} />
              <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>Partner:</label>
              <select
                value={selectedPartner}
                onChange={(e) => {
                  setSelectedPartner(e.target.value);
                  setActiveViewMonth(null);
                }}
                style={{
                  border: 'none',
                  background: 'transparent',
                  fontWeight: 700,
                  fontSize: '0.95rem',
                  color: '#1e3a8a',
                  cursor: 'pointer',
                  outline: 'none',
                  padding: '0.2rem 0.4rem'
                }}
              >
                {uniquePartners.map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => loadPartnerData(selectedPartner)}
              disabled={loading}
              style={{ fontSize: '0.8rem', padding: '0.45rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
              title="Refresh Data"
            >
              <RotateCcw size={14} className={loading ? 'animate-spin' : ''} />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>
      </div>

      {loading && !rawLedgerEntries.length && (
        <div style={{ textAlign: 'center', padding: '4rem 1rem', color: '#64748b' }}>
          <RotateCcw size={32} className="animate-spin" style={{ margin: '0 auto 1rem auto', color: '#2563eb' }} />
          <p style={{ fontWeight: 600 }}>Loading partner records...</p>
        </div>
      )}

      {error && (
        <div style={{ padding: '1rem', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '0.5rem', color: '#b91c1c', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {!loading && selectedPartner && (
        <>
          {/* ========================================================================= */}
          {/* 1-CLICK QUICK MONTH SWITCHER BAR                                          */}
          {/* ========================================================================= */}
          <div className="glass-card no-print" style={{ marginBottom: '1.15rem', padding: '0.65rem 1rem', background: '#ffffff', border: '1px solid #cbd5e1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.65rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', display: 'flex', alignItems: 'center', gap: '0.3rem', marginRight: '0.2rem' }}>
                <CalendarDays size={15} style={{ color: '#2563eb' }} /> Period View:
              </span>
              <button
                type="button"
                onClick={() => setActiveViewMonth(null)}
                style={{
                  fontSize: '0.76rem',
                  padding: '0.3rem 0.7rem',
                  borderRadius: '0.38rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: activeViewMonth === null ? '1px solid #1e40af' : '1px solid #cbd5e1',
                  background: activeViewMonth === null ? '#1e40af' : '#f8fafc',
                  color: activeViewMonth === null ? '#ffffff' : '#334155'
                }}
              >
                All Months (Overview)
              </button>
              {availableMonths.map(m => {
                const isActive = activeViewMonth === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setActiveViewMonth(m)}
                    style={{
                      fontSize: '0.76rem',
                      padding: '0.3rem 0.7rem',
                      borderRadius: '0.38rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: isActive ? '1px solid #2563eb' : '1px solid #cbd5e1',
                      background: isActive ? '#2563eb' : '#ffffff',
                      color: isActive ? '#ffffff' : '#334155'
                    }}
                  >
                    {formatShortMonth(m)}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Jump to Month:</label>
              <input
                type="month"
                value={activeViewMonth || ''}
                onChange={(e) => setActiveViewMonth(e.target.value || null)}
                style={{ fontSize: '0.76rem', padding: '0.25rem 0.45rem', borderRadius: '0.35rem', border: '1px solid #cbd5e1', fontWeight: 700, color: '#1e3a8a' }}
              />
            </div>
          </div>

          {/* ========================================================================= */}
          {/* LEVEL 1: EXECUTIVE MASTER MONTHLY SCORECARD                              */}
          {/* ========================================================================= */}
          {activeViewMonth === null ? (
            <div>
              {/* 3 Executive Summary Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
                <div className="glass-card" style={{ padding: '1.15rem', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Total Operating Expenses & Entitlements
                    </span>
                    <Receipt size={18} style={{ color: '#6366f1' }} />
                  </div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#1e293b', marginTop: '0.5rem' }}>
                    ₹ {overallSummary.expenses.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </div>
                  <p style={{ fontSize: '0.75rem', color: '#94a3b8', margin: '0.2rem 0 0 0' }}>
                    Combined vouchers, salary, EMI & monthly entitlements
                  </p>
                </div>

                <div className="glass-card" style={{ padding: '1.15rem', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Total Disbursed by Company
                    </span>
                    <CheckCircle2 size={18} style={{ color: '#16a34a' }} />
                  </div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#16a34a', marginTop: '0.5rem' }}>
                    ₹ {overallSummary.paid.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </div>
                  <p style={{ fontSize: '0.75rem', color: '#94a3b8', margin: '0.2rem 0 0 0' }}>
                    Remittances & reimbursements disbursed
                  </p>
                </div>

                <div className="glass-card" style={{ padding: '1.15rem', background: overallSummary.pending > 0 ? '#fff1f2' : '#f0fdf4', border: `1px solid ${overallSummary.pending > 0 ? '#fecdd3' : '#bbf7d0'}`, borderRadius: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: overallSummary.pending > 0 ? '#e11d48' : '#166534', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      {overallSummary.pending > 0 ? 'Net Balance Payable' : 'Nil Balance'}
                    </span>
                    <AlertCircle size={18} style={{ color: overallSummary.pending > 0 ? '#e11d48' : '#166534' }} />
                  </div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 800, color: overallSummary.pending > 0 ? '#e11d48' : '#166534', marginTop: '0.5rem' }}>
                    ₹ {overallSummary.pending.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </div>
                  <p style={{ fontSize: '0.75rem', color: overallSummary.pending > 0 ? '#fb7185' : '#15803d', margin: '0.2rem 0 0 0' }}>
                    {overallSummary.pending > 0 ? 'Outstanding due to partner' : 'All accounts fully settled'}
                  </p>
                </div>
              </div>

              {/* Master Scorecard Table */}
              <div className="glass-card" style={{ padding: '1.25rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <h2 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
                      <TrendingUp size={20} style={{ color: '#2563eb' }} />
                      Month-by-Month Executive Settlement Scorecard
                    </h2>
                    <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0.2rem 0 0 0' }}>
                      Independent monthly accounts — B/F applies only when C/F is explicitly recorded in the prior period.
                    </p>
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setShowAddPaymentForm(true);
                      setNewPaymentTargetMonth(availableMonths[0] || '');
                    }}
                    style={{ fontSize: '0.825rem', padding: '0.4rem 0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                  >
                    <Plus size={15} /> Record Partner Disbursement
                  </button>
                </div>

                <div className="table-container" style={{ border: '1px solid #e2e8f0', borderRadius: '0.5rem', overflow: 'hidden' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: '#1e3a8a', color: '#ffffff' }}>
                        <th style={{ padding: '0.75rem 1rem', fontWeight: 700, fontSize: '0.85rem' }}>Settlement Period</th>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: 700, fontSize: '0.85rem' }}>B/F (Prev ₹)</th>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: 700, fontSize: '0.85rem' }}>Expenses & Fixed (₹)</th>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: 700, fontSize: '0.85rem' }}>C/F (Next ₹)</th>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: 700, fontSize: '0.85rem', background: '#172554' }}>Net Payable (₹)</th>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: 700, fontSize: '0.85rem', color: '#86efac' }}>Total Disbursed (₹)</th>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'center', fontWeight: 700, fontSize: '0.85rem' }}>Settlement Status</th>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'center', fontWeight: 700, fontSize: '0.85rem' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthlyScorecards.map((sc, idx) => {
                        const isEven = idx % 2 === 0;
                        return (
                          <tr
                            key={sc.month}
                            onClick={() => setActiveViewMonth(sc.month)}
                            style={{
                              background: isEven ? '#ffffff' : '#f8fafc',
                              borderBottom: '1px solid #e2e8f0',
                              cursor: 'pointer',
                              transition: 'background 0.15s ease'
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.background = '#f1f5f9'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.background = isEven ? '#ffffff' : '#f8fafc'; }}
                          >
                            <td style={{ padding: '0.85rem 1rem', fontWeight: 700, color: '#0f172a' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <CalendarDays size={16} style={{ color: '#2563eb' }} />
                                <span>{sc.monthName}</span>
                              </div>
                            </td>

                            <td style={{ padding: '0.85rem 1rem', textAlign: 'right', fontWeight: 600, color: sc.bfSignedAmount === 0 ? '#94a3b8' : (sc.bfSignedAmount > 0 ? '#b91c1c' : '#0369a1') }}>
                              {sc.bfSignedAmount === 0
                                ? '-'
                                : `${sc.bfSignedAmount > 0 ? '+' : '-'} ₹ ${Math.abs(sc.bfSignedAmount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}
                            </td>

                            <td style={{ padding: '0.85rem 1rem', textAlign: 'right', fontWeight: 600, color: '#475569' }}>
                              ₹ {sc.baseExpensesTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                              <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>{sc.expenseCount} items</div>
                            </td>

                            <td style={{ padding: '0.85rem 1rem', textAlign: 'right', fontWeight: 600, color: sc.cfSignedAmount === 0 ? '#94a3b8' : '#7c3aed' }}>
                              {sc.cfSignedAmount === 0
                                ? '-'
                                : `${sc.cfSignedAmount > 0 ? '+' : '-'} ₹ ${Math.abs(sc.cfSignedAmount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}
                            </td>

                            <td style={{ padding: '0.85rem 1rem', textAlign: 'right', fontWeight: 800, color: '#1e3a8a', fontSize: '0.95rem' }}>
                              ₹ {sc.totalPayable.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            </td>

                            <td style={{ padding: '0.85rem 1rem', textAlign: 'right', fontWeight: 700, color: '#16a34a', fontSize: '0.95rem' }}>
                              {sc.totalPaid > 0 ? `₹ ${sc.totalPaid.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '-'}
                            </td>

                            <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                              {sc.status === 'settled' && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.25rem 0.65rem', borderRadius: '1rem', background: '#dcfce7', color: '#15803d', fontSize: '0.75rem', fontWeight: 700 }}>
                                  <CheckCircle2 size={13} /> Fully Settled
                                </span>
                              )}
                              {sc.status === 'pending' && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.25rem 0.65rem', borderRadius: '1rem', background: '#fee2e2', color: '#b91c1c', fontSize: '0.75rem', fontWeight: 700 }}>
                                  <Clock size={13} /> Due: ₹ {sc.netBalance.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                                </span>
                              )}
                              {sc.status === 'advance' && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.25rem 0.65rem', borderRadius: '1rem', background: '#e0f2fe', color: '#0369a1', fontSize: '0.75rem', fontWeight: 700 }}>
                                  Advance: ₹ {Math.abs(sc.netBalance).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                                </span>
                              )}
                            </td>

                            <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveViewMonth(sc.month);
                                }}
                                style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: '#2563eb', fontWeight: 600 }}
                              >
                                <span>View Statement</span>
                                <ChevronRight size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            /* ========================================================================= */
            /* LEVEL 2: CLEAN 2-SECTION MONTH SETTLEMENT STATEMENT                       */
            /* ========================================================================= */
            currentMonthData && (
              <div>
                {/* Official Print / PDF Letterhead */}
                <div className="print-only" style={{ marginBottom: '0.9rem', borderBottom: '2px solid #0f172a', paddingBottom: '0.45rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <h1 style={{ fontSize: '1.35rem', fontWeight: 900, color: '#0f172a', margin: 0, letterSpacing: '-0.01em' }}>
                        DKPT EXPORTS PVT LTD
                      </h1>
                      <h2 style={{ fontSize: '0.95rem', fontWeight: 700, color: '#334155', margin: '0.15rem 0 0 0', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Partner Monthly Settlement Statement
                      </h2>
                      <p style={{ fontSize: '0.825rem', color: '#475569', margin: '0.2rem 0 0 0' }}>
                        Partner: <strong>{selectedPartner}</strong> &nbsp;|&nbsp; Settlement Period: <strong>{currentMonthData.monthName} ({currentMonthData.month})</strong>
                      </p>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: '0.76rem', color: '#64748b' }}>
                      <p style={{ margin: 0 }}><strong>Date:</strong> {new Date().toLocaleDateString('en-IN')}</p>
                      <p style={{ margin: '0.12rem 0 0 0' }}><strong>Time:</strong> {new Date().toLocaleTimeString('en-IN')}</p>
                      <p style={{ margin: '0.12rem 0 0 0', fontSize: '0.7rem', color: '#94a3b8' }}>Statement Status: Official Copy</p>
                    </div>
                  </div>
                </div>

                {/* Back Button & Toolbar */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }} className="no-print">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setActiveViewMonth(null)}
                      style={{ fontSize: '0.85rem', padding: '0.45rem 0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}
                    >
                      <ArrowLeft size={16} /> All Periods
                    </button>
                    <div>
                      <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span>{currentMonthData.monthName} Settlement</span>
                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#64748b' }}>({selectedPartner})</span>
                      </h2>
                      <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0.15rem 0 0 0' }}>
                        Unified operating expenses, fixed entitlements, B/F–C/F adjustments & disbursements.
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }} className="no-print">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => exportMonthToExcel(currentMonthData)}
                      style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                      title="Export statement as Excel spreadsheet"
                    >
                      <Download size={14} style={{ color: '#16a34a' }} /> Export Excel
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={handlePrintOrPDF}
                      style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#dc2626', borderColor: '#fca5a5' }}
                      title="Save statement as PDF"
                    >
                      <FileText size={14} style={{ color: '#dc2626' }} /> Save as PDF
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={handlePrintOrPDF}
                      style={{ fontSize: '0.8rem', padding: '0.4rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                      title="Print statement"
                    >
                      <Printer size={14} /> Print
                    </button>
                  </div>
                </div>

                {/* ============================================================= */}
                {/* SECTION 1: OPERATING EXPENSES & MONTHLY ENTITLEMENTS          */}
                {/* (Includes Top B/F, All Expenses + Salary/EMI, Bottom C/F)     */}
                {/* ============================================================= */}
                <div className="glass-card" style={{ marginBottom: '1.25rem', padding: '1.15rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div>
                      <h3 style={{ fontSize: '1rem', fontWeight: 800, color: '#1e40af', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <Receipt size={18} />
                        1. Operating Expenses & Monthly Entitlements
                      </h3>
                      <p className="no-print" style={{ fontSize: '0.78rem', color: '#64748b', margin: '0.15rem 0 0 0' }}>
                        All operational bills, monthly salary, vehicle EMI & adjustments with optional B/F & C/F
                      </p>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#1e293b', background: '#f1f5f9', padding: '0.25rem 0.6rem', borderRadius: '0.4rem' }}>
                        Net Expenses: ₹ {currentMonthData.totalPayable.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ({currentMonthData.expenseCount} entries)
                      </span>

                      <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        {currentMonthData.fixedAdjustmentCount === 0 && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={handleAutoFillFromPrevious}
                            disabled={savingExpense}
                            style={{ fontSize: '0.75rem', padding: '0.32rem 0.6rem', display: 'flex', alignItems: 'center', gap: '0.3rem', color: '#0369a1' }}
                            title="Copy Salary / Car EMI items from previous period"
                          >
                            <Sparkles size={13} /> Auto-fill Salary / EMI
                          </button>
                        )}

                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => {
                            setNewExpenseDesc('');
                            setNewExpenseAmount('');
                            setShowAddExpenseModal(true);
                          }}
                          style={{ fontSize: '0.75rem', padding: '0.32rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                        >
                          <Plus size={13} /> Add Expense / Fixed Item
                        </button>

                        <div style={{ position: 'relative' }}>
                          <Search size={14} style={{ position: 'absolute', left: '0.55rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                          <input
                            type="text"
                            placeholder="Filter entries..."
                            value={voucherSearch}
                            onChange={(e) => setVoucherSearch(e.target.value)}
                            style={{ padding: '0.28rem 0.55rem 0.28rem 1.7rem', fontSize: '0.78rem', border: '1px solid #cbd5e1', borderRadius: '0.35rem', outline: 'none', width: '145px' }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {cfSuccessMsg && (
                    <div className="no-print" style={{ padding: '0.4rem 0.75rem', background: '#dcfce7', border: '1px solid #86efac', borderRadius: '0.35rem', marginBottom: '0.65rem', fontSize: '0.8rem', color: '#166534', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <CheckCircle2 size={14} />
                      <span>{cfSuccessMsg}</span>
                    </div>
                  )}

                  <div className="table-container voucher-table-scroll" style={{ border: '1px solid #e2e8f0', borderRadius: '0.35rem' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead style={{ background: '#f8fafc' }}>
                        <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                          <th style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', width: '16%' }}>Date / Type</th>
                          <th style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', width: '56%' }}>Description / Expense Head</th>
                          <th style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', textAlign: 'right', width: '20%' }}>Amount (₹)</th>
                          <th style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', textAlign: 'center', width: '8%' }} className="no-print">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {/* ALWAYS TOP ROW: B/F (Brought Forward from Previous Period) */}
                        <tr style={{ background: '#eff6ff', borderBottom: '1px solid #bfdbfe' }}>
                          <td style={{ padding: '0.45rem 0.75rem', fontSize: '0.78rem', fontWeight: 700, color: '#1e40af' }}>
                            B/F (Opening)
                          </td>
                          <td style={{ padding: '0.45rem 0.75rem', fontSize: '0.82rem', fontWeight: 700, color: '#1e3a8a' }}>
                            {currentMonthData.bfType === 'none' && (
                              <span>Brought Forward from {currentMonthData.prevMonthName} (Nil)</span>
                            )}
                            {currentMonthData.bfType === 'short' && (
                              <span>Add: Balance Due Brought Forward from {currentMonthData.prevMonthName}</span>
                            )}
                            {currentMonthData.bfType === 'excess' && (
                              <span>Less: Excess Remittance Brought Forward from {currentMonthData.prevMonthName}</span>
                            )}
                          </td>
                          <td style={{ padding: '0.45rem 0.75rem', textAlign: 'right', fontWeight: 800, fontSize: '0.85rem', color: currentMonthData.bfSignedAmount === 0 ? '#64748b' : (currentMonthData.bfSignedAmount > 0 ? '#b91c1c' : '#0369a1') }}>
                            {currentMonthData.bfSignedAmount === 0
                              ? '₹ 0'
                              : `${currentMonthData.bfSignedAmount > 0 ? '+' : '-'} ₹ ${Math.abs(currentMonthData.bfSignedAmount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}
                          </td>
                          <td className="no-print" style={{ textAlign: 'center', fontSize: '0.7rem', color: '#64748b' }}>
                            Auto
                          </td>
                        </tr>

                        {/* MIDDLE ROWS: All Expenses & Fixed Entitlements */}
                        {filteredExpenseItems.length === 0 ? (
                          <tr>
                            <td colSpan="4" style={{ textAlign: 'center', padding: '1.25rem', color: '#94a3b8', fontSize: '0.85rem' }}>
                              No expense vouchers or monthly entitlements recorded for this period.
                            </td>
                          </tr>
                        ) : (
                          filteredExpenseItems.map((item, i) => (
                            <tr key={item.id || i} style={{ borderBottom: '1px solid #f1f5f9', background: item.source === 'adjustment' ? '#fefce8' : '#ffffff' }}>
                              <td style={{ padding: '0.42rem 0.75rem', fontSize: '0.8rem', color: item.source === 'adjustment' ? '#854d0e' : '#475569', fontWeight: 600 }}>
                                {item.dateLabel}
                              </td>
                              <td style={{ padding: '0.42rem 0.75rem', fontSize: '0.84rem', color: '#1e293b', fontWeight: item.source === 'adjustment' ? 600 : 400 }}>
                                {item.description}
                              </td>
                              <td style={{ padding: '0.42rem 0.75rem', textAlign: 'right', fontWeight: 700, color: '#b91c1c', fontSize: '0.84rem' }}>
                                ₹ {item.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                              </td>
                              <td style={{ padding: '0.42rem 0.75rem', textAlign: 'center' }} className="no-print">
                                {item.canDelete ? (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMonthlyExpense(item)}
                                    disabled={deletingId === item.id}
                                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#ef4444', padding: '0.15rem' }}
                                    title="Delete this monthly expense / entitlement"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                ) : (
                                  <span style={{ fontSize: '0.7rem', color: '#cbd5e1' }}>—</span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}

                        {/* ALWAYS BOTTOM ROW: C/F (Carried Forward to Next Month — Excess / Short) */}
                        <tr style={{ background: '#f5f3ff', borderTop: '1px solid #ddd6fe', borderBottom: '1px solid #ddd6fe' }}>
                          <td style={{ padding: '0.45rem 0.75rem', fontSize: '0.78rem', fontWeight: 700, color: '#5b21b6' }}>
                            C/F (Closing)
                          </td>
                          <td style={{ padding: '0.45rem 0.75rem', fontSize: '0.82rem', fontWeight: 700, color: '#4c1d95' }}>
                            {/* Screen Controls */}
                            <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                              <span>Carried Forward to {currentMonthData.nextMonthName}:</span>
                              <select
                                value={cfTypeDraft}
                                onChange={(e) => {
                                  setCfTypeDraft(e.target.value);
                                  if (e.target.value === 'none') setCfAmountDraft('');
                                }}
                                style={{ fontSize: '0.76rem', padding: '0.22rem 0.45rem', borderRadius: '0.3rem', border: '1px solid #c4b5fd', background: '#ffffff', fontWeight: 600, color: '#4c1d95' }}
                              >
                                <option value="none">None (₹ 0 — Do Not Carry Forward)</option>
                                <option value="short">Short / Balance Due to Partner (→ Adds to Next Month B/F)</option>
                                <option value="excess">Excess Remitted by Company (→ Deducts from Next Month B/F)</option>
                              </select>
                            </div>
                            {/* Print Text */}
                            <span className="print-only-inline">
                              {currentMonthData.cfType === 'none' && `Carried Forward to ${currentMonthData.nextMonthName} (Nil)`}
                              {currentMonthData.cfType === 'short' && `Less: Balance Due Carried Forward to ${currentMonthData.nextMonthName} (Short)`}
                              {currentMonthData.cfType === 'excess' && `Add: Excess Remittance Carried Forward to ${currentMonthData.nextMonthName} (Excess)`}
                            </span>
                          </td>
                          <td style={{ padding: '0.45rem 0.75rem', textAlign: 'right', fontWeight: 800, fontSize: '0.85rem', color: '#5b21b6' }}>
                            <div className="no-print" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.25rem' }}>
                              <span style={{ fontSize: '0.8rem' }}>₹</span>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                placeholder="0"
                                disabled={cfTypeDraft === 'none'}
                                value={cfAmountDraft}
                                onChange={(e) => setCfAmountDraft(e.target.value)}
                                style={{
                                  width: '105px',
                                  textAlign: 'right',
                                  padding: '0.2rem 0.4rem',
                                  fontSize: '0.82rem',
                                  fontWeight: 700,
                                  borderRadius: '0.3rem',
                                  border: '1px solid #c4b5fd',
                                  background: cfTypeDraft === 'none' ? '#ede9fe' : '#ffffff',
                                  color: '#4c1d95'
                                }}
                              />
                            </div>
                            <span className="print-only-inline">
                              {currentMonthData.cfSignedAmount === 0
                                ? '₹ 0'
                                : `${currentMonthData.cfSignedAmount > 0 ? '+' : '-'} ₹ ${Math.abs(currentMonthData.cfSignedAmount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}
                            </span>
                          </td>
                          <td className="no-print" style={{ padding: '0.45rem 0.5rem', textAlign: 'center' }}>
                            <button
                              type="button"
                              onClick={handleSaveCarryForward}
                              disabled={savingCf}
                              style={{
                                fontSize: '0.72rem',
                                padding: '0.24rem 0.5rem',
                                background: '#6d28d9',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '0.3rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.2rem'
                              }}
                              title="Save Carry Forward to Next Month"
                            >
                              <Save size={11} /> {savingCf ? '...' : 'Save'}
                            </button>
                          </td>
                        </tr>
                      </tbody>
                      <tfoot style={{ background: '#f8fafc', fontWeight: 800 }}>
                        <tr style={{ borderTop: '2px solid #cbd5e1' }}>
                          <td colSpan="2" style={{ padding: '0.55rem 0.75rem', fontSize: '0.85rem', color: '#1e3a8a' }}>
                            Net Operating Expenses & Entitlements (After B/F & C/F)
                          </td>
                          <td style={{ padding: '0.55rem 0.75rem', textAlign: 'right', color: '#b91c1c', fontSize: '0.95rem' }}>
                            ₹ {currentMonthData.totalPayable.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                          </td>
                          <td className="no-print"></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                {/* ============================================================= */}
                {/* SECTION 2: COMPANY DISBURSEMENTS & SETTLEMENTS REMITTED       */}
                {/* ============================================================= */}
                <div className="glass-card" style={{ marginBottom: '1.25rem', padding: '1.15rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div>
                      <h3 style={{ fontSize: '1rem', fontWeight: 800, color: '#166534', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <CreditCard size={18} />
                        2. Company Disbursements & Settlements Remitted
                      </h3>
                      <p className="no-print" style={{ fontSize: '0.78rem', color: '#64748b', margin: '0.15rem 0 0 0' }}>
                        Disbursements, bank transfers & reimbursements released by company for this period
                      </p>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }} className="no-print">
                      <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#166534', background: '#dcfce7', padding: '0.25rem 0.6rem', borderRadius: '0.4rem' }}>
                        Total Disbursed: ₹ {currentMonthData.totalPaid.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </span>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          setShowAddPaymentForm(true);
                          setNewPaymentTargetMonth(activeViewMonth);
                        }}
                        style={{ fontSize: '0.75rem', padding: '0.35rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#16a34a', borderColor: '#16a34a' }}
                      >
                        <Plus size={13} /> Record Disbursement
                      </button>
                    </div>
                  </div>

                  <div className="table-container" style={{ border: '1px solid #e2e8f0', borderRadius: '0.35rem' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                          <th style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', width: '18%' }}>Disbursement Date</th>
                          <th style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', width: '44%' }}>Mode / Bank Reference / Remarks</th>
                          <th style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', width: '18%' }} className="no-print">Target Period</th>
                          <th style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', textAlign: 'right', width: '14%', color: '#16a34a' }}>Amount Disbursed (₹)</th>
                          <th style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem', textAlign: 'center', width: '6%' }} className="no-print">Delete</th>
                        </tr>
                      </thead>
                      <tbody>
                        {currentMonthData.payments.length === 0 ? (
                          <tr>
                            <td colSpan="5" style={{ textAlign: 'center', padding: '1.1rem', color: '#94a3b8', fontSize: '0.85rem' }}>
                              No disbursements recorded for this period yet.
                            </td>
                          </tr>
                        ) : (
                          currentMonthData.payments.map((p, i) => (
                            <tr key={p.id || i} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '0.45rem 0.75rem', fontSize: '0.84rem', fontWeight: 600, color: '#334155' }}>
                                {formatDate(p.date)}
                              </td>
                              <td style={{ padding: '0.45rem 0.75rem', fontSize: '0.84rem', color: '#1e293b' }}>
                                {p.description}
                              </td>
                              <td style={{ padding: '0.45rem 0.75rem', fontSize: '0.8rem' }} className="no-print">
                                {p.source === 'ledger' ? (
                                  <select
                                    value={paymentTargetMap[p.id] || activeViewMonth}
                                    onChange={(e) => savePaymentTargetMapping(p.id, e.target.value)}
                                    style={{ fontSize: '0.75rem', padding: '0.2rem 0.4rem', borderRadius: '0.3rem', border: '1px solid #cbd5e1', color: '#1e40af', fontWeight: 600 }}
                                    title="Assign this disbursement to another settlement period"
                                  >
                                    {availableMonths.map(m => (
                                      <option key={m} value={m}>{formatMonthName(m)}</option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="badge badge-neutral" style={{ fontSize: '0.7rem' }}>Direct Period Allocation</span>
                                )}
                              </td>
                              <td style={{ padding: '0.45rem 0.75rem', textAlign: 'right', fontWeight: 700, color: '#16a34a', fontSize: '0.88rem' }}>
                                ₹ {p.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                              </td>
                              <td style={{ padding: '0.45rem 0.75rem', textAlign: 'center' }} className="no-print">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDisbursement(p)}
                                  disabled={deletingId === p.id}
                                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#ef4444', padding: '0.2rem' }}
                                  title="Delete this disbursement entry"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr style={{ background: '#f8fafc', fontWeight: 800 }}>
                          <td colSpan="2" style={{ padding: '0.55rem 0.75rem', fontSize: '0.85rem', color: '#166534' }}>
                            Subtotal Disbursements Remitted for {currentMonthData.monthName}
                          </td>
                          <td className="no-print"></td>
                          <td style={{ padding: '0.55rem 0.75rem', textAlign: 'right', color: '#16a34a', fontSize: '0.95rem' }}>
                            ₹ {currentMonthData.totalPaid.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                          </td>
                          <td className="no-print"></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                {/* ============================================================= */}
                {/* FINAL SETTLEMENT STATUS BANNER                                */}
                {/* ============================================================= */}
                <div className="settlement-banner" style={{
                  padding: '0.95rem 1.25rem',
                  borderRadius: '0.75rem',
                  background: currentMonthData.netBalance > 0 ? '#fff1f2' : (currentMonthData.netBalance === 0 ? '#f0fdf4' : '#f0f9ff'),
                  border: `2px solid ${currentMonthData.netBalance > 0 ? '#f43f5e' : (currentMonthData.netBalance === 0 ? '#22c55e' : '#38bdf8')}`,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '1rem',
                  breakInside: 'avoid',
                  pageBreakInside: 'avoid'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    {currentMonthData.netBalance === 0 ? (
                      <CheckCircle2 size={30} style={{ color: '#16a34a', flexShrink: 0 }} />
                    ) : (
                      <AlertCircle size={30} style={{ color: currentMonthData.netBalance > 0 ? '#e11d48' : '#0284c7', flexShrink: 0 }} />
                    )}
                    <div>
                      <h4 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                        {currentMonthData.netBalance === 0 && 'Settlement Complete: Nil Outstanding Balance (Fully Settled)'}
                        {currentMonthData.netBalance > 0 && `Net Balance Payable: ₹ ${currentMonthData.netBalance.toLocaleString('en-IN', { maximumFractionDigits: 2 })} (Due to Partner)`}
                        {currentMonthData.netBalance < 0 && `Net Advance Balance: ₹ ${Math.abs(currentMonthData.netBalance).toLocaleString('en-IN', { maximumFractionDigits: 2 })} (Excess Remitted)`}
                      </h4>
                      <p style={{ fontSize: '0.8rem', color: '#475569', margin: '0.18rem 0 0 0' }}>
                        Settlement Summary: Net Expenses & Entitlements (₹ {currentMonthData.totalPayable.toLocaleString('en-IN')}) Less: Total Disbursed (₹ {currentMonthData.totalPaid.toLocaleString('en-IN')}) = Net Balance: ₹ {currentMonthData.netBalance > 0 ? currentMonthData.netBalance.toLocaleString('en-IN') : (currentMonthData.netBalance === 0 ? '0.00' : `(-) ${Math.abs(currentMonthData.netBalance).toLocaleString('en-IN')}`)}
                      </p>
                    </div>
                  </div>

                  <div className="no-print">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setActiveViewMonth(null)}
                      style={{ fontSize: '0.85rem', padding: '0.45rem 0.9rem', fontWeight: 700 }}
                    >
                      ← Back to All Periods
                    </button>
                  </div>
                </div>

                {/* Printable Official Signatures Block */}
                <div className="print-only print-signatures-block" style={{ marginTop: '1.25rem', paddingTop: '0.75rem', display: 'flex', justifyContent: 'space-between', padding: '0 2rem' }}>
                  <div style={{ textAlign: 'center', width: '240px' }}>
                    <div style={{ borderBottom: '1.5px solid #0f172a', height: '36px', marginBottom: '0.4rem' }}></div>
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a' }}>{selectedPartner}</div>
                    <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>Partner Signature</div>
                  </div>
                  <div style={{ textAlign: 'center', width: '240px' }}>
                    <div style={{ borderBottom: '1.5px solid #0f172a', height: '36px', marginBottom: '0.4rem' }}></div>
                    <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#0f172a' }}>RAJIV PAL</div>
                    <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>Authorized Signatory</div>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#1e3a8a' }}>For DKPT EXPORTS PVT LTD</div>
                  </div>
                </div>
              </div>
            )
          )}
        </>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD EXPENSE / FIXED ITEM TO MONTHLY STATEMENT                      */}
      {/* ========================================================================= */}
      {showAddExpenseModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '460px', padding: '1.5rem', background: '#ffffff', borderRadius: '0.75rem', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f172a', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Plus size={18} style={{ color: '#2563eb' }} /> Add Expense / Fixed Entitlement
              </h3>
              <button type="button" onClick={() => setShowAddExpenseModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0 0 1rem 0' }}>
              Add Monthly Salary, Vehicle EMI, or any period adjustment for <strong>{formatMonthName(activeViewMonth)}</strong>.
            </p>

            {/* Quick Select Pills */}
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
              {['Monthly Salary', 'Car / Vehicle EMI', 'Monthly Adjustment'].map(preset => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNewExpenseDesc(preset)}
                  style={{
                    fontSize: '0.74rem',
                    padding: '0.25rem 0.6rem',
                    borderRadius: '1rem',
                    border: '1px solid #bfdbfe',
                    background: newExpenseDesc === preset ? '#2563eb' : '#eff6ff',
                    color: newExpenseDesc === preset ? '#ffffff' : '#1e40af',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>

            <form onSubmit={handleAddMonthlyExpense}>
              <div style={{ marginBottom: '1rem' }}>
                <label className="input-label" style={{ fontWeight: 600, fontSize: '0.825rem' }}>Description / Expense Head *</label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. Monthly Salary, Car / Vehicle EMI, Bonus..."
                  value={newExpenseDesc}
                  onChange={(e) => setNewExpenseDesc(e.target.value)}
                  style={{ width: '100%', fontWeight: 600 }}
                  required
                />
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label className="input-label" style={{ fontWeight: 600, fontSize: '0.825rem' }}>Amount Payable (₹) *</label>
                <input
                  type="number"
                  step="any"
                  className="input-field"
                  placeholder="0.00"
                  value={newExpenseAmount}
                  onChange={(e) => setNewExpenseAmount(e.target.value)}
                  style={{ width: '100%', fontWeight: 700, fontSize: '1rem', color: '#b91c1c' }}
                  required
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowAddExpenseModal(false)}
                  disabled={savingExpense}
                  style={{ fontSize: '0.85rem' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingExpense}
                  style={{ fontSize: '0.85rem' }}
                >
                  {savingExpense ? 'Saving...' : 'Save Expense Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: RECORD PARTNER DISBURSEMENT                                        */}
      {/* ========================================================================= */}
      {showAddPaymentForm && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '480px', padding: '1.5rem', background: '#ffffff', borderRadius: '0.75rem', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1)' }}>
            <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a', margin: '0 0 0.5rem 0', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <CreditCard size={20} style={{ color: '#16a34a' }} /> Record Partner Disbursement
            </h3>
            <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0 0 1.25rem 0' }}>
              Record company remittance or reimbursement disbursed to partner against a settlement period
            </p>

            <form onSubmit={handleSavePayment}>
              <div style={{ marginBottom: '1rem' }}>
                <label className="input-label" style={{ fontWeight: 600, fontSize: '0.825rem' }}>Partner</label>
                <input
                  type="text"
                  className="input-field"
                  disabled
                  value={selectedPartner}
                  style={{ width: '100%', background: '#f8fafc', fontWeight: 700 }}
                />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label className="input-label" style={{ fontWeight: 600, fontSize: '0.825rem' }}>
                  Target Settlement Period *
                </label>
                <select
                  className="input-field"
                  value={newPaymentTargetMonth}
                  onChange={(e) => setNewPaymentTargetMonth(e.target.value)}
                  style={{ width: '100%', fontWeight: 600 }}
                  required
                >
                  {availableMonths.map(m => (
                    <option key={m} value={m}>{formatMonthName(m)} ({m})</option>
                  ))}
                </select>
                <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                  This disbursement will be credited toward the selected settlement period.
                </span>
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label className="input-label" style={{ fontWeight: 600, fontSize: '0.825rem' }}>
                  Disbursement Date *
                </label>
                <input
                  type="date"
                  className="input-field"
                  value={newPaymentDate}
                  onChange={(e) => setNewPaymentDate(e.target.value)}
                  style={{ width: '100%', fontWeight: 600 }}
                  required
                />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label className="input-label" style={{ fontWeight: 600, fontSize: '0.825rem' }}>
                  Disbursement Amount (₹) *
                </label>
                <input
                  type="number"
                  step="any"
                  className="input-field"
                  placeholder="0.00"
                  value={newPaymentAmount}
                  onChange={(e) => setNewPaymentAmount(e.target.value)}
                  style={{ width: '100%', fontWeight: 700, fontSize: '1rem', color: '#16a34a' }}
                  required
                />
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label className="input-label" style={{ fontWeight: 600, fontSize: '0.825rem' }}>
                  Payment Mode / Bank Reference / Remarks
                </label>
                <input
                  type="text"
                  className="input-field"
                  placeholder="e.g. NEFT / RTGS, Cheque No, Bank Transfer..."
                  value={newPaymentMode}
                  onChange={(e) => setNewPaymentMode(e.target.value)}
                  style={{ width: '100%' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowAddPaymentForm(false)}
                  disabled={savingPayment}
                  style={{ fontSize: '0.85rem' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingPayment}
                  style={{ fontSize: '0.85rem', background: '#16a34a', borderColor: '#16a34a' }}
                >
                  {savingPayment ? 'Saving...' : 'Save Disbursement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PartnerSheet;
