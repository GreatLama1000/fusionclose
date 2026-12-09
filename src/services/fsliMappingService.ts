import { useEffect, useRef, useState } from 'react';
import type { CoaMapping, FsliFramework, FsliMappingDetails, SaveFsliMappingInput } from '../../shared/fsliMapping';
import { fsliMappingApi } from '../api/fsliMappingClient';

/**
 * Service layer for the FSLI mapping screen: loads the period's hierarchy, mapping and trial balance accounts,
 * and saves every change as it is made. The screen shows the change at once; saves run one after another.
 */

export type FsliChange = {
  mappings?: CoaMapping[];
  lines?: SaveFsliMappingInput['lines'];
  /** set only when confirming — any other change re-opens the mapping for confirmation */
  confirmedBy?: string;
};

export function useFsliMapping(periodId: string, reloadKey: number) {
  const [framework, setFramework] = useState<FsliFramework>('US_GAAP');
  const [state, setState] = useState<{ key: string; data: FsliMappingDetails | null; error: string | null }>({ key: '', data: null, error: null });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const key = `${periodId}|${framework}`;

  const keyRef = useRef(key);
  keyRef.current = key;
  /** the latest data including changes still being saved */
  const latest = useRef<FsliMappingDetails | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);

  const show = (data: FsliMappingDetails | null, forKey: string, error: string | null = null) => {
    latest.current = data;
    setState({ key: forKey, data, error });
  };

  useEffect(() => { setSaveError(null); }, [key]);

  useEffect(() => {
    const ctrl = new AbortController();
    // after any save still on its way, so the load sees it
    queue.current
      .then(() => fsliMappingApi.load(periodId, framework, ctrl.signal))
      .then((data) => { if (!ctrl.signal.aborted) show(data, key); })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) show(null, key, e instanceof Error ? e.message : 'Could not load the FSLI mapping');
      });
    return () => ctrl.abort();
  }, [periodId, framework, reloadKey, retry]);

  const data = state.key === key ? state.data : null;

  const change = ({ mappings, lines, confirmedBy }: FsliChange) => {
    const cur = latest.current;
    if (!cur || !data) return;
    const next: FsliMappingDetails = {
      ...cur,
      mappings: mappings ?? cur.mappings,
      lines: cur.lines.map((l) => ({ ...l, ...lines?.find((p) => p.lineKey === l.lineKey) })),
      confirmedBy: confirmedBy ?? null,
      confirmedAt: confirmedBy ? new Date().toISOString() : null,
    };
    show(next, key);
    setSaveError(null);
    pending.current += 1;
    queue.current = queue.current
      .then(() => fsliMappingApi.save(periodId, { framework, mappings: next.mappings, lines, confirmedBy: next.confirmedBy }))
      .then((saved) => {
        pending.current -= 1;
        if (!pending.current && keyRef.current === key) show(saved, key);
      })
      .catch((e: unknown) => {
        // refused (a locked period, say): say why and go back to what is saved
        pending.current -= 1;
        setSaveError(e instanceof Error ? e.message : 'The change could not be saved');
        setRetry((n) => n + 1);
      });
  };

  return {
    framework, setFramework, data, change, saveError,
    dismissSaveError: () => setSaveError(null),
    loadError: state.key === key ? state.error : null,
    /** trial balance accounts not yet under a line item; null until loaded */
    unmapped: data ? data.accounts.filter((a) => !data.mappings.some((m) => m.leCode === null && m.lcoa === a.lcoa)) : null,
  };
}

export type FsliMappingState = ReturnType<typeof useFsliMapping>;
