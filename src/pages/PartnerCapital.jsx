import React, { useState, useEffect, useMemo } from 'react';
import {
  getPartnerCapitalSettings,
  updatePartnerCapitalSettings,
  getPartnerCapitalEntries,
  addPartnerCapitalEntry,
  updatePartnerCapitalEntry,
  deletePartnerCapitalEntry
} from '../lib/api';
import {
  Lock,
  Unlock,
  ShieldCheck,
  Plus,
  Trash2,
  Edit2,
  Download,
  Printer,
  FileText,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Landmark,
  Eye,
  EyeOff,
  X,
  Copy,
  CloudUpload,
  KeyRound,
  User,
  CalendarRange,
  CalendarDays,
  ChevronRight,
  Wrench,
  Search
} from 'lucide-react';
import * as XLSX from 'xlsx';

const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('T')[0].split('-');
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
  return dateStr;
};

const getLastDayOfMonth = (ym) => {
  if (!ym || !ym.includes('-')) return new Date().toISOString().split('T')[0];
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
};

const getNextMonthVal = (ym) => {
  if (!ym || !ym.includes('-')) return '2026-01';
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const formatMonthLabel = (ym) => {
  if (!ym || !ym.includes('-')) return '';
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'short', year: 'numeric' });
};

const formatFullMonthLabel = (ym) => {
  if (!ym || !ym.includes('-')) return '';
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' });
};

const ENTRY_TYPE_META = {
  opening: { label: 'Opening Balance Receivable', short: 'Opening', dir: 'debit', color: '#1e40af', bg: '#eff6ff' },
  investment_due: { label: 'New Machine / Investment Share Due', short: 'Machine / Inv.', dir: 'debit', color: '#0369a1', bg: '#e0f2fe' },
  pnl_profit: { label: 'Monthly P&L Profit Adjusted', short: 'P&L Profit', dir: 'credit', color: '#15803d', bg: '#dcfce7' },
  pnl_loss: { label: 'Monthly P&L Loss Added', short: 'P&L Loss', dir: 'debit', color: '#b91c1c', bg: '#fee2e2' },
  cash_paid: { label: 'Direct Cash / Bank Paid', short: 'Cash / Bank', dir: 'credit', color: '#7c3aed', bg: '#f5f3ff' },
  // Legacy compatibility labels
  machinery_asset: { label: 'Machinery / Asset Share', short: 'Machine / Inv.', dir: 'debit', color: '#0369a1', bg: '#e0f2fe' },
  profit_retained: { label: 'Profit Share Adjusted', short: 'P&L Profit', dir: 'credit', color: '#15803d', bg: '#dcfce7' },
  cash_bank: { label: 'Cash / Bank Paid', short: 'Cash / Bank', dir: 'credit', color: '#7c3aed', bg: '#f5f3ff' }
};

const SUPABASE_SETUP_SQL = `-- Run once in Supabase SQL Editor for Cloud Sync
CREATE TABLE IF NOT EXISTS partner_capital_settings (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  pin_code TEXT NOT NULL DEFAULT '1234',
  partner_a_name TEXT NOT NULL DEFAULT 'ANIL MALIK',
  partner_b_name TEXT NOT NULL DEFAULT 'KARAMBIR GAHALYAN',
  partner_a_ratio NUMERIC NOT NULL DEFAULT 66.6667,
  partner_b_ratio NUMERIC NOT NULL DEFAULT 33.3333,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE partner_capital_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read/write on partner_capital_settings" ON partner_capital_settings;
CREATE POLICY "Allow public read/write on partner_capital_settings" ON partner_capital_settings FOR ALL USING (true) WITH CHECK (true);

INSERT INTO partner_capital_settings (pin_code, partner_a_name, partner_b_name, partner_a_ratio, partner_b_ratio)
SELECT '1234', 'ANIL MALIK', 'KARAMBIR GAHALYAN', 66.6667, 33.3333
WHERE NOT EXISTS (SELECT 1 FROM partner_capital_settings);

CREATE TABLE IF NOT EXISTS partner_capital_entries (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  entry_date DATE NOT NULL,
  partner_name TEXT NOT NULL,
  entry_type TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount NUMERIC NOT NULL DEFAULT 0,
  description TEXT NOT NULL,
  reference_no TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
ALTER TABLE partner_capital_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read/write on partner_capital_entries" ON partner_capital_entries;
CREATE POLICY "Allow public read/write on partner_capital_entries" ON partner_capital_entries FOR ALL USING (true) WITH CHECK (true);`;

