import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  createLocalBashOperations,
  type ExtensionAPI,
} from "@mariozechner/pi-coding-agent";

type ProtectedPathMode = "block" | "prompt";

type Policy = {
  enabled?: boolean;
  promptAllBash?: boolean;
  blockWithoutUI?: boolean;
  allowPrefixes?: string[];
  promptPrefixes?: string[];
  blockPrefixes?: string[];
  allowRegexes?: string[];
  promptRegexes?: string[];
  blockRegexes?: string[];
  protectedPaths?: string[];
  protectedPathMode?: ProtectedPathMode;
};

type LoadedPolicy = {
  policy: Required<Policy>;
  sources: string[];
};

type CommandDecision =
  | { type: "allow" }
  | { type: "prompt"; reason: string }
  | { type: "block"; reason: string };

type PathDecision =
  | { type: "allow" }
  | { type: "prompt"; reason: string }
  | { type: "block"; reason: string };

const DEFAULT_POLICY: Required<Policy> = {
  enabled: true,
  promptAllBash: true,
  blockWithoutUI: true,
  allowPrefixes: [
    "ls",
    "pwd",
    "cat",
    "head",
    "tail",
    "grep",
    "rg",
    "find",
    "stat",
    "tree",
    "wc",
    "sort",
    "uniq",
    "cut",
    "jq",
    "npm run lint",
    "npm run check",
    "npm run type-check",
    "npm test",
    "npm run test",
    "npm run test:unit",
    "npm run test:integration",
    "npm run test:contract",
    "npx vitest run",
    "uv run pytest"
  ],
  promptPrefixes: [
    "git",
    "/usr/bin/git",
    "/bin/git",
    "gh",
    "aws",
    "az",
    "gcloud",
    "docker",
    "docker compose",
    "podman",
    "kubectl",
    "helm",
    "terraform",
    "pulumi",
    "rm",
    "rmdir",
    "unlink",
    "shred",
    "truncate",
    "dd",
    "sudo",
    "su",
    "doas",
    "bash",
    "sh",
    "zsh",
    "ssh",
    "scp",
    "sftp",
    "rsync",
    "curl",
    "wget",
    "npm install",
    "npm publish",
    "pnpm add",
    "pnpm install",
    "pnpm publish",
    "yarn add",
    "yarn install",
    "yarn publish",
    "pip install",
    "uv pip install"
  ],
  blockPrefixes: [],
  allowRegexes: [],
  promptRegexes: [
    String.raw`(^|[;&|()]\s*)find\b[^\n]*\s-delete(\s|$)`,
    String.raw`(^|[;&|()]\s*)git\s+reset\s+--hard(\s|$)`,
    String.raw`(^|[;&|()]\s*)git\s+clean\b[^\n]*(\s-f|\s-x|\s-d)`
  ],
  blockRegexes: [],
  protectedPaths: [
    ".env",
    ".env.local",
    ".env.production",
    ".git/",
    "node_modules/"
  ],
  protectedPathMode: "block"
};

export default function commandGateExtension(pi: ExtensionAPI) {
  pi.on("session_start", async (_event, ctx) => {
    const { policy, sources } = loadPolicy();
    if (!policy.enabled || !ctx.hasUI) return;
    const sourceLabel = sources.length > 0 ? sources.join(", ") : "built-in defaults";
    ctx.ui.notify(`command-gate active (${sourceLabel})`, "info");
  });

  pi.on("tool_call", async (event, ctx) => {
    const loaded = loadPolicy();
    if (!loaded.policy.enabled) return undefined;

    if (event.toolName === "bash") {
      const command = String(event.input.command ?? "");
      const decision = decideCommand(command, loaded.policy);
      return await handleCommandDecision({
        decision,
        command,
        ctx,
        source: "bash tool",
      });
    }

    if (event.toolName === "write" || event.toolName === "edit") {
      const targetPath = String(event.input.path ?? "");
      const decision = decidePath(targetPath, loaded.policy);
      return await handlePathDecision({
        decision,
        targetPath,
        ctx,
        source: event.toolName,
      });
    }

    return undefined;
  });

  pi.on("user_bash", (event, ctx) => {
    const loaded = loadPolicy();
    if (!loaded.policy.enabled) return undefined;

    const local = createLocalBashOperations();

    return {
      operations: {
        ...local,
        async exec(command: string, cwd: string, options: unknown) {
          const decision = decideCommand(command, loaded.policy);

          if (decision.type === "block") {
            if (ctx.hasUI) {
              ctx.ui.notify(`Blocked user command: ${decision.reason}`, "warning");
            }
            return blockedBashResult(`Blocked by command-gate: ${decision.reason}`);
          }

          if (decision.type === "prompt") {
            if (!ctx.hasUI) {
              if (loaded.policy.blockWithoutUI) {
                return blockedBashResult(
                  `Blocked by command-gate (approval required, no UI available): ${decision.reason}`,
                );
              }
            } else {
              const ok = await requestApproval(ctx, {
                title: "User bash approval required",
                body: formatCommandPrompt(command, decision.reason, "user !/!! command"),
              });
              if (!ok) {
                return blockedBashResult(`User denied command: ${decision.reason}`);
              }
            }
          }

          return await local.exec(command, cwd, options as never);
        },
      },
    };
  });
}

