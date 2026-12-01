# Build guide: Exam-Ready Data Governance

How the pack is put together, how its numbers are defined, and how to adapt it to your own data with
Cortex Code (CoCo). Commands, the object list, cost and limitations are in the [README](README.md).

## 1. Outcome and users

During an exam, a bank has to show where personal data lives, that only the right people see it,
where each reported number came from, and that the data behind it was checked. This pack keeps that
evidence in Snowflake and shows it on four screens.

| User | Uses it to | Decision |
|---|---|---|
| Compliance officer | Answer an examiner's request with current evidence | Which findings to disclose and remediate first |
| Data governance lead | Find sensitive columns without protection and roles with too much access | Tag a column; revoke a grant |
| Regulatory reporting manager | Trace a filed figure to its source and see whether the source was fresh and complete | Whether a figure needs review or restatement |
| Examiner (reading the output) | Read a one-page summary with the evidence behind it | What to test further |

## 2. Architecture

```mermaid
flowchart LR
  subgraph RAW[RAW schema]
    rc[RAW_CUSTOMERS]
    ra[RAW_ACCOUNTS]
    rb[RAW_BALANCES]
    rt[RAW_TRANSACTIONS]
  end
  subgraph CUR[CURATED schema]
    cc[CUSTOMERS]
    ca[ACCOUNTS]
    de[DAILY_EXPOSURE]
  end
  subgraph REP[REPORT schema]
    le[REPORT_LARGE_EXPOSURES]
  end
  subgraph GOV[GOV schema]
    tag[PII_TYPE tag + masking policies]
    rap[REGION_RAP row access policy]
    dmf[DMFs + expectations]
    fc[FILING_CHECKS view]
  end
  rc -->|INSERT SELECT| cc
  ra --> ca
  rb --> de
  ra --> de
  de -->|INSERT SELECT| le
  tag -.masks.-> cc
  tag -.masks.-> rc
  rap -.filters.-> cc
  rap -.filters.-> de
  dmf -.measures.-> rb
  dmf -.measures.-> de
  app[Next.js app] -->|EGOV_DEMO_ROLE| GOV
  app -->|one session per persona role| cc
  app -->|GET_LINEAGE, ACCESS_HISTORY| le
```

| Capability | Where it's used |
|---|---|
| Sensitive data classification (`SYSTEM$CLASSIFY`) | Setup classifies `RAW_CUSTOMERS`, `RAW_ACCOUNTS` and `CURATED.CUSTOMERS` with `auto_tag`; the Inventory drawer re-runs it read only |
| Object tagging | System tags `SNOWFLAKE.CORE.SEMANTIC_CATEGORY` / `PRIVACY_CATEGORY`; governance tag `GOV.PII_TYPE` |
| Tag-based masking | `MASK_PII_STRING` and `MASK_PII_DATE` attached to `GOV.PII_TYPE`; one policy per data type, value-specific formats via `SYSTEM$GET_TAG_ON_CURRENT_COLUMN` |
| Row access policy | `REGION_RAP` with mapping table `GOV.ROLE_REGION_MAP` |
| Column lineage | `SNOWFLAKE.CORE.GET_LINEAGE(..., 'COLUMN', 'UPSTREAM', 4)` on `REPORT_LARGE_EXPOSURES.NET_EXPOSURE` |
| Access History | `SNOWFLAKE.ACCOUNT_USAGE.ACCESS_HISTORY` joined to `QUERY_HISTORY` for the role, flattened to columns |
| Data metric functions with expectations | System `NULL_COUNT`, `DUPLICATE_COUNT`, `ROW_COUNT`; custom `MAX_DAILY_NULL_PCT`, `LATE_LOAD_DAYS`; evaluated with `SYSTEM$EVALUATE_DATA_QUALITY_EXPECTATIONS`; history from `SNOWFLAKE.LOCAL.DATA_QUALITY_MONITORING_RESULTS` |
| `AI_COMPLETE` | Drafts the evidence summary from a fact pack (`lib/rules.ts`) |

