-- ============================================================================
-- SpendWise AI - Fictional Demo Seed Data (Indian Household)
-- Safe to run in Supabase SQL Editor. Contains ONLY fictional sample data.
-- All demo rows are clearly marked with is_demo = TRUE.
-- ============================================================================

-- Approved Official Sources for RAG & Scheme/Product Info
INSERT INTO public.sources (id, slug, title, authority, topic, url, summary, published_or_updated_at, last_checked_at, is_official, metadata)
VALUES
    ('a1000000-0000-0000-0000-000000000001', 'sebi-things-before-investing', 'Things to Consider Before Investing', 'SEBI (Securities and Exchange Board of India)', 'investments', 'https://investor.sebi.gov.in/investment-thingsbeforeinv.html', 'SEBI guidance explaining that investment choices depend on goals, time horizon, and risk appetite, and returns are not guaranteed.', '2025-01-15', '2026-12-16', TRUE, '{"category":"investor_education"}'::jsonb),
    ('a1000000-0000-0000-0000-000000000002', 'sebi-investment-adviser', 'Registered Investment Advisers', 'SEBI (Securities and Exchange Board of India)', 'advisory', 'https://investor.sebi.gov.in/investment_advisor.html', 'Information on verifying and consulting a SEBI-registered Investment Adviser for personalized securities advice.', '2025-01-15', '2026-12-16', TRUE, '{"category":"investor_education"}'::jsonb),
    ('a1000000-0000-0000-0000-000000000003', 'myscheme-portal', 'myScheme National Portal for Government Schemes', 'Government of India (MeitY / NeGD)', 'schemes', 'https://www.myscheme.gov.in/', 'Official single-window portal to check central and state government welfare and benefit scheme eligibility.', '2026-01-01', '2026-12-16', TRUE, '{"category":"schemes"}'::jsonb),
    ('a1000000-0000-0000-0000-000000000004', 'india-post-small-savings', 'India Post Small Savings Schemes (PPF, SSY, SCSS, NSC, RD)', 'Department of Posts, Ministry of Communications', 'savings', 'https://www.indiapost.gov.in/Financial/pages/content/post-office-saving-schemes.aspx', 'Official details on Post Office Recurring Deposit, Public Provident Fund (PPF), Sukanya Samriddhi Yojana (SSY), and Senior Citizen Savings Scheme (SCSS). Verify current quarterly rates on the portal.', '2026-10-01', '2026-12-16', TRUE, '{"category":"small_savings"}'::jsonb),
    ('a1000000-0000-0000-0000-000000000005', 'rbi-retail-direct', 'RBI Retail Direct Portal (G-Secs, T-Bills, SDL)', 'Reserve Bank of India (RBI)', 'bonds', 'https://rbiretaildirect.org.in/', 'Official RBI portal enabling individual investors to buy Government Securities, Treasury Bills, and State Development Loans directly.', '2026-01-01', '2026-12-16', TRUE, '{"category":"government_securities"}'::jsonb),
    ('a1000000-0000-0000-0000-000000000006', 'amfi-mutual-funds', 'AMFI Mutual Fund Categorization & Riskometer', 'Association of Mutual Funds in India (AMFI)', 'mutual_funds', 'https://www.amfiindia.com/investor-corner/knowledge-center/what-are-mutual-funds-new.html', 'Official AMFI educational overview of mutual fund categories (liquid, debt, hybrid, equity), expense ratios, exit loads, and Riskometer disclosures.', '2025-11-01', '2026-12-16', TRUE, '{"category":"mutual_funds"}'::jsonb),
    ('a1000000-0000-0000-0000-000000000007', 'rbi-sachet-fraud-alerts', 'RBI Sachet & Financial Fraud Awareness', 'Reserve Bank of India (RBI)', 'safety', 'https://sachet.rbi.org.in/', 'Official RBI portal to verify registered entities and report unauthorized deposit or guaranteed high-return schemes.', '2025-10-01', '2026-12-16', TRUE, '{"category":"fraud_prevention"}'::jsonb)
ON CONFLICT (slug) DO UPDATE SET
    title = EXCLUDED.title,
    url = EXCLUDED.url,
    summary = EXCLUDED.summary,
    last_checked_at = EXCLUDED.last_checked_at;

-- Fictional Demo Household (Sharma Family - Bengaluru)
INSERT INTO public.households (id, name, city, state, currency, monthly_budget_target, is_demo)
VALUES (
    'd0000000-0000-0000-0000-000000000001',
    'Sharma Family Household (Demo)',
    'Bengaluru',
    'Karnataka',
    'INR',
    95000.00,
    TRUE
)
ON CONFLICT (id) DO NOTHING;

