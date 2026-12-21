export interface LoadTiming {
    importMs: number;
    constructMs: number;
    initMs: number;
}
export declare function loadConcurrency(value: unknown, count: number): number;