### How governance is enforced

- **One tag, two policies.** Tagging a column with `GOV.PII_TYPE` attaches the masking policy for
  its data type. The string policy reads the tag value to pick the format: tax IDs keep the last four
  digits, emails keep the domain, names show to risk and branch roles only.
- **Roles are tested, not assumed.** The access check runs the same probe under each persona's own
  session with secondary roles off, and compares what comes back with `GOV.ACCESS_POLICY`.
  `IS_ROLE_IN_SESSION` follows the role hierarchy, which is how story 2's inherited grant leaks.
- **Classify before masking.** Setup classifies before the tag is attached, because the classifier
  reads data as the calling role and masked values are no longer recognisable.
- **Lineage needs data movement through SQL.** Curated and report tables are built with
  `INSERT ... SELECT`; lineage then appears within seconds.
- **Expectations are attached before the load.** With `DATA_METRIC_SCHEDULE = 'TRIGGER_ON_CHANGES'`
  a DMF only measures changes made after it is attached.

## 3. KPIs

| KPI | Definition | Formula | Source | Screen | On the synthetic data |
|---|---|---|---|---|---|
| Sensitive columns | Columns classification flagged, or tagged as PII | `semantic_category IS NOT NULL OR pii_type IS NOT NULL` (`columnStatus`) | `INFORMATION_SCHEMA.TAG_REFERENCES_ALL_COLUMNS` | Inventory | 9 |
| Masked | Sensitive columns with a masking policy | `COUNT(status = 'Protected')` | `INFORMATION_SCHEMA.POLICY_REFERENCES` | Inventory, Evidence | 8 of 9 (story 1: `LEGACY_REF`) |
| Row access coverage | Tables with a row access policy | `COUNT(DISTINCT table WHERE policy_kind = 'ROW_ACCESS_POLICY')` / 10 tables | `POLICY_REFERENCES` | Inventory | 3 of 10 |
| Roles matching policy | Persona roles whose observed access matches `GOV.ACCESS_POLICY` | role is a finding if `COUNT_IF(ssn NOT LIKE '***%') > 0` and `may_see_unmasked_pii = FALSE` | Probe query per role | Inventory, Who sees what | 3 of 4 (story 2: marketing) |
| Net exposure | Balance less collateral for a counterparty group | `SUM(balance − COALESCE(collateral_value, 0))` | `CURATED.DAILY_EXPOSURE` → `REPORT_LARGE_EXPOSURES` | Lineage | Varnell Holdings $176.3M on 20 Nov |
| % of Tier 1 | Net exposure over Tier 1 capital | `ROUND(100 × net_exposure / tier1_capital, 2)`; above threshold if ≥ 10 | `REPORT_LARGE_EXPOSURES` | Lineage | 14.69% on 20 Nov (story 3); 8.64–8.92% other weeks |
| Carry-forward estimate | Net exposure if missing collateral took its last reported value | `net_exposure − SUM(last non-null collateral for null accounts)` | `CURATED.DAILY_EXPOSURE` | Lineage | $105.9M, 8.82% |
| Feed age at filing | Hours from the newest balance load before filing to the filing time | `DATEDIFF(minute, MAX(loaded_at ≤ filed_ts), filed_ts) / 60`; fails if > 24 | `GOV.FILING_CHECKS` | Evidence | 31.0 h on 13 Nov (story 4); 6.6–7.0 h otherwise |
| Collateral null rate | Share of commercial balance rows with no collateral, per date | `100 × COUNT_IF(collateral_value IS NULL) / COUNT(*)`; fails if ≥ 2 | `GOV.COLLATERAL_NULL_BY_DAY`, `GOV.FILING_CHECKS` | Lineage, Evidence | 36.00–36.25% on 18–20 Nov; 0–0.5% otherwise |
| Expectations met | DMF expectations not violated now | `COUNT(expectation_violated = FALSE)` | `SYSTEM$EVALUATE_DATA_QUALITY_EXPECTATIONS` | Evidence | 6 of 9 |

