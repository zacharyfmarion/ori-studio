/**
 * What `create` makes of the wasm at `url`, for the browser: fetched on the
 * first ask and kept. A failure is forgotten, so the next ask tries again.
 */
export function wasmOnce<T>(
  url: string,
  create: (bytes: ArrayBuffer) => Promise<T>
): () => Promise<T> {
  let loading: Promise<T> | null = null;
  return () => {
    if (!loading) {
      const pending = fetch(url)
        .then((response) => {
          if (!response.ok) throw new Error(`${url}: ${response.status}`);
          return response.arrayBuffer();
        })
        .then(create);
      loading = pending;
      pending.catch(() => {
        if (loading === pending) loading = null;
      });
    }
    return loading;
  };
}
