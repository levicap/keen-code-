export interface KeenServerOptions {
  /** Defaults to server-only KEEN_COLLECTOR_URL / KEEN_SITE_ID / KEEN_CRAWLER_KEY. */
  host?: string;
  site?: string;
  key?: string;
  timeoutMs?: number;
  /** Trust only an address supplied by your hosting platform/reverse proxy. No default header trust. */
  clientIP?: (request: Request) => string | Promise<string>;
  fetch?: typeof fetch;
}
export interface KeenServerResult { ok: boolean; code?: string; skipped?: boolean; connected?: boolean; recorded?: boolean }
export const SDK_VERSION: string;
export function eligiblePage(request: Request): boolean;
export function createKeenServer(options?: KeenServerOptions): {
  checkConnection(hostname: string): Promise<KeenServerResult>;
  reportRequest(request: Request): Promise<KeenServerResult>;
};
