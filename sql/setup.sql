-- =====================================================================================
-- Exam-Ready Data Governance: setup
-- Builds a small synthetic bank warehouse (raw -> curated -> a large-exposures report),
-- classifies it, protects it with tag-based masking and a row access policy, attaches
-- data metric functions with expectations, and creates four persona roles.
--
-- Run top to bottom in a Snowsight worksheet as ACCOUNTADMIN (Enterprise Edition or higher).
-- Takes about 2 minutes on an XSMALL warehouse. No find-and-replace needed.
-- Everything it creates is removed by sql/cleanup.sql. All data is synthetic.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. Account-level objects (ACCOUNTADMIN): roles, warehouse, and the grants the pack needs
-- -------------------------------------------------------------------------------------
USE ROLE ACCOUNTADMIN;
SET setup_user = CURRENT_USER();

CREATE ROLE IF NOT EXISTS EGOV_DEMO_ROLE COMMENT = 'Exam-Ready Data Governance: owns the pack objects and runs the app';
-- Persona roles. The app runs the same query under two of them side by side.
CREATE ROLE IF NOT EXISTS EGOV_COMPLIANCE_ROLE COMMENT = 'Persona: compliance officer (approved to see unmasked PII)';
CREATE ROLE IF NOT EXISTS EGOV_RISK_ROLE COMMENT = 'Persona: credit risk analyst (masked PII, all regions)';
CREATE ROLE IF NOT EXISTS EGOV_BRANCH_WEST_ROLE COMMENT = 'Persona: West region branch operations (masked PII, West rows only)';
CREATE ROLE IF NOT EXISTS EGOV_MARKETING_ROLE COMMENT = 'Persona: marketing analyst (should see no PII)';

CREATE WAREHOUSE IF NOT EXISTS EGOV_WH WAREHOUSE_SIZE = XSMALL AUTO_SUSPEND = 60 AUTO_RESUME = TRUE INITIALLY_SUSPENDED = TRUE
  COMMENT = 'Exam-Ready Data Governance';
GRANT USAGE ON WAREHOUSE EGOV_WH TO ROLE EGOV_DEMO_ROLE;
GRANT USAGE ON WAREHOUSE EGOV_WH TO ROLE EGOV_COMPLIANCE_ROLE;
GRANT USAGE ON WAREHOUSE EGOV_WH TO ROLE EGOV_RISK_ROLE;
GRANT USAGE ON WAREHOUSE EGOV_WH TO ROLE EGOV_BRANCH_WEST_ROLE;
GRANT USAGE ON WAREHOUSE EGOV_WH TO ROLE EGOV_MARKETING_ROLE;

GRANT CREATE DATABASE ON ACCOUNT TO ROLE EGOV_DEMO_ROLE;
-- Governance privileges: attach policies and tags to objects the pack role owns.
GRANT APPLY MASKING POLICY ON ACCOUNT TO ROLE EGOV_DEMO_ROLE;
GRANT APPLY ROW ACCESS POLICY ON ACCOUNT TO ROLE EGOV_DEMO_ROLE;
GRANT APPLY TAG ON ACCOUNT TO ROLE EGOV_DEMO_ROLE;
-- Data metric functions and their results.
GRANT EXECUTE DATA METRIC FUNCTION ON ACCOUNT TO ROLE EGOV_DEMO_ROLE;
GRANT DATABASE ROLE SNOWFLAKE.DATA_METRIC_USER TO ROLE EGOV_DEMO_ROLE;
GRANT APPLICATION ROLE SNOWFLAKE.DATA_QUALITY_MONITORING_VIEWER TO ROLE EGOV_DEMO_ROLE;
-- Read-only governance views: ACCESS_HISTORY, QUERY_HISTORY, lineage of objects it can see.
GRANT DATABASE ROLE SNOWFLAKE.GOVERNANCE_VIEWER TO ROLE EGOV_DEMO_ROLE;
-- AI_COMPLETE for the evidence summary.
GRANT DATABASE ROLE SNOWFLAKE.CORTEX_USER TO ROLE EGOV_DEMO_ROLE;

-- The pack role owns the persona roles, so the app can revoke and restore a grant.
GRANT OWNERSHIP ON ROLE EGOV_COMPLIANCE_ROLE TO ROLE EGOV_DEMO_ROLE COPY CURRENT GRANTS;
GRANT OWNERSHIP ON ROLE EGOV_RISK_ROLE TO ROLE EGOV_DEMO_ROLE COPY CURRENT GRANTS;
GRANT OWNERSHIP ON ROLE EGOV_BRANCH_WEST_ROLE TO ROLE EGOV_DEMO_ROLE COPY CURRENT GRANTS;
GRANT OWNERSHIP ON ROLE EGOV_MARKETING_ROLE TO ROLE EGOV_DEMO_ROLE COPY CURRENT GRANTS;

