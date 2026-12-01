# Exam-Ready Data Governance

Show an examiner, in minutes, where sensitive data lives, who can see it, where every reported number
came from, and that quality checks ran on it.

**[Read the guide](https://sfc-gh-ooral.github.io/sfguide-exam-ready-data-governance/)** ·
**[Try it in your browser](https://sfc-gh-ooral.github.io/sfguide-exam-ready-data-governance/try/)** (no account, synthetic data)

![Inventory: 9 sensitive columns, 8 masked, 1 unprotected, with the open findings](docs/images/01-inventory.png)

> An illustrative example on synthetic data. Not an official Snowflake product, not supported by
> Snowflake Support, and not a regulatory opinion or legal advice.

## What's inside

| Screen | What it shows | Snowflake capability |
|---|---|---|
| **A · Inventory** | Every column in the raw, curated and report schemas: classification result, governance tag, masking and row access. A probe query per role checks who really sees unmasked tax IDs. Fix an unprotected column by tagging it. | Sensitive data classification (`SYSTEM$CLASSIFY`), object tagging, tag-based masking, row access policy |
| **B · Who sees what** | The same SELECT run under two roles side by side, with the grant path that explains the difference. Revoke an over-granted role and re-run. | Masking and row access policies evaluated per session, `SHOW GRANTS` |
| **C · Lineage** | A report figure traced column by column back to the raw feed, the feed's null rate on the day, and who read these tables. | `SNOWFLAKE.CORE.GET_LINEAGE` (column lineage), `ACCOUNT_USAGE.ACCESS_HISTORY` |
| **D · Evidence pack** | Data metric results against expectations, filing-time freshness and completeness checks, the remediation log, and a one-page summary to print or download. | Data metric functions with expectations, `SYSTEM$EVALUATE_DATA_QUALITY_EXPECTATIONS`, `AI_COMPLETE` |

The data has four planted stories (an unclassified tax-ID column, an over-granted role, a null spike
behind a filed figure, and a stale feed on filing day); see [data/README.md](data/README.md).

## Prerequisites

- **Sample mode:** Node.js 20.19 or later. No Snowflake account.
- **Live mode:** a Snowflake account on **Enterprise Edition or higher** (classification, tag-based
  masking, row access policies, Access History, lineage and data metric functions all need it), in a
  region where `AI_COMPLETE` with `claude-sonnet-4-5` is available (tested in AWS US East 1; set
  `SNOWFLAKE_COMPLETE_MODEL` to use another model). `ACCOUNTADMIN` to run setup once; the app then
  runs as the least-privilege `EGOV_DEMO_ROLE`.
- Tested with Next.js 16.3, Node.js 22 and snowflake-sdk 3.4 in December 2026.

## Quick start (Sample mode)

```bash
git clone https://github.com/sfc-gh-ooral/sfguide-exam-ready-data-governance.git
cd sfguide-exam-ready-data-governance
npm ci
npm run dev
```

Open http://localhost:3000. With no `.env.local` the app runs on the bundled sample, captured from a
live run. The header shows **Sample**; classifier results and the AI summary are labeled as samples
and wait a few seconds with the same progress steps as Live mode.

## Live mode: deploy to your account

1. In a Snowsight worksheet, run [`sql/setup.sql`](sql/setup.sql) top to bottom as `ACCOUNTADMIN`.
   It needs no edits and grants the pack roles to the user who runs it.
2. Create a key pair and register the public key on that user (steps in [`.env.example`](.env.example)).
3. Copy `.env.example` to `.env.local` (git-ignored) and set `SNOWFLAKE_ACCOUNT`,
   `SNOWFLAKE_USERNAME` and `SNOWFLAKE_PRIVATE_KEY_PATH`.
4. `npm run dev` and open http://localhost:3000. The header switch shows **Live**. You can switch to
   Sample at any time; a failed live call shows the error, never sample data.

The app opens one session per persona role for **Who sees what** (secondary roles off), so the user
in `.env.local` must hold the four persona roles; setup grants them.

To refresh the bundled sample from your own run: `node scripts/capture-sample.mjs`, then
`npm run build:example` to rebuild the hosted example in `docs/try/`.

## Objects created

| Object | Name | Purpose |
|---|---|---|
| Database | `EXAM_GOVERNANCE_DEMO` | Schemas `RAW`, `CURATED`, `REPORT`, `GOV` |
| Warehouse | `EGOV_WH` | XSMALL, auto-suspend 60 s |
| Role | `EGOV_DEMO_ROLE` | Owns the pack objects and runs the app |
| Roles | `EGOV_COMPLIANCE_ROLE`, `EGOV_RISK_ROLE`, `EGOV_BRANCH_WEST_ROLE`, `EGOV_MARKETING_ROLE` | Personas for the side-by-side comparison |
| Tag | `GOV.PII_TYPE` | Drives masking (`NAME`, `TAX_ID`, `DOB`, `EMAIL`) |
| Masking policies | `GOV.MASK_PII_STRING`, `GOV.MASK_PII_DATE` | Attached to the tag |
| Row access policy | `GOV.REGION_RAP` | On `CURATED.CUSTOMERS`, `ACCOUNTS`, `DAILY_EXPOSURE` |
| Data metric functions | `GOV.MAX_DAILY_NULL_PCT`, `GOV.LATE_LOAD_DAYS` + 9 expectations | Custom and system DMFs on 6 tables |
| Views | `GOV.FILING_CHECKS`, `GOV.COLLATERAL_NULL_BY_DAY` | Filing-time checks and the null-rate series |
| Tables | `GOV.CONFIG`, `ACCESS_POLICY`, `ROLE_REGION_MAP`, `REMEDIATION_LOG`, `EVIDENCE_SUMMARIES` | Configuration and the evidence trail |

Account-level grants to `EGOV_DEMO_ROLE`: `CREATE DATABASE`, `APPLY MASKING POLICY`,
`APPLY ROW ACCESS POLICY`, `APPLY TAG`, `EXECUTE DATA METRIC FUNCTION`, and the database roles
`SNOWFLAKE.DATA_METRIC_USER`, `SNOWFLAKE.GOVERNANCE_VIEWER`, `SNOWFLAKE.CORTEX_USER` and application
role `SNOWFLAKE.DATA_QUALITY_MONITORING_VIEWER`. Remove everything with
[`sql/cleanup.sql`](sql/cleanup.sql) (run as `ACCOUNTADMIN`; safe to run twice).

## Expected cost and time

Measured on an XSMALL warehouse on 1 December 2026:

| Step | Time | Cost |
|---|---|---|
| `setup.sql` | about 1 minute (54–62 s over six runs) | about 1 minute of XSMALL time (1 credit per hour of running) |
| Open a screen in Live mode | 1–8 s (Inventory about 2 s, Evidence pack about 4–8 s) | |
| Re-run classification on one table | 5–9 s | |
| Who sees what (two roles) | about 1–2 s | |
| Access History reads (7 days) | 7–23 s (grows with the number of reads) | |
| AI evidence summary (`AI_COMPLETE`, claude-sonnet-4-5) | 11–18 s | about 0.007 AI credits per draft (4 drafts metered 0.028) |
| Data metric functions | run on each change; setup triggers about 9 measurements | serverless, billed separately |

The whole build-and-test session (three setup runs, the sample capture and every Live screen, about an hour) metered **0.62 warehouse credits** on `EGOV_WH`. Classification (`SYSTEM$CLASSIFY` on three tables during setup, plus any you run from the app) and
data metric functions use serverless compute. On this data both are small, but check
`SNOWFLAKE.ACCOUNT_USAGE.METERING_HISTORY` and `DATA_QUALITY_MONITORING_USAGE_HISTORY` in your account
for actual figures.

## Known limitations

- **History is synthetic, checks are real.** Data metric functions only measure data as it is now,
  so the 30-day null-rate series and the filing-time checks are computed from the synthetic load
  timestamps (`_loaded_at`) by views, not from past DMF runs. The expectation status on the Evidence
  pack is evaluated live.
- **Access History lags.** New queries can take up to 3 hours to appear in
  `ACCOUNT_USAGE.ACCESS_HISTORY`. Right after setup the table may show few or no persona reads.
- **Re-classifying masked columns.** The classifier reads data as `EGOV_DEMO_ROLE`, which sees
  masked values, so a column that is already masked may not be recognised again. Setup classifies
  before attaching masking; the system tags it set stay in place.
- **Masking detection in the comparison** recognises the masking policies' own output formats
  (`***-**-1234`, `*****@…`, `********`, January 1 dates). If you change the policies, update
  `maskedColumns` in `lib/rules.ts`.
- **Fixes are reversible on purpose.** The tag fix and the revoke each have an undo, so the example
  can be reset. Both are logged in `GOV.REMEDIATION_LOG`.
- **The AI summary is a draft.** It is written only from the facts on screen and must be reviewed
  by a person. It is not a regulatory opinion.
- **Same user for every persona.** Live mode uses one Snowflake user holding all persona roles, so
  Access History shows the same user name with different roles.

## Customize with Cortex Code

- "Classify my `<DB>.<SCHEMA>` schema with `SYSTEM$CLASSIFY` (auto_tag off), list what it finds, and
  propose a PII tag and masking policies like `GOV.PII_TYPE` in this pack. Don't change anything yet."
- "Trace `<DB>.<SCHEMA>.<REPORT_TABLE>.<COLUMN>` to its sources with `GET_LINEAGE` and show which
  source columns feed it."
- "Attach freshness and null-rate data metric functions with expectations to the inputs of my report
  tables, and add them to the Evidence pack screen."

For the full walkthrough, see [BUILD-GUIDE.md](BUILD-GUIDE.md).

## How it works

- Setup builds raw → curated → report with `INSERT ... SELECT`, so Snowflake records column lineage.
- Classification runs before masking; one tag (`GOV.PII_TYPE`) attaches the masking policies, and
  a row access policy filters curated tables by region.
- The app reads governance metadata as `EGOV_DEMO_ROLE` and runs comparisons in per-role sessions.
- Data metric functions with expectations measure the tables on every change.
- Details, KPI formulas and how to map your own data: [BUILD-GUIDE.md](BUILD-GUIDE.md).

## License and disclaimer

Apache 2.0; see [LICENSE](LICENSE) and [LEGAL.md](LEGAL.md). This is an illustrative example on
synthetic data, provided as is. It is not an official Snowflake product, is not supported by
Snowflake Support, and is not regulatory, legal or compliance advice. Review and test before any
production use.

Owner: Oz Oral · Last reviewed: December 2026
