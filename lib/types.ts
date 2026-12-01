// Shapes shared by Sample and Live mode. Every live response also carries where it came from.
export type Source = { source: 'snowflake' | 'mock'; role?: string; latencyMs?: number };

export type PiiType = 'NAME' | 'TAX_ID' | 'DOB' | 'EMAIL';
export const PII_TYPES: PiiType[] = ['NAME', 'TAX_ID', 'DOB', 'EMAIL'];

/** One column in the governed schemas, with what classification found and what protects it. */
export interface InventoryColumn {
  table: string;          // SCHEMA.TABLE
  column: string;
  data_type: string;
  semantic_category: string | null;  // SNOWFLAKE.CORE.SEMANTIC_CATEGORY
  privacy_category: string | null;   // SNOWFLAKE.CORE.PRIVACY_CATEGORY
  pii_type: string | null;           // GOV.PII_TYPE
  masking_policy: string | null;
  row_policy: string | null;         // on the table
  status: 'Protected' | 'Unprotected' | 'Not sensitive';
}

export interface PersonaCheck {
  role_name: string; persona: string; may_see_unmasked_pii: boolean; regions: string;
  sees_unmasked_tax_id: boolean; visible_customers: number; finding: string | null;
}

export interface Finding { id: string; story: 1 | 2 | 3 | 4; title: string; detail: string; href: string; severity: 'High' | 'Medium' }

export interface Overview extends Source {
  bank: string; asOf: string;
  kpis: { sensitive: number; protected: number; unprotected: number; tablesWithRap: number; tables: number;
    overGranted: number; expectations: number; violations: number; filings: number; filingsWithIssues: number };
  byCategory: { category: string; protected: number; unprotected: number }[];
  columns: InventoryColumn[];
  personas: PersonaCheck[];
  findings: Finding[];
}

export interface ClassifyResult extends Source {
  table: string;
  columns: { column: string; semantic_category: string | null; privacy_category: string | null; confidence: string | null; detail: string | null }[];
}

export interface RoleView extends Source {
  role_name: string; persona: string; sql: string; total: number; byRegion: Record<string, number>;
  rows: Record<string, string | null>[];
  masked: Record<string, boolean>;   // column -> masked for this role
  grantPath: { granted_role: string; via: string }[];
  policy: { may_see_unmasked_pii: boolean; may_see_names: boolean; regions: string; purpose: string };
  verdict: 'Matches policy' | 'Over-granted';
  verdictDetail: string;
}

export interface Compare { left: RoleView; right: RoleView }

export interface LineageEdge { source: string; source_column: string; target: string; target_column: string; distance: number }
export interface ReportRow { filing_id: string; reporting_date: string; source_snapshot_date: string; counterparty_group: string;
  gross_exposure: number; collateral_value: number; net_exposure: number; pct_of_tier1: number; above_threshold: boolean }
export interface FilingCheck { filing_id: string; reporting_date: string; filed_ts: string; source_snapshot_date: string;
  feed_age_hours: number; collateral_null_pct: number }
export interface NullDay { as_of_date: string; null_pct: number; null_rows: number; commercial_rows: number; loaded_at: string }

export interface Lineage extends Source {
  filings: FilingCheck[];
  filingId: string; group: string;
  report: ReportRow[];      // every group in the selected filing
  row: ReportRow;           // the selected figure
  edges: LineageEdge[];
  nullByDay: NullDay[];
  contributors: { accounts: number; nullCollateral: number; missingCollateralEstimate: number; netIfCollateralCarried: number; pctIfCarried: number };
}

export interface AccessEvent { query_start_time: string; user_name: string; role_name: string; object_name: string; columns: string; query_type: string }
export interface AccessHistory extends Source { events: AccessEvent[]; windowDays: number }

export interface Expectation { table: string; metric: string; expectation: string; expression: string; value: number | null; violated: boolean }
export interface DmfRun { table: string; metric: string; value: number | null; measured_at: string }
export interface Remediation { action: string; object_name: string; detail: string; actor: string; ts: string }

export interface Evidence extends Source {
  bank: string; asOf: string;
  expectations: Expectation[];
  runs: DmfRun[];
  filings: FilingCheck[];
  coverage: { sensitive: number; protected: number; tables: number; tablesWithRap: number; personas: number; personasMatching: number };
  remediations: Remediation[];
}

export interface Summary extends Source { summary: string; model: string; createdAt: string }
