import { useEffect, useState } from 'react';

export async function request(path, { token, method = 'GET', body, signal } = {}) {
  const timeout = AbortSignal.timeout(12_000);
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(
      timeout.aborted ? 'A API demorou para responder.' : 'Falha de conexão com o Gateway.'
    );
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = [data?.error, data?.message].find((value) => typeof value === 'string');
    throw new Error(message ?? `O Gateway respondeu com HTTP ${response.status}.`);
  }
  if (data === null) throw new Error('A resposta da API não contém JSON válido.');
  return data;
}

export function useResource(path, token, refresh = 0) {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    request(path, { token, signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setState({ path, refresh, data });
      },
      (error) => {
        if (!controller.signal.aborted) setState({ path, refresh, error: error.message });
      }
    );
    return () => controller.abort();
  }, [path, token, refresh]);
  if (!path) return {};
  return state.path === path && state.refresh === refresh ? state : { loading: true };
}
