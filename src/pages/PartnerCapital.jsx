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
  Settings,
  Plus,
  Trash2,
  Edit2,
  Download,
  Printer,
  FileText,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  ArrowRightLeft,
  Landmark,
  Search,
  Eye,
  EyeOff,
  X,
  Copy,
  CloudUpload
} from 'lucide-react';
import * as XLSX from 'xlsx';

const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('T')[0].split('-');
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
  return dateStr;
};

const ENTRY_TYPE_META = {
  opening: { label: 'Opening Capital', short: 'Opening', defaultDir: 'credit', color: '#1e40af', bg: '#eff6ff' },
  machinery_asset: { label: 'Machinery / Asset Investment', short: 'Machinery / Asset', defaultDir: 'credit', color: '#0369a1', bg: '#e0f2fe' },
  cash_bank: { label: 'Cash / Bank Capital Infused', short: 'Cash / Bank In', defaultDir: 'credit', color: '#15803d', bg: '#dcfce7' },
  profit_retained: { label: 'Profit / Earning Recovery Credit', short: 'Profit Recovery', defaultDir: 'credit', color: '#7c3aed', bg: '#f5f3ff' },
  equalization_transfer: { label: 'Direct Inter-Partner Equalization', short: 'Partner Transfer', defaultDir: 'credit', color: '#b45309', bg: '#fef3c7' },
  withdrawal: { label: 'Capital Withdrawal / Drawings', short: 'Withdrawal', defaultDir: 'debit', color: '#b91c1c', bg: '#fee2e2' }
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
  // PIN Lock State
  const [isUnlocked, setIsUnlocked] = useState(
    () => sessionStorage.getItem('dkpt_capital_unlocked') === 'true'
  );
  const [pinInput, setPinInput] = useState('');
  const [showPinText, setShowPinText] = useState(false);
  const [pinError, setPinError] = useState('');

  // Data & Settings State
  const [settings, setSettings] = useState({
    id: 'local-default',
    pin_code: '1234',
    partner_a_name: 'ANIL MALIK',
    partner_b_name: 'KARAMBIR GAHALYAN',
    partner_a_ratio: 66.6667,
    partner_b_ratio: 33.3333
  });
  const [entries, setEntries] = useState([]);
  const [isLocalFallback, setIsLocalFallback] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState('');

  // Filters
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'partner_a' | 'partner_b' | 'recovery'
  const [searchQuery, setSearchQuery] = useState('');

  // Modal: Add / Edit Capital Entry
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState(null);
  const [formDate, setFormDate] = useState(new Date().toISOString().split('T')[0]);
  const [formPartner, setFormPartner] = useState('ANIL MALIK');
  const [formType, setFormType] = useState('machinery_asset');
  const [formAmount, setFormAmount] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formRef, setFormRef] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);

  // Modal: First-Time Opening Capital Setup
  const [showOpeningModal, setShowOpeningModal] = useState(false);
  const [openDate, setOpenDate] = useState(new Date().toISOString().split('T')[0]);
  const [openAmtA, setOpenAmtA] = useState('');
  const [openDescA, setOpenDescA] = useState('Opening Capital (Machinery, Setup & Prior Investment)');
  const [openAmtB, setOpenAmtB] = useState('');
  const [openDescB, setOpenDescB] = useState('Opening Capital (Prior Contribution)');
  const [savingOpening, setSavingOpening] = useState(false);

  // Modal: Settings (Ratio & PIN)
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [cfgPartnerA, setCfgPartnerA] = useState('ANIL MALIK');
  const [cfgPartnerB, setCfgPartnerB] = useState('KARAMBIR GAHALYAN');
  const [cfgRatioA, setCfgRatioA] = useState('66.6667');
  const [cfgRatioB, setCfgRatioB] = useState('33.3333');
  const [cfgNewPin, setCfgNewPin] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Check if local browser trial entries exist ready to sync when DB table is created
  const hasUnsyncedLocalEntries = useMemo(() => {
    if (isLocalFallback) return false;
    try {
      const local = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
      return Array.isArray(local) && local.length > 0;
    } catch {
      return false;
    }
  }, [isLocalFallback, entries]);

  useEffect(() => {
    loadAllData();
  }, []);

  const loadAllData = async () => {
    try {
      setLoading(true);
      const [cfgRes, entRes] = await Promise.all([
        getPartnerCapitalSettings(),
        getPartnerCapitalEntries()
      ]);
      if (cfgRes?.settings) {
        setSettings(cfgRes.settings);
        setFormPartner(cfgRes.settings.partner_a_name);
      }
      setEntries(entRes?.entries || []);
      setIsLocalFallback(Boolean(cfgRes?.isLocalFallback || entRes?.isLocalFallback));
    } catch (err) {
      console.error('Failed to load Partner Capital data:', err);
    } finally {
      setLoading(false);
    }
  };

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
    setPinInput('');
    setPinError('');
  };

  // Sync local trial entries to Supabase after SQL setup
  const handleSyncLocalToCloud = async () => {
    try {
      const local = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
      if (!local.length) return;
      if (!window.confirm(`Upload ${local.length} local trial entries to Supabase Cloud?`)) return;
      setLoading(true);
      await addPartnerCapitalEntry(local, false);
      localStorage.removeItem('dkpt_partner_capital_entries');
      await loadAllData();
      setStatusMsg('Local trial entries synced permanently to Supabase Cloud.');
      setTimeout(() => setStatusMsg(''), 4000);
    } catch (err) {
      alert('Sync failed: ' + (err.message || 'Error'));
    } finally {
      setLoading(false);
    }
  };

  const handleCopySql = () => {
    navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
    setStatusMsg('SQL script copied! Paste and Run it in Supabase Dashboard -> SQL Editor, then click Refresh.');
    setTimeout(() => setStatusMsg(''), 6000);
  };

  // Partner Names & Ratios
  const partnerA = settings.partner_a_name || 'ANIL MALIK';
  const partnerB = settings.partner_b_name || 'KARAMBIR GAHALYAN';
  const ratioSum = (Number(settings.partner_a_ratio) || 0) + (Number(settings.partner_b_ratio) || 0) || 100;
  const shareA = (Number(settings.partner_a_ratio) || 66.6667) / ratioSum;
  const shareB = (Number(settings.partner_b_ratio) || 33.3333) / ratioSum;

  // Enrich entries with per-partner running balance & calculate equalization summary
  const { enrichedEntries, summary } = useMemo(() => {
    let netA = 0;
    let netB = 0;
    let totalInA = 0;
    let totalOutA = 0;
    let totalInB = 0;
    let totalOutB = 0;
    let machineryTotal = 0;
    let recoveryTotal = 0;

    const sorted = [...entries].sort((a, b) => {
      const cmp = String(a.entry_date).localeCompare(String(b.entry_date));
      if (cmp !== 0) return cmp;
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });

    const enriched = sorted.map((row) => {
      const amt = Number(row.amount) || 0;
      const isCredit = row.direction === 'credit';
      const signed = isCredit ? amt : -amt;

      if (row.entry_type === 'machinery_asset' && isCredit) machineryTotal += amt;
      if ((row.entry_type === 'profit_retained' || row.entry_type === 'equalization_transfer') && isCredit) {
        recoveryTotal += amt;
      }

      let partnerRunning = 0;
      if (row.partner_name === partnerA) {
        netA += signed;
        if (isCredit) totalInA += amt;
        else totalOutA += amt;
        partnerRunning = netA;
      } else {
        netB += signed;
        if (isCredit) totalInB += amt;
        else totalOutB += amt;
        partnerRunning = netB;
      }

      return { ...row, amount: amt, partnerRunning };
    });

    const totalPool = netA + netB;
    const reqA = totalPool * shareA;
    const reqB = totalPool * shareB;
    const diffA = netA - reqA; // + means Surplus (Over-Invested), - means Shortfall
    const diffB = netB - reqB;

    // Identify Over-Invested vs Under-Invested Partner
    let overPartner = partnerA;
    let underPartner = partnerB;
    let settlementTransferNeeded = 0; // Direct equalization / withdrawal needed
    let zeroWithdrawalInfuseNeeded = 0; // Fresh capital needed by under-invested partner without over-partner withdrawing
    let alignmentPercent = 100;

    if (Math.abs(diffA) >= 1) {
      if (diffA > 0) {
        overPartner = partnerA;
        underPartner = partnerB;
        settlementTransferNeeded = diffA;
        const idealTotalFromA = shareA > 0 ? netA / shareA : 0;
        const requiredBToMatchA = idealTotalFromA * shareB;
        zeroWithdrawalInfuseNeeded = Math.max(0, requiredBToMatchA - netB);
        alignmentPercent = requiredBToMatchA > 0
          ? Math.min(100, Math.max(0, (netB / requiredBToMatchA) * 100))
          : 100;
      } else {
        overPartner = partnerB;
        underPartner = partnerA;
        settlementTransferNeeded = diffB;
        const idealTotalFromB = shareB > 0 ? netB / shareB : 0;
        const requiredAToMatchB = idealTotalFromB * shareA;
        zeroWithdrawalInfuseNeeded = Math.max(0, requiredAToMatchB - netA);
        alignmentPercent = requiredAToMatchB > 0
          ? Math.min(100, Math.max(0, (netA / requiredAToMatchB) * 100))
          : 100;
      }
    }

    return {
      enrichedEntries: enriched,
      summary: {
        netA,
        netB,
        totalInA,
        totalOutA,
        totalInB,
        totalOutB,
        totalPool,
        reqA,
        reqB,
        diffA,
        diffB,
        machineryTotal,
        recoveryTotal,
        overPartner,
        underPartner,
        settlementTransferNeeded,
        zeroWithdrawalInfuseNeeded,
        alignmentPercent
      }
    };
  }, [entries, partnerA, partnerB, shareA, shareB]);

  const filteredEntries = useMemo(() => {
    return enrichedEntries.filter((row) => {
      if (activeTab === 'partner_a' && row.partner_name !== partnerA) return false;
      if (activeTab === 'partner_b' && row.partner_name !== partnerB) return false;
      if (activeTab === 'recovery' && row.entry_type !== 'profit_retained' && row.entry_type !== 'equalization_transfer') {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          (row.description && row.description.toLowerCase().includes(q)) ||
          (row.partner_name && row.partner_name.toLowerCase().includes(q)) ||
          (row.reference_no && row.reference_no.toLowerCase().includes(q)) ||
          String(row.amount).includes(q)
        );
      }
      return true;
    });
  }, [enrichedEntries, activeTab, searchQuery, partnerA, partnerB]);

  // Open Modal: Add Entry (or quick Gradual Recovery)
  const openAddModal = (presetType = 'machinery_asset', presetPartner = partnerA) => {
    setEditingEntryId(null);
    setFormDate(new Date().toISOString().split('T')[0]);
    setFormType(presetType);
    setFormPartner(presetPartner);
    setFormAmount('');
    setFormDesc(
      presetType === 'profit_retained'
        ? 'Gradual Capital Recovery via Retained Earnings / Profit Share'
        : (presetType === 'equalization_transfer' ? 'Inter-Partner Capital Equalization Settlement' : '')
    );
    setFormRef('');
    setShowEntryModal(true);
  };

  const openEditModal = (row) => {
    setEditingEntryId(row.id);
    setFormDate(row.entry_date);
    setFormPartner(row.partner_name);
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
      alert('Please enter a description or asset/recovery detail.');
      return;
    }

    try {
      setSavingEntry(true);
      const amt = Number(formAmount);

      if (editingEntryId) {
        const direction = ENTRY_TYPE_META[formType]?.defaultDir || 'credit';
        await updatePartnerCapitalEntry(
          editingEntryId,
          {
            entry_date: formDate,
            partner_name: formPartner,
            entry_type: formType,
            direction,
            amount: amt,
            description: formDesc.trim(),
            reference_no: formRef.trim() || null
          },
          isLocalFallback
        );
      } else if (formType === 'equalization_transfer') {
        const receivingPartner = formPartner === partnerA ? partnerB : partnerA;
        await addPartnerCapitalEntry(
          [
            {
              entry_date: formDate,
              partner_name: formPartner,
              entry_type: 'equalization_transfer',
              direction: 'credit',
              amount: amt,
              description: `${formDesc.trim()} (Paid to ${receivingPartner})`,
              reference_no: formRef.trim() || null
            },
            {
              entry_date: formDate,
              partner_name: receivingPartner,
              entry_type: 'equalization_transfer',
              direction: 'debit',
              amount: amt,
              description: `${formDesc.trim()} (Received from ${formPartner})`,
              reference_no: formRef.trim() || null
            }
          ],
          isLocalFallback
        );
      } else {
        const direction = ENTRY_TYPE_META[formType]?.defaultDir || 'credit';
        await addPartnerCapitalEntry(
          {
            entry_date: formDate,
            partner_name: formPartner,
            entry_type: formType,
            direction,
            amount: amt,
            description: formDesc.trim(),
            reference_no: formRef.trim() || null
          },
          isLocalFallback
        );
      }

      await loadAllData();
      setShowEntryModal(false);
    } catch (err) {
      console.error(err);
      alert('Failed to save capital entry: ' + (err.message || 'Error'));
    } finally {
      setSavingEntry(false);
    }
  };

  const handleDeleteEntry = async (row) => {
    if (!window.confirm(
      `Delete this capital ledger entry?\n\nDate: ${formatDate(row.entry_date)}\nPartner: ${row.partner_name}\nDescription: ${row.description}\nAmount: ₹ ${row.amount.toLocaleString('en-IN')}`
    )) {
      return;
    }
    try {
      await deletePartnerCapitalEntry(row.id, isLocalFallback);
      await loadAllData();
    } catch (err) {
      alert('Failed to delete entry: ' + (err.message || 'Error'));
    }
  };

  // First-time Opening Capital Setup
  const openOpeningSetupModal = () => {
    const existingA = entries.find(e => e.entry_type === 'opening' && e.partner_name === partnerA);
    const existingB = entries.find(e => e.entry_type === 'opening' && e.partner_name === partnerB);
    setOpenDate(existingA?.entry_date || existingB?.entry_date || new Date().toISOString().split('T')[0]);
    setOpenAmtA(existingA ? String(existingA.amount) : '');
    setOpenDescA(existingA?.description || 'Opening Capital (Machinery, Setup & Prior Investment)');
    setOpenAmtB(existingB ? String(existingB.amount) : '');
    setOpenDescB(existingB?.description || 'Opening Capital (Prior Contribution)');
    setShowOpeningModal(true);
  };

  const handleSaveOpeningCapital = async (e) => {
    e.preventDefault();
    try {
      setSavingOpening(true);
      const existingA = entries.find(en => en.entry_type === 'opening' && en.partner_name === partnerA);
      const existingB = entries.find(en => en.entry_type === 'opening' && en.partner_name === partnerB);

      const upsertOne = async (existingRow, pName, amtVal, descVal) => {
        const numeric = Number(amtVal) || 0;
        if (existingRow) {
          if (numeric <= 0) {
            await deletePartnerCapitalEntry(existingRow.id, isLocalFallback);
          } else {
            await updatePartnerCapitalEntry(
              existingRow.id,
              {
                entry_date: openDate,
                partner_name: pName,
                entry_type: 'opening',
                direction: 'credit',
                amount: numeric,
                description: descVal.trim() || 'Opening Capital',
                reference_no: 'OPENING'
              },
              isLocalFallback
            );
          }
        } else if (numeric > 0) {
          await addPartnerCapitalEntry(
            {
              entry_date: openDate,
              partner_name: pName,
              entry_type: 'opening',
              direction: 'credit',
              amount: numeric,
              description: descVal.trim() || 'Opening Capital',
              reference_no: 'OPENING'
            },
            isLocalFallback
          );
        }
      };

      await upsertOne(existingA, partnerA, openAmtA, openDescA);
      await upsertOne(existingB, partnerB, openAmtB, openDescB);
      await loadAllData();
      setShowOpeningModal(false);
      setStatusMsg('Opening Capital balances saved successfully.');
      setTimeout(() => setStatusMsg(''), 4000);
    } catch (err) {
      alert('Failed to save opening capital: ' + (err.message || 'Error'));
    } finally {
      setSavingOpening(false);
    }
  };

  // Open Settings Modal
  const openSettingsModal = () => {
    setCfgPartnerA(partnerA);
    setCfgPartnerB(partnerB);
    setCfgRatioA(String(Number(settings.partner_a_ratio).toFixed(2)));
    setCfgRatioB(String(Number(settings.partner_b_ratio).toFixed(2)));
    setCfgNewPin('');
    setShowSettingsModal(true);
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    const rA = Number(cfgRatioA);
    const rB = Number(cfgRatioB);
    if (Math.abs((rA + rB) - 100) > 0.25) {
      alert('Capital share percentages must add up to 100% (e.g. 66.67 + 33.33 or 50 + 50).');
      return;
    }
    if (cfgNewPin && (cfgNewPin.trim().length < 4 || cfgNewPin.trim().length > 6)) {
      alert('PIN must be 4 to 6 digits.');
      return;
    }
    try {
      setSavingSettings(true);
      await updatePartnerCapitalSettings(
        {
          id: settings.id,
          pin_code: cfgNewPin.trim() || settings.pin_code || '1234',
          partner_a_name: cfgPartnerA.trim().toUpperCase(),
          partner_b_name: cfgPartnerB.trim().toUpperCase(),
          partner_a_ratio: rA,
          partner_b_ratio: rB
        },
        isLocalFallback
      );
      await loadAllData();
      setShowSettingsModal(false);
      setStatusMsg('Capital ratio & security settings updated.');
      setTimeout(() => setStatusMsg(''), 4000);
    } catch (err) {
      alert('Failed to update settings: ' + (err.message || 'Error'));
    } finally {
      setSavingSettings(false);
    }
  };

  // Export Capital Statement to Excel
  const exportToExcel = () => {
    const wsData = [
      ['DKPT EXPORTS PVT LTD'],
      ['Partner Capital & Investment Equalization Statement (Confidential)'],
      [`Generated On: ${new Date().toLocaleDateString('en-IN')} ${new Date().toLocaleTimeString('en-IN')}`],
      [],
      ['PARTNER CAPITAL SUMMARY', 'Share Ratio (%)', 'Actual Net Capital (₹)', 'Required Share (₹)', 'Surplus / (Shortfall) (₹)'],
      [partnerA, `${(shareA * 100).toFixed(2)}%`, summary.netA, Math.round(summary.reqA), Math.round(summary.diffA)],
      [partnerB, `${(shareB * 100).toFixed(2)}%`, summary.netB, Math.round(summary.reqB), Math.round(summary.diffB)],
      ['TOTAL FIRM CAPITAL POOL', '100.00%', summary.totalPool, summary.totalPool, 0],
      [],
      ['EQUALIZATION GUIDANCE'],
      ['Direct Inter-Partner Equalization / Withdrawal Needed', Math.round(summary.settlementTransferNeeded)],
      [`Additional Capital Required from ${summary.underPartner} (If ${summary.overPartner} Does Not Withdraw)`, Math.round(summary.zeroWithdrawalInfuseNeeded)],
      [],
      ['CHRONOLOGICAL CAPITAL LEDGER'],
      ['Date', 'Partner', 'Category', 'Description', 'Ref / Bill No', 'Capital In (+ ₹)', 'Withdrawal (- ₹)', 'Partner Running Net (₹)']
    ];

    enrichedEntries.forEach((row) => {
      wsData.push([
        formatDate(row.entry_date),
        row.partner_name,
        ENTRY_TYPE_META[row.entry_type]?.short || row.entry_type,
        row.description,
        row.reference_no || '-',
        row.direction === 'credit' ? row.amount : 0,
        row.direction === 'debit' ? row.amount : 0,
        row.partnerRunning
      ]);
    });

    wsData.push([]);
    wsData.push([partnerA, partnerB, 'RAJIV PAL (Authorized Signatory - For DKPT EXPORTS PVT LTD)']);

    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Partner Capital');
    XLSX.writeFile(wb, `DKPT_EXPORTS_Partner_Capital_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handlePrintOrPDF = () => {
    const orig = document.title;
    document.title = `DKPT_EXPORTS_Partner_Capital_Statement_${new Date().toISOString().slice(0, 10)}`;
    window.print();
    setTimeout(() => { document.title = orig; }, 1500);
  };

  // ===========================================================================
  // PIN LOCK SCREEN GATE
  // ===========================================================================
  if (!isUnlocked) {
    return (
      <div style={{ minHeight: '78vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem' }}>
        <div className="glass-card" style={{ width: '100%', maxWidth: '420px', padding: '2rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '1rem', boxShadow: '0 20px 25px -5px rgba(15, 23, 42, 0.1)', textAlign: 'center' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '16px', background: 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem auto' }}>
            <Lock size={28} />
          </div>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', margin: '0 0 0.35rem 0' }}>
            Partner Capital Account
          </h1>
          <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '0 0 1.25rem 0' }}>
            <strong>DKPT EXPORTS PVT LTD</strong> — Restricted Owner & MD Equity Ledger. Enter your security PIN to view or modify capital investments.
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
                title={showPinText ? 'Hide PIN' : 'Show PIN'}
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
              <Unlock size={17} /> {loading ? 'Verifying...' : 'Unlock Capital Ledger'}
            </button>
          </form>

          <p style={{ fontSize: '0.74rem', color: '#94a3b8', marginTop: '1rem', marginBottom: 0 }}>
            Default initial PIN is <strong>1234</strong>. Changeable anytime in Capital Settings after unlocking.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="partner-sheet-container" style={{ maxWidth: '1280px', margin: '0 auto', paddingBottom: '3rem' }}>
      {/* Print Letterhead */}
      <div className="print-only" style={{ marginBottom: '0.9rem', borderBottom: '2px solid #0f172a', paddingBottom: '0.45rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1 style={{ fontSize: '1.35rem', fontWeight: 900, color: '#0f172a', margin: 0 }}>DKPT EXPORTS PVT LTD</h1>
            <h2 style={{ fontSize: '0.95rem', fontWeight: 700, color: '#334155', margin: '0.15rem 0 0 0', textTransform: 'uppercase' }}>
              Partner Capital Account & Investment Equalization Statement
            </h2>
            <p style={{ fontSize: '0.8rem', color: '#475569', margin: '0.2rem 0 0 0' }}>
              Capital Ratio: <strong>{partnerA} ({(shareA * 100).toFixed(2)}%)</strong> : <strong>{partnerB} ({(shareB * 100).toFixed(2)}%)</strong>
            </p>
          </div>
          <div style={{ textAlign: 'right', fontSize: '0.76rem', color: '#64748b' }}>
            <p style={{ margin: 0 }}><strong>Date:</strong> {new Date().toLocaleDateString('en-IN')}</p>
            <p style={{ margin: '0.12rem 0 0 0' }}><strong>Classification:</strong> Confidential / Partners Only</p>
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
                Partner Capital & Investment Equalization Ledger
              </h1>
              <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '0.12rem 0 0 0' }}>
                DKPT EXPORTS PVT LTD — Machinery capital, opening balances & gradual profit recovery tracking
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={openOpeningSetupModal}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.7rem', display: 'flex', alignItems: 'center', gap: '0.3rem', color: '#1e40af', fontWeight: 700 }}
            >
              <Landmark size={14} /> Set Opening Capital
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => openAddModal('machinery_asset', partnerA)}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
            >
              <Plus size={14} /> Add Capital / Recovery
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={exportToExcel}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
            >
              <Download size={14} style={{ color: '#16a34a' }} /> Excel
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePrintOrPDF}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem', color: '#dc2626', borderColor: '#fca5a5' }}
            >
              <FileText size={14} style={{ color: '#dc2626' }} /> PDF
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePrintOrPDF}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
            >
              <Printer size={14} /> Print
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={openSettingsModal}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
              title="Configure Capital Share % & Change PIN"
            >
              <Settings size={14} /> Ratio & PIN
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={loadAllData}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.6rem' }}
              title="Refresh"
            >
              <RotateCcw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleLockSheet}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.3rem', color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }}
            >
              <Lock size={14} /> Lock
            </button>
          </div>
        </div>
      </div>

      {/* Setup / Status Alerts */}
      {isLocalFallback && (
        <div className="no-print" style={{ padding: '0.75rem 1rem', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '0.5rem', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', fontSize: '0.82rem', color: '#92400e' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <AlertCircle size={17} style={{ flexShrink: 0, color: '#d97706' }} />
            <span>
              <strong>Local Trial Preview Mode:</strong> Data is currently stored in your browser. Run the 1-time SQL script in Supabase Dashboard SQL Editor to enable permanent Cloud Sync across devices.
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
        <div className="no-print" style={{ padding: '0.75rem 1rem', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '0.5rem', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', fontSize: '0.82rem', color: '#1e40af' }}>
          <span>Supabase tables detected! You have local trial entries ready to upload to the Cloud database.</span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSyncLocalToCloud}
            style={{ fontSize: '0.76rem', padding: '0.32rem 0.7rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
          >
            <CloudUpload size={14} /> Sync Local Entries to Supabase
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="no-print" style={{ padding: '0.65rem 1rem', background: '#dcfce7', border: '1px solid #86efac', borderRadius: '0.5rem', marginBottom: '1rem', fontSize: '0.82rem', color: '#166534', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <CheckCircle2 size={16} /> <span>{statusMsg}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 1: EXECUTIVE CAPITAL & EQUALIZATION CARDS                         */}
      {/* ========================================================================= */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
        {/* Card 1: Total Capital Pool */}
        <div className="glass-card" style={{ padding: '1.1rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Total Firm Net Capital Pool</span>
            <Landmark size={18} style={{ color: '#1e40af' }} />
          </div>
          <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#0f172a', marginTop: '0.35rem' }}>
            ₹ {summary.totalPool.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '0.25rem' }}>
            Machinery / Assets: ₹ {summary.machineryTotal.toLocaleString('en-IN')} | Recoveries: ₹ {summary.recoveryTotal.toLocaleString('en-IN')}
          </div>
        </div>

        {/* Card 2: Partner A Capital Status */}
        <div className="glass-card" style={{ padding: '1.1rem', background: summary.diffA >= -1 ? '#f0fdf4' : '#fff1f2', border: `1px solid ${summary.diffA >= -1 ? '#bbf7d0' : '#fecdd3'}`, borderRadius: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0f172a' }}>{partnerA}</span>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, background: '#ffffff', padding: '0.15rem 0.45rem', borderRadius: '1rem', border: '1px solid #cbd5e1' }}>
              Share: {(shareA * 100).toFixed(2)}%
            </span>
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '0.35rem' }}>
            ₹ {summary.netA.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '0.2rem' }}>
            Required Share ({(shareA * 100).toFixed(1)}% of Pool): ₹ {Math.round(summary.reqA).toLocaleString('en-IN')}
          </div>
          <div style={{ fontSize: '0.78rem', fontWeight: 800, marginTop: '0.3rem', color: Math.abs(summary.diffA) < 1 ? '#15803d' : (summary.diffA > 0 ? '#15803d' : '#be123c') }}>
            {Math.abs(summary.diffA) < 1
              ? 'Balanced (Exact Share)'
              : (summary.diffA > 0
                  ? `Surplus (Over-Invested): + ₹ ${Math.round(summary.diffA).toLocaleString('en-IN')}`
                  : `Shortfall (Capital Due): - ₹ ${Math.round(Math.abs(summary.diffA)).toLocaleString('en-IN')}`)}
          </div>
        </div>

        {/* Card 3: Partner B Capital Status */}
        <div className="glass-card" style={{ padding: '1.1rem', background: summary.diffB >= -1 ? '#f0fdf4' : '#fff1f2', border: `1px solid ${summary.diffB >= -1 ? '#bbf7d0' : '#fecdd3'}`, borderRadius: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0f172a' }}>{partnerB}</span>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, background: '#ffffff', padding: '0.15rem 0.45rem', borderRadius: '1rem', border: '1px solid #cbd5e1' }}>
              Share: {(shareB * 100).toFixed(2)}%
            </span>
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0f172a', marginTop: '0.35rem' }}>
            ₹ {summary.netB.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '0.2rem' }}>
            Required Share ({(shareB * 100).toFixed(1)}% of Pool): ₹ {Math.round(summary.reqB).toLocaleString('en-IN')}
          </div>
          <div style={{ fontSize: '0.78rem', fontWeight: 800, marginTop: '0.3rem', color: Math.abs(summary.diffB) < 1 ? '#15803d' : (summary.diffB > 0 ? '#15803d' : '#be123c') }}>
            {Math.abs(summary.diffB) < 1
              ? 'Balanced (Exact Share)'
              : (summary.diffB > 0
                  ? `Surplus (Over-Invested): + ₹ ${Math.round(summary.diffB).toLocaleString('en-IN')}`
                  : `Shortfall (Capital Due): - ₹ ${Math.round(Math.abs(summary.diffB)).toLocaleString('en-IN')}`)}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SECTION 2: CAPITAL EQUALIZATION ROADMAP (DUAL ACCOUNTING CLARITY)         */}
      {/* ========================================================================= */}
      <div className="glass-card" style={{ marginBottom: '1.25rem', padding: '1.15rem 1.25rem', background: 'linear-gradient(to right, #f8fafc, #eff6ff)', border: '1px solid #bfdbfe', borderRadius: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
          <div>
            <h2 style={{ fontSize: '1rem', fontWeight: 800, color: '#1e3a8a', margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <TrendingUp size={18} /> Capital Equalization Tracker
            </h2>
            <p style={{ fontSize: '0.78rem', color: '#475569', margin: '0.15rem 0 0 0' }}>
              {summary.totalPool === 0
                ? 'Set Opening Capital or add your first Machinery / Cash investment to begin tracking.'
                : (summary.settlementTransferNeeded < 1
                    ? 'Both partners are 100% aligned with their agreed capital share ratio.'
                    : `${summary.underPartner} is currently under-invested relative to ${summary.overPartner}. Track gradual recovery below:`)}
            </p>
          </div>

          {summary.settlementTransferNeeded >= 1 && (
            <div className="no-print" style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openAddModal('profit_retained', summary.underPartner)}
                style={{ fontSize: '0.76rem', padding: '0.35rem 0.7rem', background: '#7c3aed', borderColor: '#7c3aed', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
              >
                <Plus size={13} /> Record Profit / Gradual Recovery ({summary.underPartner.split(' ')[0]})
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => openAddModal('equalization_transfer', summary.underPartner)}
                style={{ fontSize: '0.76rem', padding: '0.35rem 0.7rem', color: '#b45309', borderColor: '#fcd34d', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
              >
                <ArrowRightLeft size={13} /> Direct Transfer to {summary.overPartner.split(' ')[0]}
              </button>
            </div>
          )}
        </div>

        {/* Dual Metrics + Progress Bar */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.85rem', marginBottom: '0.75rem' }}>
          <div style={{ background: '#ffffff', padding: '0.75rem 1rem', borderRadius: '0.5rem', border: '1px solid #dbeafe' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Option A — Additional Capital Needed in Company
            </div>
            <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#1e40af', marginTop: '0.2rem' }}>
              ₹ {Math.round(summary.zeroWithdrawalInfuseNeeded).toLocaleString('en-IN')}
            </div>
            <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.15rem' }}>
              More {summary.underPartner.split(' ')[0]} must invest/earn into firm if {summary.overPartner.split(' ')[0]} keeps full capital in
            </div>
          </div>

          <div style={{ background: '#ffffff', padding: '0.75rem 1rem', borderRadius: '0.5rem', border: '1px solid #dbeafe' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Option B — Direct Equalization / Withdrawal Difference
            </div>
            <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#b45309', marginTop: '0.2rem' }}>
              ₹ {Math.round(summary.settlementTransferNeeded).toLocaleString('en-IN')}
            </div>
            <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.15rem' }}>
              Direct inter-partner settlement from {summary.underPartner.split(' ')[0]} to {summary.overPartner.split(' ')[0]} on current pool
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: 700, color: '#1e3a8a', marginBottom: '0.25rem' }}>
            <span>Capital Share Alignment Progress ({summary.underPartner})</span>
            <span>{summary.alignmentPercent.toFixed(1)}% Funded</span>
          </div>
          <div style={{ width: '100%', height: '10px', background: '#dbeafe', borderRadius: '1rem', overflow: 'hidden' }}>
            <div
              style={{
                width: `${summary.alignmentPercent}%`,
                height: '100%',
                background: summary.alignmentPercent >= 99.9 ? '#16a34a' : 'linear-gradient(90deg, #2563eb, #7c3aed)',
                transition: 'width 0.35s ease'
              }}
            />
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SECTION 3: CHRONOLOGICAL PARTNER CAPITAL LEDGER                           */}
      {/* ========================================================================= */}
      <div className="glass-card" style={{ padding: '1.15rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
          <div className="no-print" style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {[
              { id: 'all', label: `All Entries (${entries.length})` },
              { id: 'partner_a', label: partnerA },
              { id: 'partner_b', label: partnerB },
              { id: 'recovery', label: 'Recoveries & Transfers' }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                style={{
                  fontSize: '0.76rem',
                  padding: '0.35rem 0.7rem',
                  borderRadius: '0.4rem',
                  border: activeTab === tab.id ? '1px solid #1e40af' : '1px solid #cbd5e1',
                  background: activeTab === tab.id ? '#1e40af' : '#f8fafc',
                  color: activeTab === tab.id ? '#ffffff' : '#334155',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="no-print" style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: '0.6rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              type="text"
              placeholder="Search description, ref..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ padding: '0.32rem 0.65rem 0.32rem 1.8rem', fontSize: '0.8rem', border: '1px solid #cbd5e1', borderRadius: '0.35rem', outline: 'none', width: '200px' }}
            />
          </div>
        </div>

        <div className="table-container" style={{ border: '1px solid #e2e8f0', borderRadius: '0.4rem' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '0.5rem 0.7rem', fontSize: '0.78rem', width: '11%' }}>Date</th>
                <th style={{ padding: '0.5rem 0.7rem', fontSize: '0.78rem', width: '15%' }}>Partner</th>
                <th style={{ padding: '0.5rem 0.7rem', fontSize: '0.78rem', width: '14%' }}>Category</th>
                <th style={{ padding: '0.5rem 0.7rem', fontSize: '0.78rem', width: '25%' }}>Description / Ref</th>
                <th style={{ padding: '0.5rem 0.7rem', fontSize: '0.78rem', textAlign: 'right', width: '11%', color: '#15803d' }}>Capital In (+ ₹)</th>
                <th style={{ padding: '0.5rem 0.7rem', fontSize: '0.78rem', textAlign: 'right', width: '11%', color: '#b91c1c' }}>Withdrawn (- ₹)</th>
                <th style={{ padding: '0.5rem 0.7rem', fontSize: '0.78rem', textAlign: 'right', width: '13%', color: '#1e3a8a' }}>Partner Net (₹)</th>
                <th style={{ padding: '0.5rem 0.7rem', fontSize: '0.78rem', textAlign: 'center', width: '8%' }} className="no-print">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan="8" style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8', fontSize: '0.85rem' }}>
                    No capital ledger entries found. Click <strong>"Set Opening Capital"</strong> or <strong>"Add Capital / Recovery"</strong> above to start.
                  </td>
                </tr>
              ) : (
                filteredEntries.map((row) => {
                  const meta = ENTRY_TYPE_META[row.entry_type] || { short: row.entry_type, color: '#334155', bg: '#f1f5f9' };
                  return (
                    <tr key={row.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.48rem 0.7rem', fontSize: '0.8rem', fontWeight: 600, color: '#334155' }}>
                        {formatDate(row.entry_date)}
                      </td>
                      <td style={{ padding: '0.48rem 0.7rem', fontSize: '0.8rem', fontWeight: 700, color: '#0f172a' }}>
                        {row.partner_name}
                      </td>
                      <td style={{ padding: '0.48rem 0.7rem', fontSize: '0.74rem' }}>
                        <span style={{ display: 'inline-block', padding: '0.15rem 0.45rem', borderRadius: '0.35rem', background: meta.bg, color: meta.color, fontWeight: 700 }}>
                          {meta.short}
                        </span>
                      </td>
                      <td style={{ padding: '0.48rem 0.7rem', fontSize: '0.82rem', color: '#1e293b' }}>
                        <div>{row.description}</div>
                        {row.reference_no && (
                          <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Ref: {row.reference_no}</div>
                        )}
                      </td>
                      <td style={{ padding: '0.48rem 0.7rem', textAlign: 'right', fontWeight: 700, color: '#15803d', fontSize: '0.84rem' }}>
                        {row.direction === 'credit' ? `₹ ${row.amount.toLocaleString('en-IN')}` : '-'}
                      </td>
                      <td style={{ padding: '0.48rem 0.7rem', textAlign: 'right', fontWeight: 700, color: '#b91c1c', fontSize: '0.84rem' }}>
                        {row.direction === 'debit' ? `₹ ${row.amount.toLocaleString('en-IN')}` : '-'}
                      </td>
                      <td style={{ padding: '0.48rem 0.7rem', textAlign: 'right', fontWeight: 800, color: '#1e3a8a', fontSize: '0.84rem' }}>
                        ₹ {row.partnerRunning.toLocaleString('en-IN')}
                      </td>
                      <td style={{ padding: '0.48rem 0.5rem', textAlign: 'center' }} className="no-print">
                        <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#2563eb', padding: '0.15rem' }}
                            title="Edit entry"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEntry(row)}
                            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#ef4444', padding: '0.15rem' }}
                            title="Delete entry"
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
                <td colSpan="4" style={{ padding: '0.55rem 0.7rem', fontSize: '0.84rem', color: '#0f172a' }}>
                  Combined Pool Totals (Net Capital = ₹ {summary.totalPool.toLocaleString('en-IN')})
                </td>
                <td style={{ padding: '0.55rem 0.7rem', textAlign: 'right', color: '#15803d', fontSize: '0.88rem' }}>
                  ₹ {(summary.totalInA + summary.totalInB).toLocaleString('en-IN')}
                </td>
                <td style={{ padding: '0.55rem 0.7rem', textAlign: 'right', color: '#b91c1c', fontSize: '0.88rem' }}>
                  ₹ {(summary.totalOutA + summary.totalOutB).toLocaleString('en-IN')}
                </td>
                <td style={{ padding: '0.55rem 0.7rem', textAlign: 'right', color: '#1e3a8a', fontSize: '0.9rem' }}>
                  ₹ {summary.totalPool.toLocaleString('en-IN')}
                </td>
                <td className="no-print"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Print Signatures Block */}
      <div className="print-only print-signatures-block" style={{ marginTop: '1.5rem', paddingTop: '0.75rem', display: 'flex', justifyContent: 'space-between', padding: '0 1.5rem' }}>
        <div style={{ textAlign: 'center', width: '200px' }}>
          <div style={{ borderBottom: '1.5px solid #0f172a', height: '36px', marginBottom: '0.35rem' }}></div>
          <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>{partnerA}</div>
          <div style={{ fontSize: '0.72rem', color: '#475569' }}>Partner Signature</div>
        </div>
        <div style={{ textAlign: 'center', width: '200px' }}>
          <div style={{ borderBottom: '1.5px solid #0f172a', height: '36px', marginBottom: '0.35rem' }}></div>
          <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>{partnerB}</div>
          <div style={{ fontSize: '0.72rem', color: '#475569' }}>Partner Signature</div>
        </div>
        <div style={{ textAlign: 'center', width: '210px' }}>
          <div style={{ borderBottom: '1.5px solid #0f172a', height: '36px', marginBottom: '0.35rem' }}></div>
          <div style={{ fontSize: '0.82rem', fontWeight: 800 }}>RAJIV PAL</div>
          <div style={{ fontSize: '0.72rem', color: '#475569' }}>Authorized Signatory</div>
          <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#1e3a8a' }}>For DKPT EXPORTS PVT LTD</div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: ADD / EDIT CAPITAL OR RECOVERY ENTRY                             */}
      {/* ========================================================================= */}
      {showEntryModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '500px', padding: '1.5rem', background: '#ffffff', borderRadius: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                {editingEntryId ? 'Edit Capital Entry' : 'Add Capital / Recovery Entry'}
              </h3>
              <button type="button" onClick={() => setShowEntryModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEntry}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Entry Date *</label>
                  <input type="date" className="input-field" value={formDate} onChange={(e) => setFormDate(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
                </div>
                <div>
                  <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                    {formType === 'equalization_transfer' ? 'Paying Partner (+) *' : 'Partner *'}
                  </label>
                  <select className="input-field" value={formPartner} onChange={(e) => setFormPartner(e.target.value)} style={{ width: '100%', marginBottom: 0, fontWeight: 700 }}>
                    <option value={partnerA}>{partnerA}</option>
                    <option value={partnerB}>{partnerB}</option>
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Category *</label>
                <select className="input-field" value={formType} onChange={(e) => setFormType(e.target.value)} style={{ width: '100%', marginBottom: 0, fontWeight: 600 }}>
                  <option value="machinery_asset">Machinery / Fixed Asset Investment (+ Capital In)</option>
                  <option value="cash_bank">Cash / Bank Capital Infused (+ Capital In)</option>
                  <option value="profit_retained">Profit Retained / Gradual Recovery Credit (+ Capital In)</option>
                  {!editingEntryId && (
                    <option value="equalization_transfer">Direct Inter-Partner Equalization Transfer (From → To)</option>
                  )}
                  <option value="withdrawal">Capital Withdrawal / Drawings (- Capital Out)</option>
                  <option value="opening">Opening Capital Balance (+ Capital In)</option>
                </select>
                {formType === 'equalization_transfer' && !editingEntryId && (
                  <p style={{ fontSize: '0.72rem', color: '#b45309', margin: '0.25rem 0 0 0' }}>
                    Records +{formPartner} Capital In and automatically deducts from {formPartner === partnerA ? partnerB : partnerA} (keeps total pool unchanged).
                  </p>
                )}
              </div>

              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Amount (₹) *</label>
                <input type="number" step="any" className="input-field" placeholder="0.00" value={formAmount} onChange={(e) => setFormAmount(e.target.value)} style={{ width: '100%', fontWeight: 800, fontSize: '1.05rem', color: '#1e40af', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Description / Machinery / Recovery Note *</label>
                <input type="text" className="input-field" placeholder="e.g. Embroidery Machine Purchase, Q3 Profit Share Adjusted..." value={formDesc} onChange={(e) => setFormDesc(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '1.15rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Invoice / Bank Ref No (Optional)</label>
                <input type="text" className="input-field" placeholder="e.g. INV-204, NEFT Ref..." value={formRef} onChange={(e) => setFormRef(e.target.value)} style={{ width: '100%', marginBottom: 0 }} />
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
      {/* MODAL 2: FIRST-TIME OPENING CAPITAL SETUP                                 */}
      {/* ========================================================================= */}
      {showOpeningModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '500px', padding: '1.5rem', background: '#ffffff', borderRadius: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>Set Opening Capital Balances</h3>
              <button type="button" onClick={() => setShowOpeningModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '0 0 1rem 0' }}>
              Enter the initial capital / machinery investment brought in by each partner at setup.
            </p>

            <form onSubmit={handleSaveOpeningCapital}>
              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Opening As-Of Date *</label>
                <input type="date" className="input-field" value={openDate} onChange={(e) => setOpenDate(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
              </div>

              <div style={{ padding: '0.85rem', background: '#f8fafc', borderRadius: '0.5rem', border: '1px solid #e2e8f0', marginBottom: '0.85rem' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#1e3a8a', marginBottom: '0.45rem' }}>{partnerA} (Opening)</div>
                <input type="number" step="any" className="input-field" placeholder="Opening Capital Amount (₹)" value={openAmtA} onChange={(e) => setOpenAmtA(e.target.value)} style={{ width: '100%', marginBottom: '0.45rem', fontWeight: 700 }} />
                <input type="text" className="input-field" placeholder="Description / Assets" value={openDescA} onChange={(e) => setOpenDescA(e.target.value)} style={{ width: '100%', marginBottom: 0, fontSize: '0.8rem' }} />
              </div>

              <div style={{ padding: '0.85rem', background: '#f8fafc', borderRadius: '0.5rem', border: '1px solid #e2e8f0', marginBottom: '1.15rem' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#1e3a8a', marginBottom: '0.45rem' }}>{partnerB} (Opening)</div>
                <input type="number" step="any" className="input-field" placeholder="Opening Capital Amount (₹)" value={openAmtB} onChange={(e) => setOpenAmtB(e.target.value)} style={{ width: '100%', marginBottom: '0.45rem', fontWeight: 700 }} />
                <input type="text" className="input-field" placeholder="Description / Assets" value={openDescB} onChange={(e) => setOpenDescB(e.target.value)} style={{ width: '100%', marginBottom: 0, fontSize: '0.8rem' }} />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowOpeningModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={savingOpening}>{savingOpening ? 'Saving...' : 'Save Opening Balances'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: SETTINGS (SHARE RATIO & SECURITY PIN)                            */}
      {/* ========================================================================= */}
      {showSettingsModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div className="glass-card" style={{ width: '100%', maxWidth: '460px', padding: '1.5rem', background: '#ffffff', borderRadius: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>Capital Ratio & Security PIN</h3>
              <button type="button" onClick={() => setShowSettingsModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSettings}>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
                <button type="button" className="btn btn-secondary" style={{ fontSize: '0.74rem', padding: '0.28rem 0.6rem' }} onClick={() => { setCfgRatioA('66.67'); setCfgRatioB('33.33'); }}>
                  Preset: 2/3 : 1/3 (66.67% / 33.33%)
                </button>
                <button type="button" className="btn btn-secondary" style={{ fontSize: '0.74rem', padding: '0.28rem 0.6rem' }} onClick={() => { setCfgRatioA('50.00'); setCfgRatioB('50.00'); }}>
                  Preset: 50% / 50%
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.6rem', marginBottom: '0.75rem' }}>
                <div>
                  <label className="input-label" style={{ fontSize: '0.78rem', fontWeight: 600 }}>Partner A Name</label>
                  <input type="text" className="input-field" value={cfgPartnerA} onChange={(e) => setCfgPartnerA(e.target.value)} style={{ width: '100%', marginBottom: 0, fontWeight: 700 }} required />
                </div>
                <div>
                  <label className="input-label" style={{ fontSize: '0.78rem', fontWeight: 600 }}>Share %</label>
                  <input type="number" step="0.01" className="input-field" value={cfgRatioA} onChange={(e) => setCfgRatioA(e.target.value)} style={{ width: '100%', marginBottom: 0, fontWeight: 700 }} required />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.6rem', marginBottom: '0.85rem' }}>
                <div>
                  <label className="input-label" style={{ fontSize: '0.78rem', fontWeight: 600 }}>Partner B Name</label>
                  <input type="text" className="input-field" value={cfgPartnerB} onChange={(e) => setCfgPartnerB(e.target.value)} style={{ width: '100%', marginBottom: 0, fontWeight: 700 }} required />
                </div>
                <div>
                  <label className="input-label" style={{ fontSize: '0.78rem', fontWeight: 600 }}>Share %</label>
                  <input type="number" step="0.01" className="input-field" value={cfgRatioB} onChange={(e) => setCfgRatioB(e.target.value)} style={{ width: '100%', marginBottom: 0, fontWeight: 700 }} required />
                </div>
              </div>

              <div style={{ marginBottom: '1.15rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Change Security PIN (Leave blank to keep current)</label>
                <input type="password" inputMode="numeric" maxLength={6} placeholder="New 4–6 digit PIN" value={cfgNewPin} onChange={(e) => setCfgNewPin(e.target.value)} className="input-field" style={{ width: '100%', marginBottom: 0 }} />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowSettingsModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={savingSettings}>{savingSettings ? 'Saving...' : 'Save Settings'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PartnerCapital;
