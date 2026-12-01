// Live mode: reads EXAM_GOVERNANCE_DEMO's governance metadata as EGOV_DEMO_ROLE, and runs the
// "Who sees what" query under each persona role. Sources: INFORMATION_SCHEMA tag and policy
// references (classification system tags, GOV.PII_TYPE, tag-based masking, row access policy),
// SYSTEM$CLASSIFY, SNOWFLAKE.CORE.GET_LINEAGE, ACCOUNT_USAGE.ACCESS_HISTORY, data metric function
// expectations, and AI_COMPLETE for the evidence summary. Latency shown in the UI is measured here.
import type { EgovData } from './egov-data';
import { DATABASE, ROLE, exec, query, queryAs } from './snowflake';
import { ALLOWED_TABLES, PERSONA_ROLES, buildFindings, columnStatus, contributors, factPack, maskedColumns, summarizePrompt } from './rules';
import { PII_TYPES, type AccessEvent, type ClassifyResult, type Evidence, type Expectation, type FilingCheck, type InventoryColumn, type LineageEdge,
  type NullDay, type Overview, type PersonaCheck, type ReportRow, type RoleView } from './types';

const MODEL = process.env.SNOWFLAKE_COMPLETE_MODEL ?? 'claude-sonnet-4-5';
const DMF_TABLES = ['RAW.RAW_CUSTOMERS', 'RAW.RAW_BALANCES', 'RAW.RAW_TRANSACTIONS', 'CURATED.CUSTOMERS', 'CURATED.DAILY_EXPOSURE', 'REPORT.REPORT_LARGE_EXPOSURES'];
export const COMPARE_SQL = 'SELECT customer_id, full_name, ssn, dob, email, region FROM CURATED.CUSTOMERS ORDER BY customer_id LIMIT 6';

type Row = Record<string, unknown>;
const lower = <T>(rows: Row[]): T[] => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toLowerCase(), v])) as T);
async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> { const t0 = Date.now(); const r = await fn(); return [r, Date.now() - t0]; }
const live = (latencyMs: number) => ({ source: 'snowflake' as const, role: ROLE, latencyMs });
const TS = (c: string, a = c) => `TO_VARCHAR(${c}, 'YYYY-MM-DD"T"HH24:MI:SS') ${a}`;
const D = (c: string, a = c) => `TO_VARCHAR(${c}) ${a}`;
const fq = (t: string) => `${DATABASE}.${t}`;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const bool = (v: unknown) => v === true || v === 'TRUE' || v === 'true';

async function log(action: string, objectName: string, detail: string) {
  await query('INSERT INTO GOV.REMEDIATION_LOG (action, object_name, detail, actor) SELECT ?, ?, ?, CURRENT_USER()', [action, objectName, detail]);
}

async function config() {
  const [c] = await query<{ AS_OF_DATE: string; BANK_NAME: string }>(`SELECT ${D('as_of_date', 'as_of_date')}, bank_name FROM GOV.CONFIG`);
  return { asOf: c.AS_OF_DATE, bank: c.BANK_NAME };
}

