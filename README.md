# pi-command-gate

A Pi extension package that adds **approval gating** for shell commands and **protection rules** for sensitive file paths.

This package is designed for people who want Pi to behave more like agents that enforce a permission policy before executing commands.

It is intentionally simple:

- it intercepts Pi's `bash` tool
- it intercepts user `!command` and `!!command`
- it can prompt before running commands
- it can block commands outright
- it can block or prompt on writes/edits to protected paths
- it reads policy from JSON so you can adjust behavior without changing the TypeScript

---

## What this extension is for

Use this extension if you want rules such as:

- always ask before **any** shell command
- always ask before **all `git` commands**
- always ask before **all `aws` / `az` / `gcloud` commands**
- always ask before **deletion commands** like `rm`
- block writes to `.env`, `.git/`, or `node_modules/`

This package was built specifically for that workflow.

---

## What this extension does

### 1. Gates Pi `bash` tool calls

When the model tries to run a shell command through Pi's built-in `bash` tool, this extension evaluates the command against the policy.

Depending on the match, it will:

- allow the command
- ask for approval
- block the command

### 2. Gates user `!` and `!!` commands

Pi also allows users to run shell commands directly from the prompt using:

- `!command`
- `!!command`

This extension wraps those too.

That means your policy applies to:

- model-invoked shell commands
- user-invoked shell commands

### 3. Protects write/edit targets

For Pi `write` and `edit` tool calls, this extension checks whether the target path matches a protected path rule.

Depending on policy, it will:

- block the operation
- ask for approval before allowing it

---

## What this extension does **not** do

This is an important limitation.

This extension is a **workflow guard**, not a kernel sandbox.

It sees the shell command string that Pi is about to run. It does **not** inspect the internal behavior of arbitrary programs.

Example:

- if Pi runs `rm -rf tmp`, this extension sees that directly
- if Pi runs `bash -c 'rm -rf tmp'`, this extension sees `bash -c ...`
- if Pi runs `python script.py`, this extension sees `python script.py`, not every file operation inside the script

So this extension is very useful, but it is not equivalent to OS-level mandatory access control.

---

## Package contents

```text
pi-command-gate/
├── package.json
├── README.md
├── command-policy.example.json
└── extensions/
    └── index.ts
```

---

## Installation options

You can use this package in several ways.

## Option A: load directly from a local path

From anywhere:

```bash
pi -e /absolute/path/to/pi-command-gate/extensions/index.ts
```

This is the fastest way to test it.

---

## Option B: copy into Pi's global extensions folder

Copy the extension file to:

```text
~/.pi/agent/extensions/command-gate.ts
```

Then restart Pi.

If you prefer directory form, Pi also supports extension directories. You can adapt the layout if you want, but direct file load is the simplest manual install.

---

## Option C: install it as a Pi package from a git repo later

This package includes a `pi` manifest in `package.json`:

```json
{
  "pi": {
    "extensions": ["./extensions"]
  }
}
```

That means if you put this folder in a git repo, you can later install it via Pi package installation.

Typical pattern:

```bash
pi install git:github.com/<you>/<repo>
```

Then enable it via Pi if needed.

---

## Policy file locations

The extension reads policy from these files, in this order:

1. `~/.pi/command-policy.json`
2. `<current-project>/.pi/command-policy.json`

The project-local file overrides the global file.

If neither file exists, the extension falls back to its built-in defaults.

---

## Quick start

## 1. Create the policy file

Project-local:

```bash
mkdir -p .pi
cp /path/to/pi-command-gate/command-policy.example.json .pi/command-policy.json
```

Global:

```bash
mkdir -p ~/.pi
cp /path/to/pi-command-gate/command-policy.example.json ~/.pi/command-policy.json
```

---

## 2. Start Pi with the extension

```bash
pi -e /path/to/pi-command-gate/extensions/index.ts
```

If the extension loads successfully in interactive mode, it will show a notification indicating that command-gate is active.

---

## 3. Test it

Try these inside Pi:

```text
!git status
!aws s3 ls
!rm -rf tmp
!ls -la
```

With the default policy:

- `git status` should prompt
- `aws s3 ls` should prompt
- `rm -rf tmp` should prompt
- `ls -la` should be allowed

---

## Default behavior

The built-in default policy is intentionally conservative.

### Default command behavior

- `promptAllBash = true`
- many read-only commands are allowed without prompt
- high-impact commands are prompt-gated
- no commands are blocked by default purely from command prefix rules

### Default path behavior

Protected paths are:

- `.env`
- `.env.local`
- `.env.production`
- `.git/`
- `node_modules/`

Default mode:

- `protectedPathMode = "block"`

That means writes/edits to those paths are blocked unless you change the policy.

---

## Policy format

The policy file is JSON.

Full example:

```json
{
  "enabled": true,
  "promptAllBash": true,
  "blockWithoutUI": true,
  "allowPrefixes": [
    "ls",
    "pwd",
    "rg",
    "npm run lint",
    "npm run type-check"
  ],
  "promptPrefixes": [
    "git",
    "aws",
    "az",
    "rm",
    "docker",
    "kubectl"
  ],
  "blockPrefixes": [],
  "allowRegexes": [],
  "promptRegexes": [
    "(^|[;&|()]\\s*)find\\b[^\\n]*\\s-delete(\\s|$)"
  ],
  "blockRegexes": [],
  "protectedPaths": [
    ".env",
    ".git/",
    "node_modules/"
  ],
  "protectedPathMode": "block"
}
```

---

## Policy fields

### `enabled`

Type:

```json
true
```

If `false`, the extension becomes inert.

---

### `promptAllBash`

Type:

```json
true
```

If `true`, every shell command prompts **unless** it matches an allow rule first.

This is the main switch if you want “ask before all commands.”

Recommended if you want maximum control.

---

### `blockWithoutUI`

Type:

```json
true
```

If Pi is running without an interactive UI and a command/path would require approval, this setting determines behavior.

With `true`:

- approval-required actions are blocked

With `false`:

- approval-required user-bash actions may continue without a prompt
- this is weaker and usually not recommended

Recommended value:

```json
true
```

---

### `allowPrefixes`

A list of command prefixes that should be allowed immediately.

Examples:

```json
[
  "ls",
  "pwd",
  "rg",
  "npm run lint",
  "uv run pytest"
]
```

A prefix match means:

- exact command match, or
- command starts with that prefix, or
- command segment after shell separators starts with that prefix

Examples that match `"git"`:

- `git status`
- `git diff --stat`
- `echo hi; git status`

---

### `promptPrefixes`

A list of command prefixes that should always ask for approval.

Examples:

```json
[
  "git",
  "aws",
  "az",
  "rm",
  "docker",
  "kubectl"
]
```

This is the field you want for:

- all git commands prompt
- all aws commands prompt
- all azure commands prompt
- all deletion commands prompt

---

### `blockPrefixes`

A list of command prefixes that should never run.

Examples:

```json
[
  "mkfs",
  "shred"
]
```

Use this for commands you want Pi to refuse entirely.

---

### `allowRegexes`, `promptRegexes`, `blockRegexes`

These fields let you define more precise command matching rules.

Examples:

```json
{
  "promptRegexes": [
    "(^|[;&|()]\\s*)find\\b[^\\n]*\\s-delete(\\s|$)",
    "(^|[;&|()]\\s*)git\\s+reset\\s+--hard(\\s|$)"
  ]
}
```

Use regex rules when prefix matching is not enough.

Examples of good regex use cases:

- `find ... -delete`
- `git reset --hard`
- `git clean -fdx`
- `curl ... | sh`

---

### `protectedPaths`

A list of write/edit targets to guard.

Examples:

```json
[
  ".env",
  ".git/",
  "node_modules/",
  "secrets/",
  "infra/prod/"
]
```

Path handling rules:

- entries ending in `/` are treated like directory fragments
- other entries are treated like exact filenames or basename matches

Examples:

- `.env` matches `.env` and `config/.env`
- `.git/` matches `.git/config`
- `node_modules/` matches `node_modules/pkg/index.js`

---

### `protectedPathMode`

Allowed values:

```json
"block"
```

or

```json
"prompt"
```

Behavior:

- `block`: deny writes/edits to protected paths
- `prompt`: ask before allowing writes/edits to protected paths

Recommended default:

```json
"block"
```

---

## Recommended policies

## Policy A: maximum control

Prompts for almost everything.

```json
{
  "enabled": true,
  "promptAllBash": true,
  "blockWithoutUI": true,
  "allowPrefixes": [
    "ls",
    "pwd",
    "rg",
    "grep",
    "find",
    "cat"
  ],
  "promptPrefixes": [
    "git",
    "aws",
    "az",
    "rm",
    "docker",
    "kubectl",
    "terraform"
  ],
  "blockPrefixes": [],
  "allowRegexes": [],
  "promptRegexes": [],
  "blockRegexes": [],
  "protectedPaths": [".env", ".git/", "node_modules/"],
  "protectedPathMode": "block"
}
```

---

## Policy B: only dangerous commands prompt

More convenient for daily use.

```json
{
  "enabled": true,
  "promptAllBash": false,
  "blockWithoutUI": true,
  "allowPrefixes": [
    "ls",
    "pwd",
    "rg",
    "grep",
    "find",
    "cat",
    "npm run lint",
    "npm run check",
    "npm run type-check",
    "npm test"
  ],
  "promptPrefixes": [
    "git",
    "aws",
    "az",
    "rm",
    "docker",
    "kubectl",
    "terraform"
  ],
  "blockPrefixes": [],
  "allowRegexes": [],
  "promptRegexes": [
    "(^|[;&|()]\\s*)find\\b[^\\n]*\\s-delete(\\s|$)",
    "(^|[;&|()]\\s*)git\\s+reset\\s+--hard(\\s|$)"
  ],
  "blockRegexes": [],
  "protectedPaths": [".env", ".git/", "node_modules/"],
  "protectedPathMode": "block"
}
```