-- The user running setup (and the app) can use every role. Secondary roles are turned off
-- in the app, so each query runs with exactly one role.
GRANT ROLE EGOV_DEMO_ROLE TO USER IDENTIFIER($setup_user);
GRANT ROLE EGOV_COMPLIANCE_ROLE TO USER IDENTIFIER($setup_user);
GRANT ROLE EGOV_RISK_ROLE TO USER IDENTIFIER($setup_user);
GRANT ROLE EGOV_BRANCH_WEST_ROLE TO USER IDENTIFIER($setup_user);
GRANT ROLE EGOV_MARKETING_ROLE TO USER IDENTIFIER($setup_user);

-- -------------------------------------------------------------------------------------
-- 2. Database, schemas and configuration (pack role from here on)
-- -------------------------------------------------------------------------------------
USE ROLE EGOV_DEMO_ROLE;
USE SECONDARY ROLES NONE;
USE WAREHOUSE EGOV_WH;
CREATE OR REPLACE DATABASE EXAM_GOVERNANCE_DEMO COMMENT = 'Exam-Ready Data Governance (synthetic data)';
CREATE SCHEMA EXAM_GOVERNANCE_DEMO.RAW COMMENT = 'Source feeds as loaded';
CREATE SCHEMA EXAM_GOVERNANCE_DEMO.CURATED COMMENT = 'Conformed tables used by reporting';
CREATE SCHEMA EXAM_GOVERNANCE_DEMO.REPORT COMMENT = 'Regulatory-style reports as filed';
CREATE SCHEMA EXAM_GOVERNANCE_DEMO.GOV COMMENT = 'Tags, policies, checks and evidence';
USE SCHEMA EXAM_GOVERNANCE_DEMO.GOV;

-- The business clock is frozen so every run, screenshot and sample shows the same dates.
CREATE TABLE GOV.CONFIG (as_of_date DATE, bank_name VARCHAR, tier1_capital NUMBER(18,2), large_exposure_threshold_pct NUMBER(5,2));
INSERT INTO GOV.CONFIG VALUES ('2026-11-27', 'Kestrelmoor Bank', 1200000000, 10);

-- The approved access matrix: what each persona is supposed to see. The app compares it with
-- what each role actually sees when it runs a query.
CREATE TABLE GOV.ACCESS_POLICY (position INT, role_name VARCHAR, persona VARCHAR, may_see_unmasked_pii BOOLEAN, may_see_names BOOLEAN, regions VARCHAR, purpose VARCHAR);
INSERT INTO GOV.ACCESS_POLICY VALUES
  (1, 'EGOV_COMPLIANCE_ROLE', 'Compliance officer', TRUE, TRUE, 'ALL', 'Investigations and regulatory requests'),
  (2, 'EGOV_RISK_ROLE', 'Credit risk analyst', FALSE, TRUE, 'ALL', 'Exposure monitoring and model work'),
  (3, 'EGOV_BRANCH_WEST_ROLE', 'West branch operations', FALSE, TRUE, 'WEST', 'Servicing West region customers'),
  (4, 'EGOV_MARKETING_ROLE', 'Marketing analyst', FALSE, FALSE, 'ALL', 'Campaign segmentation on non-identifying attributes');

-- Row access mapping: which role sees which region's rows.
CREATE TABLE GOV.ROLE_REGION_MAP (role_name VARCHAR, region VARCHAR);
INSERT INTO GOV.ROLE_REGION_MAP VALUES
  ('EGOV_DEMO_ROLE', 'ALL'), ('EGOV_COMPLIANCE_ROLE', 'ALL'), ('EGOV_RISK_ROLE', 'ALL'),
  ('EGOV_BRANCH_WEST_ROLE', 'WEST'), ('EGOV_MARKETING_ROLE', 'ALL');

CREATE TABLE GOV.REMEDIATION_LOG (action VARCHAR, object_name VARCHAR, detail VARCHAR, actor VARCHAR, ts TIMESTAMP_NTZ DEFAULT SYSDATE());
CREATE TABLE GOV.EVIDENCE_SUMMARIES (summary_id VARCHAR, model VARCHAR, prompt VARCHAR, summary VARCHAR, created_by VARCHAR, created_ts TIMESTAMP_NTZ DEFAULT SYSDATE());

-- -------------------------------------------------------------------------------------
-- 3. Custom data metric functions
-- -------------------------------------------------------------------------------------
-- Highest daily null rate (%) of a value column across load dates. Catches a spike that a
-- whole-table null count would dilute.
CREATE DATA METRIC FUNCTION GOV.MAX_DAILY_NULL_PCT(t TABLE(v NUMBER, d DATE))
  RETURNS NUMBER(6,2) COMMENT = 'Highest daily null rate (%) of a column, by as-of date'
  AS 'SELECT COALESCE(MAX(p), 0) FROM (SELECT d, ROUND(100 * COUNT_IF(v IS NULL) / NULLIF(COUNT(*), 0), 2) p FROM t GROUP BY d)';