const PartnerCapital = () => {
  // PIN Gate
  const [isUnlocked, setIsUnlocked] = useState(
    () => sessionStorage.getItem('dkpt_capital_unlocked') === 'true'
  );
  const [pinInput, setPinInput] = useState('');
  const [showPinText, setShowPinText] = useState(false);
  const [pinError, setPinError] = useState('');

  // Settings & Data
  const [settings, setSettings] = useState({
    id: 'local-default',
    pin_code: '1234',
    partner_a_name: 'ANIL MALIK',
    partner_b_name: 'KARAMBIR GAHALYAN',
    partner_a_ratio: 66.6667,
    partner_b_ratio: 33.3333
  });
  const [selectedPartner, setSelectedPartner] = useState('KARAMBIR GAHALYAN');
  const [entries, setEntries] = useState([]);
  const [isLocalFallback, setIsLocalFallback] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState('');

  // Period Viewing & Passbook Filter / Search
  // 'ALL' = Full Passbook, 'SUMMARY' = Month-by-Month Summary, 'YYYY-MM' = Specific Month Statement
  const [activePeriod, setActivePeriod] = useState('ALL');
  const [filterType, setFilterType] = useState('all'); // 'all' | 'due' | 'pnl' | 'cash'
  const [searchText, setSearchText] = useState('');

  // Modal: Opening Balance
  const [showOpeningModal, setShowOpeningModal] = useState(false);
  const [openDate, setOpenDate] = useState(new Date().toISOString().split('T')[0]);
  const [openAmount, setOpenAmount] = useState('');
  const [openDesc, setOpenDesc] = useState('Opening Capital Investment Share Receivable');
  const [savingOpening, setSavingOpening] = useState(false);

  // Modal: Add New Machine / Investment Share Due (Direct Value — No %)
  const [showMachineModal, setShowMachineModal] = useState(false);
  const [machDate, setMachDate] = useState(new Date().toISOString().split('T')[0]);
  const [machDesc, setMachDesc] = useState('New Machine Investment Share');
  const [machAmount, setMachAmount] = useState('');
  const [machRef, setMachRef] = useState('');
  const [savingMachine, setSavingMachine] = useState(false);

  // Modal: Bulk Past Months Entry (Copy History)
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkRows, setBulkRows] = useState([
    { id: 1, month: '2025-10', type: 'pnl_profit', amount: '', note: '' }
  ]);
  const [savingBulk, setSavingBulk] = useState(false);

  // Modal: Add / Edit Single Entry
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState(null);
  const [formDate, setFormDate] = useState(new Date().toISOString().split('T')[0]);
  const [formType, setFormType] = useState('cash_paid');
  const [formAmount, setFormAmount] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formRef, setFormRef] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);

  // Modal: Change PIN
  const [showPinModal, setShowPinModal] = useState(false);
  const [newPinValue, setNewPinValue] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Step 1 (Egress optimization): Load ONLY lightweight settings while locked
  useEffect(() => {
    loadSettingsOnly();
  }, []);

  // Step 2 (Egress optimization): Fetch entries ONLY after unlocked, and ONLY for selectedPartner
  useEffect(() => {
    if (isUnlocked && selectedPartner) {
      loadEntriesForPartner(selectedPartner);
    }
  }, [isUnlocked, selectedPartner]);

  const loadSettingsOnly = async () => {
    try {
      setLoading(true);
      const cfgRes = await getPartnerCapitalSettings();
      if (cfgRes?.settings) setSettings(cfgRes.settings);
      setIsLocalFallback(Boolean(cfgRes?.isLocalFallback));
    } catch (err) {
      console.error('Failed to load settings:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadEntriesForPartner = async (partnerName) => {
    try {
      setLoading(true);
      const entRes = await getPartnerCapitalEntries(partnerName);
      setEntries(entRes?.entries || []);
      setIsLocalFallback(prev => prev || Boolean(entRes?.isLocalFallback));
    } catch (err) {
      console.error('Failed to load capital entries:', err);
    } finally {
      setLoading(false);
    }
  };

  const hasUnsyncedLocalEntries = useMemo(() => {
    if (isLocalFallback) return false;
    try {
      const local = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
      return Array.isArray(local) && local.length > 0;
    } catch {
      return false;
    }
  }, [isLocalFallback, entries]);

  const handleUnlock = (e) => {
    e.preventDefault();
    if (pinInput.trim() === String(settings.pin_code || '1234')) {
      sessionStorage.setItem('dkpt_capital_unlocked', 'true');
      setIsUnlocked(true);
      setPinError('');
      setPinInput('');
    } else {
      setPinError('Incorrect PIN. Please verify and try again.');
    }
  };

  const handleLockSheet = () => {
    sessionStorage.removeItem('dkpt_capital_unlocked');
    setIsUnlocked(false);
    setEntries([]);
    setPinInput('');
    setPinError('');
  };

  const handleSyncLocalToCloud = async () => {
    try {
      const local = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
      if (!local.length) return;
      if (!window.confirm(`Upload ${local.length} local entries to Supabase Cloud?`)) return;
      setLoading(true);
      await addPartnerCapitalEntry(local, false);
      localStorage.removeItem('dkpt_partner_capital_entries');
      await loadEntriesForPartner(selectedPartner);
      setStatusMsg('Local entries synced permanently to Supabase Cloud.');
      setTimeout(() => setStatusMsg(''), 4000);
    } catch (err) {
      alert('Sync failed: ' + (err.message || 'Error'));
    } finally {
      setLoading(false);
    }
  };

  const handleCopySql = () => {
    navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
    setStatusMsg('SQL copied! Paste & Run in Supabase Dashboard -> SQL Editor, then click Refresh.');
    setTimeout(() => setStatusMsg(''), 6000);
  };

  // Compute full chronological Passbook + rich MD card breakdowns
  const { passbookRows, summary } = useMemo(() => {
    const sorted = [...entries].sort((a, b) => {
      const cmp = String(a.entry_date).localeCompare(String(b.entry_date));
      if (cmp !== 0) return cmp;
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });

    let runningBalance = 0;
    let totalDue = 0;
    let totalAdjusted = 0;

    let openingTotal = 0;
    let machineAddedTotal = 0;
    let lossAddedTotal = 0;
    let pnlProfitAdjustedTotal = 0;
    let cashPaidTotal = 0;
    let adjustedCount = 0;

    const rows = sorted.map((row) => {
      const amt = Number(row.amount) || 0;
      const isDue = row.direction === 'debit';
      if (isDue) {
        totalDue += amt;
        runningBalance += amt;
        if (row.entry_type === 'opening') openingTotal += amt;
        else if (row.entry_type === 'pnl_loss') lossAddedTotal += amt;
        else machineAddedTotal += amt;
      } else {
        totalAdjusted += amt;
        runningBalance -= amt;
        adjustedCount += 1;
        if (row.entry_type === 'cash_paid' || row.entry_type === 'cash_bank') cashPaidTotal += amt;
        else pnlProfitAdjustedTotal += amt;
      }
      return { ...row, amount: amt, isDue, runningBalance };
    });

    const remainingBalance = totalDue - totalAdjusted;
    const progressPct = totalDue > 0
      ? Math.min(100, Math.max(0, (totalAdjusted / totalDue) * 100))
      : (totalAdjusted > 0 ? 100 : 0);

    const avgRecovery = adjustedCount > 0 ? totalAdjusted / adjustedCount : 0;
    const estMonthsLeft = avgRecovery > 0 && remainingBalance > 0
      ? Math.ceil(remainingBalance / avgRecovery)
      : 0;

    return {
      passbookRows: rows,
      summary: {
        totalDue,
        totalAdjusted,
        remainingBalance,
        progressPct,
        openingTotal,
        machineAddedTotal,
        lossAddedTotal,
        pnlProfitAdjustedTotal,
        cashPaidTotal,
        avgRecovery,
        estMonthsLeft
      }
    };
  }, [entries]);

  // Distinct months + chronological Month-by-Month Summary (0 extra DB queries)
  const { availableMonths, monthlySummaries, activeMonthData } = useMemo(() => {
    const mSet = new Set();
    passbookRows.forEach((r) => {
      if (r.entry_date) mSet.add(String(r.entry_date).slice(0, 7));
    });
    const now = new Date();
    mSet.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    if (activePeriod !== 'ALL' && activePeriod !== 'SUMMARY' && activePeriod.includes('-')) {
      mSet.add(activePeriod);
    }

    const ascMonths = Array.from(mSet).sort(); // oldest -> newest
    const descMonths = [...ascMonths].reverse();

    let runningBf = 0;
    const ascSummaries = ascMonths.map((ym) => {
      const mRows = passbookRows.filter(r => r.entry_date && r.entry_date.startsWith(ym));
      const openingBf = runningBf;
      let addedDue = 0;
      let adjusted = 0;
      mRows.forEach(r => {
        if (r.isDue) addedDue += r.amount;
        else adjusted += r.amount;
      });
      const closingBalance = openingBf + addedDue - adjusted;
      runningBf = closingBalance;

      return {
        month: ym,
        label: formatFullMonthLabel(ym),
        shortLabel: formatMonthLabel(ym),
        openingBf,
        addedDue,
        adjusted,
        closingBalance,
        count: mRows.length
      };
    });

    let selectedData = null;
    if (activePeriod !== 'ALL' && activePeriod !== 'SUMMARY' && activePeriod.includes('-')) {
      let openBf = 0;
      let mAdded = 0;
      let mAdj = 0;
      const mRows = [];
      passbookRows.forEach((r) => {
        const rm = String(r.entry_date || '').slice(0, 7);
        if (rm < activePeriod) {
          openBf += r.isDue ? r.amount : -r.amount;
        } else if (rm === activePeriod) {
          mRows.push(r);
          if (r.isDue) mAdded += r.amount;
          else mAdj += r.amount;
        }
      });
      selectedData = {
        month: activePeriod,
        label: formatFullMonthLabel(activePeriod),
        shortLabel: formatMonthLabel(activePeriod),
        openingBf: openBf,
        addedDue: mAdded,
        adjusted: mAdj,
        closingBalance: openBf + mAdded - mAdj,
        rows: mRows
      };
    }

    return {
      availableMonths: descMonths,
      monthlySummaries: [...ascSummaries].reverse(),
      activeMonthData: selectedData
    };
  }, [passbookRows, activePeriod]);

  // Filtered rows for display (respects ALL vs specific YYYY-MM month)
  const filteredRows = useMemo(() => {
    const baseList = activeMonthData ? activeMonthData.rows : passbookRows;
    return baseList.filter((row) => {
      if (filterType === 'due' && !row.isDue) return false;
      if (filterType === 'pnl' && row.entry_type !== 'pnl_profit' && row.entry_type !== 'pnl_loss' && row.entry_type !== 'profit_retained') {
        return false;
      }
      if (filterType === 'cash' && row.entry_type !== 'cash_paid' && row.entry_type !== 'cash_bank') {
        return false;
      }
      if (searchText.trim()) {
        const q = searchText.toLowerCase();
        return (
          (row.description && row.description.toLowerCase().includes(q)) ||
          (row.reference_no && row.reference_no.toLowerCase().includes(q)) ||
          String(row.amount).includes(q)
        );
      }
      return true;
    });
  }, [passbookRows, activeMonthData, filterType, searchText]);

  // 1. Opening Balance Save
  const handleOpenOpeningModal = () => {
    const existing = entries.find(e => e.entry_type === 'opening');
    setOpenDate(existing?.entry_date || new Date().toISOString().split('T')[0]);
    setOpenAmount(existing ? String(existing.amount) : '');
    setOpenDesc(existing?.description || 'Opening Capital Investment Share Receivable');
    setShowOpeningModal(true);
  };

  const handleSaveOpening = async (e) => {
    e.preventDefault();
    const numeric = Number(openAmount) || 0;
    if (numeric <= 0) {
      alert('Please enter a valid Opening Balance amount.');
      return;
    }

    try {
      setSavingOpening(true);
      const existing = entries.find(row => row.entry_type === 'opening');

      if (existing) {
        const updated = await updatePartnerCapitalEntry(
          existing.id,
          {
            entry_date: openDate,
            partner_name: selectedPartner,
            entry_type: 'opening',
            direction: 'debit',
            amount: numeric,
            description: openDesc.trim() || 'Opening Capital Investment Share Receivable',
            reference_no: 'OPENING'
          },
          isLocalFallback
        );
        setEntries(prev => prev.map(r => (r.id === existing.id ? updated : r)));
      } else {
        const created = await addPartnerCapitalEntry(
          {
            entry_date: openDate,
            partner_name: selectedPartner,
            entry_type: 'opening',
            direction: 'debit',
            amount: numeric,
            description: openDesc.trim() || 'Opening Capital Investment Share Receivable',
            reference_no: 'OPENING'
          },
          isLocalFallback
        );
        setEntries(prev => [...prev, ...(created || [])]);
      }

      setShowOpeningModal(false);
      setStatusMsg('Opening Capital Balance saved.');
      setTimeout(() => setStatusMsg(''), 3500);
    } catch (err) {
      alert('Failed to save opening balance: ' + (err.message || 'Error'));
    } finally {
      setSavingOpening(false);
    }
  };

  // 2. Add New Machine / Investment Share Due (Direct Receivable Amount — No %)
  const handleOpenMachineModal = () => {
    setMachDate(new Date().toISOString().split('T')[0]);
    setMachDesc('New Machine Investment Share');
    setMachAmount('');
    setMachRef('');
    setShowMachineModal(true);
  };

  const handleSaveMachineInvestment = async (e) => {
    e.preventDefault();
    const amt = Number(machAmount) || 0;
    if (amt <= 0) {
      alert(`Please enter ${selectedPartner}'s payable share amount.`);
      return;
    }
    if (!machDesc.trim()) {
      alert('Please enter machine or investment description.');
      return;
    }

    try {
      setSavingMachine(true);
      const created = await addPartnerCapitalEntry(
        {
          entry_date: machDate,
          partner_name: selectedPartner,
          entry_type: 'investment_due',
          direction: 'debit',
          amount: amt,
          description: machDesc.trim(),
          reference_no: machRef.trim() || null
        },
        isLocalFallback
      );
      setEntries(prev => [...prev, ...(created || [])]);
      setShowMachineModal(false);
      setStatusMsg(`Added ₹ ${amt.toLocaleString('en-IN')} (${machDesc.trim()}) to ${selectedPartner}'s Receivable.`);
      setTimeout(() => setStatusMsg(''), 4000);
    } catch (err) {
      alert('Failed to add machine/investment entry: ' + (err.message || 'Error'));
    } finally {
      setSavingMachine(false);
    }
  };

  // 3. Bulk Past Months Copy History Handlers
  const handleOpenBulkModal = () => {
    setBulkRows([
      { id: Date.now(), month: '2025-10', type: 'pnl_profit', amount: '', note: '' },
      { id: Date.now() + 1, month: '2025-11', type: 'pnl_profit', amount: '', note: '' },
      { id: Date.now() + 2, month: '2025-12', type: 'pnl_profit', amount: '', note: '' }
    ]);
    setShowBulkModal(true);
  };

  const handleAddBulkNextMonthRow = () => {
    const last = bulkRows[bulkRows.length - 1];
    const nextMonth = last ? getNextMonthVal(last.month) : '2026-01';
    setBulkRows([
      ...bulkRows,
      { id: Date.now() + Math.random(), month: nextMonth, type: 'pnl_profit', amount: '', note: '' }
    ]);
  };

  const handleBulkRowChange = (id, field, value) => {
    setBulkRows(prev => prev.map(r => (r.id === id ? { ...r, [field]: value } : r)));
  };

  const handleRemoveBulkRow = (id) => {
    if (bulkRows.length === 1) return;
    setBulkRows(prev => prev.filter(r => r.id !== id));
  };

  const bulkSummary = useMemo(() => {
    let addDue = 0;
    let deductAdj = 0;
    let validCount = 0;
    bulkRows.forEach(r => {
      const amt = Number(r.amount) || 0;
      if (amt > 0 && r.month) {
        validCount += 1;
        if (r.type === 'pnl_loss' || r.type === 'investment_due') addDue += amt;
        else deductAdj += amt;
      }
    });
    return { validCount, addDue, deductAdj, netChange: addDue - deductAdj };
  }, [bulkRows]);

  const handleSaveBulkPastMonths = async (e) => {
    e.preventDefault();
    const valid = bulkRows.filter(r => Number(r.amount) > 0 && r.month);
    if (valid.length === 0) {
      alert('Please enter an amount for at least one month.');
      return;
    }

    // Duplicate protection check against existing entries
    const duplicates = valid.filter(r => {
      const refTag = `COPY_${r.month}_${r.type}`;
      return entries.some(ex => ex.reference_no === refTag);
    });
    if (duplicates.length > 0) {
      const dupLabels = duplicates.map(d => `${formatMonthLabel(d.month)} (${ENTRY_TYPE_META[d.type]?.short})`).join(', ');
      if (!window.confirm(`Warning: Similar past-month entries already exist for: ${dupLabels}.\n\nDo you still want to save these rows?`)) {
        return;
      }
    }

    const payloads = valid.map(r => {
      const mLabel = formatMonthLabel(r.month);
      const defaultDesc =
        r.type === 'pnl_profit'
          ? `${mLabel} P&L Profit Adjusted (Copy Ledger)`
          : (r.type === 'pnl_loss'
              ? `${mLabel} P&L Loss Added (Copy Ledger)`
              : (r.type === 'cash_paid'
                  ? `${mLabel} Cash / Bank Paid (Copy Ledger)`
                  : `${mLabel} New Investment Share (Copy Ledger)`));

      return {
        entry_date: getLastDayOfMonth(r.month),
        partner_name: selectedPartner,
        entry_type: r.type,
        direction: ENTRY_TYPE_META[r.type]?.dir || 'credit',
        amount: Number(r.amount),
        description: r.note.trim() ? `${mLabel} — ${r.note.trim()}` : defaultDesc,
        reference_no: `COPY_${r.month}_${r.type}`
      };
    });

    try {
      setSavingBulk(true);
      // 1 single batch insert call (minimal Supabase egress)
      const created = await addPartnerCapitalEntry(payloads, isLocalFallback);
      setEntries(prev => [...prev, ...(created || [])]);
      setShowBulkModal(false);
      setStatusMsg(`Saved ${payloads.length} past month entry/entries to ${selectedPartner}'s Passbook.`);
      setTimeout(() => setStatusMsg(''), 4500);
    } catch (err) {
      alert('Failed to save bulk past months: ' + (err.message || 'Error'));
    } finally {
      setSavingBulk(false);
    }
  };

  // 4. Add / Edit Single Entry
  const openAddEntryModal = () => {
    setEditingEntryId(null);
    setFormDate(new Date().toISOString().split('T')[0]);
    setFormType('cash_paid');
    setFormAmount('');
    setFormDesc('');
    setFormRef('');
    setShowEntryModal(true);
  };

  const openEditEntryModal = (row) => {
    setEditingEntryId(row.id);
    setFormDate(row.entry_date);
    setFormType(row.entry_type);
    setFormAmount(String(row.amount));
    setFormDesc(row.description);
    setFormRef(row.reference_no || '');
    setShowEntryModal(true);
  };

  const handleSaveEntry = async (e) => {
    e.preventDefault();
    if (!formAmount || Number(formAmount) <= 0) {
      alert('Please enter a valid positive amount.');
      return;
    }
    if (!formDesc.trim()) {
      alert('Please enter description / particulars.');
      return;
    }

    const direction = ENTRY_TYPE_META[formType]?.dir || 'credit';
    const payload = {
      entry_date: formDate,
      partner_name: selectedPartner,
      entry_type: formType,
      direction,
      amount: Number(formAmount),
      description: formDesc.trim(),
      reference_no: formRef.trim() || null
    };

    try {
      setSavingEntry(true);
      if (editingEntryId) {
        const updated = await updatePartnerCapitalEntry(editingEntryId, payload, isLocalFallback);
        setEntries(prev => prev.map(r => (r.id === editingEntryId ? updated : r)));
      } else {
        const created = await addPartnerCapitalEntry(payload, isLocalFallback);
        setEntries(prev => [...prev, ...(created || [])]);
      }
      setShowEntryModal(false);
    } catch (err) {
      alert('Failed to save entry: ' + (err.message || 'Error'));
    } finally {
      setSavingEntry(false);
    }
  };

  const handleDeleteEntry = async (row) => {
    if (!window.confirm(
      `Delete this entry?\n\nDate: ${formatDate(row.entry_date)}\nParticulars: ${row.description}\nAmount: ₹ ${row.amount.toLocaleString('en-IN')}`
    )) {
      return;
    }
    try {
      await deletePartnerCapitalEntry(row.id, isLocalFallback);
      setEntries(prev => prev.filter(r => r.id !== row.id));
    } catch (err) {
      alert('Failed to delete entry: ' + (err.message || 'Error'));
    }
  };

  // Save Changed PIN
  const handleSaveNewPin = async (e) => {
    e.preventDefault();
    const clean = newPinValue.trim();
    if (clean.length < 4 || clean.length > 6) {
      alert('PIN must be 4 to 6 digits.');
      return;
    }
    try {
      setSavingPin(true);
      const updated = await updatePartnerCapitalSettings(
        { ...settings, pin_code: clean },
        isLocalFallback
      );
      setSettings(updated);
      setShowPinModal(false);
      setNewPinValue('');
      setStatusMsg('Security PIN updated successfully.');
      setTimeout(() => setStatusMsg(''), 3500);
    } catch (err) {
      alert('Failed to update PIN: ' + (err.message || 'Error'));
    } finally {
      setSavingPin(false);
    }
  };

  // Excel Export (Respects Active Period: All Months, Summary, or Selected Month)
  const exportToExcel = () => {
    const safePartner = selectedPartner.replace(/\s+/g, '_');

    if (activePeriod === 'SUMMARY') {
      const wsData = [
        ['DKPT EXPORTS PVT LTD'],
        [`Partner Capital Month-by-Month Summary - ${selectedPartner}`],
        [`Generated On: ${new Date().toLocaleDateString('en-IN')} ${new Date().toLocaleTimeString('en-IN')}`],
        [],
        ['Settlement Period', 'Opening Balance B/F (₹)', 'Added Due (+ ₹)', 'Adjusted / Paid (- ₹)', 'Closing Balance Due (₹)', 'Entries']
      ];
      monthlySummaries.forEach((ms) => {
        wsData.push([ms.label, ms.openingBf, ms.addedDue, ms.adjusted, ms.closingBalance, ms.count]);
      });
      wsData.push([]);
      wsData.push(['Overall Totals', 0, summary.totalDue, summary.totalAdjusted, summary.remainingBalance, passbookRows.length]);
      wsData.push([]);
      wsData.push([`Partner: ${selectedPartner}`, '', '', 'Authorized Signatory: RAJIV PAL (For DKPT EXPORTS PVT LTD)']);

      const ws = XLSX.utils.aoa_to_sheet(wsData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Monthly Summary');
      XLSX.writeFile(wb, `DKPT_EXPORTS_${safePartner}_Capital_Monthly_Summary.xlsx`);
      return;
    }

    const periodTitle = activeMonthData ? activeMonthData.label : 'All Months (Full Passbook)';
    const wsData = [
      ['DKPT EXPORTS PVT LTD'],
      [`Partner Capital Account Statement - ${selectedPartner}`],
      [`Period: ${periodTitle}`],
      [`Generated On: ${new Date().toLocaleDateString('en-IN')} ${new Date().toLocaleTimeString('en-IN')}`],
      [],
      ...(activeMonthData
        ? [
            ['Opening Balance B/F (₹)', activeMonthData.openingBf],
            [`Added Due in ${activeMonthData.shortLabel} (₹)`, activeMonthData.addedDue],
            [`Adjusted / Paid in ${activeMonthData.shortLabel} (₹)`, activeMonthData.adjusted],
            [`Closing Balance Receivable (₹)`, activeMonthData.closingBalance]
          ]
        : [
            ['Total Investment Share Due (₹)', summary.totalDue],
            ['Total Adjusted via P&L & Cash (₹)', summary.totalAdjusted],
            ['Net Balance Still Receivable (₹)', summary.remainingBalance]
          ]),
      [],
      ['Date', 'Category', 'Particulars / Period', 'Ref', 'Receivable (+ ₹)', 'Adjusted / Paid (- ₹)', 'Remaining Balance (₹)']
    ];

    if (activeMonthData) {
      wsData.push([
        `01-${activeMonthData.month.slice(5, 7)}-${activeMonthData.month.slice(0, 4)}`,
        'B/F',
        `Opening Balance Brought Forward (Prior Months)`,
        '-',
        0,
        0,
        activeMonthData.openingBf
      ]);
    }

    const exportList = activeMonthData ? activeMonthData.rows : passbookRows;
    exportList.forEach((row) => {
      wsData.push([
        formatDate(row.entry_date),
        ENTRY_TYPE_META[row.entry_type]?.short || row.entry_type,
        row.description,
        row.reference_no || '-',
        row.isDue ? row.amount : 0,
        !row.isDue ? row.amount : 0,
        row.runningBalance
      ]);
    });

    wsData.push([]);
    wsData.push([`Partner: ${selectedPartner}`, '', '', 'Authorized Signatory: RAJIV PAL (For DKPT EXPORTS PVT LTD)']);

    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Partner Capital');
    const suffix = activeMonthData ? activeMonthData.month : 'Full_Passbook';
    XLSX.writeFile(wb, `DKPT_EXPORTS_${safePartner}_Capital_${suffix}.xlsx`);
  };

  const handlePrintOrPDF = () => {
    const orig = document.title;
    const safePartner = selectedPartner.replace(/\s+/g, '_');
    const suffix = activeMonthData ? activeMonthData.month : (activePeriod === 'SUMMARY' ? 'Monthly_Summary' : 'Full_Passbook');
    document.title = `DKPT_EXPORTS_${safePartner}_Capital_${suffix}`;
    window.print();
    setTimeout(() => { document.title = orig; }, 1500);
  };

  // ===========================================================================
  // PIN LOCK SCREEN GATE
  // ===========================================================================
  if (!isUnlocked) {
    return (
      <div style={{ minHeight: '78vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem' }}>
        <div className="glass-card" style={{ width: '100%', maxWidth: '410px', padding: '2rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '1rem', boxShadow: '0 20px 25px -5px rgba(15, 23, 42, 0.1)', textAlign: 'center' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '16px', background: 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem auto' }}>
            <Lock size={28} />
          </div>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', margin: '0 0 0.35rem 0' }}>
            Partner Capital Account
          </h1>
          <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '0 0 1.25rem 0' }}>
            <strong>DKPT EXPORTS PVT LTD</strong> — Restricted Owner & MD Statement. Enter PIN to view Capital Passbook.
          </p>

          <form onSubmit={handleUnlock}>
            <div style={{ position: 'relative', marginBottom: '0.85rem' }}>
              <input
                type={showPinText ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={6}
                autoFocus
                placeholder="Enter 4–6 digit PIN"
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  setPinError('');
                }}
                className="input-field"
                style={{
                  width: '100%',
                  textAlign: 'center',
                  fontSize: '1.25rem',
                  letterSpacing: '0.35em',
                  fontWeight: 800,
                  padding: '0.7rem 2.5rem 0.7rem 1rem',
                  marginBottom: 0
                }}
                required
              />
              <button
                type="button"
                onClick={() => setShowPinText(!showPinText)}
                style={{ position: 'absolute', right: '0.75rem', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                {showPinText ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            {pinError && (
              <div style={{ color: '#dc2626', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.75rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem' }}>
                <AlertCircle size={14} /> {pinError}
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading}
              style={{ width: '100%', padding: '0.65rem', fontSize: '0.95rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem' }}
            >
              <Unlock size={17} /> {loading ? 'Verifying...' : 'Unlock Sheet'}
            </button>
          </form>

          <p style={{ fontSize: '0.74rem', color: '#94a3b8', marginTop: '1rem', marginBottom: 0 }}>
            Default initial PIN: <strong>1234</strong>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="partner-sheet-container" style={{ maxWidth: '1220px', margin: '0 auto', paddingBottom: '3rem' }}>
      {/* Print Letterhead */}
      <div className="print-only" style={{ marginBottom: '0.9rem', borderBottom: '2px solid #0f172a', paddingBottom: '0.45rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1 style={{ fontSize: '1.35rem', fontWeight: 900, color: '#0f172a', margin: 0 }}>DKPT EXPORTS PVT LTD</h1>
            <h2 style={{ fontSize: '0.95rem', fontWeight: 700, color: '#334155', margin: '0.15rem 0 0 0', textTransform: 'uppercase' }}>
              Partner Capital Account Statement
            </h2>
            <p style={{ fontSize: '0.82rem', color: '#475569', margin: '0.2rem 0 0 0' }}>
              Partner: <strong>{selectedPartner}</strong> &nbsp;|&nbsp; Period: <strong>{activeMonthData ? activeMonthData.label : (activePeriod === 'SUMMARY' ? 'Month-by-Month Summary' : 'Full Passbook (All Months)')}</strong>
            </p>
          </div>
          <div style={{ textAlign: 'right', fontSize: '0.76rem', color: '#64748b' }}>
            <p style={{ margin: 0 }}><strong>Date:</strong> {new Date().toLocaleDateString('en-IN')}</p>
            <p style={{ margin: '0.12rem 0 0 0' }}><strong>Status:</strong> Confidential Statement</p>
          </div>
        </div>
      </div>

      {/* Top Action Bar */}
      <div className="glass-card no-print" style={{ marginBottom: '1rem', padding: '1rem 1.25rem', background: '#ffffff', border: '1px solid #e2e8f0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'linear-gradient(135deg, #0f172a 0%, #1e40af 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
              <ShieldCheck size={22} />
            </div>
            <div>
              <h1 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                Partner Capital Passbook
              </h1>
              <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '0.12rem 0 0 0' }}>
                DKPT EXPORTS PVT LTD — Capital receivable, machine additions, copy history & P&L adjustments
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', background: '#f8fafc', padding: '0.3rem 0.65rem', borderRadius: '0.45rem', border: '1px solid #cbd5e1' }}>
              <User size={15} style={{ color: '#2563eb' }} />
              <select
                value={selectedPartner}
                onChange={(e) => setSelectedPartner(e.target.value)}
                style={{ border: 'none', background: 'transparent', fontWeight: 700, fontSize: '0.85rem', color: '#1e3a8a', cursor: 'pointer', outline: 'none' }}
              >
                <option value="KARAMBIR GAHALYAN">KARAMBIR GAHALYAN</option>
                <option value="ANIL MALIK">ANIL MALIK</option>
              </select>
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleOpenOpeningModal}
              style={{ fontSize: '0.76rem', padding: '0.36rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem', color: '#1e40af', fontWeight: 700 }}
            >
              <Landmark size={14} /> Set Opening
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleOpenMachineModal}
              style={{ fontSize: '0.76rem', padding: '0.36rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem', color: '#0369a1', borderColor: '#bae6fd', background: '#f0f9ff', fontWeight: 700 }}
            >
              <Wrench size={14} /> + New Machine / Inv.
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleOpenBulkModal}
              style={{ fontSize: '0.76rem', padding: '0.36rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem', color: '#6d28d9', borderColor: '#ddd6fe', background: '#f5f3ff', fontWeight: 700 }}
            >
              <CalendarRange size={14} /> + Past Months Bulk
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={openAddEntryModal}
              style={{ fontSize: '0.76rem', padding: '0.36rem 0.7rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
            >
              <Plus size={14} /> Add Entry
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={exportToExcel}
              style={{ fontSize: '0.76rem', padding: '0.36rem 0.55rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
              title="Export Excel"
            >
              <Download size={14} style={{ color: '#16a34a' }} />
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePrintOrPDF}
              style={{ fontSize: '0.76rem', padding: '0.36rem 0.55rem', display: 'flex', alignItems: 'center', gap: '0.25rem', color: '#dc2626', borderColor: '#fca5a5' }}
              title="Save as PDF"
            >
              <FileText size={14} style={{ color: '#dc2626' }} />
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePrintOrPDF}
              style={{ fontSize: '0.76rem', padding: '0.36rem 0.55rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
              title="Print Statement"
            >
              <Printer size={14} />
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => { setNewPinValue(''); setShowPinModal(true); }}
              style={{ fontSize: '0.76rem', padding: '0.36rem 0.55rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
              title="Change Security PIN"
            >
              <KeyRound size={14} />
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => loadEntriesForPartner(selectedPartner)}
              style={{ fontSize: '0.76rem', padding: '0.36rem 0.55rem' }}
              title="Refresh"
            >
              <RotateCcw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleLockSheet}
              style={{ fontSize: '0.76rem', padding: '0.36rem 0.55rem', display: 'flex', alignItems: 'center', gap: '0.25rem', color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }}
              title="Lock Sheet"
            >
              <Lock size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Setup / Sync / Status Alerts */}
      {isLocalFallback && (
        <div className="no-print" style={{ padding: '0.7rem 1rem', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '0.5rem', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', fontSize: '0.82rem', color: '#92400e' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <AlertCircle size={17} style={{ flexShrink: 0, color: '#d97706' }} />
            <span>
              <strong>Local Preview Mode:</strong> Data is saved in browser storage. Run 1-time SQL in Supabase Dashboard to enable permanent Cloud Sync.
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleCopySql}
            style={{ fontSize: '0.76rem', padding: '0.3rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: 700, background: '#ffffff' }}
          >
            <Copy size={13} /> Copy Supabase SQL
          </button>
        </div>
      )}

      {hasUnsyncedLocalEntries && (
        <div className="no-print" style={{ padding: '0.7rem 1rem', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '0.5rem', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', fontSize: '0.82rem', color: '#1e40af' }}>
          <span>Cloud tables ready! Upload local preview entries to Supabase Cloud?</span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSyncLocalToCloud}
            style={{ fontSize: '0.76rem', padding: '0.3rem 0.7rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
          >
            <CloudUpload size={14} /> Sync to Cloud
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="no-print" style={{ padding: '0.65rem 1rem', background: '#dcfce7', border: '1px solid #86efac', borderRadius: '0.5rem', marginBottom: '1rem', fontSize: '0.82rem', color: '#166534', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <CheckCircle2 size={16} /> <span>{statusMsg}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1-CLICK MONTH-WISE VIEW & PASSBOOK SWITCHER BAR                           */}
      {/* ========================================================================= */}
      <div className="glass-card no-print" style={{ marginBottom: '1.15rem', padding: '0.65rem 1rem', background: '#ffffff', border: '1px solid #cbd5e1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', display: 'flex', alignItems: 'center', gap: '0.3rem', marginRight: '0.15rem' }}>
            <CalendarDays size={15} style={{ color: '#2563eb' }} /> View:
          </span>
          <button
            type="button"
            onClick={() => setActivePeriod('ALL')}
            style={{
              fontSize: '0.75rem',
              padding: '0.28rem 0.65rem',
              borderRadius: '0.38rem',
              fontWeight: 700,
              cursor: 'pointer',
              border: activePeriod === 'ALL' ? '1px solid #1e40af' : '1px solid #cbd5e1',
              background: activePeriod === 'ALL' ? '#1e40af' : '#f8fafc',
              color: activePeriod === 'ALL' ? '#ffffff' : '#334155'
            }}
          >
            Full Passbook
          </button>
          <button
            type="button"
            onClick={() => setActivePeriod('SUMMARY')}
            style={{
              fontSize: '0.75rem',
              padding: '0.28rem 0.65rem',
              borderRadius: '0.38rem',
              fontWeight: 700,
              cursor: 'pointer',
              border: activePeriod === 'SUMMARY' ? '1px solid #6d28d9' : '1px solid #cbd5e1',
              background: activePeriod === 'SUMMARY' ? '#6d28d9' : '#f5f3ff',
              color: activePeriod === 'SUMMARY' ? '#ffffff' : '#5b21b6'
            }}
          >
            Month-by-Month Summary
          </button>
          {availableMonths.map(m => {
            const isActive = activePeriod === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setActivePeriod(m)}
                style={{
                  fontSize: '0.75rem',
                  padding: '0.28rem 0.65rem',
                  borderRadius: '0.38rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: isActive ? '1px solid #2563eb' : '1px solid #cbd5e1',
                  background: isActive ? '#2563eb' : '#ffffff',
                  color: isActive ? '#ffffff' : '#334155'
                }}
              >
                {formatMonthLabel(m)}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <label style={{ fontSize: '0.74rem', fontWeight: 600, color: '#64748b' }}>Jump to Month:</label>
          <input
            type="month"
            value={activePeriod !== 'ALL' && activePeriod !== 'SUMMARY' ? activePeriod : ''}
            onChange={(e) => setActivePeriod(e.target.value || 'ALL')}
            style={{ fontSize: '0.75rem', padding: '0.24rem 0.45rem', borderRadius: '0.35rem', border: '1px solid #cbd5e1', fontWeight: 700, color: '#1e3a8a' }}
          />
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3 SIMPLE SUMMARY CARDS (CONTEXT-AWARE: OVERALL OR SELECTED MONTH)         */}
      {/* ========================================================================= */}
      {activeMonthData ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
          <div className="glass-card" style={{ padding: '1.15rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              1. Opening Balance B/F ({activeMonthData.shortLabel})
            </span>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#1e3a8a', marginTop: '0.3rem' }}>
              ₹ {activeMonthData.openingBf.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </div>
            <div style={{ fontSize: '0.73rem', color: '#475569', marginTop: '0.35rem' }}>
              Added Due in {activeMonthData.shortLabel}: <strong style={{ color: '#b91c1c' }}>+ ₹ {activeMonthData.addedDue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong>
            </div>
          </div>

          <div className="glass-card" style={{ padding: '1.15rem', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '0.75rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>
              2. Adjusted in {activeMonthData.label}
            </span>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#15803d', marginTop: '0.3rem' }}>
              ₹ {activeMonthData.adjusted.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </div>
            <p style={{ fontSize: '0.73rem', color: '#166534', margin: '0.35rem 0 0 0' }}>
              P&L Profit / Cash credited during {activeMonthData.shortLabel}
            </p>
          </div>

          <div
            className="glass-card"
            style={{
              padding: '1.15rem',
              background: activeMonthData.closingBalance > 0 ? '#fff1f2' : '#f0fdf4',
              border: `2px solid ${activeMonthData.closingBalance > 0 ? '#f43f5e' : '#22c55e'}`,
              borderRadius: '0.75rem'
            }}
          >
            <span style={{ fontSize: '0.75rem', fontWeight: 800, color: activeMonthData.closingBalance > 0 ? '#e11d48' : '#15803d', textTransform: 'uppercase' }}>
              3. Month Closing Balance ({activeMonthData.shortLabel})
            </span>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: activeMonthData.closingBalance > 0 ? '#e11d48' : '#15803d', marginTop: '0.3rem' }}>
              ₹ {Math.abs(activeMonthData.closingBalance).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </div>
            <p style={{ fontSize: '0.73rem', color: '#475569', margin: '0.35rem 0 0 0' }}>
              Opening B/F + Added − Adjusted in {activeMonthData.shortLabel}
            </p>
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
          {/* Card 1 */}
          <div className="glass-card" style={{ padding: '1.15rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              1. Total Investment Share Due
            </span>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#1e3a8a', marginTop: '0.3rem' }}>
              ₹ {summary.totalDue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </div>
            <div style={{ fontSize: '0.73rem', color: '#475569', marginTop: '0.35rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span>Opening: <strong>₹{summary.openingTotal.toLocaleString('en-IN')}</strong></span>
              <span>| Machines: <strong>₹{summary.machineAddedTotal.toLocaleString('en-IN')}</strong></span>
              {summary.lossAddedTotal > 0 && (
                <span style={{ color: '#b91c1c' }}>| Loss: <strong>₹{summary.lossAddedTotal.toLocaleString('en-IN')}</strong></span>
              )}
            </div>
          </div>

          {/* Card 2 */}
          <div className="glass-card" style={{ padding: '1.15rem', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '0.75rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>
              2. Total Adjusted (P&L Profit + Cash)
            </span>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#15803d', marginTop: '0.3rem' }}>
              ₹ {summary.totalAdjusted.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </div>
            <div style={{ fontSize: '0.73rem', color: '#166534', marginTop: '0.35rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span>P&L Profit: <strong>₹{summary.pnlProfitAdjustedTotal.toLocaleString('en-IN')}</strong></span>
              <span>| Cash Paid: <strong>₹{summary.cashPaidTotal.toLocaleString('en-IN')}</strong></span>
            </div>
          </div>

          {/* Card 3 */}
          <div
            className="glass-card"
            style={{
              padding: '1.15rem',
              background: summary.remainingBalance > 0 ? '#fff1f2' : '#f0fdf4',
              border: `2px solid ${summary.remainingBalance > 0 ? '#f43f5e' : '#22c55e'}`,
              borderRadius: '0.75rem'
            }}
          >
            <span style={{ fontSize: '0.75rem', fontWeight: 800, color: summary.remainingBalance > 0 ? '#e11d48' : '#15803d', textTransform: 'uppercase' }}>
              {summary.remainingBalance > 0
                ? '3. Balance Still Receivable (Due)'
                : (summary.remainingBalance === 0 ? '3. Fully Settled (Nil Balance)' : '3. Excess Recovered / Credit')}
            </span>
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: summary.remainingBalance > 0 ? '#e11d48' : '#15803d', marginTop: '0.3rem' }}>
              ₹ {Math.abs(summary.remainingBalance).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </div>
            <div style={{ marginTop: '0.4rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '0.2rem' }}>
                <span>Recovery: {summary.progressPct.toFixed(1)}%</span>
                {summary.estMonthsLeft > 0 && (
                  <span style={{ color: '#1e40af' }}>~{summary.estMonthsLeft} mo left @ avg ₹{Math.round(summary.avgRecovery).toLocaleString('en-IN')}</span>
                )}
              </div>
              <div style={{ width: '100%', height: '7px', background: '#e2e8f0', borderRadius: '1rem', overflow: 'hidden' }}>
                <div style={{ width: `${summary.progressPct}%`, height: '100%', background: summary.remainingBalance <= 0 ? '#16a34a' : '#2563eb' }} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW A: MONTH-BY-MONTH CAPITAL SUMMARY SCORECARD                          */}
      {/* ========================================================================= */}
      {activePeriod === 'SUMMARY' ? (
        <div className="glass-card" style={{ padding: '1.15rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h2 style={{ fontSize: '1rem', fontWeight: 800, color: '#1e3a8a', margin: 0 }}>
                {selectedPartner} — Month-by-Month Capital Summary
              </h2>
              <p className="no-print" style={{ fontSize: '0.76rem', color: '#64748b', margin: '0.15rem 0 0 0' }}>
                Opening balance carries automatically month-to-month. Click any period to inspect entries.
              </p>
            </div>
          </div>

          <div className="table-container" style={{ border: '1px solid #e2e8f0', borderRadius: '0.4rem', overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#1e3a8a', color: '#ffffff' }}>
                  <th style={{ padding: '0.65rem 0.85rem', fontSize: '0.82rem', textAlign: 'left' }}>Month / Period</th>
                  <th style={{ padding: '0.65rem 0.85rem', fontSize: '0.82rem', textAlign: 'right' }}>Opening B/F (₹)</th>
                  <th style={{ padding: '0.65rem 0.85rem', fontSize: '0.82rem', textAlign: 'right' }}>Added Due (+ ₹)</th>
                  <th style={{ padding: '0.65rem 0.85rem', fontSize: '0.82rem', textAlign: 'right', color: '#86efac' }}>Adjusted (- ₹)</th>
                  <th style={{ padding: '0.65rem 0.85rem', fontSize: '0.82rem', textAlign: 'right', background: '#172554' }}>Closing Balance (₹)</th>
                  <th style={{ padding: '0.65rem 0.85rem', fontSize: '0.82rem', textAlign: 'center' }} className="no-print">Action</th>
                </tr>
              </thead>
              <tbody>
                {monthlySummaries.map((ms, idx) => (
                  <tr
                    key={ms.month}
                    onClick={() => setActivePeriod(ms.month)}
                    style={{
                      background: idx % 2 === 0 ? '#ffffff' : '#f8fafc',
                      borderBottom: '1px solid #e2e8f0',
                      cursor: 'pointer'
                    }}
                  >
                    <td style={{ padding: '0.7rem 0.85rem', fontWeight: 700, color: '#0f172a', fontSize: '0.86rem' }}>
                      {ms.label}
                      <span style={{ marginLeft: '0.45rem', fontSize: '0.7rem', color: '#94a3b8', fontWeight: 600 }}>({ms.count} entries)</span>
                    </td>
                    <td style={{ padding: '0.7rem 0.85rem', textAlign: 'right', fontWeight: 600, color: '#475569', fontSize: '0.86rem' }}>
                      ₹ {ms.openingBf.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: '0.7rem 0.85rem', textAlign: 'right', fontWeight: 700, color: ms.addedDue > 0 ? '#b91c1c' : '#94a3b8', fontSize: '0.86rem' }}>
                      {ms.addedDue > 0 ? `+ ₹ ${ms.addedDue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '-'}
                    </td>
                    <td style={{ padding: '0.7rem 0.85rem', textAlign: 'right', fontWeight: 700, color: ms.adjusted > 0 ? '#15803d' : '#94a3b8', fontSize: '0.86rem' }}>
                      {ms.adjusted > 0 ? `- ₹ ${ms.adjusted.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '-'}
                    </td>
                    <td style={{ padding: '0.7rem 0.85rem', textAlign: 'right', fontWeight: 800, color: ms.closingBalance > 0 ? '#1e3a8a' : '#15803d', fontSize: '0.9rem' }}>
                      ₹ {ms.closingBalance.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: '0.7rem 0.85rem', textAlign: 'center' }} className="no-print">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActivePeriod(ms.month);
                        }}
                        style={{ fontSize: '0.74rem', padding: '0.26rem 0.6rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: '#2563eb', fontWeight: 600 }}
                      >
                        <span>View</span>
                        <ChevronRight size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
      /* ========================================================================= */
      /* VIEW B: PASSBOOK TABLE (ALL MONTHS OR SELECTED MONTH WITH OPENING B/F)    */
      /* ========================================================================= */
      <div className="glass-card" style={{ padding: '1.15rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.6rem' }}>
          <div>
            <h2 style={{ fontSize: '1rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
              {selectedPartner} — {activeMonthData ? `${activeMonthData.label} Passbook` : 'Full Capital Passbook (All Months)'}
            </h2>
            <p className="no-print" style={{ fontSize: '0.75rem', color: '#64748b', margin: '0.15rem 0 0 0' }}>
              {activeMonthData
                ? `Showing ${activeMonthData.label} transactions with Opening Balance Brought Forward from prior months.`
                : <>Use <strong>+ Past Months Bulk</strong> for pre-Sep 2026 copy entries, and <strong>Profit & Loss</strong> page for Sep 2026+ automatic adjustments.</>}
            </p>
          </div>

          <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            {[
              { id: 'all', label: `All (${activeMonthData ? activeMonthData.rows.length : passbookRows.length})` },
              { id: 'due', label: 'Opening & Machines (+)' },
              { id: 'pnl', label: 'P&L Adjustments' },
              { id: 'cash', label: 'Cash Paid (-)' }
            ].map(pill => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilterType(pill.id)}
                style={{
                  fontSize: '0.73rem',
                  padding: '0.26rem 0.6rem',
                  borderRadius: '0.35rem',
                  border: filterType === pill.id ? '1px solid #1e40af' : '1px solid #cbd5e1',
                  background: filterType === pill.id ? '#1e40af' : '#f8fafc',
                  color: filterType === pill.id ? '#ffffff' : '#334155',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {pill.label}
              </button>
            ))}

            <div style={{ position: 'relative' }}>
              <Search size={13} style={{ position: 'absolute', left: '0.5rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
              <input
                type="text"
                placeholder="Search..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                style={{ padding: '0.24rem 0.5rem 0.24rem 1.55rem', fontSize: '0.76rem', border: '1px solid #cbd5e1', borderRadius: '0.35rem', outline: 'none', width: '130px' }}
              />
            </div>
          </div>
        </div>

        <div className="table-container" style={{ border: '1px solid #e2e8f0', borderRadius: '0.4rem' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', width: '12%' }}>Date</th>
                <th style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', width: '15%' }}>Category</th>
                <th style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', width: '33%' }}>Particulars / Period</th>
                <th style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', textAlign: 'right', width: '13%', color: '#b91c1c' }}>Receivable (+ ₹)</th>
                <th style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', textAlign: 'right', width: '13%', color: '#15803d' }}>Adjusted (- ₹)</th>
                <th style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', textAlign: 'right', width: '14%', color: '#1e3a8a' }}>Balance Due (₹)</th>
                <th style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', textAlign: 'center', width: '8%' }} className="no-print">Action</th>
              </tr>
            </thead>
            <tbody>
              {/* TOP OPENING B/F ROW WHEN A SPECIFIC MONTH IS SELECTED */}
              {activeMonthData && (
                <tr style={{ background: '#eff6ff', borderBottom: '1px solid #bfdbfe' }}>
                  <td style={{ padding: '0.48rem 0.75rem', fontSize: '0.8rem', fontWeight: 700, color: '#1e40af' }}>
                    {`01-${activeMonthData.month.slice(5, 7)}-${activeMonthData.month.slice(0, 4)}`}
                  </td>
                  <td style={{ padding: '0.48rem 0.75rem', fontSize: '0.74rem' }}>
                    <span style={{ display: 'inline-block', padding: '0.14rem 0.45rem', borderRadius: '0.35rem', background: '#dbeafe', color: '#1e40af', fontWeight: 700 }}>
                      Opening B/F
                    </span>
                  </td>
                  <td style={{ padding: '0.48rem 0.75rem', fontSize: '0.82rem', fontWeight: 700, color: '#1e3a8a' }}>
                    Opening Balance Brought Forward (Prior Months)
                  </td>
                  <td style={{ padding: '0.48rem 0.75rem', textAlign: 'right', color: '#94a3b8' }}>-</td>
                  <td style={{ padding: '0.48rem 0.75rem', textAlign: 'right', color: '#94a3b8' }}>-</td>
                  <td style={{ padding: '0.48rem 0.75rem', textAlign: 'right', fontWeight: 800, color: '#1e40af', fontSize: '0.86rem' }}>
                    ₹ {activeMonthData.openingBf.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </td>
                  <td className="no-print" style={{ textAlign: 'center', fontSize: '0.7rem', color: '#64748b' }}>Auto</td>
                </tr>
              )}

              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8', fontSize: '0.86rem' }}>
                    {activeMonthData
                      ? `No new transactions recorded during ${activeMonthData.label}.`
                      : (passbookRows.length === 0
                          ? <>No entries yet for <strong>{selectedPartner}</strong>. Click <strong>"Set Opening"</strong> above to enter initial investment due.</>
                          : 'No entries match the current filter.')}
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const meta = ENTRY_TYPE_META[row.entry_type] || { short: row.entry_type, color: '#334155', bg: '#f1f5f9' };
                  return (
                    <tr key={row.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.5rem 0.75rem', fontSize: '0.82rem', fontWeight: 600, color: '#334155' }}>
                        {formatDate(row.entry_date)}
                      </td>
                      <td style={{ padding: '0.5rem 0.75rem', fontSize: '0.75rem' }}>
                        <span style={{ display: 'inline-block', padding: '0.16rem 0.5rem', borderRadius: '0.35rem', background: meta.bg, color: meta.color, fontWeight: 700 }}>
                          {meta.short}
                        </span>
                      </td>
                      <td style={{ padding: '0.5rem 0.75rem', fontSize: '0.84rem', color: '#0f172a' }}>
                        <div>{row.description}</div>
                        {row.reference_no && (
                          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Ref: {row.reference_no}</div>
                        )}
                      </td>
                      <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', fontWeight: 700, color: '#b91c1c', fontSize: '0.85rem' }}>
                        {row.isDue ? `₹ ${row.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '-'}
                      </td>
                      <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', fontWeight: 700, color: '#15803d', fontSize: '0.85rem' }}>
                        {!row.isDue ? `₹ ${row.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '-'}
                      </td>
                      <td style={{ padding: '0.5rem 0.75rem', textAlign: 'right', fontWeight: 800, color: '#1e3a8a', fontSize: '0.86rem' }}>
                        ₹ {row.runningBalance.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td style={{ padding: '0.5rem 0.5rem', textAlign: 'center' }} className="no-print">
                        <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                          <button
                            type="button"
                            onClick={() => openEditEntryModal(row)}
                            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#2563eb', padding: '0.15rem' }}
                            title="Edit"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEntry(row)}
                            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#ef4444', padding: '0.15rem' }}
                            title="Delete"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr style={{ background: '#f8fafc', fontWeight: 800, borderTop: '2px solid #cbd5e1' }}>
                <td colSpan="3" style={{ padding: '0.6rem 0.75rem', fontSize: '0.86rem', color: '#0f172a' }}>
                  {activeMonthData
                    ? `Closing Summary (${activeMonthData.label} — Incl. Opening B/F ₹${activeMonthData.openingBf.toLocaleString('en-IN')})`
                    : `Overall Account Totals (${selectedPartner})`}
                </td>
                <td style={{ padding: '0.6rem 0.75rem', textAlign: 'right', color: '#b91c1c', fontSize: '0.9rem' }}>
                  ₹ {(activeMonthData ? activeMonthData.addedDue : summary.totalDue).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </td>
                <td style={{ padding: '0.6rem 0.75rem', textAlign: 'right', color: '#15803d', fontSize: '0.9rem' }}>
                  ₹ {(activeMonthData ? activeMonthData.adjusted : summary.totalAdjusted).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </td>
                <td style={{ padding: '0.6rem 0.75rem', textAlign: 'right', color: '#1e3a8a', fontSize: '0.95rem' }}>
                  ₹ {(activeMonthData ? activeMonthData.closingBalance : summary.remainingBalance).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </td>
                <td className="no-print"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      )}

      {/* Print Signatures */}
      <div className="print-only print-signatures-block" style={{ marginTop: '1.5rem', paddingTop: '0.75rem', display: 'flex', justifyContent: 'space-between', padding: '0 2rem' }}>
        <div style={{ textAlign: 'center', width: '240px' }}>
          <div style={{ borderBottom: '1.5px solid #0f172a', height: '36px', marginBottom: '0.35rem' }}></div>
          <div style={{ fontSize: '0.85rem', fontWeight: 700 }}>{selectedPartner}</div>
          <div style={{ fontSize: '0.75rem', color: '#475569' }}>Partner Signature</div>
        </div>
        <div style={{ textAlign: 'center', width: '240px' }}>
          <div style={{ borderBottom: '1.5px solid #0f172a', height: '36px', marginBottom: '0.35rem' }}></div>
          <div style={{ fontSize: '0.85rem', fontWeight: 800 }}>RAJIV PAL</div>
          <div style={{ fontSize: '0.75rem', color: '#475569' }}>Authorized Signatory</div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#1e3a8a' }}>For DKPT EXPORTS PVT LTD</div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: SET OPENING BALANCE                                              */}
      {/* ========================================================================= */}
      {showOpeningModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '440px', padding: '1.5rem', background: '#ffffff', borderRadius: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>Set Opening Balance ({selectedPartner})</h3>
              <button type="button" onClick={() => setShowOpeningModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '0 0 1rem 0' }}>
              Initial capital investment receivable from <strong>{selectedPartner}</strong>.
            </p>

            <form onSubmit={handleSaveOpening}>
              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Opening Date *</label>
                <input type="date" className="input-field" value={openDate} onChange={(e) => setOpenDate(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Opening Amount Receivable (₹) *</label>
                <input type="number" step="any" className="input-field" placeholder="e.g. 2000000" value={openAmount} onChange={(e) => setOpenAmount(e.target.value)} style={{ width: '100%', fontWeight: 800, fontSize: '1.05rem', color: '#1e3a8a', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '1.15rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Particulars / Note *</label>
                <input type="text" className="input-field" value={openDesc} onChange={(e) => setOpenDesc(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowOpeningModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={savingOpening}>{savingOpening ? 'Saving...' : 'Save Opening'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: ADD NEW MACHINE / INVESTMENT (DIRECT SHARE AMOUNT — NO %)        */}
      {/* ========================================================================= */}
      {showMachineModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '460px', padding: '1.5rem', background: '#ffffff', borderRadius: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0369a1', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Wrench size={18} /> New Machine / Investment Due
              </h3>
              <button type="button" onClick={() => setShowMachineModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '0 0 0.9rem 0' }}>
              Enter the exact amount <strong>{selectedPartner}</strong> needs to contribute for a new machine or company investment.
            </p>

            {/* Quick preset labels */}
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
              {['New Machine Investment Share', 'Factory Setup / Equipment Share', 'Additional Capital Share'].map(label => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setMachDesc(label)}
                  style={{
                    fontSize: '0.72rem',
                    padding: '0.24rem 0.55rem',
                    borderRadius: '1rem',
                    border: '1px solid #bae6fd',
                    background: machDesc === label ? '#0369a1' : '#f0f9ff',
                    color: machDesc === label ? '#ffffff' : '#0369a1',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSaveMachineInvestment}>
              <div style={{ marginBottom: '0.8rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Date *</label>
                <input type="date" className="input-field" value={machDate} onChange={(e) => setMachDate(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '0.8rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Machine / Investment Particulars *</label>
                <input type="text" className="input-field" placeholder="e.g. New Knitting Machine Share" value={machDesc} onChange={(e) => setMachDesc(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '0.8rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Amount Payable by {selectedPartner} (₹) *</label>
                <input type="number" step="any" className="input-field" placeholder="e.g. 500000" value={machAmount} onChange={(e) => setMachAmount(e.target.value)} style={{ width: '100%', fontWeight: 800, fontSize: '1.1rem', color: '#b91c1c', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '0.9rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Invoice / Machine Ref No (Optional)</label>
                <input type="text" className="input-field" placeholder="e.g. Bill No / Machine Model..." value={machRef} onChange={(e) => setMachRef(e.target.value)} style={{ width: '100%', marginBottom: 0 }} />
              </div>

              {/* Live Impact Preview */}
              <div style={{ padding: '0.65rem 0.85rem', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '0.45rem', marginBottom: '1rem', fontSize: '0.78rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                  <span>Current Balance Due:</span>
                  <strong>₹ {summary.remainingBalance.toLocaleString('en-IN')}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b91c1c', marginTop: '0.2rem' }}>
                  <span>New Machine / Inv. Added:</span>
                  <strong>+ ₹ {(Number(machAmount) || 0).toLocaleString('en-IN')}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#1e3a8a', borderTop: '1px solid #e2e8f0', paddingTop: '0.3rem', marginTop: '0.3rem', fontWeight: 800 }}>
                  <span>Updated Balance Receivable:</span>
                  <span>₹ {(summary.remainingBalance + (Number(machAmount) || 0)).toLocaleString('en-IN')}</span>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowMachineModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={savingMachine}>{savingMachine ? 'Saving...' : 'Add to Receivable'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: BULK PAST MONTHS QUICK ENTRY (COPY LEDGER HISTORY — NO %)        */}
      {/* ========================================================================= */}
      {showBulkModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '820px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: '1.35rem', background: '#ffffff', borderRadius: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
              <h3 style={{ fontSize: '1.12rem', fontWeight: 800, color: '#5b21b6', margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <CalendarRange size={19} /> Bulk Past Months Entry (Copy / Register History)
              </h3>
              <button type="button" onClick={() => setShowBulkModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '0 0 0.85rem 0' }}>
              Enter your past notebook month-by-month Profit, Loss, or Cash amounts directly for <strong>{selectedPartner}</strong>. All rows save in a single click.
            </p>

            <form onSubmit={handleSaveBulkPastMonths} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1 }}>
              <div style={{ overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '0.4rem', marginBottom: '0.85rem' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 1 }}>
                    <tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <th style={{ padding: '0.45rem 0.6rem', fontSize: '0.76rem', width: '20%' }}>Month</th>
                      <th style={{ padding: '0.45rem 0.6rem', fontSize: '0.76rem', width: '28%' }}>Type</th>
                      <th style={{ padding: '0.45rem 0.6rem', fontSize: '0.76rem', width: '22%' }}>Amount (₹)</th>
                      <th style={{ padding: '0.45rem 0.6rem', fontSize: '0.76rem', width: '24%' }}>Note (Optional)</th>
                      <th style={{ padding: '0.45rem 0.4rem', fontSize: '0.76rem', width: '6%' }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {bulkRows.map((r) => (
                      <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.4rem 0.5rem' }}>
                          <input
                            type="month"
                            className="input-field"
                            value={r.month}
                            onChange={(e) => handleBulkRowChange(r.id, 'month', e.target.value)}
                            style={{ width: '100%', marginBottom: 0, fontSize: '0.8rem', fontWeight: 700 }}
                            required
                          />
                        </td>
                        <td style={{ padding: '0.4rem 0.5rem' }}>
                          <select
                            className="input-field"
                            value={r.type}
                            onChange={(e) => handleBulkRowChange(r.id, 'type', e.target.value)}
                            style={{ width: '100%', marginBottom: 0, fontSize: '0.78rem', fontWeight: 600 }}
                          >
                            <option value="pnl_profit">P&L Profit (- Reduces Due)</option>
                            <option value="pnl_loss">P&L Loss (+ Adds Due)</option>
                            <option value="cash_paid">Cash Paid (- Reduces Due)</option>
                            <option value="investment_due">New Inv. Due (+ Adds Due)</option>
                          </select>
                        </td>
                        <td style={{ padding: '0.4rem 0.5rem' }}>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="0"
                            className="input-field"
                            value={r.amount}
                            onChange={(e) => handleBulkRowChange(r.id, 'amount', e.target.value)}
                            style={{ width: '100%', marginBottom: 0, fontSize: '0.84rem', fontWeight: 800, textAlign: 'right', color: r.type === 'pnl_loss' || r.type === 'investment_due' ? '#b91c1c' : '#15803d' }}
                          />
                        </td>
                        <td style={{ padding: '0.4rem 0.5rem' }}>
                          <input
                            type="text"
                            placeholder="Auto from month..."
                            className="input-field"
                            value={r.note}
                            onChange={(e) => handleBulkRowChange(r.id, 'note', e.target.value)}
                            style={{ width: '100%', marginBottom: 0, fontSize: '0.78rem' }}
                          />
                        </td>
                        <td style={{ padding: '0.4rem 0.3rem', textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleRemoveBulkRow(r.id)}
                            disabled={bulkRows.length === 1}
                            style={{ background: 'transparent', border: 'none', cursor: bulkRows.length === 1 ? 'not-allowed' : 'pointer', color: bulkRows.length === 1 ? '#cbd5e1' : '#ef4444' }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleAddBulkNextMonthRow}
                  style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: 700 }}
                >
                  <Plus size={14} /> Add Next Month Row
                </button>

                <div style={{ fontSize: '0.78rem', background: '#f8fafc', padding: '0.45rem 0.75rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', display: 'flex', gap: '0.85rem', flexWrap: 'wrap' }}>
                  <span>Adjusted (-): <strong style={{ color: '#15803d' }}>₹{bulkSummary.deductAdj.toLocaleString('en-IN')}</strong></span>
                  <span>Added (+): <strong style={{ color: '#b91c1c' }}>₹{bulkSummary.addDue.toLocaleString('en-IN')}</strong></span>
                  <span>Projected Balance: <strong style={{ color: '#1e3a8a' }}>₹{(summary.remainingBalance + bulkSummary.netChange).toLocaleString('en-IN')}</strong></span>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowBulkModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={savingBulk || bulkSummary.validCount === 0} style={{ background: '#6d28d9', borderColor: '#6d28d9' }}>
                  {savingBulk ? 'Saving...' : `Save ${bulkSummary.validCount} Month(s)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: ADD / EDIT SINGLE ENTRY                                          */}
      {/* ========================================================================= */}
      {showEntryModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '460px', padding: '1.5rem', background: '#ffffff', borderRadius: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                {editingEntryId ? 'Edit Capital Entry' : `Add Entry — ${selectedPartner}`}
              </h3>
              <button type="button" onClick={() => setShowEntryModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEntry}>
              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Date *</label>
                <input type="date" className="input-field" value={formDate} onChange={(e) => setFormDate(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Entry Type *</label>
                <select className="input-field" value={formType} onChange={(e) => setFormType(e.target.value)} style={{ width: '100%', marginBottom: 0, fontWeight: 600 }}>
                  <option value="cash_paid">Direct Cash / Bank Paid by Partner (- Reduces Balance)</option>
                  <option value="pnl_profit">Monthly P&L Profit Share Adjusted (- Reduces Balance)</option>
                  <option value="investment_due">New Machine / Investment Share Due (+ Adds to Due)</option>
                  <option value="pnl_loss">Monthly P&L Loss Share Added (+ Adds to Due)</option>
                  <option value="opening">Opening Balance Receivable (+ Adds to Due)</option>
                </select>
              </div>

              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Amount (₹) *</label>
                <input type="number" step="any" className="input-field" placeholder="0.00" value={formAmount} onChange={(e) => setFormAmount(e.target.value)} style={{ width: '100%', fontWeight: 800, fontSize: '1.05rem', color: '#1e40af', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Particulars / Description *</label>
                <input type="text" className="input-field" placeholder="e.g. Cash Transfer, Adjustment..." value={formDesc} onChange={(e) => setFormDesc(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '1.15rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Reference No (Optional)</label>
                <input type="text" className="input-field" placeholder="e.g. Bank Ref, Bill No..." value={formRef} onChange={(e) => setFormRef(e.target.value)} style={{ width: '100%', marginBottom: 0 }} />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowEntryModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={savingEntry}>{savingEntry ? 'Saving...' : 'Save Entry'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: CHANGE PIN                                                       */}
      {/* ========================================================================= */}
      {showPinModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '380px', padding: '1.5rem', background: '#ffffff', borderRadius: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>Change Security PIN</h3>
              <button type="button" onClick={() => setShowPinModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveNewPin}>
              <div style={{ marginBottom: '1.1rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>New PIN (4–6 digits) *</label>
                <input type="password" inputMode="numeric" maxLength={6} placeholder="Enter new PIN" value={newPinValue} onChange={(e) => setNewPinValue(e.target.value)} className="input-field" style={{ width: '100%', marginBottom: 0, fontWeight: 800, letterSpacing: '0.2em' }} required />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowPinModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={savingPin}>{savingPin ? 'Saving...' : 'Update PIN'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PartnerCapital;
