import { supabase } from './supabase';

// Vendors
export async function getVendors() {
  const { data, error } = await supabase.from('vendors').select('*').order('name');
  if (error) throw error;
  return data;
}

export async function addVendor(name, place = '') {
  if (!name) throw new Error("Vendor name is required");
  const { data, error } = await supabase.from('vendors').insert([{ name, place }]).select().single();
  if (error) throw error;
  return data;
}

export async function ensureVendor(vendorName, place = '') {
  if (!vendorName) return null;
  const { data: existing } = await supabase.from('vendors').select('id').ilike('name', vendorName).single();
  if (existing) return existing.id;
  
  const { data: newVendor, error } = await supabase.from('vendors').insert([{ name: vendorName, place }]).select().single();
  if (error) throw error;
  return newVendor.id;
}

// Styles
export async function getStyles(vendorId = null) {
  let query = supabase.from('styles').select('*, vendors(name)');
  if (vendorId) {
    query = query.eq('vendor_id', vendorId);
  }
  const { data, error } = await query.order('name');
  if (error) throw error;
  return data;
}

export async function getStylesWithBalances() {
  const { data: styles, error: stylesError } = await supabase.from('styles').select('*, vendors(name)').order('name');
  if (stylesError) throw stylesError;
  
  const { data: tx, error: txError } = await supabase.from('transactions').select('style_id, inward_qty, outward_qty');
  if (txError) throw txError;
  
  const balances = {};
  for (const t of tx) {
    if (!balances[t.style_id]) balances[t.style_id] = { in: 0, out: 0, bal: 0 };
    balances[t.style_id].in += Number(t.inward_qty) || 0;
    balances[t.style_id].out += Number(t.outward_qty) || 0;
  }
  
  return styles.map(s => {
    const b = balances[s.id] || { in: 0, out: 0, bal: 0 };
    b.bal = b.in - b.out;
    return { ...s, stats: b };
  });
}

export async function addStyle(name, vendor_id, unit = 'PCS') {
  if (!name || !vendor_id) throw new Error("Style name and Vendor are required");
  const { data, error } = await supabase.from('styles').insert([{ name, vendor_id, unit }]).select().single();
  if (error) throw error;
  return data;
}

export async function ensureStyle(styleName, vendorId, unit = 'PCS') {
  if (!styleName || !vendorId) return null;
  // check if style exists
  const { data: existing } = await supabase.from('styles').select('id').eq('name', styleName).single();
  if (existing) return existing.id;
  
  // if not, create it
  const { data: newStyle, error } = await supabase.from('styles').insert([{ name: styleName, vendor_id: vendorId, unit }]).select().single();
  if (error) throw error;
  return newStyle.id;
}

// Transactions (Resilient per-transaction vendor_id support for shared materials like 20X32)
let txHasVendorColumn = null;

const isVendorColMissingErr = (error) => {
  if (!error) return false;
  const msg = String(error.message || '').toLowerCase();
  return (
    error.code === '42703' ||
    error.code === 'PGRST200' ||
    error.code === 'PGRST204' ||
    msg.includes('vendor_id') ||
    msg.includes('relationship between') ||
    msg.includes('schema cache')
  );
};

export async function checkTransactionVendorSupport(forceProbe = false) {
  if (!forceProbe && txHasVendorColumn !== null) return txHasVendorColumn;
  const { error } = await supabase.from('transactions').select('vendor_id').limit(1);
  if (error && isVendorColMissingErr(error)) {
    txHasVendorColumn = false;
    return false;
  }
  txHasVendorColumn = true;
  return true;
}

const stripVendorJoin = (cols) =>
  cols
    .replace(/,\s*vendors\(name\)/g, '')
    .replace(/vendors\(name\)\s*,/g, '')
    .replace(/,\s*vendor_id/g, '')
    .replace(/vendor_id\s*,/g, '');

export async function getRecentTransactions(limit = 10, columns = '*, vendors(name), styles(name, vendors(name))') {
  const withVendorCols = columns.includes('vendors(name)') || columns === '*'
    ? (columns === '*' ? '*, vendors(name), styles(name, vendors(name))' : columns)
    : `${columns}, vendors(name)`;

  if (txHasVendorColumn !== false) {
    const { data, error } = await supabase.from('transactions')
      .select(withVendorCols)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (!error) {
      txHasVendorColumn = true;
      return data;
    }
    if (!isVendorColMissingErr(error)) throw error;
    txHasVendorColumn = false;
  }

  const fallbackCols = stripVendorJoin(withVendorCols);
  const { data, error } = await supabase.from('transactions')
    .select(fallbackCols)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data;
}

export async function addTransaction(payload) {
  const dataToInsert = Array.isArray(payload) ? payload : [payload];
  const { error } = await supabase.from('transactions').insert(dataToInsert);
  if (error) {
    if (isVendorColMissingErr(error)) {
      txHasVendorColumn = false;
      const stripped = dataToInsert.map(({ vendor_id, ...rest }) => rest);
      const { error: retryErr } = await supabase.from('transactions').insert(stripped);
      if (retryErr) throw retryErr;
      return true;
    }
    throw error;
  }
  return true;
}

