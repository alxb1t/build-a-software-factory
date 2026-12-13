// The factory's entry: node .factory/fx.ts <command> ...
import { main } from "./src/cli.ts";

process.exitCode = await main(process.argv.slice(2));
