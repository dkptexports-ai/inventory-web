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
  User
} from 'lucide-react';
import * as XLSX from 'xlsx';

const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('T')[0].split('-');
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
  return dateStr;
};

const ENTRY_TYPE_META = {
  opening: { label: 'Opening Balance Receivable', short: 'Opening', dir: 'debit', color: '#1e40af', bg: '#eff6ff' },
  investment_due: { label: 'New Machinery / Investment Share Due', short: 'New Investment', dir: 'debit', color: '#0369a1', bg: '#e0f2fe' },
  pnl_profit: { label: 'Monthly P&L Profit Share Adjusted', short: 'P&L Profit', dir: 'credit', color: '#15803d', bg: '#dcfce7' },
  pnl_loss: { label: 'Monthly P&L Loss Share Added', short: 'P&L Loss', dir: 'debit', color: '#b91c1c', bg: '#fee2e2' },
  cash_paid: { label: 'Direct Cash / Bank Paid by Partner', short: 'Cash / Bank Paid', dir: 'credit', color: '#7c3aed', bg: '#f5f3ff' },
  // Legacy compatibility labels
  machinery_asset: { label: 'Machinery / Asset Share', short: 'Machinery', dir: 'debit', color: '#0369a1', bg: '#e0f2fe' },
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

  // Modal: Opening Balance
  const [showOpeningModal, setShowOpeningModal] = useState(false);
  const [openDate, setOpenDate] = useState(new Date().toISOString().split('T')[0]);
  const [openAmount, setOpenAmount] = useState('');
  const [openDesc, setOpenDesc] = useState('Opening Capital Investment Share Receivable');
  const [savingOpening, setSavingOpening] = useState(false);

  // Modal: Add / Edit Entry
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
      if (cfgRes?.settings) {
        setSettings(cfgRes.settings);
      }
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

  // Compute clean Passbook ledger & running balance
  // Note: 'debit' = Capital Receivable Due (+), 'credit' = Adjusted via P&L / Cash Paid (-)
  const { passbookRows, summary } = useMemo(() => {
    const sorted = [...entries].sort((a, b) => {
      const cmp = String(a.entry_date).localeCompare(String(b.entry_date));
      if (cmp !== 0) return cmp;
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });

    let runningBalance = 0;
    let totalDue = 0;
    let totalAdjusted = 0;

    const rows = sorted.map((row) => {
      const amt = Number(row.amount) || 0;
      const isDue = row.direction === 'debit';
      if (isDue) {
        totalDue += amt;
        runningBalance += amt;
      } else {
        totalAdjusted += amt;
        runningBalance -= amt;
      }
      return {
        ...row,
        amount: amt,
        isDue,
        runningBalance
      };
    });

    const progressPct = totalDue > 0
      ? Math.min(100, Math.max(0, (totalAdjusted / totalDue) * 100))
      : (totalAdjusted > 0 ? 100 : 0);

    return {
      passbookRows: rows,
      summary: {
        totalDue,
        totalAdjusted,
        remainingBalance: totalDue - totalAdjusted,
        progressPct
      }
    };
  }, [entries]);

  // Open / Save Opening Balance (Updates React state directly -> 0 extra read egress)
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

  // Add / Edit Entry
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

  // Excel Export (Clean Passbook)
  const exportToExcel = () => {
    const wsData = [
      ['DKPT EXPORTS PVT LTD'],
      [`Partner Capital Account Statement - ${selectedPartner}`],
      [`Generated On: ${new Date().toLocaleDateString('en-IN')} ${new Date().toLocaleTimeString('en-IN')}`],
      [],
      ['Total Investment Share Due (₹)', summary.totalDue],
      ['Total Adjusted via P&L & Payments (₹)', summary.totalAdjusted],
      ['Net Balance Still Receivable (₹)', summary.remainingBalance],
      [],
      ['Date', 'Category', 'Particulars / Period', 'Ref', 'Receivable (+ ₹)', 'Adjusted / Paid (- ₹)', 'Remaining Balance (₹)']
    ];

    passbookRows.forEach((row) => {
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
    const safePartner = selectedPartner.replace(/\s+/g, '_');
    XLSX.writeFile(wb, `DKPT_EXPORTS_${safePartner}_Capital_Statement.xlsx`);
  };

  const handlePrintOrPDF = () => {
    const orig = document.title;
    const safePartner = selectedPartner.replace(/\s+/g, '_');
    document.title = `DKPT_EXPORTS_${safePartner}_Capital_Statement`;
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
    <div className="partner-sheet-container" style={{ maxWidth: '1200px', margin: '0 auto', paddingBottom: '3rem' }}>
      {/* Print Letterhead */}
      <div className="print-only" style={{ marginBottom: '0.9rem', borderBottom: '2px solid #0f172a', paddingBottom: '0.45rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1 style={{ fontSize: '1.35rem', fontWeight: 900, color: '#0f172a', margin: 0 }}>DKPT EXPORTS PVT LTD</h1>
            <h2 style={{ fontSize: '0.95rem', fontWeight: 700, color: '#334155', margin: '0.15rem 0 0 0', textTransform: 'uppercase' }}>
              Partner Capital Account Statement
            </h2>
            <p style={{ fontSize: '0.82rem', color: '#475569', margin: '0.2rem 0 0 0' }}>
              Partner Name: <strong>{selectedPartner}</strong>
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
                DKPT EXPORTS PVT LTD — Capital investment receivable, P&L share adjustments & balance due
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
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.7rem', display: 'flex', alignItems: 'center', gap: '0.3rem', color: '#1e40af', fontWeight: 700 }}
            >
              <Landmark size={14} /> Set Opening Balance
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={openAddEntryModal}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
            >
              <Plus size={14} /> Add Entry
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={exportToExcel}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.6rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
            >
              <Download size={14} style={{ color: '#16a34a' }} /> Excel
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePrintOrPDF}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.6rem', display: 'flex', alignItems: 'center', gap: '0.3rem', color: '#dc2626', borderColor: '#fca5a5' }}
            >
              <FileText size={14} style={{ color: '#dc2626' }} /> PDF
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePrintOrPDF}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.6rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
            >
              <Printer size={14} /> Print
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => { setNewPinValue(''); setShowPinModal(true); }}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.6rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
              title="Change Security PIN"
            >
              <KeyRound size={14} /> PIN
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => loadEntriesForPartner(selectedPartner)}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.55rem' }}
              title="Refresh"
            >
              <RotateCcw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleLockSheet}
              style={{ fontSize: '0.78rem', padding: '0.38rem 0.6rem', display: 'flex', alignItems: 'center', gap: '0.3rem', color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }}
            >
              <Lock size={14} /> Lock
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
      {/* 3 SIMPLE SUMMARY CARDS (2-SECOND MD CLARITY)                              */}
      {/* ========================================================================= */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
        {/* Card 1 */}
        <div className="glass-card" style={{ padding: '1.15rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            1. Total Investment Share Due
          </span>
          <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#1e3a8a', marginTop: '0.35rem' }}>
            ₹ {summary.totalDue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </div>
          <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0.2rem 0 0 0' }}>
            Opening capital + any new capital / loss added
          </p>
        </div>

        {/* Card 2 */}
        <div className="glass-card" style={{ padding: '1.15rem', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '0.75rem' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>
            2. Total Adjusted (P&L Profit + Cash)
          </span>
          <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#15803d', marginTop: '0.35rem' }}>
            ₹ {summary.totalAdjusted.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </div>
          <p style={{ fontSize: '0.75rem', color: '#166534', margin: '0.2rem 0 0 0' }}>
            Recovered via monthly Profit & Loss / direct payments
          </p>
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
          <div style={{ fontSize: '1.65rem', fontWeight: 900, color: summary.remainingBalance > 0 ? '#e11d48' : '#15803d', marginTop: '0.35rem' }}>
            ₹ {Math.abs(summary.remainingBalance).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </div>
          <div style={{ marginTop: '0.45rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '0.2rem' }}>
              <span>Recovery Progress</span>
              <span>{summary.progressPct.toFixed(1)}% Recovered</span>
            </div>
            <div style={{ width: '100%', height: '7px', background: '#e2e8f0', borderRadius: '1rem', overflow: 'hidden' }}>
              <div style={{ width: `${summary.progressPct}%`, height: '100%', background: summary.remainingBalance <= 0 ? '#16a34a' : '#2563eb' }} />
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SIMPLE PASSBOOK TABLE                                                     */}
      {/* ========================================================================= */}
      <div className="glass-card" style={{ padding: '1.15rem', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h2 style={{ fontSize: '1rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
            {selectedPartner} — Capital Account Passbook
          </h2>
          <span className="no-print" style={{ fontSize: '0.76rem', color: '#64748b' }}>
            Tip: Monthly Profit & Loss share can be posted directly from the <strong>Profit & Loss</strong> page.
          </span>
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
              {passbookRows.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '2.25rem', color: '#94a3b8', fontSize: '0.86rem' }}>
                    No entries yet for <strong>{selectedPartner}</strong>. Click <strong>"Set Opening Balance"</strong> above to enter initial investment due.
                  </td>
                </tr>
              ) : (
                passbookRows.map((row) => {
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
                  Passbook Totals ({selectedPartner})
                </td>
                <td style={{ padding: '0.6rem 0.75rem', textAlign: 'right', color: '#b91c1c', fontSize: '0.9rem' }}>
                  ₹ {summary.totalDue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </td>
                <td style={{ padding: '0.6rem 0.75rem', textAlign: 'right', color: '#15803d', fontSize: '0.9rem' }}>
                  ₹ {summary.totalAdjusted.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </td>
                <td style={{ padding: '0.6rem 0.75rem', textAlign: 'right', color: '#1e3a8a', fontSize: '0.95rem' }}>
                  ₹ {summary.remainingBalance.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </td>
                <td className="no-print"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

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
              Total investment share receivable from <strong>{selectedPartner}</strong> as opening balance.
            </p>

            <form onSubmit={handleSaveOpening}>
              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Opening Date *</label>
                <input type="date" className="input-field" value={openDate} onChange={(e) => setOpenDate(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
              </div>

              <div style={{ marginBottom: '0.85rem' }}>
                <label className="input-label" style={{ fontSize: '0.8rem', fontWeight: 600 }}>Opening Amount Receivable (₹) *</label>
                <input type="number" step="any" className="input-field" placeholder="e.g. 1000000" value={openAmount} onChange={(e) => setOpenAmount(e.target.value)} style={{ width: '100%', fontWeight: 800, fontSize: '1.05rem', color: '#1e3a8a', marginBottom: 0 }} required />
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
      {/* MODAL 2: ADD / EDIT ENTRY                                                 */}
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
                  <option value="investment_due">New Machinery / Investment Share Due (+ Adds to Due)</option>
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
                <input type="text" className="input-field" placeholder="e.g. Oct 2026 P&L Adjusted, Cash Transfer, New Machine..." value={formDesc} onChange={(e) => setFormDesc(e.target.value)} style={{ width: '100%', marginBottom: 0 }} required />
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
      {/* MODAL 3: CHANGE PIN                                                       */}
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