export async function updateTransaction(id, payload) {
  const { data, error } = await supabase.from('transactions').update(payload).eq('id', id).select().single();
  if (error) {
    if (isVendorColMissingErr(error)) {
      txHasVendorColumn = false;
      if (payload.vendor_id !== undefined) {
        throw new Error('Customer per-challan update requires running the 1-line SQL setup in Supabase SQL Editor first.');
      }
    }
    throw error;
  }
  return data;
}

export async function deleteTransaction(id) {
  const { error } = await supabase.from('transactions').delete().eq('id', id);
  if (error) throw error;
  return true;
}

export async function getPendingBatchesForStyle(styleId) {
  if (!styleId) return [];
  const { data, error } = await supabase.from('transactions')
    .select('batch_no')
    .eq('style_id', styleId)
    .eq('bill_status', 'Pending')
    .not('batch_no', 'is', null);
    
  if (error) {
    console.error("Error fetching pending batches", error);
    return [];
  }
  
  const batches = [...new Set(data.map(t => t.batch_no).filter(Boolean))];
  return batches;
}

export async function getBatchesByExactStyle(styleName) {
  if (!styleName) return [];
  
  const { data: styleData, error: styleErr } = await supabase.from('styles')
    .select('id, name')
    .eq('name', styleName)
    .single();
    
  if (styleErr || !styleData) return [];
  
  const styleId = styleData.id;
  
  const { data: tx, error: txErr } = await supabase.from('transactions')
    .select('batch_no, inward_qty, outward_qty, created_at, date')
    .eq('style_id', styleId)
    .not('batch_no', 'is', null);
    
  if (txErr || !tx) return [];
  
  const batchMap = new Map();
  for (const t of tx) {
    if (!batchMap.has(t.batch_no)) {
      batchMap.set(t.batch_no, { 
        batch_no: t.batch_no, 
        style_name: styleData.name,
        balance: 0,
        latest_date: new Date(0).getTime()
      });
    }
    const b = batchMap.get(t.batch_no);
    b.balance += (Number(t.inward_qty) || 0) - (Number(t.outward_qty) || 0);
    const tDate = new Date(t.date || t.created_at).getTime();
    if (tDate > b.latest_date) b.latest_date = tDate;
  }
  
  return Array.from(batchMap.values()).sort((a, b) => b.latest_date - a.latest_date);
}

export async function getNextBatchNumber(styleName, transactionDateStr = null) {
  if (!styleName) return '';
  
  const d = transactionDateStr ? new Date(transactionDateStr) : new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  const mmyy = `${mm}${yy}`;
  
  const cleanStyle = styleName.replace(/\s+/g, '').toUpperCase();
  const first4 = cleanStyle.substring(0, 4);
  const last4 = cleanStyle.length > 4 ? cleanStyle.substring(cleanStyle.length - 4) : '';
  const styleCode = `${first4}${last4}`;
  
  const prefix = `${mmyy}-${styleCode}-`;
  
  const { data, error } = await supabase.from('transactions')
    .select('batch_no')
    .like('batch_no', `${prefix}%`);
    
  if (error) {
    console.error("Error fetching batch no", error);
    return `${prefix}1`;
  }
  
  let maxSeq = 0;
  for (const t of data) {
    if (t.batch_no) {
      const parts = t.batch_no.split('-');
      if (parts.length === 3) {
        const num = parseInt(parts[2], 10);
        if (!isNaN(num) && num > maxSeq) {
          maxSeq = num;
        }
      }
    }
  }
  
  return `${prefix}${maxSeq + 1}`;
}

export async function getStyleLedger(styleId) {
  const cols = txHasVendorColumn === false
    ? '*, styles(name, vendors(name))'
    : '*, vendors(name), styles(name, vendors(name))';
  const { data, error } = await supabase.from('transactions')
    .select(cols)
    .eq('style_id', styleId)
    .order('created_at', { ascending: true });
  if (error) {
    if (isVendorColMissingErr(error)) {
      txHasVendorColumn = false;
      const { data: fb, error: fbErr } = await supabase.from('transactions')
        .select('*, styles(name, vendors(name))')
        .eq('style_id', styleId)
        .order('created_at', { ascending: true });
      if (fbErr) throw fbErr;
      return fb;
    }
    throw error;
  }
  return data;
}

export async function getBatchLedger(batchNo) {
  const cols = txHasVendorColumn === false
    ? '*, styles(name, vendors(name))'
    : '*, vendors(name), styles(name, vendors(name))';
  const { data, error } = await supabase.from('transactions')
    .select(cols)
    .eq('batch_no', batchNo)
    .order('created_at', { ascending: true });
  if (error) {
    if (isVendorColMissingErr(error)) {
      txHasVendorColumn = false;
      const { data: fb, error: fbErr } = await supabase.from('transactions')
        .select('*, styles(name, vendors(name))')
        .eq('batch_no', batchNo)
        .order('created_at', { ascending: true });
      if (fbErr) throw fbErr;
      return fb;
    }
    throw error;
  }
  return data;
}