function loadPolicy(): LoadedPolicy {
  const cwd = process.cwd();
  const candidates = [
    path.join(os.homedir(), ".pi", "command-policy.json"),
    path.join(cwd, ".pi", "command-policy.json"),
  ];

  const sources: string[] = [];
  let merged: Policy = { ...DEFAULT_POLICY };

  for (const candidate of candidates) {
    const next = readPolicyFile(candidate);
    if (!next) continue;
    merged = mergePolicy(merged, next);
    sources.push(candidate);
  }

  return {
    policy: normalizePolicy(merged),
    sources,
  };
}

function readPolicyFile(filePath: string): Policy | undefined {
  try {
    if (!fs.existsSync(filePath)) return undefined;
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw) as Policy;
  } catch (error) {
    console.warn(`[command-gate] failed to read policy from ${filePath}:`, error);
    return undefined;
  }
}

function mergePolicy(base: Policy, override: Policy): Policy {
  return {
    ...base,
    ...override,
    allowPrefixes: override.allowPrefixes ?? base.allowPrefixes,
    promptPrefixes: override.promptPrefixes ?? base.promptPrefixes,
    blockPrefixes: override.blockPrefixes ?? base.blockPrefixes,
    allowRegexes: override.allowRegexes ?? base.allowRegexes,
    promptRegexes: override.promptRegexes ?? base.promptRegexes,
    blockRegexes: override.blockRegexes ?? base.blockRegexes,
    protectedPaths: override.protectedPaths ?? base.protectedPaths,
  };
}

function normalizePolicy(policy: Policy): Required<Policy> {
  return {
    enabled: policy.enabled ?? DEFAULT_POLICY.enabled,
    promptAllBash: policy.promptAllBash ?? DEFAULT_POLICY.promptAllBash,
    blockWithoutUI: policy.blockWithoutUI ?? DEFAULT_POLICY.blockWithoutUI,
    allowPrefixes: policy.allowPrefixes ?? DEFAULT_POLICY.allowPrefixes,
    promptPrefixes: policy.promptPrefixes ?? DEFAULT_POLICY.promptPrefixes,
    blockPrefixes: policy.blockPrefixes ?? DEFAULT_POLICY.blockPrefixes,
    allowRegexes: policy.allowRegexes ?? DEFAULT_POLICY.allowRegexes,
    promptRegexes: policy.promptRegexes ?? DEFAULT_POLICY.promptRegexes,
    blockRegexes: policy.blockRegexes ?? DEFAULT_POLICY.blockRegexes,
    protectedPaths: policy.protectedPaths ?? DEFAULT_POLICY.protectedPaths,
    protectedPathMode: policy.protectedPathMode ?? DEFAULT_POLICY.protectedPathMode,
  };
}

function decideCommand(command: string, policy: Required<Policy>): CommandDecision {
  const normalized = command.trim();
  if (!normalized) return { type: "allow" };

  if (matchesAnyPrefix(normalized, policy.blockPrefixes) || matchesAnyRegex(normalized, policy.blockRegexes)) {
    return { type: "block", reason: "matched a blocked command rule" };
  }

  if (matchesAnyPrefix(normalized, policy.allowPrefixes) || matchesAnyRegex(normalized, policy.allowRegexes)) {
    return { type: "allow" };
  }

  if (matchesAnyPrefix(normalized, policy.promptPrefixes) || matchesAnyRegex(normalized, policy.promptRegexes)) {
    return { type: "prompt", reason: "matched a prompt-gated command rule" };
  }

  if (policy.promptAllBash) {
    return { type: "prompt", reason: "promptAllBash is enabled" };
  }

  return { type: "allow" };
}