-- Number of as-of dates whose feed arrived more than 30 hours after the start of the as-of date
-- (that is, after 06:00 the next morning).
CREATE DATA METRIC FUNCTION GOV.LATE_LOAD_DAYS(t TABLE(d DATE, l TIMESTAMP_NTZ))
  RETURNS NUMBER COMMENT = 'As-of dates loaded more than 30 hours after the start of the date'
  AS 'SELECT COUNT(*) FROM (SELECT d, MIN(l) first_load FROM t GROUP BY d) WHERE first_load > DATEADD(hour, 30, d::TIMESTAMP_NTZ)';

-- -------------------------------------------------------------------------------------
-- 4. Raw tables. Data metric functions are attached before the load, because
--    TRIGGER_ON_CHANGES only measures changes made after a DMF is attached.
-- -------------------------------------------------------------------------------------
CREATE TABLE RAW.RAW_CUSTOMERS (customer_id VARCHAR, full_name VARCHAR, ssn VARCHAR, dob DATE, email VARCHAR, region VARCHAR, segment VARCHAR, _loaded_at TIMESTAMP_NTZ);
CREATE TABLE RAW.RAW_ACCOUNTS (account_id VARCHAR, customer_id VARCHAR, counterparty_group VARCHAR, product VARCHAR, region VARCHAR, open_date DATE,
  legacy_ref VARCHAR COMMENT 'Reference carried over from the legacy core system', _loaded_at TIMESTAMP_NTZ);
CREATE TABLE RAW.RAW_BALANCES (account_id VARCHAR, as_of_date DATE, balance NUMBER(18,2), collateral_value NUMBER(18,2), _loaded_at TIMESTAMP_NTZ);
CREATE TABLE RAW.RAW_TRANSACTIONS (txn_id VARCHAR, account_id VARCHAR, txn_date DATE, amount NUMBER(18,2), channel VARCHAR, _loaded_at TIMESTAMP_NTZ);

ALTER TABLE RAW.RAW_CUSTOMERS SET DATA_METRIC_SCHEDULE = 'TRIGGER_ON_CHANGES';
ALTER TABLE RAW.RAW_BALANCES SET DATA_METRIC_SCHEDULE = 'TRIGGER_ON_CHANGES';
ALTER TABLE RAW.RAW_TRANSACTIONS SET DATA_METRIC_SCHEDULE = 'TRIGGER_ON_CHANGES';
ALTER TABLE RAW.RAW_CUSTOMERS ADD DATA METRIC FUNCTION SNOWFLAKE.CORE.DUPLICATE_COUNT ON (customer_id) EXPECTATION unique_customer_id (VALUE = 0);
ALTER TABLE RAW.RAW_CUSTOMERS ADD DATA METRIC FUNCTION SNOWFLAKE.CORE.NULL_COUNT ON (ssn) EXPECTATION tax_id_present (VALUE = 0);
ALTER TABLE RAW.RAW_BALANCES ADD DATA METRIC FUNCTION GOV.MAX_DAILY_NULL_PCT ON (collateral_value, as_of_date) EXPECTATION collateral_null_under_2pct (VALUE < 2);
ALTER TABLE RAW.RAW_BALANCES ADD DATA METRIC FUNCTION GOV.LATE_LOAD_DAYS ON (as_of_date, _loaded_at) EXPECTATION feed_on_time (VALUE = 0);
ALTER TABLE RAW.RAW_BALANCES ADD DATA METRIC FUNCTION SNOWFLAKE.CORE.NULL_COUNT ON (balance) EXPECTATION balance_present (VALUE = 0);
ALTER TABLE RAW.RAW_TRANSACTIONS ADD DATA METRIC FUNCTION SNOWFLAKE.CORE.NULL_COUNT ON (amount) EXPECTATION amount_present (VALUE = 0);

-- Deterministic generator: every value comes from HASH(row, salt), so each run gives identical data.
-- Name lists are inline arrays (no helper table), so lineage shows only the pack's own tables.

-- 2,400 customers: 2,100 retail and 300 commercial. Tax IDs use the ITIN format (area 9xx), so no
-- generated number is a valid Social Security number.
INSERT INTO RAW.RAW_CUSTOMERS
SELECT 'C' || (100001 + i),
       GET(n.first_names, (ABS(HASH(i, 'fn')) % 40)::INT)::VARCHAR || ' ' || GET(n.last_names, (ABS(HASH(i, 'ln')) % 40)::INT)::VARCHAR,
       '9' || LPAD((ABS(HASH(i, 't1')) % 100)::VARCHAR, 2, '0') || '-' || (70 + ABS(HASH(i, 't2')) % 19)::VARCHAR || '-' || LPAD((1000 + ABS(HASH(i, 't3')) % 9000)::VARCHAR, 4, '0'),
       DATEADD(day, -(8000 + ABS(HASH(i, 'dob')) % 18000)::INT, '2026-11-27'::DATE),
       LOWER(GET(n.first_names, (ABS(HASH(i, 'fn')) % 40)::INT)::VARCHAR) || '.' || LOWER(GET(n.last_names, (ABS(HASH(i, 'ln')) % 40)::INT)::VARCHAR) || (i % 97)::VARCHAR || '@example.com',
       GET(ARRAY_CONSTRUCT('EAST', 'CENTRAL', 'WEST'), (ABS(HASH(i, 'rg')) % 3)::INT)::VARCHAR,
       IFF(i < 2100, 'RETAIL', 'COMMERCIAL'),
       '2026-10-28 02:10:00'::TIMESTAMP_NTZ
