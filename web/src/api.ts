import type { Ticket } from '../../shared/types';

// Synthetic demo identities. The server validates resident scope on every request.
export const residents = [{ id: 'mina', name: 'Mina', unit: '204' }, { id: 'alex', name: 'Alex', unit: '108' }];

async function request<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error('Could not reach maintenance services. Please check your connection and retry.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = data && typeof data === 'object' && 'error' in data ? data.error : null;
    const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : null;
    throw new Error(message ?? `Maintenance services returned an error (${response.status}). Please retry.`);
  }
  if (data === null) throw new Error('Maintenance services returned an invalid response. Please retry.');
  return data as T;
}

function ticketsPath(residentId: string, id?: string): string {
  return `/residents/${encodeURIComponent(residentId)}/tickets${id === undefined ? '' : `/${encodeURIComponent(id)}`}`;
}

export const api = {
  list(residentId: string) {
    return request<Ticket[]>(ticketsPath(residentId));
  },
  confirm(id: string, residentId: string, yes: boolean) {
    return request<Ticket>(`${ticketsPath(residentId, id)}/confirm`, { resolved: yes });
  },
  cancel(id: string, residentId: string) {
    return request<Ticket>(`${ticketsPath(residentId, id)}/cancel`, {});
  },
  create(residentId: string, description: string, location: string) {
    return request<Ticket>(ticketsPath(residentId), { description, location });
  },
  link(id: string, residentId: string, reportText: string) {
    return request<Ticket>(`${ticketsPath(residentId, id)}/link`, { reportText });
  },
};
