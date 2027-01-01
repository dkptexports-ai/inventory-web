-- Create vendors table
CREATE TABLE IF NOT EXISTS vendors (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  place TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create styles table
CREATE TABLE IF NOT EXISTS styles (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  vendor_id UUID REFERENCES vendors(id) ON DELETE CASCADE,
  name TEXT NOT NULL UNIQUE,
  unit TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create transactions table (handles IN/OUT and Challans)
CREATE TABLE IF NOT EXISTS transactions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  style_id UUID REFERENCES styles(id) ON DELETE CASCADE,
  date DATE,
  challan_no TEXT,
  batch_no TEXT,
  size TEXT,
  inward_qty NUMERIC DEFAULT 0,
  outward_qty NUMERIC DEFAULT 0,
  invoice_no TEXT,
  invoice_date DATE,
  bill_status TEXT DEFAULT 'Pending',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable Row Level Security (RLS) but allow public access for now since this is an internal tool
ALTER TABLE vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE styles ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read/write on vendors" ON vendors;
CREATE POLICY "Allow public read/write on vendors" ON vendors FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read/write on styles" ON styles;
CREATE POLICY "Allow public read/write on styles" ON styles FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read/write on transactions" ON transactions;
CREATE POLICY "Allow public read/write on transactions" ON transactions FOR ALL USING (true) WITH CHECK (true);

-- Create users table for authentication
CREATE TABLE IF NOT EXISTS users (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'user',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create companies table
CREATE TABLE IF NOT EXISTS companies (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create employees table
CREATE TABLE IF NOT EXISTS employees (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT,
  salary_type TEXT CHECK (salary_type IN ('plus', 'fixed')),
  has_full_duty_allowance BOOLEAN DEFAULT false,
  basic_salary NUMERIC DEFAULT 0,
  ot_enabled BOOLEAN DEFAULT false,
  opening_balance NUMERIC DEFAULT 0,
  default_company_id UUID REFERENCES companies(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create holidays table
CREATE TABLE IF NOT EXISTS holidays (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  holiday_date DATE NOT NULL UNIQUE,
  description TEXT
);

-- Create attendance table
CREATE TABLE IF NOT EXISTS attendance (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  employee_id UUID REFERENCES employees(id) ON DELETE CASCADE,
  company_id UUID REFERENCES companies(id),
  date DATE NOT NULL,
  status TEXT CHECK (status IN ('present', 'absent', 'half', 'double', 'fine')),
  production_target NUMERIC DEFAULT 100000,
  production_qty NUMERIC DEFAULT 0,
  overtime_hours NUMERIC DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(employee_id, date)
);

-- Create salary_payments table
CREATE TABLE IF NOT EXISTS salary_payments (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  employee_id UUID REFERENCES employees(id) ON DELETE CASCADE,
  company_id UUID REFERENCES companies(id),
  payment_date DATE NOT NULL,
  amount_cash NUMERIC DEFAULT 0,
  amount_bank NUMERIC DEFAULT 0,
  is_advance BOOLEAN DEFAULT false,
  month_year TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable RLS for new tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_payments ENABLE ROW LEVEL SECURITY;

-- Allow public access for now (internal tool)
DROP POLICY IF EXISTS "Allow public read/write on users" ON users;
CREATE POLICY "Allow public read/write on users" ON users FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read/write on companies" ON companies;
CREATE POLICY "Allow public read/write on companies" ON companies FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read/write on employees" ON employees;
CREATE POLICY "Allow public read/write on employees" ON employees FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read/write on holidays" ON holidays;
CREATE POLICY "Allow public read/write on holidays" ON holidays FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read/write on attendance" ON attendance;
CREATE POLICY "Allow public read/write on attendance" ON attendance FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read/write on salary_payments" ON salary_payments;
CREATE POLICY "Allow public read/write on salary_payments" ON salary_payments FOR ALL USING (true) WITH CHECK (true);

-- Create customer_receipts table
CREATE TABLE IF NOT EXISTS customer_receipts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  date DATE,
  description TEXT,
  amount NUMERIC DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create purchase_register table
CREATE TABLE IF NOT EXISTS purchase_register (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  date DATE,
  supplier_name TEXT,
  invoice_no TEXT,
  amount NUMERIC DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create partner_ledgers table
CREATE TABLE IF NOT EXISTS partner_ledgers (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  partner_name TEXT,
  date DATE,
  description TEXT,
  expense NUMERIC DEFAULT 0,
  receipt NUMERIC DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create pnl_manual_expenses table
CREATE TABLE IF NOT EXISTS pnl_manual_expenses (
  head_name TEXT PRIMARY KEY,
  amount NUMERIC DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable RLS for new tables
ALTER TABLE customer_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_register ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_ledgers ENABLE ROW LEVEL SECURITY;
ALTER TABLE pnl_manual_expenses ENABLE ROW LEVEL SECURITY;

-- Allow public access for now (internal tool)
DROP POLICY IF EXISTS "Allow public read/write on customer_receipts" ON customer_receipts;
CREATE POLICY "Allow public read/write on customer_receipts" ON customer_receipts FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read/write on purchase_register" ON purchase_register;
CREATE POLICY "Allow public read/write on purchase_register" ON purchase_register FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read/write on partner_ledgers" ON partner_ledgers;
CREATE POLICY "Allow public read/write on partner_ledgers" ON partner_ledgers FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read/write on pnl_manual_expenses" ON pnl_manual_expenses;
CREATE POLICY "Allow public read/write on pnl_manual_expenses" ON pnl_manual_expenses FOR ALL USING (true) WITH CHECK (true);

-- Create employee sequences table
CREATE TABLE IF NOT EXISTS employee_sequences (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  employee_id UUID REFERENCES employees(id) ON DELETE CASCADE,
  month_year TEXT NOT NULL,
  sequence_order INTEGER NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(employee_id, month_year)
);

ALTER TABLE employee_sequences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read/write on employee_sequences" ON employee_sequences;
CREATE POLICY "Allow public read/write on employee_sequences" ON employee_sequences FOR ALL USING (true) WITH CHECK (true);

-- Create partner_monthly_adjustments table for month-wise custom salary, car EMI, and adjustments
CREATE TABLE IF NOT EXISTS partner_monthly_adjustments (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  partner_name TEXT NOT NULL,
  month_year TEXT NOT NULL,
  description TEXT NOT NULL,
  payment NUMERIC DEFAULT 0,
  receipt NUMERIC DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE partner_monthly_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read/write on partner_monthly_adjustments" ON partner_monthly_adjustments;
CREATE POLICY "Allow public read/write on partner_monthly_adjustments" ON partner_monthly_adjustments FOR ALL USING (true) WITH CHECK (true);

-- Optional settlement month for partner ledger receipts/expenses
ALTER TABLE partner_ledgers ADD COLUMN IF NOT EXISTS settlement_month TEXT;

-- Per-transaction customer override (allows multiple customers to share the same material/style name)
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS vendor_id UUID REFERENCES vendors(id);

-- Partner Capital Settings (PIN Protection, Partner Names & Share Ratio)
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

-- Partner Capital & Investment Ledger Entries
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
CREATE POLICY "Allow public read/write on partner_capital_entries" ON partner_capital_entries FOR ALL USING (true) WITH CHECK (true);