async function inventory(): Promise<{ columns: InventoryColumn[]; rapTables: Set<string> }> {
  const cols = await query<{ T: string; C: string; DT: string }>(`SELECT table_schema || '.' || table_name t, column_name c, data_type dt
    FROM INFORMATION_SCHEMA.COLUMNS WHERE table_schema IN ('RAW', 'CURATED', 'REPORT') ORDER BY table_schema, table_name, ordinal_position`);
  const tags = new Map<string, Record<string, string>>();
  const masks = new Map<string, string>();
  const rapTables = new Set<string>();
  await Promise.all(ALLOWED_TABLES.map(async (t) => {
    const [tr, pr] = await Promise.all([
      query<{ TAG_NAME: string; TAG_VALUE: string; COLUMN_NAME: string }>(`SELECT tag_name, tag_value, column_name FROM TABLE(INFORMATION_SCHEMA.TAG_REFERENCES_ALL_COLUMNS(?, 'table'))`, [fq(t)]),
      query<{ POLICY_NAME: string; POLICY_KIND: string; REF_COLUMN_NAME: string | null }>(`SELECT policy_name, policy_kind, ref_column_name FROM TABLE(INFORMATION_SCHEMA.POLICY_REFERENCES(REF_ENTITY_NAME => ?, REF_ENTITY_DOMAIN => 'table'))`, [fq(t)]),
    ]);
    for (const r of tr) { const k = `${t}.${r.COLUMN_NAME}`; tags.set(k, { ...(tags.get(k) ?? {}), [r.TAG_NAME]: r.TAG_VALUE }); }
    for (const r of pr) {
      if (r.POLICY_KIND === 'ROW_ACCESS_POLICY') rapTables.add(t);
      else if (r.REF_COLUMN_NAME) masks.set(`${t}.${r.REF_COLUMN_NAME}`, r.POLICY_NAME);
    }
  }));
  const columns = cols.map((c) => {
    const tg = tags.get(`${c.T}.${c.C}`) ?? {};
    const col: InventoryColumn = { table: c.T, column: c.C, data_type: c.DT, semantic_category: tg.SEMANTIC_CATEGORY ?? null, privacy_category: tg.PRIVACY_CATEGORY ?? null,
      pii_type: tg.PII_TYPE ?? null, masking_policy: masks.get(`${c.T}.${c.C}`) ?? null, row_policy: rapTables.has(c.T) ? 'REGION_RAP' : null, status: 'Not sensitive' };
    return { ...col, status: columnStatus(col) };
  });
  return { columns, rapTables };
}

async function personas(): Promise<PersonaCheck[]> {
  const policy = await query<{ ROLE_NAME: string; PERSONA: string; MAY_SEE_UNMASKED_PII: boolean; REGIONS: string }>('SELECT role_name, persona, may_see_unmasked_pii, regions FROM GOV.ACCESS_POLICY ORDER BY position');
  return Promise.all(policy.map(async (p) => {
    // The same probe runs under each persona's own connection: masking and row access apply as they would for that user.
    const [r] = await queryAs<{ N: number; UNMASKED: number }>(p.ROLE_NAME, "SELECT COUNT(*) n, COUNT_IF(ssn NOT LIKE '***%') unmasked FROM CURATED.CUSTOMERS");
    const sees = Number(r.UNMASKED) > 0;
    const may = bool(p.MAY_SEE_UNMASKED_PII);
    return { role_name: p.ROLE_NAME, persona: p.PERSONA, may_see_unmasked_pii: may, regions: p.REGIONS, sees_unmasked_tax_id: sees, visible_customers: Number(r.N),
      finding: sees && !may ? 'Sees unmasked tax IDs but the access policy says it should not' : null };
  }));
}

async function filingChecks(): Promise<FilingCheck[]> {
  const rows = await query(`SELECT filing_id, ${D('reporting_date', 'reporting_date')}, ${TS('filed_ts', 'filed_ts')}, ${D('source_snapshot_date', 'source_snapshot_date')},
    feed_age_hours, collateral_null_pct FROM GOV.FILING_CHECKS ORDER BY filing_id`);
  return lower<Row>(rows).map((r) => ({ ...r, feed_age_hours: Number(r.feed_age_hours), collateral_null_pct: Number(r.collateral_null_pct) }) as FilingCheck);
}

async function reportRows(): Promise<ReportRow[]> {
  const rows = await query(`SELECT filing_id, ${D('reporting_date', 'reporting_date')}, ${D('source_snapshot_date', 'source_snapshot_date')}, counterparty_group,
    gross_exposure, collateral_value, net_exposure, pct_of_tier1, above_threshold FROM REPORT.REPORT_LARGE_EXPOSURES ORDER BY filing_id, net_exposure DESC, counterparty_group`);
  return lower<Row>(rows).map((r) => ({ ...r, gross_exposure: Number(r.gross_exposure), collateral_value: Number(r.collateral_value), net_exposure: Number(r.net_exposure),
    pct_of_tier1: Number(r.pct_of_tier1), above_threshold: bool(r.above_threshold) }) as ReportRow);
}

