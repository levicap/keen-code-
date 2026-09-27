import type { KeenOptions, Props } from "./index.js";
export * from "./index.js";
export interface KeenApi {
  track(name: string, props?: Props): void;
  ref(): Promise<string | null>;
}
export const KeenPlugin: { install(app: any, options: KeenOptions): void };
