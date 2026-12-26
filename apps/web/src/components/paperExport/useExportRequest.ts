import { useEffect } from 'react';
import { useStore } from 'zustand';
import type { ExportRequest, ExportWindowStore } from '../../store/exportWindowStore';

/**
 * What a workspace's export window is open on, while that is still what is open
 * there (`loadId`; null for nothing). A request that has outlived it is closed,
 * never left to come back on whatever opens next.
 */
export function useExportRequest<Tab extends string>(
  store: ExportWindowStore<Tab>,
  loadId: number | null
): ExportRequest<Tab> | null {
  const request = useStore(store, (state) => state.request);
  const closeRequest = useStore(store, (state) => state.closeRequest);
  const outlived = request !== null && request.loadId !== loadId;
  useEffect(() => {
    if (request && outlived) closeRequest(request.id);
  }, [request, outlived, closeRequest]);
  return outlived ? null : request;
}
