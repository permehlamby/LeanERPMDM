import { useCallback, useEffect, useState, type DependencyList } from "react";
import { useAsync } from "./hooks";

interface Page<T> {
  items: T[];
  page: { next_cursor?: string | null };
}

/** Cursor paging: the first page loads when deps change, "more" appends the next page. */
export function usePages<T>(fetchPage: (cursor: string | null) => Promise<Page<T>>, deps: DependencyList, enabled = true) {
  const first = useAsync(() => fetchPage(null), deps, enabled);
  const [extra, setExtra] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState<unknown>();

  useEffect(() => {
    setExtra([]);
    setCursor(first.data?.page.next_cursor ?? null);
    setMoreError(undefined);
  }, [first.data]);

  const more = useCallback(async () => {
    if (!cursor) return;
    setMoreBusy(true);
    try {
      const p = await fetchPage(cursor);
      setExtra((e) => [...e, ...p.items]);
      setCursor(p.page.next_cursor ?? null);
    } catch (e) {
      setMoreError(e);
    } finally {
      setMoreBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor, ...deps]);

  return {
    items: [...(first.data?.items ?? []), ...extra],
    loading: first.loading,
    error: first.error ?? moreError,
    hasMore: Boolean(cursor),
    more,
    moreBusy,
    reload: first.reload,
    first: first.data,
  };
}
