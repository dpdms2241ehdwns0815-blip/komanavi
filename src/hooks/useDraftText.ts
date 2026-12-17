'use client';

import { useCallback, useEffect, useState, type SetStateAction } from 'react';

function readDraft(key: string) {
  try { return key ? localStorage.getItem(key) || '' : ''; } catch { return ''; }
}

// A scope change must never write the previous account's text into the new draft.
export function useDraftText(key: string) {
  const [draft, setDraft] = useState(() => ({ key, text: readDraft(key) }));
  useEffect(() => {
    if (draft.key !== key) {
      setDraft({ key, text: readDraft(key) });
      return;
    }
    if (!key) return;
    const write = () => {
      try {
        if (draft.text) localStorage.setItem(key, draft.text);
        else localStorage.removeItem(key);
      } catch { /* Keep the in-memory draft if storage is full. */ }
    };
    if (!draft.text) {
      write();
      return;
    }
    const timer = window.setTimeout(write, 250);
    return () => window.clearTimeout(timer);
  }, [key, draft]);
  const change = useCallback((update: SetStateAction<string>) => {
    setDraft(current => {
      if (current.key !== key) return current;
      const text = typeof update === 'function' ? update(current.text) : update;
      return text === current.text ? current : { key, text };
    });
  }, [key]);
  return [draft.key === key ? draft.text : '', change] as const;
}