FROM (SELECT SEQ4() i FROM TABLE(GENERATOR(ROWCOUNT => 2400))), (SELECT
    ARRAY_CONSTRUCT('Avery', 'Jordan', 'Priya', 'Mateo', 'Hana', 'Elias', 'Noor', 'Santiago', 'Leah', 'Tomas',
    'Amara', 'Felix', 'Ines', 'Kenji', 'Lucia', 'Omar', 'Rosa', 'Theo', 'Yara', 'Dmitri',
    'Sofia', 'Malik', 'Greta', 'Ravi', 'Celeste', 'Bruno', 'Mira', 'Isaac', 'Talia', 'Arjun',
    'Nadia', 'Owen', 'Esme', 'Kofi', 'Leila', 'Hugo', 'Anika', 'Rafael', 'Simone', 'Wren') first_names,
    ARRAY_CONSTRUCT('Abernathy', 'Okafor', 'Lindqvist', 'Moreau', 'Tanaka', 'Castellanos', 'Haddad', 'Novak', 'Brennan', 'Ferreira',
    'Kowalski', 'Achterberg', 'Mbeki', 'Laurent', 'Quintero', 'Sato', 'Halloran', 'Varga', 'Desmond', 'Petrakis',
    'Oyelaran', 'Whitcombe', 'Ruiz', 'Nakamura', 'Sorensen', 'Iwu', 'Delacroix', 'Marsh', 'Albescu', 'Kaur',
    'Ventimiglia', 'Holm', 'Osei', 'Barros', 'Lindgren', 'Chaudry', 'Fairbairn', 'Ostrowski', 'Mendel', 'Corwin') last_names) n;

-- 3,000 accounts: 2,600 retail and 400 commercial. Commercial customers belong to 12 counterparty
-- groups. Story 1: legacy_ref still carries the owner's tax ID from the legacy core system.
INSERT INTO RAW.RAW_ACCOUNTS
SELECT 'A' || (500001 + a.i), c.customer_id,
       IFF(a.i < 2600, NULL, GET(n.groups, (ABS(HASH(c.customer_id, 'grp')) % 12)::INT)::VARCHAR),
       IFF(a.i < 2600, GET(ARRAY_CONSTRUCT('CHECKING', 'SAVINGS', 'CARD'), (ABS(HASH(a.i, 'pr')) % 3)::INT)::VARCHAR,
                       GET(ARRAY_CONSTRUCT('TERM_LOAN', 'REVOLVER', 'CRE_LOAN'), (ABS(HASH(a.i, 'pr')) % 3)::INT)::VARCHAR),
       c.region, DATEADD(day, -(60 + ABS(HASH(a.i, 'od')) % 3600)::INT, '2026-11-27'::DATE),
       c.ssn, '2026-10-28 02:20:00'::TIMESTAMP_NTZ
FROM (SELECT SEQ4() i FROM TABLE(GENERATOR(ROWCOUNT => 3000))) a
JOIN RAW.RAW_CUSTOMERS c ON c.customer_id = 'C' || (100001 + IFF(a.i < 2600, a.i % 2100, 2100 + (a.i - 2600) % 300))
CROSS JOIN (SELECT ARRAY_CONSTRUCT('Varnell Holdings', 'Quorrin Group', 'Dravelle Logistics', 'Tamsrock Industrial', 'Orvane Foods', 'Pellisar Energy',
    'Brindlecoast Marine', 'Calvesse Retail', 'Hollenmark Properties', 'Zerithe Health', 'Ulvanta Partners', 'Seravik Telecom') groups) n;