export async function getDashboardStats() {
  const [vendorsRes, stylesRes, pendingBillsRes] = await Promise.all([
    supabase.from('vendors').select('id', { count: 'exact', head: true }),
    supabase.from('styles').select('id', { count: 'exact', head: true }),
    supabase.from('transactions').select('id', { count: 'exact', head: true }).eq('bill_status', 'Pending').gt('outward_qty', 0) // bill based on outward mostly
  ]);
  
  return {
    vendors: vendorsRes.count || 0,
    styles: stylesRes.count || 0,
    pendingBills: pendingBillsRes.count || 0
  };
}

// Billing
export async function getPendingChallans() {
  const cols = txHasVendorColumn === false
    ? '*, styles(name, vendors(name))'
    : '*, vendors(name), styles(name, vendors(name))';
  const { data, error } = await supabase.from('transactions')
    .select(cols)
    .eq('bill_status', 'Pending')
    .order('created_at', { ascending: false });
  if (error) {
    if (isVendorColMissingErr(error)) {
      txHasVendorColumn = false;
      const { data: fb, error: fbErr } = await supabase.from('transactions')
        .select('*, styles(name, vendors(name))')
        .eq('bill_status', 'Pending')
        .order('created_at', { ascending: false });
      if (fbErr) throw fbErr;
      return fb;
    }
    throw error;
  }
  return data;
}

export async function getBatchesForBilling() {
  const cols = txHasVendorColumn === false
    ? '*, styles(name, vendors(name))'
    : '*, vendors(name), styles(name, vendors(name))';
  let { data: pendingTx, error } = await supabase.from('transactions')
    .select(cols)
    .not('batch_no', 'is', null)
    .gt('outward_qty', 0);
  if (error) {
    if (isVendorColMissingErr(error)) {
      txHasVendorColumn = false;
      const fb = await supabase.from('transactions')
        .select('*, styles(name, vendors(name))')
        .not('batch_no', 'is', null)
        .gt('outward_qty', 0);
      if (fb.error) throw fb.error;
      pendingTx = fb.data;
    } else {
      throw error;
    }
  }
  
  if (!pendingTx || pendingTx.length === 0) return [];

  const uniqueBatchNos = [...new Set(pendingTx.map(t => t.batch_no))];
  
  const { data: allTxForBatches, error: balErr } = await supabase.from('transactions')
    .select('batch_no, inward_qty, outward_qty')
    .in('batch_no', uniqueBatchNos);
    
  if (balErr) throw balErr;
  
  const batchBalances = {};
  for (const t of allTxForBatches) {
    if (!batchBalances[t.batch_no]) batchBalances[t.batch_no] = 0;
    batchBalances[t.batch_no] += (Number(t.inward_qty) || 0) - (Number(t.outward_qty) || 0);
  }
  
  const batchesMap = {};
  for (const t of pendingTx) {
    const balance = batchBalances[t.batch_no] || 0;
    if (balance > 0) continue; 
    
    if (!batchesMap[t.batch_no]) {
      batchesMap[t.batch_no] = {
        id: t.batch_no,
        batch_no: t.batch_no,
        styles: t.styles,
        vendors: t.vendors || t.styles?.vendors,
        firm: t.firm,
        date: t.date || t.created_at,
        balance: balance,
        bill_status: t.bill_status,
        transaction_ids: []
      };
    } else {
      if (t.vendors?.name) {
        batchesMap[t.batch_no].vendors = t.vendors;
      }
      if (t.bill_status === 'Pending') {
        batchesMap[t.batch_no].bill_status = 'Pending';
      }
    }
    // Only collect pending transaction IDs for billing later if we want to bill them
    if (t.bill_status === 'Pending') {
      batchesMap[t.batch_no].transaction_ids.push(t.id);
    }
  }
  
  return Object.values(batchesMap);
}

export async function markAsBilled(transactionIds, invoiceNo, invoiceDate) {
  const dateIso = invoiceDate ? new Date(invoiceDate).toISOString() : new Date().toISOString();
  const ids = Array.isArray(transactionIds) ? transactionIds : [transactionIds];
  
  const { error } = await supabase.from('transactions')
    .update({ bill_status: 'Billed', invoice_no: invoiceNo, invoice_date: dateIso })
    .in('id', ids);
  if (error) throw error;
  return true;
}

// Employees
export async function getEmployees() {
  const { data, error } = await supabase.from('employees').select('*').order('name');
  if (error) throw error;
  return data;
}

export async function addEmployee(payload) {
  if (!payload.name) throw new Error("Employee name is required");
  const { data, error } = await supabase.from('employees').insert([payload]).select().single();
  if (error) throw error;
  return data;
}

export async function updateEmployee(id, payload) {
  const { data, error } = await supabase.from('employees').update(payload).eq('id', id).select().single();
  if (error) throw error;
  return data;
}

