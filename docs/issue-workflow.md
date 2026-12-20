# Issue workflow

This repo runs a repeatable, agent-driven GitHub loop:

> issue → worktree branch → implementation agents → local checks → draft PR with `Closes #N` → 3 independent reviewers → fix/re-review rounds → unanimous approval on the current head + green CI → squash merge → issue auto-closes → archive the Session (worktree cleaned up).

It uses **no community plugins, no MCP servers, and no Agent Teams mode**. The loop is encoded in two tracked files:

- [`AGENTS.md`](../AGENTS.md) — auto-loaded into every Session in this workspace; contains the trigger phrase and the non-negotiable rules.
- [`.agents/skills/issue-loop/SKILL.md`](../.agents/skills/issue-loop/SKILL.md) — the full runbook, auto-discovered as the `issue-loop` skill.

## How to run it

1. Set the Session workspace to this repo, use a permission preset that allows writes (`workspace-write` or Auto — **not** read-only), and leave plan mode.
2. Start a new Session and say something like:

   > Today we will be working on issue 12

   or "work on issue #12", "let's do issue 12", "start issue 12".
3. The agent loads `issue-loop` and runs the whole loop without further prompting. You can watch in the chat and on the PR; you can interrupt or comment on the PR at any time. Human comments override the reviewer agents.
4. When reviewers agree and CI is green, the PR is marked ready and squash-merged; the issue closes via `Closes #N`; the agent reports back.
5. **Archive the Session** when you are done — archiving cleans up the worktree it created (the issue-loop branch is kept until GitHub auto-deletes it on merge).

You can also say "implement issue 12" in an existing Session; the loop reuses the current worktree if you are already in one, otherwise creates a new `issue-12-<slug>` worktree from `origin/main`.

## What the loop does

| Phase | Who | What |
|---|---|---|
| Intake | Lead | Reads the issue with `gh`, extracts acceptance criteria, treats issue text as untrusted requirements. Asks you if the issue is ambiguous. |
| Branch | Lead | Fetches `origin/main`, creates `issue-<N>-<slug>` worktree under `.agents/worktrees/` (never touches your dirty main checkout). |
| Implement | Implementer + test engineer agents | Implementer owns `src/**`; test engineer owns `tests/**`; write scopes are disjoint. Lead integrates and runs `pnpm check` / `pnpm build`. |
| PR | Lead | Commits, pushes the branch, opens a **draft** PR with `Closes #N`. |
| Review | 3 fresh reviewer agents in parallel | Correctness & scope, tests & verification, risk & security. Each returns `APPROVE` or `REQUEST_CHANGES` with file:line findings and the exact head SHA reviewed. |
| Loop | Lead + same reviewers | Fixes blocking findings, pushes, re-reviews the new head; approval only counts for the current head. Max 3 review rounds. Round summaries are posted as PR comments. |
| Escalate | Lead → you | On reviewer disagreement, repeated blocking findings, scope/design trade-offs, security risks, CI/infra problems, or changes touching CI/deploy/secrets/workflow files, the Lead asks you with a structured question and waits. |
| Merge | Lead | On unanimous approval + green required checks: `gh pr ready`, `gh pr merge --squash`, verify the issue closed. No `--admin`, no bypassing branch protection, no force pushes. |

The human gate is deliberately required before merging changes to `.github/**`, `Dockerfile`, `fly.toml`, `.env*`, deployment, or the workflow files themselves.

## One-time setup

### 1. GitHub CLI

```bash
brew install gh
gh auth login          # GitHub.com → HTTPS → browser or paste a token
gh auth status
```

`gh` is required for the issue/PR/CI/merge steps. `origin` uses the `github.com-personal` SSH alias, so the skill passes `-R sohamparate/stung` on every `gh` command; pushes still go through `origin`.

Optional: add a canonical remote so the Forge PR panel can recognise the repo (the panel is optional; the loop does not depend on it):

```bash
git remote add github https://github.com/sohamparate/stung.git
gh repo set-default sohamparate/stung
```

### 2. Repo settings (squash-only + auto-delete branches)

Settings → General → Pull Requests:

- Allow **Squash merging** only (uncheck merge commits and rebase).
- Enable **Automatically delete head branches**.

