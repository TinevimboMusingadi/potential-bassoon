/**
 * Server-side catalogue entry point. Use from Server Components / route handlers:
 *   import { api } from "@/api";
 * Mock mode (default) reads ../data/shops; NEXT_PUBLIC_MOCK_API=0 calls NEXT_PUBLIC_API_URL.
 */
import "server-only";
import { isMockApi } from "./config";
import { httpApi } from "./http";
import { mockApi } from "./mock/loader";
import type { CatalogueApi } from "./types";

export const api: CatalogueApi = isMockApi ? mockApi : httpApi;
export * from "./types";
