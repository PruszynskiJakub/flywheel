/** For CI: where commands cannot be kept in a sandbox, the tests of it are left out without a word. */
import { boxTrouble } from "../src/run/sandbox.ts";

const wrong = boxTrouble();
console.log(wrong ?? "The sandbox works here, so its tests will run.");
process.exit(wrong === null ? 0 : 1);
