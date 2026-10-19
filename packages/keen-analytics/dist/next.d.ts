import type { NextRequest, NextFetchEvent, NextResponse } from "next/server";
import type { KeenServerOptions } from "./server.js";
export type KeenNextHandler = (request: NextRequest, event: NextFetchEvent) =>
  Response | NextResponse | void | Promise<Response | NextResponse | void>;
export function withKeen(handler?: KeenNextHandler, options?: KeenServerOptions): KeenNextHandler;
