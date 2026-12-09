/**
 * Contract for the FSLI mapping screen, shared by the browser and the server (server/).
 * Headings come from fsli_line_details (shared by every client), the confirmation stamp from
 * fsli_mapping_details and the mapped accounts from coa_mapping_details.
 */

export type FsliFramework = 'US_GAAP' | 'IFRS';

/** one heading of the hierarchy */
export type FsliLine = {
  lineKey: string;
  /** null for a top heading */
  parentKey: string | null;
  statement: 'BS' | 'IS';
  nodeType: 'group' | 'line' | 'subtotal';
  label: string;
  /** position among the headings with the same parent */
  sortOrder: number;
  /** the default classification of a line; null for groups and subtotals */
  monetary: boolean | null;
};

/** one account mapped under a line */
export type CoaMapping = {
  lcoa: string;
  /** null = every entity */
  leCode: string | null;
  lineKey: string;
  /** null = follow the line's default */
  monetary: boolean | null;
};

/** an account found in the period's trial balances — what there is to map */
export type TbAccount = { lcoa: string; description: string | null; /** every business unit it is filed under */ bu: string | null };

/** everything the screen shows for one period and framework */
export type FsliMappingDetails = {
  framework: FsliFramework;
  lines: FsliLine[];
  mappings: CoaMapping[];
  accounts: TbAccount[];
  confirmedBy: string | null;
  confirmedAt: string | null;
};

export type SaveFsliMappingInput = {
  framework: FsliFramework;
  /** the whole mapping: it replaces what is saved for the period and framework */
  mappings: (Pick<CoaMapping, 'lcoa' | 'lineKey'> & Partial<Pick<CoaMapping, 'leCode' | 'monetary'>>)[];
  /** only the headings that changed — a rename, a new position or a new default; applies to every client */
  lines?: (Pick<FsliLine, 'lineKey'> & Partial<{ label: string; sortOrder: number; monetary: boolean }>)[];
  /** who confirms the mapping; null or absent leaves it unconfirmed */
  confirmedBy?: string | null;
};
