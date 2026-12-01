'use client';
// One overview request shared by the header strip and the Inventory screen; actions call refresh().
import { data } from './client';
import type { Overview } from './types';

let current: Promise<Overview> | undefined;
const listeners = new Set<() => void>();
export function getOverview(): Promise<Overview> {
  if (!current) { current = data.overview(); current.catch(() => { current = undefined; }); }
  return current;
}
export function refreshOverview() { current = undefined; listeners.forEach((l) => l()); }
export function onOverviewChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
