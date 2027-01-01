import React, { useState, useEffect } from 'react';
import { Package, Users, FileText, ArrowRightLeft } from 'lucide-react';
import { getDashboardStats, getRecentTransactions } from '../lib/api';
import { Link } from 'react-router-dom';

const DASHBOARD_TX_COLS = 'id, challan_no, batch_no, inward_qty, outward_qty, bill_status, created_at, styles(name, vendors(name))';

const Dashboard = () => {
  const [stats, setStats] = useState({ vendors: 0, styles: 0, pendingBills: 0 });
  const [recent, setRecent] = useState([]);
  const [rowLimit, setRowLimit] = useState(30);
  const [loadingRecent, setLoadingRecent] = useState(false);

  useEffect(() => {
    async function loadStats() {
      try {
        const s = await getDashboardStats();
        setStats(s);
      } catch (err) {
        console.error(err);
      }
    }
    loadStats();
  }, []);

  useEffect(() => {
    async function loadRecent() {
      try {
        setLoadingRecent(true);
        const r = await getRecentTransactions(rowLimit, DASHBOARD_TX_COLS);
        setRecent(r || []);
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingRecent(false);
      }
    }
    loadRecent();
  }, [rowLimit]);

  return (
    <div>
      <header className="page-header">
        <h1 className="page-title">Dashboard Overview</h1>
        <Link to="/transactions" className="btn btn-primary" style={{ textDecoration: 'none' }}>
          <ArrowRightLeft size={16} />
          New Transaction
        </Link>
      </header>

      <div className="dashboard-grid">
        <Link to="/styles" className="glass-card stat-card" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div className="stat-icon" style={{ background: 'rgba(14, 165, 233, 0.1)', color: 'var(--accent-primary)', boxShadow: '0 0 15px rgba(14,165,233,0.2)' }}>
            <Package size={24} />
          </div>
          <div className="stat-info">
            <h3>Total Styles</h3>
            <p style={{ textShadow: '0 0 10px rgba(14,165,233,0.3)' }}>{stats.styles}</p>
          </div>
        </Link>
        
        <Link to="/master" className="glass-card stat-card" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div className="stat-icon" style={{ background: 'rgba(46, 160, 67, 0.1)', color: 'var(--success)', boxShadow: '0 0 15px rgba(46,160,67,0.2)' }}>
            <Users size={24} />
          </div>
          <div className="stat-info">
            <h3>Active Customers</h3>
            <p style={{ textShadow: '0 0 10px rgba(46,160,67,0.3)' }}>{stats.vendors}</p>
          </div>
        </Link>
        
        <Link to="/billing" className="glass-card stat-card" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div className="stat-icon" style={{ background: 'rgba(210, 153, 34, 0.1)', color: 'var(--warning)', boxShadow: '0 0 15px rgba(210,153,34,0.2)' }}>
            <FileText size={24} />
          </div>
          <div className="stat-info">
            <h3>Pending Bills</h3>
            <p style={{ textShadow: '0 0 10px rgba(210,153,34,0.3)' }}>{stats.pendingBills}</p>
          </div>
        </Link>
      </div>

      <div className="glass-card" style={{ padding: '0', overflow: 'hidden' }}>
        <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <h2 style={{ fontSize: '1.125rem', fontWeight: '600', margin: 0 }}>
            Recent Inventory Status ({recent.length} entries)
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Show:</span>
            {[30, 50, 100].map(lim => (
              <button
                key={lim}
                type="button"
                onClick={() => setRowLimit(lim)}
                className={rowLimit === lim ? 'btn btn-primary' : 'btn btn-secondary'}
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.76rem' }}
              >
                {lim}
              </button>
            ))}
            <Link to="/transactions" className="btn btn-secondary" style={{ padding: '0.25rem 0.7rem', fontSize: '0.76rem', textDecoration: 'none' }}>
              View All →
            </Link>
          </div>
        </div>
        <div className="table-container" style={{ border: 'none', borderRadius: '0', maxHeight: 'calc(100vh - 290px)', overflowY: 'auto' }}>
          <table>
            <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
              <tr>
                <th>Customer / Vendor</th>
                <th>Style</th>
                <th>Challan No.</th>
                <th>Batch / Lot</th>
                <th>IN</th>
                <th>OUT</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loadingRecent && recent.length === 0 ? (
                <tr><td colSpan="7" style={{ textAlign: 'center' }}>Loading entries...</td></tr>
              ) : recent.length === 0 ? (
                <tr><td colSpan="7" style={{ textAlign: 'center' }}>No records found</td></tr>
              ) : (
                recent.map(t => (
                  <tr key={t.id}>
                    <td>{t.vendors?.name || t.styles?.vendors?.name}</td>
                    <td>{t.styles?.name}</td>
                    <td>{t.challan_no || '-'}</td>
                    <td><span className="badge badge-neutral">{t.batch_no || '-'}</span></td>
                    <td style={{ color: 'var(--success)' }}>{t.inward_qty > 0 ? `+${t.inward_qty}` : '-'}</td>
                    <td style={{ color: 'var(--danger)' }}>{t.outward_qty > 0 ? `-${t.outward_qty}` : '-'}</td>
                    <td>
                      {t.bill_status === 'Pending' ? (
                        <span className="badge badge-warning">Pending</span>
                      ) : (
                        <span className="badge badge-success">Billed</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