---

## Your requested policy: all commands prompt, and git/aws/az/delete definitely prompt

For your use case, this is the cleanest starting point:

```json
{
  "enabled": true,
  "promptAllBash": true,
  "blockWithoutUI": true,
  "allowPrefixes": [
    "ls",
    "pwd",
    "cat",
    "head",
    "tail",
    "grep",
    "rg",
    "find",
    "stat",
    "tree"
  ],
  "promptPrefixes": [
    "git",
    "/usr/bin/git",
    "/bin/git",
    "gh",
    "aws",
    "az",
    "gcloud",
    "rm",
    "rmdir",
    "unlink",
    "shred",
    "truncate",
    "dd",
    "docker",
    "kubectl",
    "terraform"
  ],
  "blockPrefixes": [],
  "allowRegexes": [],
  "promptRegexes": [
    "(^|[;&|()]\\s*)find\\b[^\\n]*\\s-delete(\\s|$)",
    "(^|[;&|()]\\s*)git\\s+reset\\s+--hard(\\s|$)",
    "(^|[;&|()]\\s*)git\\s+clean\\b[^\\n]*(\\s-f|\\s-x|\\s-d)"
  ],
  "blockRegexes": [],
  "protectedPaths": [
    ".env",
    ".git/",
    "node_modules/"
  ],
  "protectedPathMode": "block"
}
```

---

## Rule precedence

The extension applies rules in this order for commands:

1. `blockPrefixes`
2. `blockRegexes`
3. `allowPrefixes`
4. `allowRegexes`
5. `promptPrefixes`
6. `promptRegexes`
7. `promptAllBash`
8. otherwise allow

This matters.

Example:

- if `promptAllBash = true`
- and `ls` is in `allowPrefixes`

then `ls` runs without prompt.

---

## How approval works

### In interactive Pi

If the extension decides a command or protected-path write requires approval, Pi shows a confirmation dialog.

If you approve:

- the action proceeds

If you deny:

- the action is blocked

### In non-interactive Pi

If `blockWithoutUI = true`, approval-required actions are blocked automatically because there is no UI to ask through.

This is the safer behavior.

---

## How protected path handling works

The extension inspects Pi `write` and `edit` tool calls.

Examples:

- writing `.env`
- editing `.git/config`
- writing into `node_modules/`

Depending on `protectedPathMode`:

- `block` → denied
- `prompt` → approval required

This is separate from shell command gating.

So even if a model avoids shell commands and tries to use Pi `write` or `edit` directly, these path checks still apply.

---

## Suggested path protections

Good defaults:

```json
[
  ".env",
  ".env.local",
  ".git/",
  "node_modules/"
]
```

Common additions:

```json
[
  "secrets/",
  "infra/prod/",
  "terraform.tfstate",
  ".npmrc",
  ".pypirc"
]
```

---

## Troubleshooting

## The extension loads, but nothing prompts

Check:

1. Did you start Pi with the extension?
   ```bash
   pi -e /path/to/pi-command-gate/extensions/index.ts
   ```

2. Are you running in interactive mode?
   Non-interactive runs cannot show approval UI.

3. Did your command match an allow rule first?
   Remember: allow rules override prompt rules if they are checked earlier.

4. Is `enabled` set to `false` in your policy file?

---

## The extension prompts too often

Reduce friction by either:

- setting `promptAllBash` to `false`, or
- adding more safe commands to `allowPrefixes`

Example:

```json
{
  "promptAllBash": true,
  "allowPrefixes": [
    "ls",
    "pwd",
    "rg",
    "grep",
    "find",
    "cat",
    "npm run lint",
    "npm run type-check"
  ]
}
```

---

## Writes to a protected path are blocked but I want approval instead

Change:

```json
"protectedPathMode": "block"
```

to:

```json
"protectedPathMode": "prompt"
```

---

## I changed the JSON file but behavior did not change

Restart Pi, or use Pi's reload behavior if your setup supports it.

The extension reads policy from disk repeatedly during use, but restarting is still the cleanest way to verify configuration changes.

---

## Security notes

This extension improves safety significantly for Pi-driven command execution, but it is not a substitute for:

- OS sandboxing
- containers / VMs
- restricted users
- filesystem ACLs
- CI isolation

If you need strong guarantees, combine this extension with an actual sandbox.

---

## Practical recommendation

If your goal is:

- all git commands ask first
- all aws/az commands ask first
- deletion commands ask first
- sensitive files are protected

then start with:

- `promptAllBash: true`
- a small `allowPrefixes` list for safe read-only commands
- `protectedPathMode: "block"`

That gives you predictable, reviewable behavior.

---

## Files to copy first

If you want the quickest setup, copy these two things:

1. the extension file
2. the example JSON policy

Example:

```bash
mkdir -p .pi
cp /path/to/pi-command-gate/command-policy.example.json .pi/command-policy.json
pi -e /path/to/pi-command-gate/extensions/index.ts
```

---

## License

MIT
