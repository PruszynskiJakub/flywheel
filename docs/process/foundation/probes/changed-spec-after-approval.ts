/** Kernel, simulated world: work is approved, CI never shows up, the story stops. The dev goes on with a changed spec. Is anything built for it? */
import { MINUTE, ONE_REPO, Sim } from "../../../../test/sim.ts";
const sim = new Sim(ONE_REPO);
sim.ci = () => "none";
await sim.pass(6);
sim.now += 11 * MINUTE;
await sim.pass(3);
console.log("stopped:", sim.story.stop?.reason);
console.log("runs before:", sim.story.runs.map((r) => `${r.role}:${r.cause.why}`).join(" "));
const work = { title: "t", branch: "b", slot: 1, issue: { repo: "acme/home", number: 1, url: "" }, spec: { dir: "d", branch: "spec/1", sha: "CHANGED", stories: [{ number: 1, text: "Something else" }] } };
sim.ci = () => "green";
for (const pr of sim.prs.values()) pr.open.ci = "green";
sim.record({ type: "resumed", work } as never);
await sim.pass(10);
console.log("spec now:", sim.story.work?.spec.sha);
console.log("runs after: ", sim.story.runs.map((r) => `${r.role}:${r.cause.why}`).join(" "));
console.log("changes outside:", sim.changes.join(", "));
