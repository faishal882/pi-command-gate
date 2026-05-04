# pi-command-gate

A Pi extension package that adds **approval gates for shell commands** and **protection rules for sensitive file paths**.

It is meant for people who want Pi to behave more cautiously before it runs commands or writes to important files.

## What it does

This extension adds policy-driven guardrails around:

- Pi `bash` tool calls
- user shell shortcuts like `!command` and `!!command`
- Pi `write` tool calls
- Pi `edit` tool calls

Depending on your policy, an action can be:

- **allowed** immediately
- **prompted** for approval
- **blocked** outright

---

## Main features

### 1. Gate Pi `bash` tool calls

When Pi tries to execute a shell command through its `bash` tool, this extension checks the command against your policy.

Example policies:

- ask before every shell command
- ask before all `git` commands
- ask before all `aws`, `az`, or `gcloud` commands
- ask before delete-like commands such as `rm`
- block especially dangerous command patterns

### 2. Gate user `!command` and `!!command`

Pi lets users run shell commands directly from chat using:

- `!command`
- `!!command`

This extension wraps those as well, so the same policy applies to:

- model-invoked shell commands
- user-invoked shell commands

### 3. Protect sensitive write targets

For Pi `write` and `edit` calls, the extension checks the target path against protected path rules.

That lets you:

- block writes to `.env`
- block edits inside `.git/`
- prompt before modifying `node_modules/`
- protect any other path you consider sensitive

---

## What it is not

This is a **workflow safety layer**, not an OS sandbox.

It sees the command string Pi is about to run. It does **not** inspect everything a program does internally.

Examples:

- `rm -rf tmp` → visible directly
- `bash -c 'rm -rf tmp'` → visible as `bash -c ...`
- `python script.py` → only `python script.py` is visible, not every file operation inside `script.py`

For strong isolation, combine this extension with:

- containers
- VMs
- restricted users
- filesystem ACLs
- CI sandboxing

---

## Repository layout

```text
pi-command-gate/
├── package.json
├── README.md
├── command-policy.example.json
└── extensions/
    └── index.ts
```

---

## How policy works

The extension loads policy from these locations, in order:

1. `~/.pi/command-policy.json`
2. `<project>/.pi/command-policy.json`

The project-local file overrides the global file.

If neither file exists, built-in defaults are used.

---

## Installation

## Option A: load directly from a local path

This is the fastest way to test it.

```bash
pi -e /absolute/path/to/pi-command-gate/extensions/index.ts
```

---

## Option B: install from a git repo as a Pi package

This package includes a Pi manifest in `package.json`:

```json
{
  "pi": {
    "extensions": ["./extensions"]
  }
}
```

After pushing this repo to GitHub, you can install it with Pi using the repo URL or whatever package flow your Pi setup supports.

Example pattern:

```bash
pi install git:github.com/<your-user>/pi-command-gate
```

Then enable it if your Pi setup requires that.

---

## Option C: copy into a Pi extensions folder

If you prefer manual installation, copy the extension file into a Pi extensions directory used by your environment.

Example:

```text
~/.pi/agent/extensions/command-gate.ts
```

Then restart Pi.

---

## Quick start

### 1. Create a policy file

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

### 2. Start Pi with the extension

```bash
pi -e /path/to/pi-command-gate/extensions/index.ts
```

If Pi has an interactive UI, you should see a notification that `command-gate` is active.

### 3. Try a few commands

Inside Pi, test:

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

The built-in defaults are intentionally conservative.

### Command defaults

- `promptAllBash = true`
- many read-only commands are allowed without prompt
- many high-impact commands are prompt-gated
- no prefix rules block commands by default

### Path defaults

Protected paths include:

- `.env`
- `.env.local`
- `.env.production`
- `.git/`
- `node_modules/`

Default mode:

```json
"protectedPathMode": "block"
```

So writes or edits to those paths are blocked unless you change policy.

---

## Policy file format

Example:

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

If `false`, the extension does nothing.

### `promptAllBash`

If `true`, every shell command prompts unless an allow rule matches first.

Use this if you want near-total approval control.

### `blockWithoutUI`

Controls what happens when approval is required but Pi has no interactive UI.

If `true`:

- approval-required actions are blocked

If `false`:

- some approval-gated user shell flows may continue without prompting

Recommended:

```json
true
```

### `allowPrefixes`

Commands that should run immediately.

Examples:

```json
["ls", "pwd", "rg", "npm run lint", "uv run pytest"]
```

### `promptPrefixes`

Commands that should always require approval.

Examples:

```json
["git", "aws", "az", "rm", "docker", "kubectl"]
```

### `blockPrefixes`

Commands that should never run.

Examples:

```json
["mkfs", "shred"]
```

### `allowRegexes`, `promptRegexes`, `blockRegexes`

Regex rules for more precise matching.

Good uses:

- `find ... -delete`
- `git reset --hard`
- `git clean -fdx`
- `curl ... | sh`

### `protectedPaths`

Files or directory fragments to guard for `write` and `edit` tool calls.

Examples:

```json
[".env", ".git/", "node_modules/", "secrets/", "infra/prod/"]
```

### `protectedPathMode`

Allowed values:

```json
"block"
```

or

```json
"prompt"
```

- `block` = deny write/edit operations to protected paths
- `prompt` = ask before allowing them

---

## Rule precedence

For commands, rules are evaluated in this order:

1. `blockPrefixes`
2. `blockRegexes`
3. `allowPrefixes`
4. `allowRegexes`
5. `promptPrefixes`
6. `promptRegexes`
7. `promptAllBash`
8. otherwise allow

This means an allow rule can override a prompt-all setup.

Example:

- `promptAllBash = true`
- `ls` is in `allowPrefixes`

Then `ls` runs without prompt.

---

## Protected path matching rules

Path entries ending in `/` are treated like directory fragments.

Examples:

- `.git/` matches `.git/config`
- `node_modules/` matches `node_modules/pkg/index.js`

Path entries without `/` at the end are treated like filename matches.

Examples:

- `.env` matches `.env`
- `.env` also matches `config/.env`

---

## Recommended policies

### Maximum control

```json
{
  "enabled": true,
  "promptAllBash": true,
  "blockWithoutUI": true,
  "allowPrefixes": ["ls", "pwd", "rg", "grep", "find", "cat"],
  "promptPrefixes": ["git", "aws", "az", "rm", "docker", "kubectl", "terraform"],
  "blockPrefixes": [],
  "allowRegexes": [],
  "promptRegexes": [],
  "blockRegexes": [],
  "protectedPaths": [".env", ".git/", "node_modules/"],
  "protectedPathMode": "block"
}
```

### Daily-use policy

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
  "promptPrefixes": ["git", "aws", "az", "rm", "docker", "kubectl", "terraform"],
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

### Ask before all commands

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
  "protectedPaths": [".env", ".git/", "node_modules/"],
  "protectedPathMode": "block"
}
```

---

## Example use cases

### Prompt before every git command

```json
{
  "promptAllBash": false,
  "promptPrefixes": ["git"]
}
```

### Block writes to secrets, but only prompt for `.env`

```json
{
  "protectedPaths": [".env", "secrets/"],
  "protectedPathMode": "prompt"
}
```

If you need mixed path behaviors, you would currently split that by changing the source code or extending the policy model.

### Block especially dangerous commands entirely

```json
{
  "blockPrefixes": ["mkfs", "shred"],
  "blockRegexes": [
    "(^|[;&|()]\\s*)git\\s+push\\s+--force(\\s|$)"
  ]
}
```

---

## Non-interactive behavior

If Pi is running without an interactive UI:

- prompt-required actions cannot show a confirmation dialog
- if `blockWithoutUI` is `true`, those actions are blocked automatically

This is the safer setting and is recommended.

---

## Troubleshooting

### The extension loads but nothing prompts

Check:

1. did you start Pi with the extension?
   ```bash
   pi -e /path/to/pi-command-gate/extensions/index.ts
   ```
2. are you in interactive mode?
3. did an allow rule match before the prompt rule?
4. is `enabled` set to `false`?

### The extension prompts too often

Either:

- set `promptAllBash` to `false`, or
- add more safe commands to `allowPrefixes`

### Protected path writes are blocked but I want approval instead

Change:

```json
"protectedPathMode": "block"
```

to:

```json
"protectedPathMode": "prompt"
```

### I changed the JSON but behavior did not change

Restart Pi to make verification simple.

---

## Security notes

This extension improves safety significantly for Pi command execution, but it should be treated as one layer in a broader safety setup.

Use additional protection if needed:

- containers
- VMs
- dedicated low-privilege users
- directory permissions
- CI isolation

---

## Development notes

This repo currently ships the extension source in:

```text
extensions/index.ts
```

The main logic includes:

- policy loading and merge behavior
- command matching by prefix and regex
- protected path matching
- UI confirmation for prompt-required actions
- non-interactive blocking behavior

If you want to customize behavior, start there.

---

## Suggested first setup

If your goal is:

- all git commands ask first
- all cloud commands ask first
- delete-like commands ask first
- sensitive files are protected

Then start with:

- `promptAllBash: true`
- a small `allowPrefixes` list for read-only commands
- `protectedPathMode: "block"`

That gives a predictable review-first workflow.

---

## License

MIT
