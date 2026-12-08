/** Mock mode is the default until Lane I's backend exists. Set NEXT_PUBLIC_MOCK_API=0 to use the real API. */
export const isMockApi = (process.env.NEXT_PUBLIC_MOCK_API ?? "1") !== "0";
export const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
export const wsUrl = (process.env.NEXT_PUBLIC_WS_URL ?? apiUrl.replace(/^http/, "ws")).replace(/\/$/, "");