-- 30 daily balance snapshots per account (29 Oct to 27 Nov 2026).
-- Story 3: 18 to 20 Nov, a feed change dropped collateral values for about 30% of commercial
--          accounts (null spike), which inflates net exposure in the 20 Nov filing.
-- Story 4: the 12 Nov snapshot arrived at 14:10 on 13 Nov, after that day's 09:00 filing.
INSERT INTO RAW.RAW_BALANCES
SELECT a.account_id, d.as_of_date,
       ROUND(IFF(a.counterparty_group IS NULL, 1000 + ABS(HASH(a.account_id, 'rb')) % 39000,
                 IFF(a.counterparty_group = 'Varnell Holdings', 1.45, 1) * (1000000 + ABS(HASH(a.account_id, 'cb')) % 4000000))
             * (1 + 0.0015 * d.k + ((ABS(HASH(a.account_id, d.as_of_date, 'nz')) % 100) - 50) / 10000), 2) balance,
       CASE WHEN a.counterparty_group IS NULL THEN 0
            WHEN d.as_of_date BETWEEN '2026-11-18' AND '2026-11-20' AND (ABS(HASH(a.account_id, 'spike')) % 100 < 30 OR a.counterparty_group = 'Varnell Holdings' AND ABS(HASH(a.account_id, 'vs')) % 100 < 55) THEN NULL
            WHEN ABS(HASH(a.account_id, d.as_of_date, 'nn')) % 400 = 0 THEN NULL
            ELSE ROUND(IFF(a.counterparty_group = 'Varnell Holdings', 1.45, 1) * (1000000 + ABS(HASH(a.account_id, 'cb')) % 4000000)
                       * (0.35 + (ABS(HASH(a.account_id, 'cr')) % 25) / 100) * (1 + 0.0015 * d.k), 2) END collateral_value,
       IFF(d.as_of_date = '2026-11-12', '2026-11-13 14:10:00'::TIMESTAMP_NTZ,
           DATEADD(minute, (ABS(HASH(d.as_of_date, 'ld')) % 40)::INT, DATEADD(hour, 26, d.as_of_date::TIMESTAMP_NTZ))) _loaded_at
FROM RAW.RAW_ACCOUNTS a
CROSS JOIN (SELECT SEQ4() k, DATEADD(day, SEQ4(), '2026-10-29'::DATE) as_of_date FROM TABLE(GENERATOR(ROWCOUNT => 30))) d;

-- 60,000 transactions over the same window.
INSERT INTO RAW.RAW_TRANSACTIONS
SELECT 'T' || (7000001 + i), 'A' || (500001 + ABS(HASH(i, 'acct')) % 3000),
       DATEADD(day, (ABS(HASH(i, 'td')) % 30)::INT, '2026-10-29'::DATE) txn_date,
       ROUND(((ABS(HASH(i, 'amt')) % 250000) / 100 + 5) * IFF(ABS(HASH(i, 'sg')) % 3 = 0, -1, 1), 2),
       GET(ARRAY_CONSTRUCT('ACH', 'CARD', 'WIRE', 'BRANCH', 'MOBILE'), (ABS(HASH(i, 'ch')) % 5)::INT)::VARCHAR,
       DATEADD(hour, 26, txn_date::TIMESTAMP_NTZ)
FROM (SELECT SEQ4() i FROM TABLE(GENERATOR(ROWCOUNT => 60000)));

-- -------------------------------------------------------------------------------------
-- 5. Curated tables. Built with INSERT ... SELECT so Snowflake records column lineage.
--    They are built before masking is attached, so they hold real (synthetic) values.
-- -------------------------------------------------------------------------------------
CREATE TABLE CURATED.CUSTOMERS (customer_id VARCHAR, full_name VARCHAR, ssn VARCHAR, dob DATE, email VARCHAR, region VARCHAR, segment VARCHAR);
CREATE TABLE CURATED.ACCOUNTS (account_id VARCHAR, customer_id VARCHAR, counterparty_group VARCHAR, product VARCHAR, region VARCHAR, open_date DATE);
CREATE TABLE CURATED.DAILY_EXPOSURE (account_id VARCHAR, as_of_date DATE, counterparty_group VARCHAR, region VARCHAR,
  gross_exposure NUMBER(18,2), collateral_value NUMBER(18,2), net_exposure NUMBER(18,2), source_loaded_at TIMESTAMP_NTZ);
CREATE TABLE CURATED.ACCOUNT_ACTIVITY (account_id VARCHAR, region VARCHAR, txn_count NUMBER, net_flow NUMBER(18,2));

ALTER TABLE CURATED.CUSTOMERS SET DATA_METRIC_SCHEDULE = 'TRIGGER_ON_CHANGES';
ALTER TABLE CURATED.DAILY_EXPOSURE SET DATA_METRIC_SCHEDULE = 'TRIGGER_ON_CHANGES';
ALTER TABLE CURATED.CUSTOMERS ADD DATA METRIC FUNCTION SNOWFLAKE.CORE.DUPLICATE_COUNT ON (customer_id) EXPECTATION unique_customer_id (VALUE = 0);
ALTER TABLE CURATED.DAILY_EXPOSURE ADD DATA METRIC FUNCTION GOV.MAX_DAILY_NULL_PCT ON (collateral_value, as_of_date) EXPECTATION collateral_null_under_2pct (VALUE < 2);

INSERT INTO CURATED.CUSTOMERS SELECT customer_id, full_name, ssn, dob, email, region, segment FROM RAW.RAW_CUSTOMERS;
INSERT INTO CURATED.ACCOUNTS SELECT account_id, customer_id, counterparty_group, product, region, open_date FROM RAW.RAW_ACCOUNTS;
-- Net exposure treats a missing collateral value as zero (conservative), which is why a null
-- spike in the source raises reported exposure.
INSERT INTO CURATED.DAILY_EXPOSURE
SELECT b.account_id, b.as_of_date, a.counterparty_group, a.region, b.balance, b.collateral_value,
       b.balance - COALESCE(b.collateral_value, 0), b._loaded_at
