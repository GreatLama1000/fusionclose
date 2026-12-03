import type { WorkspaceTenant } from '../../shared/workspace';
import { request } from './engagementSetupClient';

/** HTTP client for My Workspace (server/services/workspaceService.ts). */
export const workspaceApi = {
  listTenants: (signal?: AbortSignal) => request<WorkspaceTenant[]>('/workspace', { signal }),
};