export async function deleteEmployee(id) {
  // Check for existing attendance
  const { data: attData, error: attErr } = await supabase.from('attendance').select('id').eq('employee_id', id).limit(1);
  if (attErr) throw attErr;
  if (attData && attData.length > 0) {
    throw new Error("Cannot delete employee: Attendance records exist.");
  }

  // Check for existing salary payments
  const { data: salData, error: salErr } = await supabase.from('salary_payments').select('id').eq('employee_id', id).limit(1);
  if (salErr) throw salErr;
  if (salData && salData.length > 0) {
    throw new Error("Cannot delete employee: Salary payment records exist.");
  }

  const { error } = await supabase.from('employees').delete().eq('id', id);
  if (error) throw error;
  return true;
}

// Companies
export async function getCompanies() {
  const { data, error } = await supabase.from('companies').select('*').order('name');
  if (error) throw error;
  
  if (!data || data.length === 0) {
    await supabase.from('companies').insert([
      { name: 'Ganaur' },
      { name: 'Panipat' },
      { name: 'Tufting' }
    ]);
    const { data: newData } = await supabase.from('companies').select('*').order('name');
    return newData;
  }

  return data;
}

// Attendance
export async function getAttendance(month, year) {
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const endDate = `${year}-${String(month).padStart(2, '0')}-${new Date(year, month, 0).getDate()}`;
  const { data, error } = await supabase.from('attendance')
    .select('*')
    .gte('date', startDate)
    .lte('date', endDate);
  if (error) throw error;
  return data;
}

export async function getAttendanceByDate(startDate, endDate) {
  const { data, error } = await supabase.from('attendance')
    .select('*')
    .gte('date', startDate)
    .lte('date', endDate);
  if (error) throw error;
  return data;
}

export async function saveAttendance(records) {
  if (!records || records.length === 0) return true;
  
  // Clean up records: Supabase infers keys from the first object. 
  // If some have 'id' and some don't, it sends null for missing ones.
  // Since we upsert on 'employee_id,date', we can just omit 'id' entirely.
  const cleanedRecords = records.map(r => {
    const copy = { ...r };
    delete copy.id;
    if (copy.company_id === "") {
      copy.company_id = null;
    }
    if (copy.production_target === "") copy.production_target = null;
    if (copy.production_qty === "") copy.production_qty = null;
    if (copy.overtime_hours === "") copy.overtime_hours = null;
    return copy;
  });

  const { error } = await supabase.from('attendance').upsert(cleanedRecords, { onConflict: 'employee_id,date' });
  if (error) throw error;

  // Update default_company_id for employees to auto-fill next time
  for (const r of cleanedRecords) {
    if (r.company_id) {
      await supabase.from('employees').update({ default_company_id: r.company_id }).eq('id', r.employee_id);
    }
  }

  return true;
}

export async function deleteAttendanceByDate(date) {
  const { error } = await supabase.from('attendance').delete().eq('date', date);
  if (error) throw error;
  return true;
}

export async function deleteAttendanceByMonth(month, year) {
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const endDate = `${year}-${String(month).padStart(2, '0')}-${new Date(year, month, 0).getDate()}`;
  const { error } = await supabase.from('attendance')
    .delete()
    .gte('date', startDate)
    .lte('date', endDate);
  if (error) throw error;
  return true;
}

// Salary Payments
export async function saveSalaryPayment(payload) {
  // payload: { employee_id, company_id, payment_date, amount_cash, amount_bank, is_advance, month_year }
  const { error } = await supabase.from('salary_payments').insert([payload]);
  if (error) throw error;
  
  // Update employee balance logic would go here in a real scenario
  return true;
}

