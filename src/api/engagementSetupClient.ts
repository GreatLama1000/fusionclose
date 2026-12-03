import type {
  ApiErrorBody, EngagementConfigRecord, ImportResult, LegalEntity, LegalEntityInput, LegalEntityPatch,
  SaveEngagementConfigInput,
} from '../../shared/engagementSetup';

/**
 * Browser-side client for the Engagement Setup API (server/). The browser never talks to Postgres;
 * it calls these functions, which call the service layer over HTTP. /api is proxied by vite.config.ts.
 */

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message);
  }
}

const BASE = '/api/v1';

/** shared fetch wrapper for every /api/v1 client — JSON in/out, ApiError on a non-2xx */
export async function request<T>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: init?.method ?? 'GET',
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init?.signal,
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (json as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return json as T;
}

/** everything below is scoped to one project period (project_details.period_id) */
const eng = (periodId: string) => `/periods/${encodeURIComponent(periodId)}`;

export const engagementSetupApi = {
  /* Legal Entity Master */
  listEntities: (periodId: string, signal?: AbortSignal) =>
    request<LegalEntity[]>(`${eng(periodId)}/entities`, { signal }),
  createEntity: (periodId: string, entity: LegalEntityInput) =>
    request<LegalEntity>(`${eng(periodId)}/entities`, { method: 'POST', body: entity }),
  updateEntity: (periodId: string, code: string, patch: LegalEntityPatch) =>
    request<LegalEntity>(`${eng(periodId)}/entities/${encodeURIComponent(code)}`, { method: 'PATCH', body: patch }),
  deleteEntity: (periodId: string, code: string) =>
    request<void>(`${eng(periodId)}/entities/${encodeURIComponent(code)}`, { method: 'DELETE' }),
  importEntities: (periodId: string, entities: LegalEntityInput[]) =>
    request<ImportResult>(`${eng(periodId)}/entities/import`, { method: 'POST', body: { entities } }),

  /* Engagement Configuration */
  listConfigs: (periodId: string, signal?: AbortSignal) =>
    request<EngagementConfigRecord[]>(`${eng(periodId)}/configs`, { signal }),
  deleteConfig: (periodId: string, entityName: string) =>
    request<void>(`${eng(periodId)}/configs/${encodeURIComponent(entityName)}`, { method: 'DELETE' }),
  /** one row is written per entity in `input.entityNames`; resolves to the rows written */
  saveConfigs: (periodId: string, input: SaveEngagementConfigInput) =>
    request<EngagementConfigRecord[]>(`${eng(periodId)}/configs`, { method: 'PUT', body: input }),
};