FROM RAW.RAW_BALANCES b JOIN RAW.RAW_ACCOUNTS a ON a.account_id = b.account_id
WHERE a.counterparty_group IS NOT NULL;
INSERT INTO CURATED.ACCOUNT_ACTIVITY
SELECT t.account_id, a.region, COUNT(*), SUM(t.amount) FROM RAW.RAW_TRANSACTIONS t JOIN RAW.RAW_ACCOUNTS a ON a.account_id = t.account_id GROUP BY 1, 2;

-- -------------------------------------------------------------------------------------
-- 6. The report as filed: a weekly large-exposures report (illustrative format).
--    Each filing uses the latest balance snapshot that had loaded by the filing time.
-- -------------------------------------------------------------------------------------
CREATE TABLE REPORT.REPORT_FILINGS (filing_id VARCHAR, report_name VARCHAR, reporting_date DATE, filed_ts TIMESTAMP_NTZ, filed_by VARCHAR, tier1_capital NUMBER(18,2));
INSERT INTO REPORT.REPORT_FILINGS VALUES
  ('LE-2026-11-06', 'Weekly large exposures', '2026-11-05', '2026-11-06 09:00:00', 'Regulatory Reporting', 1200000000),
  ('LE-2026-11-13', 'Weekly large exposures', '2026-11-12', '2026-11-13 09:00:00', 'Regulatory Reporting', 1200000000),
  ('LE-2026-11-20', 'Weekly large exposures', '2026-11-19', '2026-11-20 09:00:00', 'Regulatory Reporting', 1200000000),
  ('LE-2026-11-27', 'Weekly large exposures', '2026-11-26', '2026-11-27 09:00:00', 'Regulatory Reporting', 1200000000);

CREATE TABLE REPORT.REPORT_LARGE_EXPOSURES (filing_id VARCHAR, reporting_date DATE, source_snapshot_date DATE, counterparty_group VARCHAR,
  gross_exposure NUMBER(18,2), collateral_value NUMBER(18,2), net_exposure NUMBER(18,2), pct_of_tier1 NUMBER(6,2), above_threshold BOOLEAN);
ALTER TABLE REPORT.REPORT_LARGE_EXPOSURES SET DATA_METRIC_SCHEDULE = 'TRIGGER_ON_CHANGES';
ALTER TABLE REPORT.REPORT_LARGE_EXPOSURES ADD DATA METRIC FUNCTION SNOWFLAKE.CORE.ROW_COUNT ON () EXPECTATION report_not_empty (VALUE > 0);

INSERT INTO REPORT.REPORT_LARGE_EXPOSURES
WITH snap AS (
  SELECT f.filing_id, f.reporting_date, f.tier1_capital, MAX(e.as_of_date) snapshot_date
  FROM REPORT.REPORT_FILINGS f JOIN (SELECT DISTINCT as_of_date, source_loaded_at FROM CURATED.DAILY_EXPOSURE) e
    ON e.as_of_date <= f.reporting_date AND e.source_loaded_at <= f.filed_ts
  GROUP BY 1, 2, 3)
SELECT s.filing_id, s.reporting_date, s.snapshot_date, e.counterparty_group,
       SUM(e.gross_exposure), SUM(COALESCE(e.collateral_value, 0)), SUM(e.net_exposure),
       ROUND(100 * SUM(e.net_exposure) / s.tier1_capital, 2), ROUND(100 * SUM(e.net_exposure) / s.tier1_capital, 2) >= 10
FROM snap s JOIN CURATED.DAILY_EXPOSURE e ON e.as_of_date = s.snapshot_date
GROUP BY s.filing_id, s.reporting_date, s.snapshot_date, e.counterparty_group, s.tier1_capital;

-- Filing-time checks, computed from the data: the age of the newest balance feed when the report
-- was filed (expect 24 hours or less) and the collateral null rate in the snapshot it used (under 2%).
CREATE VIEW GOV.FILING_CHECKS AS
WITH loads AS (SELECT as_of_date, MIN(_loaded_at) loaded_at FROM RAW.RAW_BALANCES GROUP BY 1),
nulls AS (SELECT as_of_date, ROUND(100 * COUNT_IF(collateral_value IS NULL) / COUNT(*), 2) null_pct FROM CURATED.DAILY_EXPOSURE GROUP BY 1)
SELECT f.filing_id, f.reporting_date, f.filed_ts, r.source_snapshot_date,
       ROUND(DATEDIFF(minute, (SELECT MAX(loaded_at) FROM loads l WHERE l.loaded_at <= f.filed_ts), f.filed_ts) / 60, 1) feed_age_hours,
       n.null_pct collateral_null_pct
FROM REPORT.REPORT_FILINGS f
JOIN (SELECT DISTINCT filing_id, source_snapshot_date FROM REPORT.REPORT_LARGE_EXPOSURES) r ON r.filing_id = f.filing_id
JOIN nulls n ON n.as_of_date = r.source_snapshot_date;

