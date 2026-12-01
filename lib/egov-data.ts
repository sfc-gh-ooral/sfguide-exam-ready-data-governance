// One interface for every screen. lib/mock-data.ts serves the bundled sample; lib/live-data.ts
// queries Snowflake. The API route (and the hosted /try/ build) choose between them.
import type { AccessHistory, ClassifyResult, Compare, Evidence, Lineage, Overview, PiiType, Summary } from './types';

export interface EgovData {
  overview(): Promise<Overview>;
  classify(table: string): Promise<ClassifyResult>;
  protect(table: string, column: string, piiType: PiiType): Promise<{ ok: true }>;
  unprotect(table: string, column: string): Promise<{ ok: true }>;
  compare(left: string, right: string): Promise<Compare>;
  revokeGrant(): Promise<{ ok: true }>;
  restoreGrant(): Promise<{ ok: true }>;
  lineage(filingId?: string, group?: string): Promise<Lineage>;
  accessHistory(): Promise<AccessHistory>;
  evidence(): Promise<Evidence>;
  summarize(): Promise<Summary>;
}