-- Demo Family Members
INSERT INTO public.household_members (id, household_id, name, relationship, role, age_group, is_earner, share_with_household, status)
VALUES
    ('d1000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Ananya Sharma', 'Household Organizer', 'organizer', 'adult', TRUE, TRUE, 'active'),
    ('d1000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'Rohan Sharma', 'Spouse', 'member', 'adult', TRUE, TRUE, 'active'),
    ('d1000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'Meera Sharma', 'Mother (Senior)', 'member', 'senior', FALSE, TRUE, 'active'),
    ('d1000000-0000-0000-0000-000000000004', 'd0000000-0000-0000-0000-000000000001', 'Aarav Sharma', 'Child', 'viewer', 'child', FALSE, TRUE, 'active')
ON CONFLICT (id) DO NOTHING;

-- Demo Transactions (recent months)
INSERT INTO public.transactions (id, household_id, member_id, type, category, amount, transaction_date, description, payment_mode, is_recurring, is_private, is_demo)
VALUES
    ('d2000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'income', 'Salary', 92000.00, CURRENT_DATE - INTERVAL '14 days', 'Monthly net salary (Sample)', 'Bank Transfer', TRUE, FALSE, TRUE),
    ('d2000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', 'income', 'Salary', 68000.00, CURRENT_DATE - INTERVAL '13 days', 'Monthly net salary (Sample)', 'Bank Transfer', TRUE, FALSE, TRUE),
    ('d2000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'expense', 'Housing & Rent', 26000.00, CURRENT_DATE - INTERVAL '11 days', 'Apartment maintenance & society dues (Sample)', 'UPI', TRUE, FALSE, TRUE),
    ('d2000000-0000-0000-0000-000000000004', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'expense', 'Groceries', 14200.00, CURRENT_DATE - INTERVAL '9 days', 'Monthly ration, vegetables & dairy (Sample)', 'UPI', FALSE, FALSE, TRUE),
    ('d2000000-0000-0000-0000-000000000005', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000004', 'expense', 'Education', 11500.00, CURRENT_DATE - INTERVAL '8 days', 'School tuition & bus fee (Sample)', 'Auto-Debit', TRUE, FALSE, TRUE),
    ('d2000000-0000-0000-0000-000000000006', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000003', 'expense', 'Healthcare', 4800.00, CURRENT_DATE - INTERVAL '6 days', 'Senior health checkup & pharmacy (Sample)', 'Debit Card', FALSE, FALSE, TRUE),
    ('d2000000-0000-0000-0000-000000000007', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', 'expense', 'Transport & Fuel', 6400.00, CURRENT_DATE - INTERVAL '5 days', 'Metro card & petrol (Sample)', 'UPI', FALSE, FALSE, TRUE),
    ('d2000000-0000-0000-0000-000000000008', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', 'expense', 'Dining & Subscriptions', 5900.00, CURRENT_DATE - INTERVAL '3 days', 'Streaming bundles & weekend dining (Sample)', 'Credit Card', TRUE, FALSE, TRUE),
    ('d2000000-0000-0000-0000-000000000009', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'expense', 'Utilities', 4350.00, CURRENT_DATE - INTERVAL '2 days', 'BESCOM electricity & broadband (Sample)', 'UPI', TRUE, FALSE, TRUE)
ON CONFLICT (id) DO NOTHING;

-- Demo Bills
INSERT INTO public.bills (id, household_id, member_id, title, category, amount, due_day, next_due_date, frequency, is_autopay, status, is_demo)
VALUES
    ('d3000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'Electricity Bill (BESCOM)', 'Utilities', 3200.00, 20, CURRENT_DATE + INTERVAL '4 days', 'monthly', FALSE, 'upcoming', TRUE),
    ('d3000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', 'Fiber Broadband & Mobile Family Plan', 'Utilities', 1850.00, 24, CURRENT_DATE + INTERVAL '8 days', 'monthly', TRUE, 'upcoming', TRUE),
    ('d3000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000003', 'Senior Health Insurance Premium (Quarterly)', 'Insurance', 6500.00, 28, CURRENT_DATE + INTERVAL '12 days', 'quarterly', FALSE, 'upcoming', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Demo Loans
INSERT INTO public.loans (id, household_id, member_id, lender_name, loan_type, principal_amount, outstanding_principal, annual_interest_rate, emi_amount, tenure_months, remaining_months, next_emi_date, status, is_demo)
VALUES
    ('d4000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'Sample Bank Home Loan', 'Home Loan', 3500000.00, 2480000.00, 8.650, 30700.00, 240, 132, CURRENT_DATE + INTERVAL '6 days', 'active', TRUE),
    ('d4000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', 'Sample Two-Wheeler / EV Loan', 'Vehicle Loan', 140000.00, 62000.00, 9.500, 4480.00, 36, 15, CURRENT_DATE + INTERVAL '10 days', 'active', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Demo Family IOUs
INSERT INTO public.ious (id, household_id, from_member_id, to_member_id, counterparty_name, direction, amount, due_date, notes, is_settled, is_demo)
VALUES
    ('d5000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', NULL, 'Uncle Rajesh (Sample)', 'lent', 15000.00, CURRENT_DATE + INTERVAL '25 days', 'Festival travel advance (Sample)', FALSE, TRUE),
    ('d5000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', NULL, 'Cousin Kavya (Sample)', 'borrowed', 8000.00, CURRENT_DATE + INTERVAL '15 days', 'Shared appliance delivery split (Sample)', FALSE, TRUE)
ON CONFLICT (id) DO NOTHING;

-- Demo Savings Goals
INSERT INTO public.goals (id, household_id, member_id, title, category, target_amount, current_amount, target_date, priority, status, is_demo)
VALUES
    ('d6000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', '6-Month Household Emergency Fund', 'Emergency Fund', 450000.00, 285000.00, CURRENT_DATE + INTERVAL '10 months', 'essential', 'active', TRUE),
    ('d6000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000004', 'Aarav High School & College Corpus', 'Education', 600000.00, 190000.00, CURRENT_DATE + INTERVAL '36 months', 'important', 'active', TRUE),
    ('d6000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000003', 'Parents Medical Reserve', 'Healthcare', 200000.00, 125000.00, CURRENT_DATE + INTERVAL '8 months', 'essential', 'active', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Demo Goal Contributions
INSERT INTO public.goal_contributions (id, goal_id, household_id, member_id, amount, contribution_date, note, is_demo)
VALUES
    ('d7000000-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 15000.00, CURRENT_DATE - INTERVAL '10 days', 'Monthly emergency transfer (Sample)', TRUE),
    ('d7000000-0000-0000-0000-000000000002', 'd6000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', 10000.00, CURRENT_DATE - INTERVAL '10 days', 'Education goal allocation (Sample)', TRUE)
ON CONFLICT (id) DO NOTHING;
