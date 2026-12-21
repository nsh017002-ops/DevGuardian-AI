import { EchoModelProvider, OmegaRuntime, ProviderRegistry, SkillRegistry, ToolRegistry, type AgentSpec } from "@future-agi/omega-core";
import agentJson from "./omega.agent.json" with { type: "json" };

const agent = agentJson as AgentSpec;
const providers = new ProviderRegistry().register(new EchoModelProvider());

// Phase 8C: the advisory agent is read-only and declares no executable tools or skills.
// Register empty capability registries so no terminal/file/repo-inspection capabilities are available.
const tools = new ToolRegistry();
const skills = new SkillRegistry();

const runtime = new OmegaRuntime({ providers, tools, skills });

const output = await runtime.run(agent, {
  input: "hello from devguardian-advisory",
  sessionId: "init-session",
  userId: "local-user",
  workspaceId: "local-workspace"
});

console.log(output.content);
console.error("Next: omega dev opens Studio, where you can run this agent and see each step.");
