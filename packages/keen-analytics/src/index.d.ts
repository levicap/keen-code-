export interface KeenOptions {
  /** Site ID from Settings → Install in your Keen Analytics dashboard. */
  site: string;
  /** Your Keen Analytics collector URL, e.g. "https://c.example.com". */
  host: string;
  /** Use first-party storage mode (a random ID in this site's localStorage). */
  firstParty?: boolean;
  /** First-party mode only: days before the stored ID is replaced (default 30). */
  ttlDays?: number;
  /**
   * @deprecated Not needed: turn Core Web Vitals (and heatmaps) on in the
   * dashboard's Settings and the tracker loads them itself. Ignored.
   */
  vitals?: boolean;
  /** CSP nonce for the injected script tags. */
  nonce?: string;
}
export type Props = Record<string, string | number | boolean>;
export function init(options: KeenOptions): Promise<void>;
export function track(name: string, props?: Props): void;
export function ref(): Promise<string | null>;
export function ignoreThisBrowser(ignore?: boolean): void;