async function expectations(): Promise<Expectation[]> {
  const per = await Promise.all(DMF_TABLES.map(async (t) => {
    const out: Expectation[] = [];
    const rows = await query<Row>(`SELECT metric_name, expectation_name, expectation_expression, value, expectation_violated
      FROM TABLE(SYSTEM$EVALUATE_DATA_QUALITY_EXPECTATIONS(REF_ENTITY_NAME => ?)) ORDER BY metric_name, expectation_name`, [fq(t)]);
    for (const r of lower<Row>(rows)) out.push({ table: t, metric: String(r.metric_name), expectation: String(r.expectation_name).toLowerCase(),
      expression: String(r.expectation_expression), value: num(r.value), violated: bool(r.expectation_violated) });
    return out;
  }));
  return per.flat();
}

export const liveData: EgovData = {
  async overview() {
    const [[cfg, inv, ps, filings, report, exps], ms] = await timed(async () => {
      return Promise.all([config(), inventory(), personas(), filingChecks(), reportRows(), expectations()]);
    });
    const sensitive = inv.columns.filter((c) => c.status !== 'Not sensitive');
    const cats = new Map<string, { protected: number; unprotected: number }>();
    for (const c of sensitive) {
      const k = c.semantic_category ?? c.pii_type ?? 'OTHER';
      const v = cats.get(k) ?? { protected: 0, unprotected: 0 };
      if (c.status === 'Protected') v.protected++; else v.unprotected++;
      cats.set(k, v);
    }
    const out: Overview = {
      ...live(ms), bank: cfg.bank, asOf: cfg.asOf,
      kpis: { sensitive: sensitive.length, protected: sensitive.filter((c) => c.status === 'Protected').length, unprotected: sensitive.filter((c) => c.status === 'Unprotected').length,
        tablesWithRap: inv.rapTables.size, tables: ALLOWED_TABLES.length, overGranted: ps.filter((p) => p.finding).length,
        expectations: exps.length, violations: exps.filter((e) => e.violated).length, filings: filings.length,
        filingsWithIssues: filings.filter((f) => f.feed_age_hours > 24 || f.collateral_null_pct >= 2).length },
      byCategory: [...cats.entries()].map(([category, v]) => ({ category, ...v })).sort((a, b) => (b.protected + b.unprotected) - (a.protected + a.unprotected) || a.category.localeCompare(b.category)),
      columns: inv.columns, personas: ps, findings: [],
    };
    out.findings = buildFindings(out, filings, report);
    return out;
  },

  async classify(table) {
    if (!ALLOWED_TABLES.includes(table)) throw new Error('Unknown table');
    const [r, ms] = await timed(() => query<{ SYSTEM$CLASSIFY: unknown }>(`CALL SYSTEM$CLASSIFY(?, PARSE_JSON('{"auto_tag": false}'))`, [fq(table)]));
    const rawRes = r[0]['SYSTEM$CLASSIFY'];
    const res = (typeof rawRes === 'string' ? JSON.parse(rawRes) : rawRes).classification_result as Record<string, { recommendation?: { semantic_category: string; privacy_category: string; confidence: string; details?: { semantic_category: string }[] } }>;
    const columns: ClassifyResult['columns'] = Object.entries(res).map(([column, v]) => ({ column, semantic_category: v.recommendation?.semantic_category ?? null,
      privacy_category: v.recommendation?.privacy_category ?? null, confidence: v.recommendation?.confidence ?? null,
      detail: v.recommendation?.details?.map((d) => d.semantic_category).join(', ') || null })).sort((a, b) => a.column.localeCompare(b.column));
    return { ...live(ms), table, columns };
  },

  async protect(table, column, piiType) {
    if (!ALLOWED_TABLES.includes(table) || !PII_TYPES.includes(piiType)) throw new Error('Unknown table or type');
    const ok = await query('SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE table_schema || \'.\' || table_name = ? AND column_name = ?', [table, column]);
    if (!ok.length || !/^[A-Z_][A-Z0-9_]*$/.test(column)) throw new Error('Unknown column');
    // Identifiers come from the allow-list and INFORMATION_SCHEMA; the tag value from a fixed list.
    await query(`ALTER TABLE IDENTIFIER(?) MODIFY COLUMN ${column} SET TAG GOV.PII_TYPE = '${piiType}'`, [fq(table)]);
    await log('Set PII_TYPE tag (tag-based masking applies)', `${table}.${column}`, `PII_TYPE = ${piiType}`);
    return { ok: true };
  },

  async unprotect(table, column) {
    if (!ALLOWED_TABLES.includes(table) || !/^[A-Z_][A-Z0-9_]*$/.test(column)) throw new Error('Unknown column');
    await query(`ALTER TABLE IDENTIFIER(?) MODIFY COLUMN ${column} UNSET TAG GOV.PII_TYPE`, [fq(table)]);
    await log('Removed PII_TYPE tag (reset for the example)', `${table}.${column}`, 'Masking no longer applies');
    return { ok: true };
  },

  async compare(left, right) {
    if (!PERSONA_ROLES.includes(left) || !PERSONA_ROLES.includes(right)) throw new Error('Unknown role');
    const policy = lower<Row>(await query('SELECT role_name, persona, may_see_unmasked_pii, may_see_names, regions, purpose FROM GOV.ACCESS_POLICY'));
    const view = async (role: string): Promise<RoleView> => {
      const [[rows, regions, grants], ms] = await timed(async () => {
        const [rows, regions] = await Promise.all([
          queryAs<Row>(role, `SELECT customer_id, full_name, ssn, ${D('dob', 'dob')}, email, region FROM CURATED.CUSTOMERS ORDER BY customer_id LIMIT 6`),
          queryAs<{ REGION: string; N: number }>(role, 'SELECT region, COUNT(*) n FROM CURATED.CUSTOMERS GROUP BY region ORDER BY region'),
        ]);
        const { queryId } = await exec('SHOW GRANTS TO ROLE IDENTIFIER(?)', [role]);
        const grants = await query<{ name: string }>(`SELECT "name" FROM TABLE(RESULT_SCAN(?)) WHERE "granted_on" = 'ROLE' ORDER BY 1`, [queryId]);
        return [rows, regions, grants] as const;
      });
      const p = policy.find((x) => x.role_name === role)!;
      const data = lower<Record<string, string | null>>(rows);
      const masked = maskedColumns(data);
      const seesUnmasked = !masked.ssn && data.length > 0;
      const over = seesUnmasked && !bool(p.may_see_unmasked_pii);
      const inherited = grants.map((g) => g.name);
      return {
        source: 'snowflake', role, latencyMs: ms, role_name: role, persona: String(p.persona), sql: COMPARE_SQL,
        total: regions.reduce((s, r) => s + Number(r.N), 0), byRegion: Object.fromEntries(regions.map((r) => [r.REGION, Number(r.N)])), rows: data, masked,
        grantPath: inherited.map((g) => ({ granted_role: g, via: `GRANT ROLE ${g} TO ROLE ${role}` })),
        policy: { may_see_unmasked_pii: bool(p.may_see_unmasked_pii), may_see_names: bool(p.may_see_names), regions: String(p.regions), purpose: String(p.purpose) },
        verdict: over ? 'Over-granted' : 'Matches policy',
        verdictDetail: over ? `Sees unmasked tax IDs through ${inherited.join(', ') || 'a direct grant'}; the access policy allows masked values only.`
          : `Masking and row access match the access policy (${String(p.regions) === 'ALL' ? 'all regions' : `${p.regions} rows only`}).`,
      };
    };
    const [l, r] = await Promise.all([view(left), view(right)]);
    return { left: l, right: r };
  },

  async revokeGrant() {
    await query('REVOKE ROLE EGOV_COMPLIANCE_ROLE FROM ROLE EGOV_MARKETING_ROLE');
    await log('Revoked inherited role', 'EGOV_MARKETING_ROLE', 'REVOKE ROLE EGOV_COMPLIANCE_ROLE FROM ROLE EGOV_MARKETING_ROLE');
    return { ok: true };
  },

  async restoreGrant() {
    await query('GRANT ROLE EGOV_COMPLIANCE_ROLE TO ROLE EGOV_MARKETING_ROLE');
    await log('Restored inherited role (reset for the example)', 'EGOV_MARKETING_ROLE', 'GRANT ROLE EGOV_COMPLIANCE_ROLE TO ROLE EGOV_MARKETING_ROLE');
    return { ok: true };
  },

  async lineage(fid, grp) {
    // Arguments arrive as null through JSON, so defaults are applied here.
    const filingId = fid || 'LE-2026-11-20', group = grp || 'Varnell Holdings';
    const [[filings, report, edges, nulls, acct], ms] = await timed(async () => {
      const [filings, report] = await Promise.all([filingChecks(), reportRows()]);
      const edges = await query<Row>(`SELECT source_object_schema || '.' || source_object_name source, source_column_name source_column,
          target_object_schema || '.' || target_object_name target, target_column_name target_column, distance
        FROM TABLE(SNOWFLAKE.CORE.GET_LINEAGE(?, 'COLUMN', 'UPSTREAM', 4)) ORDER BY distance, source, source_column, target_column`, [fq('REPORT.REPORT_LARGE_EXPOSURES.NET_EXPOSURE')]);
      const nulls = await query<Row>(`SELECT ${D('as_of_date', 'as_of_date')}, null_pct, null_rows, commercial_rows, ${TS('loaded_at', 'loaded_at')} FROM GOV.COLLATERAL_NULL_BY_DAY ORDER BY as_of_date`);
      // For accounts with no collateral in the snapshot, carry forward the last reported value (an estimate).
      const acct = await query<Row>(`WITH f AS (SELECT DISTINCT source_snapshot_date d FROM REPORT.REPORT_LARGE_EXPOSURES WHERE filing_id = ?),
        snap AS (SELECT e.account_id, e.collateral_value FROM CURATED.DAILY_EXPOSURE e, f WHERE e.as_of_date = f.d AND e.counterparty_group = ?),
        prior AS (SELECT e.account_id, e.collateral_value FROM CURATED.DAILY_EXPOSURE e, f WHERE e.as_of_date < f.d AND e.collateral_value IS NOT NULL AND e.counterparty_group = ?
          QUALIFY ROW_NUMBER() OVER (PARTITION BY e.account_id ORDER BY e.as_of_date DESC) = 1)
        SELECT COUNT(*) accounts, COUNT_IF(s.collateral_value IS NULL) null_collateral, COALESCE(SUM(IFF(s.collateral_value IS NULL, p.collateral_value, 0)), 0) missing
        FROM snap s LEFT JOIN prior p USING (account_id)`, [filingId, group, group]);
      return [filings, report, edges, nulls, acct] as const;
    });
    const rows = report.filter((r) => r.filing_id === filingId);
    const row = rows.find((r) => r.counterparty_group === group);
    if (!row) throw new Error('Report figure not found');
    const a = lower<Row>(acct)[0];
    return {
      ...live(ms), filings, filingId, group, report: rows, row,
      edges: lower<Row>(edges).map((e) => ({ ...e, distance: Number(e.distance) }) as LineageEdge),
      nullByDay: lower<Row>(nulls).map((n) => ({ ...n, null_pct: Number(n.null_pct), null_rows: Number(n.null_rows), commercial_rows: Number(n.commercial_rows) }) as NullDay),
      contributors: contributors(row, Number(a.accounts), Number(a.null_collateral), Number(a.missing)),
    };
  },

  async accessHistory() {
    const [rows, ms] = await timed(() => query<Row>(`SELECT ${TS('ah.query_start_time', 'query_start_time')}, ah.user_name, q.role_name, q.query_type,
        SPLIT_PART(obj.value:"objectName"::STRING, '.', 2) || '.' || SPLIT_PART(obj.value:"objectName"::STRING, '.', 3) object_name,
        LISTAGG(DISTINCT col.value:"columnName"::STRING, ', ') WITHIN GROUP (ORDER BY col.value:"columnName"::STRING) columns
      FROM SNOWFLAKE.ACCOUNT_USAGE.ACCESS_HISTORY ah
      JOIN SNOWFLAKE.ACCOUNT_USAGE.QUERY_HISTORY q ON q.query_id = ah.query_id AND q.start_time >= DATEADD(day, -7, CURRENT_TIMESTAMP())
      , LATERAL FLATTEN(ah.base_objects_accessed) obj, LATERAL FLATTEN(obj.value:"columns", OUTER => TRUE) col
      WHERE ah.query_start_time >= DATEADD(day, -7, CURRENT_TIMESTAMP())
        AND obj.value:"objectName"::STRING LIKE ? AND obj.value:"objectName"::STRING NOT LIKE ?
        AND q.role_name IN ('EGOV_COMPLIANCE_ROLE', 'EGOV_RISK_ROLE', 'EGOV_BRANCH_WEST_ROLE', 'EGOV_MARKETING_ROLE')
      GROUP BY 1, 2, 3, 4, 5 ORDER BY query_start_time DESC, object_name LIMIT 200`, [`${DATABASE}.%`, `${DATABASE}.GOV.%`]));
    return { ...live(ms), windowDays: 7, events: lower<AccessEvent>(rows) };
  },

  async evidence() {
    const [[cfg, exps, runs, filings, inv, ps, rem], ms] = await timed(async () => {
      const cfg = await config();
      const exps = await expectations();
      const runs = (await Promise.all(DMF_TABLES.map(async (t) => {
        const r = await query<Row>(`SELECT metric_name metric, value, ${TS('measurement_time', 'measured_at')}
          FROM TABLE(SNOWFLAKE.LOCAL.DATA_QUALITY_MONITORING_RESULTS(REF_ENTITY_NAME => ?, REF_ENTITY_DOMAIN => 'TABLE')) ORDER BY measurement_time DESC, metric_name LIMIT 20`, [fq(t)]);
        return lower<Row>(r).map((x): Row => ({ ...x, table: t, value: num(x.value) }));
      }))).flat().sort((a, b) => String(b.measured_at).localeCompare(String(a.measured_at)) || String(a.table).localeCompare(String(b.table)));
      const [inv, ps] = await Promise.all([inventory(), personas()]);
      const rem = await query(`SELECT action, object_name, detail, actor, ${TS('ts', 'ts')} FROM GOV.REMEDIATION_LOG ORDER BY ts DESC LIMIT 50`);
      return [cfg, exps, runs, await filingChecks(), inv, ps, rem] as const;
    });
    const sens = inv.columns.filter((c) => c.status !== 'Not sensitive');
    const out: Evidence = {
      ...live(ms), bank: cfg.bank, asOf: cfg.asOf, expectations: exps, runs: runs as never, filings,
      coverage: { sensitive: sens.length, protected: sens.filter((c) => c.status === 'Protected').length, tables: ALLOWED_TABLES.length, tablesWithRap: inv.rapTables.size,
        personas: ps.length, personasMatching: ps.filter((p) => !p.finding).length },
      remediations: lower(rem),
    };
    return out;
  },

  async summarize() {
    const [[text, created], ms] = await timed(async () => {
      const [ov, ev, ln] = await Promise.all([liveData.overview(), liveData.evidence(), liveData.lineage()]);
      const prompt = summarizePrompt(factPack(ov, ev, ln));
      const r = await query<{ R: string }>('SELECT AI_COMPLETE(?, ?) r', [MODEL, prompt]);
      let text = String(r[0].R ?? '').trim();
      if (text.startsWith('"')) { try { text = JSON.parse(text); } catch { /* keep as is */ } }
      const id = `SUM-${Date.now().toString(36).toUpperCase()}`;
      await query('INSERT INTO GOV.EVIDENCE_SUMMARIES (summary_id, model, prompt, summary, created_by) SELECT ?, ?, ?, ?, CURRENT_USER()', [id, MODEL, prompt, text]);
      const [c] = await query<{ T: string }>(`SELECT ${TS('created_ts', 't')} FROM GOV.EVIDENCE_SUMMARIES WHERE summary_id = ?`, [id]);
      return [text, c.T] as const;
    });
    return { ...live(ms), summary: text, model: MODEL, createdAt: created };
  },
};
