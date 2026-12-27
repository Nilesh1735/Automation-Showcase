type Fetcher = (address: string, init?: RequestInit) => Promise<Response>;
export const slowMs: number;
export function checkAddress(address: string, isHealth: boolean, fetcher?: Fetcher): Promise<{ problem: string; note: string }>;
