import shared from "../backend/dist/omegaAdvisoryShared/workflowOutputGate.js";

export const {
  extractFinalAgentContent,
  workflowSucceeded,
  gateOmegaWorkflowOutput,
  stableStringifyWorkflowJson
} = shared;
