# How we hosted it

The relay runs on Fly.io as a single always-on Machine, with no HTTP service or public port. The process connects outbound to Discord, polls the Wolvesville API, and stores its cursor at `/app/data/cursor.json` on a Fly Volume.

The deployment uses [Dockerfile](Dockerfile), [.dockerignore](.dockerignore), and [fly.toml](fly.toml). Fly builds the image from the Dockerfile and runs one 256 MB `shared-cpu-1x` Machine in `iad` with an `always` restart policy. Secrets are provided through Fly, not baked into the image.

1. Install and authenticate the Fly CLI:

   ```bash
   brew install flyctl
   fly auth login
   ```

2. Create the app and its persistent volume:

   ```bash
   fly apps create stung-wolvesville-relay
   fly volumes create relay_data -a stung-wolvesville-relay -r iad -s 1 --yes
   ```

   The app name must be globally unique. If it is unavailable, choose another name, update `app` in [fly.toml](fly.toml), and use that name in the remaining commands. The volume must be in the same region as `primary_region`.

3. Import the local `.env` values as Fly secrets:

   ```bash
   grep -v '^STATE_FILE=' .env | fly secrets import -a stung-wolvesville-relay
   ```

   `STATE_FILE` is excluded because [fly.toml](fly.toml) sets it to `/app/data/cursor.json` to match the volume mount. Keep `.env` out of Git.

4. Deploy a single Machine:

   ```bash
   fly deploy -a stung-wolvesville-relay --ha=false
   ```

   `--ha=false` matters because the volume can attach to only one Machine, and two relay instances would duplicate messages.

5. Verify the deployment:

   ```bash
   fly status -a stung-wolvesville-relay
   fly machines list -a stung-wolvesville-relay
   fly logs -a stung-wolvesville-relay
   ```

   The logs should show the Discord connection, poll interval, and cursor path. On a fresh volume, the relay starts from the current time and does not replay old messages.

To deploy an update, run `fly deploy -a stung-wolvesville-relay --ha=false` again. Fly replaces the Machine and reattaches the volume.

## Working on issues

Day-to-day work on GitHub issues runs through an agent-driven loop: worktree branch, implementation agents, draft PR that closes the issue, an independent review panel, fix/re-review rounds, and squash merge on consensus. See [docs/issue-workflow.md](docs/issue-workflow.md) for setup (GitHub CLI, squash-only merge settings, `main` ruleset) and the trigger phrase, and [AGENTS.md](AGENTS.md) for the rules every Session in this workspace loads.
