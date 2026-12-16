// Reserve connections for workspace saves and market data even on HTTP/1.1.
const pending = new Map<string, Set<(loaded: boolean) => void>>();
const loading = new Set<string>();

function pump() {
  for (const [url, listeners] of pending) {
    if (loading.size >= 3) return;
    if (loading.has(url)) continue;
    loading.add(url);
    const image = new Image();
    image.fetchPriority = "low";
    const finish = (loaded: boolean) => {
      loading.delete(url);
      pending.delete(url);
      for (const notify of listeners) notify(loaded);
      pump();
    };
    image.onload = () => finish(true);
    image.onerror = () => finish(false);
    image.src = url;
  }
}

export function requestSearchIcon(url: string, notify: (loaded: boolean) => void) {
  const listeners = pending.get(url) ?? new Set();
  listeners.add(notify);
  pending.set(url, listeners);
  pump();
  return () => {
    listeners.delete(notify);
    if (!listeners.size && !loading.has(url)) pending.delete(url);
  };
}