function decidePath(targetPath: string, policy: Required<Policy>): PathDecision {
  const normalizedPath = targetPath.trim();
  if (!normalizedPath) return { type: "allow" };

  if (!matchesProtectedPath(normalizedPath, policy.protectedPaths)) {
    return { type: "allow" };
  }

  if (policy.protectedPathMode === "prompt") {
    return { type: "prompt", reason: "matched a protected path rule" };
  }

  return { type: "block", reason: "matched a protected path rule" };
}

function matchesAnyPrefix(command: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => matchesPrefix(command, prefix));
}

function matchesPrefix(command: string, prefix: string): boolean {
  const escaped = escapeRegExp(prefix.trim());
  const pattern = new RegExp(String.raw`(^|[;&|()]\s*)${escaped}(?=\s|$)`);
  return pattern.test(command);
}

function matchesAnyRegex(command: string, regexes: string[]): boolean {
  return regexes.some((pattern) => {
    try {
      return new RegExp(pattern, "i").test(command);
    } catch (error) {
      console.warn(`[command-gate] invalid regex pattern: ${pattern}`, error);
      return false;
    }
  });
}

function matchesProtectedPath(targetPath: string, protectedPaths: string[]): boolean {
  const normalizedTarget = normalizePath(targetPath);
  return protectedPaths.some((entry) => {
    const normalizedEntry = normalizePath(entry);
    if (normalizedEntry.endsWith("/")) {
      return normalizedTarget.includes(normalizedEntry);
    }
    return normalizedTarget === normalizedEntry || normalizedTarget.endsWith(`/${normalizedEntry}`);
  });
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+/g, "/").trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function handleCommandDecision(args: {
  decision: CommandDecision;
  command: string;
  ctx: {
    hasUI?: boolean;
    ui: {
      notify(message: string, level: "info" | "warning" | "error" | "success"): void;
      confirm(title: string, message: string): Promise<boolean>;
    };
  };
  source: string;
}) {
  const { decision, command, ctx, source } = args;

  if (decision.type === "allow") return undefined;

  if (decision.type === "block") {
    if (ctx.hasUI) {
      ctx.ui.notify(`Blocked ${source}: ${decision.reason}`, "warning");
    }
    return { block: true, reason: `Blocked by command-gate: ${decision.reason}` };
  }

  if (!ctx.hasUI) {
    return { block: true, reason: `Approval required but no UI available: ${decision.reason}` };
  }

  const ok = await requestApproval(ctx, {
    title: "Command approval required",
    body: formatCommandPrompt(command, decision.reason, source),
  });

  if (!ok) {
    return { block: true, reason: `Blocked by user: ${decision.reason}` };
  }

  return undefined;
}

async function handlePathDecision(args: {
  decision: PathDecision;
  targetPath: string;
  ctx: {
    hasUI?: boolean;
    ui: {
      notify(message: string, level: "info" | "warning" | "error" | "success"): void;
      confirm(title: string, message: string): Promise<boolean>;
    };
  };
  source: string;
}) {
  const { decision, targetPath, ctx, source } = args;

  if (decision.type === "allow") return undefined;

  if (decision.type === "block") {
    if (ctx.hasUI) {
      ctx.ui.notify(`Blocked ${source} on protected path: ${targetPath}`, "warning");
    }
    return { block: true, reason: `Protected path: ${targetPath}` };
  }

  if (!ctx.hasUI) {
    return { block: true, reason: `Approval required for protected path but no UI is available: ${targetPath}` };
  }

  const ok = await requestApproval(ctx, {
    title: "Protected path approval required",
    body: `Source: ${source}\nReason: ${decision.reason}\nPath: ${targetPath}\n\nAllow this operation?`,
  });

  if (!ok) {
    return { block: true, reason: `Blocked by user for protected path: ${targetPath}` };
  }

  return undefined;
}

async function requestApproval(
  ctx: {
    ui: {
      confirm(title: string, message: string): Promise<boolean>;
    };
  },
  prompt: { title: string; body: string },
): Promise<boolean> {
  return await ctx.ui.confirm(prompt.title, prompt.body);
}

function formatCommandPrompt(command: string, reason: string, source: string): string {
  return `Source: ${source}\nReason: ${reason}\n\nCommand:\n${command}\n\nAllow this command?`;
}

function blockedBashResult(output: string) {
  return {
    output,
    exitCode: 1,
    cancelled: false,
    truncated: false,
  };
}
