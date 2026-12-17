import type { FsliFramework, FsliMappingDetails, SaveFsliMappingInput } from '../../shared/fsliMapping';
import { request } from './engagementSetupClient';

/** HTTP client for the FSLI mapping screen (server/services/fsliMappingService.ts). */

const base = (periodId: string) => `/periods/${encodeURIComponent(periodId)}/fsli-mapping`;

export const fsliMappingApi = {
  load: (periodId: string, framework: FsliFramework, signal?: AbortSignal) =>
    request<FsliMappingDetails>(`${base(periodId)}?framework=${framework}`, { signal }),
  save: (periodId: string, input: SaveFsliMappingInput) =>
    request<FsliMappingDetails>(base(periodId), { method: 'PUT', body: input }),
};