-- Null rate by as-of date, for the lineage drill-down.
CREATE VIEW GOV.COLLATERAL_NULL_BY_DAY AS
SELECT b.as_of_date, COUNT(*) commercial_rows, COUNT_IF(b.collateral_value IS NULL) null_rows,
       ROUND(100 * COUNT_IF(b.collateral_value IS NULL) / COUNT(*), 2) null_pct, MIN(b._loaded_at) loaded_at
FROM RAW.RAW_BALANCES b JOIN RAW.RAW_ACCOUNTS a ON a.account_id = b.account_id
WHERE a.counterparty_group IS NOT NULL GROUP BY 1;

-- -------------------------------------------------------------------------------------
-- 7. Sensitive data classification. Runs before masking so the classifier reads real values.
--    auto_tag sets the system tags SNOWFLAKE.CORE.SEMANTIC_CATEGORY and PRIVACY_CATEGORY.
-- -------------------------------------------------------------------------------------
CALL SYSTEM$CLASSIFY('EXAM_GOVERNANCE_DEMO.RAW.RAW_CUSTOMERS', {'auto_tag': true});
CALL SYSTEM$CLASSIFY('EXAM_GOVERNANCE_DEMO.RAW.RAW_ACCOUNTS', {'auto_tag': true});
CALL SYSTEM$CLASSIFY('EXAM_GOVERNANCE_DEMO.CURATED.CUSTOMERS', {'auto_tag': true});

-- -------------------------------------------------------------------------------------
-- 8. Protection: one governance tag drives masking (tag-based masking); a row access policy
--    limits rows by region.
-- -------------------------------------------------------------------------------------
CREATE TAG GOV.PII_TYPE ALLOWED_VALUES 'NAME', 'TAX_ID', 'DOB', 'EMAIL' COMMENT = 'Personal data type; drives masking';

CREATE MASKING POLICY GOV.MASK_PII_STRING AS (val VARCHAR) RETURNS VARCHAR ->
  CASE
    WHEN IS_ROLE_IN_SESSION('EGOV_COMPLIANCE_ROLE') THEN val
    WHEN SYSTEM$GET_TAG_ON_CURRENT_COLUMN('EXAM_GOVERNANCE_DEMO.GOV.PII_TYPE') = 'NAME'
         AND (IS_ROLE_IN_SESSION('EGOV_RISK_ROLE') OR IS_ROLE_IN_SESSION('EGOV_BRANCH_WEST_ROLE')) THEN val
    WHEN SYSTEM$GET_TAG_ON_CURRENT_COLUMN('EXAM_GOVERNANCE_DEMO.GOV.PII_TYPE') = 'TAX_ID' THEN '***-**-' || RIGHT(val, 4)
    WHEN SYSTEM$GET_TAG_ON_CURRENT_COLUMN('EXAM_GOVERNANCE_DEMO.GOV.PII_TYPE') = 'EMAIL' THEN REGEXP_REPLACE(val, '^[^@]+', '*****')
    ELSE '********'
  END COMMENT = 'Tag-based masking for text PII';
CREATE MASKING POLICY GOV.MASK_PII_DATE AS (val DATE) RETURNS DATE ->
  CASE WHEN IS_ROLE_IN_SESSION('EGOV_COMPLIANCE_ROLE') THEN val ELSE DATE_FROM_PARTS(YEAR(val), 1, 1) END
  COMMENT = 'Tag-based masking for dates of birth: year only';
ALTER TAG GOV.PII_TYPE SET MASKING POLICY GOV.MASK_PII_STRING, MASKING POLICY GOV.MASK_PII_DATE;

-- Tag the known PII columns. RAW_ACCOUNTS.LEGACY_REF is deliberately left untagged (story 1).
ALTER TABLE RAW.RAW_CUSTOMERS MODIFY COLUMN full_name SET TAG GOV.PII_TYPE = 'NAME', COLUMN ssn SET TAG GOV.PII_TYPE = 'TAX_ID',
  COLUMN dob SET TAG GOV.PII_TYPE = 'DOB', COLUMN email SET TAG GOV.PII_TYPE = 'EMAIL';
ALTER TABLE CURATED.CUSTOMERS MODIFY COLUMN full_name SET TAG GOV.PII_TYPE = 'NAME', COLUMN ssn SET TAG GOV.PII_TYPE = 'TAX_ID',
  COLUMN dob SET TAG GOV.PII_TYPE = 'DOB', COLUMN email SET TAG GOV.PII_TYPE = 'EMAIL';

CREATE ROW ACCESS POLICY GOV.REGION_RAP AS (region VARCHAR) RETURNS BOOLEAN ->
  EXISTS (SELECT 1 FROM EXAM_GOVERNANCE_DEMO.GOV.ROLE_REGION_MAP m WHERE IS_ROLE_IN_SESSION(m.role_name) AND m.region IN ('ALL', region))
  COMMENT = 'Rows by region, from GOV.ROLE_REGION_MAP';
