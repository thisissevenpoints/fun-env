export interface CliOptions {
    file: string;
    verbose: boolean;
    key?: string;
}
export declare function parseArgs(args: string[]): CliOptions;
export declare function main(args?: string[]): number;
