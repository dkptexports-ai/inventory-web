import React, { useState, useEffect, useMemo } from 'react';
import { 
  getCustomerReceipts, 
  getPurchaseRegister, 
  getPartnerLedger, 
  getSalaryPayments, 
  getPnlManualExpenses, 
  updatePnlManualExpense,
  postPnlShareToPartnerCapital
} from '../lib/api';
import { TrendingUp, TrendingDown, IndianRupee, Save, ArrowRight, CheckCircle2, CalendarDays } from 'lucide-react';

const getMonthDateRange = (monthStr) => {
  if (!monthStr) return { start: '', end: '' };
  const [y, m] = monthStr.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    start: `${y}-${String(m).padStart(2, '0')}-01`,
    end: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  };
};

const getCurrentMonthStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const ProfitAndLoss = () => {
  const initialMonth = getCurrentMonthStr();
  const initialRange = getMonthDateRange(initialMonth);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [savingManual, setSavingManual] = useState(false);
  const [postingCapital, setPostingCapital] = useState(false);
  const [capitalPostMsg, setCapitalPostMsg] = useState('');

  // Single-Click Month + Custom Date Range Filter State (defaults to Current Month for low egress)
  const [selectedMonth, setSelectedMonth] = useState(initialMonth);
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);

  const quickMonths = useMemo(() => {
    const list = [];
    const now = new Date();
    for (let i = 0; i < 6; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-IN', { month: 'short', year: 'numeric' });
      list.push({ val, label });
    }
    return list;
  }, []);

  const handleSelectMonth = (monthVal) => {
    if (!monthVal) {
      setSelectedMonth('');
      setStartDate('');
      setEndDate('');
      return;
    }
    const range = getMonthDateRange(monthVal);
    setSelectedMonth(monthVal);
    setStartDate(range.start);
    setEndDate(range.end);
  };

  // Data States
  const [receipts, setReceipts] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [anilExpenses, setAnilExpenses] = useState(0);
  const [karambirExpenses, setKarambirExpenses] = useState(0);
  const [dkptSalary, setDkptSalary] = useState(0);
  const [malikSalary, setMalikSalary] = useState(0);
  
  // Manual Expenses State
  const [manualExpenses, setManualExpenses] = useState({
    'RENT PANIPAT FACTORY': 0,
    'RENT GANAUR FACTORY': 0,
    'MALIK GST PAID EXP': 0,
    'DKPT GST PAID EXP': 0,
    'ELECTRICITY': 0
  });

  const fetchPnlData = async () => {
    try {
      setLoading(true);
      setError(null);
      
      const dateOpts = {
        startDate: startDate || undefined,
        endDate: endDate || undefined
      };

      const [
        recData, 
        purData, 
        anilData, 
        karambirData, 
        salaryData, 
        manualData
      ] = await Promise.all([
        getCustomerReceipts({ ...dateOpts, columns: 'id, date, description, amount' }),
        getPurchaseRegister({ ...dateOpts, columns: 'id, date, supplier_name, invoice_no, amount' }),
        getPartnerLedger('Anil', { ...dateOpts, columns: 'date, expense' }),
        getPartnerLedger('Karambir', { ...dateOpts, columns: 'date, expense' }),
        getSalaryPayments({ ...dateOpts, columns: 'payment_date, amount_cash, amount_bank, companies(name)' }),
        getPnlManualExpenses()
      ]);

      // Income (Receipts)
      setReceipts(recData || []);

      // Purchases
      setPurchases(purData || []);

      // Partner Expenses (Sum of 'expense' column)
      setAnilExpenses((anilData || []).reduce((sum, item) => sum + (Number(item.expense) || 0), 0));
      setKarambirExpenses((karambirData || []).reduce((sum, item) => sum + (Number(item.expense) || 0), 0));

      // Salaries (Filter by company name from the joined table if it exists, otherwise fallback to logic)
      let dkptSum = 0;
      let malikSum = 0;
      
      (salaryData || []).forEach(sal => {
        const amt = (Number(sal.amount_cash) || 0) + (Number(sal.amount_bank) || 0);
        const compName = sal.companies?.name?.toLowerCase() || '';
        if (compName.includes('dkpt')) {
          dkptSum += amt;
        } else if (compName.includes('malik')) {
          malikSum += amt;
        }
      });
      setDkptSalary(dkptSum);
      setMalikSalary(malikSum);

      // Manual Expenses
      if (manualData && manualData.length > 0) {
        const manualMap = { ...manualExpenses };
        manualData.forEach(item => {
          if (manualMap[item.head_name] !== undefined) {
            manualMap[item.head_name] = Number(item.amount) || 0;
          }
        });
        setManualExpenses(manualMap);
      }

    } catch (err) {
      console.error(err);
      setError('Failed to fetch P&L data or Manual Expenses table is missing. Did you run the SQL script?');
    } finally {
      setLoading(false);
    }
  };

  // Fetch once on mount and whenever date filters change (no duplicate fetch)
  useEffect(() => {
    setCapitalPostMsg('');
    fetchPnlData();
  }, [startDate, endDate]);

  const handleManualExpenseChange = (key, value) => {
    setManualExpenses(prev => ({
      ...prev,
      [key]: value
    }));
  };

  const handleSaveManualExpense = async (key) => {
    try {
      setSavingManual(true);
      await updatePnlManualExpense(key, Number(manualExpenses[key]) || 0);
      // alert(`Saved ${key}`);
    } catch (err) {
      console.error(err);
      alert(`Failed to save ${key}`);
    } finally {
      setSavingManual(false);
    }
  };

  // Calculations
  const totalIncome = receipts.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  
  const totalPurchases = purchases.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const totalManual = Object.values(manualExpenses).reduce((sum, val) => sum + (Number(val) || 0), 0);
  const totalExpenses = totalPurchases + totalManual + dkptSalary + malikSalary + anilExpenses + karambirExpenses;
  
  const netProfit = totalIncome - totalExpenses;
  
  // Profit Sharing
  const anilShare = netProfit * (2 / 3);
  const karambirShare = netProfit * (1 / 3);
  const isProfit = netProfit >= 0;

  const formatPeriodForCapital = () => {
    if (startDate && endDate) {
      const s = new Date(startDate);
      const e = new Date(endDate);
      if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
        return {
          label: s.toLocaleString('en-IN', { month: 'long', year: 'numeric' }),
          refKey: `PNL_${startDate}_${endDate}`,
          entryDate: endDate
        };
      }
      return {
        label: `${startDate} to ${endDate}`,
        refKey: `PNL_${startDate}_${endDate}`,
        entryDate: endDate
      };
    }
    const today = new Date().toISOString().split('T')[0];
    return {
      label: startDate ? `From ${startDate}` : (endDate ? `Up to ${endDate}` : 'Overall Period'),
      refKey: `PNL_${startDate || 'START'}_${endDate || today}`,
      entryDate: endDate || today
    };
  };

  const handleAdjustKarambirCapital = async () => {
    const absShare = Math.abs(karambirShare);
    if (absShare < 1) {
      alert('Karambir share amount is zero. Nothing to adjust.');
      return;
    }
    const { label, refKey, entryDate } = formatPeriodForCapital();
    const actionText = isProfit
      ? `REDUCE Karambir's Capital Balance Receivable by ₹ ${absShare.toLocaleString('en-IN', { maximumFractionDigits: 2 })} (Profit Adjusted)`
      : `ADD ₹ ${absShare.toLocaleString('en-IN', { maximumFractionDigits: 2 })} to Karambir's Balance Receivable (Loss Share)`;

    if (!window.confirm(`Post ${label} P&L (1/3 Share) to Partner Capital Sheet?\n\nThis will ${actionText}.`)) {
      return;
    }

    try {
      setPostingCapital(true);
      await postPnlShareToPartnerCapital({
        partnerName: 'KARAMBIR GAHALYAN',
        entryDate,
        amount: absShare,
        isProfit,
        periodLabel: label,
        refKey
      });
      setCapitalPostMsg(
        `Adjusted ₹ ${absShare.toLocaleString('en-IN', { maximumFractionDigits: 2 })} (${label}) in Karambir's Partner Capital Sheet!`
      );
    } catch (err) {
      alert(err.message || 'Failed to adjust in Partner Capital Sheet.');
    } finally {
      setPostingCapital(false);
    }
  };

  if (loading) {
    return <div style={{ padding: '2rem', textAlign: 'center' }}>Loading Profit & Loss...</div>;
  }

  return (
    <div style={{ paddingBottom: '4rem' }}>
      <header className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
        <h1 className="page-title" style={{ margin: 0 }}>Profit & Loss Statement</h1>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Month:</label>
            <input
              type="month"
              className="input-field"
              style={{ marginBottom: 0, width: 'auto', fontWeight: 700 }}
              value={selectedMonth}
              onChange={(e) => handleSelectMonth(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>From:</label>
            <input 
              type="date" 
              className="input-field" 
              style={{ marginBottom: 0, width: 'auto' }} 
              value={startDate} 
              onChange={(e) => { setSelectedMonth(''); setStartDate(e.target.value); }} 
            />
            <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>To:</label>
            <input 
              type="date" 
              className="input-field" 
              style={{ marginBottom: 0, width: 'auto' }} 
              value={endDate} 
              onChange={(e) => { setSelectedMonth(''); setEndDate(e.target.value); }} 
            />
            {(startDate || endDate) && (
              <button 
                className="btn btn-secondary" 
                style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }} 
                onClick={() => handleSelectMonth('')}
              >
                All Time
              </button>
            )}
          </div>
          <button className="btn btn-secondary" onClick={fetchPnlData}>Refresh Data</button>
        </div>
      </header>

      {/* Single-Click Quick Month Selector Bar */}
      <div className="glass-card" style={{ padding: '0.65rem 1rem', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.35rem', marginRight: '0.25rem' }}>
          <CalendarDays size={15} /> Quick Month:
        </span>
        {quickMonths.map(m => {
          const isActive = selectedMonth === m.val;
          return (
            <button
              key={m.val}
              type="button"
              onClick={() => handleSelectMonth(m.val)}
              style={{
                padding: '0.32rem 0.75rem',
                borderRadius: '0.4rem',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                border: isActive ? '1px solid #2563eb' : '1px solid var(--border-color)',
                background: isActive ? '#2563eb' : 'var(--bg-secondary)',
                color: isActive ? '#ffffff' : 'var(--text-primary)'
              }}
            >
              {m.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => handleSelectMonth('')}
          style={{
            padding: '0.32rem 0.75rem',
            borderRadius: '0.4rem',
            fontSize: '0.78rem',
            fontWeight: 700,
            cursor: 'pointer',
            border: !selectedMonth && !startDate && !endDate ? '1px solid #2563eb' : '1px solid var(--border-color)',
            background: !selectedMonth && !startDate && !endDate ? '#2563eb' : 'var(--bg-secondary)',
            color: !selectedMonth && !startDate && !endDate ? '#ffffff' : 'var(--text-primary)'
          }}
        >
          All Time
        </button>
      </div>
      
      {error && <div style={{ color: 'var(--danger)', padding: '1rem', background: 'rgba(248,81,73,0.1)', marginBottom: '1rem', borderRadius: '4px' }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginBottom: '2rem', alignItems: 'start' }}>
        
        {/* Income Side */}
        <div className="glass-card" style={{ display: 'flex', flexDirection: 'column' }}>
          <h2 style={{ fontSize: '1.25rem', marginBottom: '1rem', color: 'var(--success)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <TrendingUp size={20} /> Income
          </h2>
          
          <div style={{ marginBottom: '1rem' }}>
            <h3 style={{ fontSize: '1rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.25rem' }}>Receipts</h3>
            {receipts.length === 0 ? (
              <div style={{ padding: '0.5rem', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>No receipts found</div>
            ) : (
              receipts.map(rec => {
                const amt = Number(rec.amount) || 0;
                if (amt === 0) return null; // Hide 0 balance
                
                const d = new Date(rec.date);
                const dateStr = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                
                return (
                  <div key={rec.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', fontSize: '0.875rem' }}>
                    <span>{rec.description} <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>({dateStr})</span></span>
                    <span>₹ {amt.toFixed(2)}</span>
                  </div>
                );
              })
            )}
          </div>
          
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.75rem 0', marginTop: 'auto', borderTop: '2px solid var(--border-color)' }}>
            <span style={{ fontWeight: 'bold' }}>Total Income</span>
            <span style={{ fontWeight: 'bold', color: 'var(--success)', fontSize: '1.25rem' }}>₹ {totalIncome.toFixed(2)}</span>
          </div>
        </div>

        {/* Expense Side */}
        <div className="glass-card" style={{ display: 'flex', flexDirection: 'column' }}>
          <h2 style={{ fontSize: '1.25rem', marginBottom: '1rem', color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <TrendingDown size={20} /> Expenses
          </h2>
          
          {/* Manual Fixed Expenses */}
          <div style={{ marginBottom: '1.5rem' }}>
            <h3 style={{ fontSize: '1rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.25rem' }}>Fixed & Manual Expenses</h3>
            
            {Object.keys(manualExpenses).map(key => {
              // We show inputs for all manual expenses so they can edit them, even if 0.
              // If requirement strictly says "hide if 0", then we couldn't edit them. We'll show them.
              return (
                <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.3rem 0' }}>
                  <span style={{ fontSize: '0.875rem' }}>{key}</span>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <input 
                      type="number" 
                      className="input-field" 
                      style={{ padding: '0.2rem', width: '100px', textAlign: 'right' }} 
                      value={manualExpenses[key] === 0 ? '' : manualExpenses[key]}
                      placeholder="0"
                      onChange={(e) => handleManualExpenseChange(key, e.target.value)}
                      onBlur={() => handleSaveManualExpense(key)}
                    />
                    <button 
                      className="btn btn-secondary" 
                      style={{ padding: '0.2rem 0.5rem' }} 
                      onClick={() => handleSaveManualExpense(key)}
                      disabled={savingManual}
                      title="Save"
                    >
                      <Save size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Auto Salaries & Partners */}
          <div style={{ marginBottom: '1.5rem' }}>
            <h3 style={{ fontSize: '1rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.25rem' }}>Salaries & Partner Expenses</h3>
            
            {dkptSalary > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', fontSize: '0.875rem' }}>
                <span>DKPT SALARY PANIPAT</span>
                <span>₹ {dkptSalary.toFixed(2)}</span>
              </div>
            )}
            {malikSalary > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', fontSize: '0.875rem' }}>
                <span>MALIK SALARY GANAUR</span>
                <span>₹ {malikSalary.toFixed(2)}</span>
              </div>
            )}
            {anilExpenses > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', fontSize: '0.875rem' }}>
                <span>ANIL EXPENSE</span>
                <span>₹ {anilExpenses.toFixed(2)}</span>
              </div>
            )}
            {karambirExpenses > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', fontSize: '0.875rem' }}>
                <span>KARAMBIR EXPENSES</span>
                <span>₹ {karambirExpenses.toFixed(2)}</span>
              </div>
            )}
            
            {dkptSalary === 0 && malikSalary === 0 && anilExpenses === 0 && karambirExpenses === 0 && (
              <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>No salary or partner expenses yet.</div>
            )}
          </div>

          {/* Detailed Purchases */}
          <div style={{ marginBottom: '1rem' }}>
            <h3 style={{ fontSize: '1rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.25rem' }}>Purchases (Supplier Invoices)</h3>
            
            {purchases.length === 0 ? (
              <div style={{ padding: '0.5rem', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>No purchases found</div>
            ) : (
              purchases.map(pur => {
                const amt = Number(pur.amount) || 0;
                if (amt === 0) return null; // Hide 0 balance
                
                return (
                  <div key={pur.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', fontSize: '0.875rem' }}>
                    <span>{pur.supplier_name} {pur.invoice_no ? `(${pur.invoice_no})` : ''}</span>
                    <span>₹ {amt.toFixed(2)}</span>
                  </div>
                );
              })
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.75rem 0', marginTop: 'auto', borderTop: '2px solid var(--border-color)' }}>
            <span style={{ fontWeight: 'bold' }}>Total Expenses</span>
            <span style={{ fontWeight: 'bold', color: 'var(--danger)', fontSize: '1.25rem' }}>₹ {totalExpenses.toFixed(2)}</span>
          </div>
        </div>
      </div>

      {/* Net Result */}
      <div className="glass-card" style={{ marginBottom: '2rem', background: isProfit ? 'rgba(46, 160, 67, 0.05)' : 'rgba(248, 81, 73, 0.05)' }}>
        <h2 style={{ fontSize: '1.5rem', marginBottom: '1rem', textAlign: 'center' }}>
          Net {isProfit ? 'Profit' : 'Loss'}
        </h2>
        <div style={{ fontSize: '3rem', fontWeight: 'bold', textAlign: 'center', color: isProfit ? 'var(--success)' : 'var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
          <IndianRupee size={40} /> {Math.abs(netProfit).toFixed(2)}
        </div>
      </div>

      {/* Profit Sharing */}
      <div className="glass-card">
        <h2 style={{ fontSize: '1.25rem', marginBottom: '1.5rem' }}>{isProfit ? 'Profit' : 'Loss'} Sharing Distribution</h2>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
          <div style={{ padding: '1.5rem', background: 'var(--bg-secondary)', borderRadius: '0.5rem', border: '1px solid var(--border-color)' }}>
            <h3 style={{ fontSize: '1.125rem', marginBottom: '0.5rem' }}>Anil</h3>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }}>Share: 2/3 (66.67%)</p>
            <div style={{ fontSize: '2rem', fontWeight: 'bold', color: isProfit ? 'var(--success)' : 'var(--danger)' }}>
              ₹ {Math.abs(anilShare).toFixed(2)}
            </div>
          </div>
          <div style={{ padding: '1.5rem', background: 'var(--bg-secondary)', borderRadius: '0.5rem', border: '1px solid var(--border-color)' }}>
            <h3 style={{ fontSize: '1.125rem', marginBottom: '0.5rem' }}>Karambir</h3>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '1rem' }}>Share: 1/3 (33.33%)</p>
            <div style={{ fontSize: '2rem', fontWeight: 'bold', color: isProfit ? 'var(--success)' : 'var(--danger)', marginBottom: '1rem' }}>
              ₹ {Math.abs(karambirShare).toFixed(2)}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleAdjustKarambirCapital}
              disabled={postingCapital || Math.abs(karambirShare) < 1}
              style={{ fontSize: '0.8rem', padding: '0.45rem 0.85rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <span>{postingCapital ? 'Posting...' : 'Adjust in Partner Capital Sheet'}</span>
              <ArrowRight size={14} />
            </button>
            {capitalPostMsg && (
              <div style={{ marginTop: '0.75rem', fontSize: '0.78rem', color: '#16a34a', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <CheckCircle2 size={14} /> <span>{capitalPostMsg}</span>
              </div>
            )}
          </div>
        </div>
      </div>

    </div>
  );
};

export default ProfitAndLoss;