export async function getSalaryPayments(options = {}) {
  const cols = options.columns || '*, companies(name)';
  let query = supabase.from('salary_payments').select(cols);
  if (options.startDate) query = query.gte('payment_date', options.startDate);
  if (options.endDate) query = query.lte('payment_date', options.endDate);
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

// Partner Ledgers
export async function getPartnerLedger(partnerName, options = {}) {
  const cols = options.columns || '*';
  let query = supabase.from('partner_ledgers').select(cols);
  if (partnerName) {
    query = query.ilike('partner_name', `%${partnerName}%`);
  }
  if (options.startDate) query = query.gte('date', options.startDate);
  if (options.endDate) query = query.lte('date', options.endDate);
  const { data, error } = await query
    .order('date', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data;
}

export async function getUniquePartners() {
  const { data, error } = await supabase.from('partner_ledgers').select('partner_name');
  if (error) throw error;
  
  const uniqueNames = [...new Set(data.map(item => item.partner_name).filter(Boolean))];
  return uniqueNames.sort();
}

export async function getUniqueDescriptions() {
  const { data, error } = await supabase.from('partner_ledgers').select('description');
  if (error) throw error;
  
  const uniqueDescs = [...new Set(data.map(item => item.description).filter(Boolean))];
  return uniqueDescs.sort();
}

export async function addPartnerLedgerEntry(payload) {
  const dataToInsert = Array.isArray(payload) ? payload : [payload];
  const { error } = await supabase.from('partner_ledgers').insert(dataToInsert);
  if (error) throw error;
  return true;
}

export async function updatePartnerLedgerEntry(id, payload) {
  const { error } = await supabase.from('partner_ledgers').update(payload).eq('id', id);
  if (error) throw error;
  return true;
}

export async function deletePartnerLedgerEntry(id) {
  const { error } = await supabase.from('partner_ledgers').delete().eq('id', id);
  if (error) throw error;
  return true;
}

// Partner Monthly Adjustments (Salary, EMI, etc. per month)
export async function getAllPartnerMonthlyAdjustments(partnerName) {
  if (!partnerName) return [];
  try {
    const { data, error } = await supabase
      .from('partner_monthly_adjustments')
      .select('*')
      .ilike('partner_name', `%${partnerName}%`)
      .order('created_at', { ascending: true });
    if (error) {
      console.warn('getAllPartnerMonthlyAdjustments error:', error.message);
      return [];
    }
    return data || [];
  } catch (err) {
    console.error('getAllPartnerMonthlyAdjustments err', err);
    return [];
  }
}

export async function getPartnerMonthlyAdjustments(partnerName, monthYear) {
  if (!partnerName || !monthYear) return [];
  try {
    const { data, error } = await supabase
      .from('partner_monthly_adjustments')
      .select('*')
      .ilike('partner_name', `%${partnerName}%`)
      .eq('month_year', monthYear)
      .order('created_at', { ascending: true });

    if (error) {
      console.warn('Could not fetch partner_monthly_adjustments from DB:', error.message);
      try {
        const local = localStorage.getItem(`partner_summary_${partnerName}_${monthYear}`);
        if (local) return JSON.parse(local);
      } catch (e) {}
      return null;
    }
    return data || [];
  } catch (err) {
    console.error('getPartnerMonthlyAdjustments error', err);
    try {
      const local = localStorage.getItem(`partner_summary_${partnerName}_${monthYear}`);
      if (local) return JSON.parse(local);
    } catch (e) {}
    return null;
  }
}

export async function savePartnerMonthlyAdjustments(partnerName, monthYear, rows) {
  if (!partnerName || !monthYear) {
    throw new Error('Partner name and month are required to save settlement adjustments.');
  }

  const validRows = (rows || [])
    .filter(r => r.description && String(r.description).trim() !== '')
    .map(r => ({
      partner_name: partnerName,
      month_year: monthYear,
      description: String(r.description).trim(),
      payment: Number(r.payment) || 0,
      receipt: Number(r.receipt) || 0
    }));

  try {
    localStorage.setItem(`partner_summary_${partnerName}_${monthYear}`, JSON.stringify(validRows));
  } catch (e) {}

  const { error: delError } = await supabase
    .from('partner_monthly_adjustments')
    .delete()
    .eq('partner_name', partnerName)
    .eq('month_year', monthYear)
    .gt('payment', 0)
    .not('description', 'ilike', 'C/F:%');

  if (delError) {
    console.warn('DB delete error in partner_monthly_adjustments:', delError.message);
    throw delError;
  }

  const expenseRows = validRows.filter(r => r.payment > 0 && !r.description.startsWith('C/F:'));
  if (expenseRows.length > 0) {
    const { error: insError } = await supabase
      .from('partner_monthly_adjustments')
      .insert(expenseRows);
    if (insError) {
      console.warn('DB insert error in partner_monthly_adjustments:', insError.message);
      throw insError;
    }
  }

  return true;
}

export async function addPartnerMonthlyExpense({ partnerName, monthYear, description, amount }) {
  if (!partnerName || !monthYear || !description || !amount) {
    throw new Error('Partner name, period, description, and amount are required.');
  }
  const { data, error } = await supabase
    .from('partner_monthly_adjustments')
    .insert([{
      partner_name: partnerName,
      month_year: monthYear,
      description: String(description).trim(),
      payment: Number(amount) || 0,
      receipt: 0
    }])
    .select();
  if (error) throw error;
  return data;
}

export async function addPartnerMonthlyExpensesBulk(partnerName, monthYear, items) {
  if (!partnerName || !monthYear || !items || items.length === 0) return [];
  const payload = items
    .filter(item => item.description && Number(item.amount) > 0)
    .map(item => ({
      partner_name: partnerName,
      month_year: monthYear,
      description: String(item.description).trim(),
      payment: Number(item.amount) || 0,
      receipt: 0
    }));
  if (payload.length === 0) return [];
  const { data, error } = await supabase
    .from('partner_monthly_adjustments')
    .insert(payload)
    .select();
  if (error) throw error;
  return data;
}

export async function deletePartnerMonthlyAdjustment(id) {
  if (!id) throw new Error('Adjustment record ID is required.');
  const { error } = await supabase
    .from('partner_monthly_adjustments')
    .delete()
    .eq('id', id);
  if (error) throw error;
  return true;
}

export async function savePartnerCarryForward({ partnerName, monthYear, cfType, amount }) {
  if (!partnerName || !monthYear) {
    throw new Error('Partner name and month are required.');
  }

  // Clear existing C/F entry for this partner & month
  const { error: delError } = await supabase
    .from('partner_monthly_adjustments')
    .delete()
    .eq('partner_name', partnerName)
    .eq('month_year', monthYear)
    .ilike('description', 'C/F:%');
  if (delError) throw delError;

  const numericAmt = Number(amount) || 0;
  if (!cfType || cfType === 'none' || numericAmt <= 0) {
    return true;
  }

  const row = cfType === 'short'
    ? {
        partner_name: partnerName,
        month_year: monthYear,
        description: 'C/F: Short / Balance Due Carried Forward',
        payment: 0,
        receipt: numericAmt
      }
    : {
        partner_name: partnerName,
        month_year: monthYear,
        description: 'C/F: Excess Paid Carried Forward',
        payment: numericAmt,
        receipt: 0
      };

  const { error: insError } = await supabase
    .from('partner_monthly_adjustments')
    .insert([row]);
  if (insError) throw insError;
  return true;
}

export async function recordPartnerPayment({ partnerName, targetMonth, paymentDate, amount, mode }) {
  if (!partnerName || !targetMonth || !amount) {
    throw new Error('Partner name, month and amount are required.');
  }
  const desc = `Payment received on ${paymentDate}${mode ? ' (' + mode + ')' : ''}`;
  const { data, error } = await supabase
    .from('partner_monthly_adjustments')
    .insert([{
      partner_name: partnerName,
      month_year: targetMonth,
      description: desc,
      payment: 0,
      receipt: Number(amount) || 0
    }])
    .select();
  if (error) throw error;
  return data;
}

// Customer Receipts
export async function getCustomerReceipts(options = {}) {
  const cols = options.columns || '*';
  let query = supabase.from('customer_receipts').select(cols);
  if (options.startDate) query = query.gte('date', options.startDate);
  if (options.endDate) query = query.lte('date', options.endDate);
  const { data, error } = await query
    .order('date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function addCustomerReceipt(payload) {
  const { error } = await supabase.from('customer_receipts').insert([payload]);
  if (error) throw error;
  return true;
}

export async function deleteCustomerReceipt(id) {
  const { error } = await supabase.from('customer_receipts').delete().eq('id', id);
  if (error) throw error;
  return true;
}

// Purchase Register
export async function getPurchaseRegister(options = {}) {
  const cols = options.columns || '*';
  let query = supabase.from('purchase_register').select(cols);
  if (options.startDate) query = query.gte('date', options.startDate);
  if (options.endDate) query = query.lte('date', options.endDate);
  const { data, error } = await query
    .order('date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function addPurchaseRegisterEntry(payload) {
  const { error } = await supabase.from('purchase_register').insert([payload]);
  if (error) throw error;
  return true;
}

export async function deletePurchaseRegisterEntry(id) {
  const { error } = await supabase.from('purchase_register').delete().eq('id', id);
  if (error) throw error;
  return true;
}

// P&L Manual Expenses (Schema unchanged: month-scoped via "YYYY-MM::HEAD_NAME" keys)
export async function getPnlManualExpenses() {
  const { data, error } = await supabase
    .from('pnl_manual_expenses')
    .select('head_name, amount');
  if (error) throw error;
  return data;
}

export async function updatePnlManualExpense(head_name, amount) {
  const { error } = await supabase.from('pnl_manual_expenses')
    .upsert({ head_name, amount, updated_at: new Date().toISOString() });
  if (error) throw error;
  return true;
}

export async function savePnlMonthManualExpenses(monthStr, items) {
  const now = new Date().toISOString();
  const cleanItems = (items || [])
    .filter(item => item.name && String(item.name).trim() !== '' && item.name !== '__SAVED__')
    .map(item => ({
      name: String(item.name).trim().toUpperCase(),
      amount: Number(item.amount) || 0
    }));

  if (monthStr) {
    // Delete only this month's saved keys; leave all other months & global defaults untouched
    const { error: delError } = await supabase
      .from('pnl_manual_expenses')
      .delete()
      .ilike('head_name', `${monthStr}::%`);
    if (delError) throw delError;

    const payload = [
      { head_name: `${monthStr}::__SAVED__`, amount: 1, updated_at: now },
      ...cleanItems.map(item => ({
        head_name: `${monthStr}::${item.name}`,
        amount: item.amount,
        updated_at: now
      }))
    ];

    const { error: insError } = await supabase
      .from('pnl_manual_expenses')
      .insert(payload);
    if (insError) throw insError;
    return payload;
  }

  // Global default template save (only legacy keys without '::')
  const { error: delGlobalErr } = await supabase
    .from('pnl_manual_expenses')
    .delete()
    .not('head_name', 'ilike', '%::%');
  if (delGlobalErr) throw delGlobalErr;

  if (cleanItems.length > 0) {
    const globalPayload = cleanItems.map(item => ({
      head_name: item.name,
      amount: item.amount,
      updated_at: now
    }));
    const { error: insGlobalErr } = await supabase
      .from('pnl_manual_expenses')
      .insert(globalPayload);
    if (insGlobalErr) throw insGlobalErr;
    return globalPayload;
  }
  return [];
}

// Employee Sequences
export async function getEmployeeSequences(month, year) {
  const month_year = `${year}-${String(month).padStart(2, '0')}`;
  const { data, error } = await supabase.from('employee_sequences')
    .select('*')
    .eq('month_year', month_year);
  if (error) throw error;
  return data;
}

export async function saveEmployeeSequences(month, year, sequences) {
  const month_year = `${year}-${String(month).padStart(2, '0')}`;
  const payload = sequences.map(s => ({
    employee_id: s.employee_id,
    month_year,
    sequence_order: s.sequence_order
  }));

  const { error } = await supabase.from('employee_sequences')
    .upsert(payload, { onConflict: 'employee_id,month_year' });
  if (error) throw error;
  return true;
}

// =========================================================================
// PARTNER CAPITAL ACCOUNT & EQUALIZATION LEDGER (PIN-PROTECTED)
// =========================================================================
const DEFAULT_CAPITAL_SETTINGS = {
  id: 'local-default',
  pin_code: '1234',
  partner_a_name: 'ANIL MALIK',
  partner_b_name: 'KARAMBIR GAHALYAN',
  partner_a_ratio: 66.6667,
  partner_b_ratio: 33.3333
};

const isTableMissingError = (error) => {
  if (!error) return false;
  const msg = String(error.message || '').toLowerCase();
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table')
  );
};

export async function getPartnerCapitalSettings() {
  try {
    const { data, error } = await supabase
      .from('partner_capital_settings')
      .select('id, pin_code, partner_a_name, partner_b_name, partner_a_ratio, partner_b_ratio')
      .limit(1);

    if (error) {
      if (isTableMissingError(error)) {
        const local = localStorage.getItem('dkpt_partner_capital_settings');
        return {
          settings: local ? JSON.parse(local) : DEFAULT_CAPITAL_SETTINGS,
          isLocalFallback: true
        };
      }
      throw error;
    }

    if (data && data.length > 0) {
      return { settings: data[0], isLocalFallback: false };
    }

    // Seed initial default settings row in DB if table exists but is empty
    const { data: inserted, error: insError } = await supabase
      .from('partner_capital_settings')
      .insert([{
        pin_code: DEFAULT_CAPITAL_SETTINGS.pin_code,
        partner_a_name: DEFAULT_CAPITAL_SETTINGS.partner_a_name,
        partner_b_name: DEFAULT_CAPITAL_SETTINGS.partner_b_name,
        partner_a_ratio: DEFAULT_CAPITAL_SETTINGS.partner_a_ratio,
        partner_b_ratio: DEFAULT_CAPITAL_SETTINGS.partner_b_ratio
      }])
      .select('id, pin_code, partner_a_name, partner_b_name, partner_a_ratio, partner_b_ratio');

    if (insError) throw insError;
    return { settings: inserted[0], isLocalFallback: false };
  } catch (err) {
    console.warn('getPartnerCapitalSettings fallback:', err.message);
    const local = localStorage.getItem('dkpt_partner_capital_settings');
    return {
      settings: local ? JSON.parse(local) : DEFAULT_CAPITAL_SETTINGS,
      isLocalFallback: true
    };
  }
}

export async function updatePartnerCapitalSettings(settingsPayload, isLocalFallback = false) {
  const clean = {
    pin_code: String(settingsPayload.pin_code || '1234').trim(),
    partner_a_name: String(settingsPayload.partner_a_name || 'ANIL MALIK').trim().toUpperCase(),
    partner_b_name: String(settingsPayload.partner_b_name || 'KARAMBIR GAHALYAN').trim().toUpperCase(),
    partner_a_ratio: Number(settingsPayload.partner_a_ratio),
    partner_b_ratio: Number(settingsPayload.partner_b_ratio),
    updated_at: new Date().toISOString()
  };

  if (isLocalFallback || !settingsPayload.id || settingsPayload.id === 'local-default') {
    const saved = { ...DEFAULT_CAPITAL_SETTINGS, ...clean };
    localStorage.setItem('dkpt_partner_capital_settings', JSON.stringify(saved));
    if (isLocalFallback) return saved;
  }

  const { data, error } = await supabase
    .from('partner_capital_settings')
    .update(clean)
    .eq('id', settingsPayload.id)
    .select();

  if (error) {
    if (isTableMissingError(error)) {
      const saved = { ...DEFAULT_CAPITAL_SETTINGS, ...clean };
      localStorage.setItem('dkpt_partner_capital_settings', JSON.stringify(saved));
      return saved;
    }
    throw error;
  }
  return data && data[0] ? data[0] : { ...settingsPayload, ...clean };
}

export async function getPartnerCapitalEntries(partnerName = null) {
  try {
    let query = supabase
      .from('partner_capital_entries')
      .select('id, entry_date, partner_name, entry_type, direction, amount, description, reference_no, created_at')
      .order('entry_date', { ascending: true })
      .order('created_at', { ascending: true });

    if (partnerName) {
      query = query.eq('partner_name', partnerName);
    }

    const { data, error } = await query;

    if (error) {
      if (isTableMissingError(error)) {
        const local = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
        return {
          entries: partnerName ? local.filter(e => e.partner_name === partnerName) : local,
          isLocalFallback: true
        };
      }
      throw error;
    }
    return { entries: data || [], isLocalFallback: false };
  } catch (err) {
    console.warn('getPartnerCapitalEntries fallback:', err.message);
    const local = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
    return {
      entries: partnerName ? local.filter(e => e.partner_name === partnerName) : local,
      isLocalFallback: true
    };
  }
}

export async function addPartnerCapitalEntry(payload, isLocalFallback = false) {
  const rows = (Array.isArray(payload) ? payload : [payload]).map(r => ({
    entry_date: r.entry_date,
    partner_name: r.partner_name,
    entry_type: r.entry_type,
    direction: r.direction,
    amount: Number(r.amount) || 0,
    description: String(r.description || '').trim(),
    reference_no: r.reference_no ? String(r.reference_no).trim() : null
  }));

  if (isLocalFallback) {
    const existing = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
    const created = rows.map((r, i) => ({
      ...r,
      id: `local_${Date.now()}_${i}`,
      created_at: new Date().toISOString()
    }));
    const merged = [...existing, ...created].sort((a, b) => a.entry_date.localeCompare(b.entry_date));
    localStorage.setItem('dkpt_partner_capital_entries', JSON.stringify(merged));
    return created;
  }

  const { data, error } = await supabase
    .from('partner_capital_entries')
    .insert(rows)
    .select('id, entry_date, partner_name, entry_type, direction, amount, description, reference_no, created_at');

  if (error) throw error;
  return data;
}

export async function updatePartnerCapitalEntry(id, payload, isLocalFallback = false) {
  const clean = {
    entry_date: payload.entry_date,
    partner_name: payload.partner_name,
    entry_type: payload.entry_type,
    direction: payload.direction,
    amount: Number(payload.amount) || 0,
    description: String(payload.description || '').trim(),
    reference_no: payload.reference_no ? String(payload.reference_no).trim() : null
  };

  if (isLocalFallback || String(id).startsWith('local_')) {
    const existing = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
    let updatedRow = null;
    const updated = existing.map(item => {
      if (item.id === id) {
        updatedRow = { ...item, ...clean };
        return updatedRow;
      }
      return item;
    });
    localStorage.setItem('dkpt_partner_capital_entries', JSON.stringify(updated));
    return updatedRow || { id, ...clean };
  }

  const { data, error } = await supabase
    .from('partner_capital_entries')
    .update(clean)
    .eq('id', id)
    .select('id, entry_date, partner_name, entry_type, direction, amount, description, reference_no, created_at');

  if (error) throw error;
  return data && data[0] ? data[0] : { id, ...clean };
}

export async function postPnlShareToPartnerCapital({ partnerName, entryDate, amount, isProfit, periodLabel, refKey }) {
  const numericAmt = Math.abs(Number(amount) || 0);
  if (numericAmt <= 0) {
    throw new Error('P&L share amount is zero. Nothing to adjust.');
  }

  const payload = {
    entry_date: entryDate,
    partner_name: partnerName,
    entry_type: isProfit ? 'pnl_profit' : 'pnl_loss',
    direction: isProfit ? 'credit' : 'debit',
    amount: Number(numericAmt.toFixed(2)),
    description: isProfit
      ? `${periodLabel} P&L Profit Share Adjusted (1/3)`
      : `${periodLabel} P&L Loss Share Added (1/3)`,
    reference_no: refKey
  };

  try {
    // Lightweight duplicate check on reference_no + partner_name (only 1 column, max 1 row)
    const { data: existing, error: chkErr } = await supabase
      .from('partner_capital_entries')
      .select('id')
      .eq('partner_name', partnerName)
      .eq('reference_no', refKey)
      .limit(1);

    if (chkErr) {
      if (isTableMissingError(chkErr)) {
        const local = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
        const dup = local.find(r => r.partner_name === partnerName && r.reference_no === refKey);
        if (dup) {
          throw new Error(`Already posted to Capital Sheet for ${periodLabel} (${refKey}).`);
        }
        const created = await addPartnerCapitalEntry(payload, true);
        return { entry: created[0], isLocalFallback: true };
      }
      throw chkErr;
    }

    if (existing && existing.length > 0) {
      throw new Error(`Already posted to Capital Sheet for ${periodLabel} (${refKey}). Delete the old entry first if re-posting.`);
    }

    const created = await addPartnerCapitalEntry(payload, false);
    return { entry: created[0], isLocalFallback: false };
  } catch (err) {
    if (isTableMissingError(err)) {
      const local = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
      const dup = local.find(r => r.partner_name === partnerName && r.reference_no === refKey);
      if (dup) {
        throw new Error(`Already posted to Capital Sheet for ${periodLabel} (${refKey}).`);
      }
      const created = await addPartnerCapitalEntry(payload, true);
      return { entry: created[0], isLocalFallback: true };
    }
    throw err;
  }
}

export async function deletePartnerCapitalEntry(id, isLocalFallback = false) {
  if (isLocalFallback || String(id).startsWith('local_')) {
    const existing = JSON.parse(localStorage.getItem('dkpt_partner_capital_entries') || '[]');
    const filtered = existing.filter(item => item.id !== id);
    localStorage.setItem('dkpt_partner_capital_entries', JSON.stringify(filtered));
    return true;
  }

  const { error } = await supabase
    .from('partner_capital_entries')
    .delete()
    .eq('id', id);

  if (error) throw error;
  return true;
}