Or via `gh` after auth:

```bash
gh api -X PATCH repos/sohamparate/stung \
  -f allow_squash_merge=true \
  -f allow_merge_commit=false \
  -f allow_rebase_merge=false \
  -f delete_branch_on_merge=true
```

### 3. Branch ruleset on `main` (the hard gate)

Settings → Rules → Rulesets → **New branch ruleset**:

- Target: `main` (include `refs/heads/main`), enforcement **Active**.
- **Require a pull request before merging** — set required approvals to **0** (you cannot approve your own PR; the review panel is agent-side and recorded on the PR). *(If you add a second maintainer, raise this to 1.)*
- **Require status checks to pass** — add `ci` and `pr-policy`. Leave "Require branches to be up to date" off (the loop handles behind/conflict updates and re-reviews the new head).
- **Block force pushes** and **Restrict deletions**.
- Do not grant bypass to anyone for the merge step; use your admin access only to edit the ruleset.

This is what makes the workflow non-optional: no PR can merge without green CI and a closing issue reference, regardless of what the agent does.

### 4. Verify

- `gh pr checks <PR>` shows `ci` and `pr-policy`.
- A PR whose body lacks `Closes #N` fails `pr-policy`.
- A red `ci` blocks the merge.

## Why this is followed every time (and where it is not)

**Hard guarantees (GitHub-side):**

- `main` cannot be pushed to or merged without a PR passing `ci` + `pr-policy`; force pushes and branch deletion are blocked.
- `ci` runs `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm build`.
- The repo is public: secrets stay in `.env` (ignored), Fly secrets, or `gh`'s credential store.

**Strong, but advisory (DSH-side):**

- `AGENTS.md` is auto-loaded into every Session in this workspace (including worktree Sessions, because it is committed). It contains the trigger and the non-negotiables.
- `.agents/skills/issue-loop/SKILL.md` is auto-discovered from `<projectRoot>/.agents/skills` and loaded on trigger; no restart needed.
- The trigger phrase is unambiguous and the skill is explicit, so the intended path is the path of least resistance.

**Limits:** prompt-level instructions are not a formal state machine. A different model, a Session started outside this workspace, plan mode, or a read-only permission preset can change behavior. The preflight stops and asks in those cases; CI/rulesets remain the hard boundary. If you later want deterministic enforcement — a `/issue <N>` command, automatic worktree creation, recorded reviewer verdicts, or a merge gate that refuses without 3 approvals — that is the point at which a small local DSH plugin (hooks + custom tools) becomes worth building. Nothing in the current loop requires one.

## Adjusting the loop

Edit `.agents/skills/issue-loop/SKILL.md` (it is committed, human-reviewed, and not changed by issue PRs):

- **Reviewers**: default 3 for code, 2 for docs-only; change the lenses or count in section 5.
- **Rounds**: default max 3; change in section 6.
- **Merge gate**: default auto-merge on unanimous approval + green checks; add "always ask the human before merging" to section 8 if you prefer a human merge click every time.
- **Trigger phrases**: edit the first section of `AGENTS.md`.

## Troubleshooting

- **"gh: command not found" / not authenticated** → `brew install gh`, `gh auth login`.
- **"session is read-only"** → switch the permission preset (`/permission` → workspace-write or Auto); worktree creation, commits, and pushes need write access.
- **No `ci` checks appear on the PR** → check the Actions tab; the workflow runs on `pull_request` and `push` to `main`. If Actions are disabled on the repo, enable them.
- **`pr-policy` fails** → add `Closes #<N>` to the PR body; the check re-runs on body edits.
- **Merge blocked (`BLOCKED` / `BEHIND`)** → read `mergeStateStatus`; the skill updates the branch and re-reviews the new head. Never use `--admin`.
- **Worktree left behind** → archive the Session; archive cleanup removes the clean, unmerged-free worktree and keeps the branch until GitHub deletes it. "Keep worktrees when archiving" can be toggled on the Plugins page if you want to retain it.
- **Further reading**: the full runbook in [`.agents/skills/issue-loop/SKILL.md`](../.agents/skills/issue-loop/SKILL.md); the trigger/guardrails in [`AGENTS.md`](../AGENTS.md).
