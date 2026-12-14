import { ImpactError } from "./config.js";
import { makeBlock } from "./pr-block.js";

/**
 * Prints the change impact of the working tree against its merge base with the default branch, as markdown for a pull
 * request's description: the block alone on standard output, each step on standard error.
 *
 *   npm --prefix .metrics run impact
 */
try {
  console.log((await makeBlock({ log: (line) => console.error(line) })).trimEnd());
} catch (error) {
  if (!(error instanceof ImpactError)) throw error;
  console.error(`impact: ${error.message}`);
  process.exitCode = 1;
}
