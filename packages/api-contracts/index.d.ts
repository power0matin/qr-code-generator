export interface CreateDynamicLinkRequest {
  readonly destinationUrl: string;
  readonly label?: string | null;
  readonly expiresAt?: string | null;
}

export interface UpdateDynamicLinkRequest {
  readonly destinationUrl?: string;
  readonly label?: string | null;
  readonly expiresAt?: string | null;
  readonly status?: 'active' | 'disabled';
}

export declare function isValidIsoDateTime(value: unknown): boolean;
export declare function parseCreateDynamicLinkRequest(value: unknown): CreateDynamicLinkRequest | null;
export declare function parseUpdateDynamicLinkRequest(value: unknown): UpdateDynamicLinkRequest | null;
export declare function parseAnalyticsDays(value: string | null | undefined, repeated?: boolean): number | null;
export declare const apiContractSchemas: Readonly<Record<string, unknown>>;
export declare const openApiDocument: Readonly<Record<string, unknown>>;