Story details are in [data/README.md](data/README.md).

## 4. Build it with CoCo

| Phase | Prompt | Done when |
|---|---|---|
| Understand | "Read this pack's `sql/setup.sql`, `lib/live-data.ts` and `lib/rules.ts` and explain how classification, tag-based masking, lineage and the DMFs fit together. Don't change anything." | You can name which object answers each of the four screens |
| Deploy as is | "Run `sql/setup.sql` in my account, then start the app in Live mode and check every screen shows the four planted findings." | Inventory shows 4 open findings; Evidence shows 3 violations |
| Classify your data | "Run `SYSTEM$CLASSIFY` with auto_tag off on the tables in `<DB>.<SCHEMA>` and list every column it flags, with category and confidence." | You have a reviewed list of sensitive columns |
| Map and tag | "Propose `PII_TYPE` values for those columns and the `ALTER TABLE ... SET TAG` statements, plus an access matrix like `GOV.ACCESS_POLICY` for my roles. Show the SQL first." | Every flagged column has a tag decision and an owner |
| Point the app at your schemas | "Change `ALLOWED_TABLES`, `PERSONA_ROLES`, the comparison query and the lineage target in `lib/rules.ts` and `lib/live-data.ts` to my objects." | Inventory lists your columns; Who sees what runs on your roles |
| Add checks | "Attach freshness and null-rate DMFs with expectations to the inputs of `<REPORT_TABLE>`, and a filing-time check view like `GOV.FILING_CHECKS` for my filing log." | Evidence pack shows your expectations and filings |
| Validate | "Compare the app's counts with `TAG_REFERENCES` and `POLICY_REFERENCES` in `ACCOUNT_USAGE`, and run the role probe by hand for each role." | Counts match; every role verdict is confirmed manually |

## 5. Map your data

| Pack object or column | Meaning | Your source | Notes |
|---|---|---|---|
| `RAW_CUSTOMERS.ssn`, `dob`, `email`, `full_name` | Personal data in a customer master | | Tag with `PII_TYPE`; keep column types (`DATE` for dates of birth) |
| `RAW_ACCOUNTS.legacy_ref` | A column that holds personal data under an innocent name | | Classification finds these; review every hit |
| `region` on curated tables | The attribute row access filters on | | Mapping table `GOV.ROLE_REGION_MAP` |
| `RAW_BALANCES.balance`, `collateral_value`, `as_of_date`, `_loaded_at` | Report inputs and their load time | | `_loaded_at` drives freshness; use your load audit column |
| `CURATED.DAILY_EXPOSURE.net_exposure` | The transformation feeding the report | | Must be built by SQL in Snowflake for lineage to appear |
| `REPORT_LARGE_EXPOSURES` | The report as filed | | One row per filing and line item |
| `REPORT_FILINGS.filed_ts` | When each report was filed | | Needed for filing-time checks |
| `GOV.ACCESS_POLICY` | Who is approved to see what | | Usually maintained by compliance; the app compares it with reality |

## 6. Validate

- **Inventory counts:** compare with `SNOWFLAKE.ACCOUNT_USAGE.TAG_REFERENCES` and `POLICY_REFERENCES`
  (they lag up to 2 hours; the app uses `INFORMATION_SCHEMA`, which doesn't).
- **Role verdicts:** run `USE ROLE <role>; USE SECONDARY ROLES NONE;` and the probe query by hand for
  each role. Check `SHOW GRANTS TO ROLE` for inherited roles.
- **Lineage:** confirm the path with `GET_LINEAGE` in a worksheet and recompute one report figure from
  `CURATED.DAILY_EXPOSURE`.
- **Expectations:** run `SYSTEM$EVALUATE_DATA_QUALITY_EXPECTATIONS` per table and compare with the
  Evidence pack.
- **Guardrails before anyone relies on it:** test that a role without `PII_TYPE`-tagged access sees
  masked values; that a new table without tags shows as unprotected after classification; that the AI
  summary only restates figures shown on screen.