ALTER TABLE CURATED.CUSTOMERS ADD ROW ACCESS POLICY GOV.REGION_RAP ON (region);
ALTER TABLE CURATED.ACCOUNTS ADD ROW ACCESS POLICY GOV.REGION_RAP ON (region);
ALTER TABLE CURATED.DAILY_EXPOSURE ADD ROW ACCESS POLICY GOV.REGION_RAP ON (region);

-- -------------------------------------------------------------------------------------
-- 9. Persona grants. Story 2: the marketing role was granted the compliance role (for a
--    one-off project) and never revoked, so it inherits unmasked access.
-- -------------------------------------------------------------------------------------
GRANT USAGE ON DATABASE EXAM_GOVERNANCE_DEMO TO ROLE EGOV_COMPLIANCE_ROLE;
GRANT USAGE ON DATABASE EXAM_GOVERNANCE_DEMO TO ROLE EGOV_RISK_ROLE;
GRANT USAGE ON DATABASE EXAM_GOVERNANCE_DEMO TO ROLE EGOV_BRANCH_WEST_ROLE;
GRANT USAGE ON DATABASE EXAM_GOVERNANCE_DEMO TO ROLE EGOV_MARKETING_ROLE;
GRANT USAGE ON SCHEMA EXAM_GOVERNANCE_DEMO.CURATED TO ROLE EGOV_COMPLIANCE_ROLE;
GRANT USAGE ON SCHEMA EXAM_GOVERNANCE_DEMO.CURATED TO ROLE EGOV_RISK_ROLE;
GRANT USAGE ON SCHEMA EXAM_GOVERNANCE_DEMO.CURATED TO ROLE EGOV_BRANCH_WEST_ROLE;
GRANT USAGE ON SCHEMA EXAM_GOVERNANCE_DEMO.CURATED TO ROLE EGOV_MARKETING_ROLE;
GRANT USAGE ON SCHEMA EXAM_GOVERNANCE_DEMO.REPORT TO ROLE EGOV_COMPLIANCE_ROLE;
GRANT USAGE ON SCHEMA EXAM_GOVERNANCE_DEMO.REPORT TO ROLE EGOV_RISK_ROLE;
GRANT USAGE ON SCHEMA EXAM_GOVERNANCE_DEMO.RAW TO ROLE EGOV_RISK_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.CURATED.CUSTOMERS TO ROLE EGOV_COMPLIANCE_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.CURATED.ACCOUNTS TO ROLE EGOV_COMPLIANCE_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.CURATED.CUSTOMERS TO ROLE EGOV_RISK_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.CURATED.ACCOUNTS TO ROLE EGOV_RISK_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.CURATED.DAILY_EXPOSURE TO ROLE EGOV_RISK_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.RAW.RAW_ACCOUNTS TO ROLE EGOV_RISK_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.CURATED.CUSTOMERS TO ROLE EGOV_BRANCH_WEST_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.CURATED.ACCOUNTS TO ROLE EGOV_BRANCH_WEST_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.CURATED.CUSTOMERS TO ROLE EGOV_MARKETING_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.REPORT.REPORT_LARGE_EXPOSURES TO ROLE EGOV_COMPLIANCE_ROLE;
GRANT SELECT ON TABLE EXAM_GOVERNANCE_DEMO.REPORT.REPORT_LARGE_EXPOSURES TO ROLE EGOV_RISK_ROLE;
GRANT ROLE EGOV_COMPLIANCE_ROLE TO ROLE EGOV_MARKETING_ROLE;

-- -------------------------------------------------------------------------------------
-- 10. A few persona reads, so Access History has something to show (it lags up to 3 hours).
-- -------------------------------------------------------------------------------------
USE ROLE EGOV_MARKETING_ROLE;
SELECT customer_id, full_name, ssn, email FROM EXAM_GOVERNANCE_DEMO.CURATED.CUSTOMERS WHERE segment = 'RETAIL' LIMIT 50;
USE ROLE EGOV_RISK_ROLE;
SELECT account_id, legacy_ref FROM EXAM_GOVERNANCE_DEMO.RAW.RAW_ACCOUNTS LIMIT 50;
SELECT counterparty_group, net_exposure FROM EXAM_GOVERNANCE_DEMO.REPORT.REPORT_LARGE_EXPOSURES WHERE filing_id = 'LE-2026-11-20';
USE ROLE EGOV_COMPLIANCE_ROLE;
SELECT customer_id, ssn, dob FROM EXAM_GOVERNANCE_DEMO.CURATED.CUSTOMERS LIMIT 20;

USE ROLE EGOV_DEMO_ROLE;
SELECT filing_id, counterparty_group, net_exposure, pct_of_tier1, above_threshold
FROM EXAM_GOVERNANCE_DEMO.REPORT.REPORT_LARGE_EXPOSURES WHERE above_threshold ORDER BY filing_id;
