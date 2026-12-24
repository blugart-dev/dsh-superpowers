# DeepSeek Harness tool mapping

Skills describe actions. On DeepSeek Harness (DSH) they map to these tools.

| Action | DSH |
|---|---|
| Invoke a skill | `skill` with `{"name": "<name>"}`. A skill written as `superpowers:<name>` is loaded by its bare name: drop the `superpowers:` prefix (`skill {"name": "test-driven-development"}`). |
| Read / create / edit a file | `read` / `write` / `edit`; `apply_patch`, if your session lists it, for one change across several files |
| Find files / search contents | `glob` / `grep` |
| Run a shell command | the shell tool: `pwsh` on Windows (native `C:\...` paths, `$env:NAME`); on macOS and Linux, the shell tool your session lists |
| Run a long-lived command (a server, a watcher) | start it as a managed job instead of a blocking call; read it with `job_output`, stop it with `job_kill` |
| Create / update todos | `todo_write`. Each call replaces the whole list, so send every item, not only the changed ones. |
| Ask your human partner | `ask_user_question`. If your session does not list it, ask in your reply and end the turn. |
| Dispatch a subagent | `subagent` (fresh context: pass everything it needs) or `subagent_fork` (inherits this conversation's completed turns). It runs in the background; you are notified when it finishes, and its final report is the result. Stop a running one with `interrupt_agent`, if your session lists it. |
| Fetch a URL / search the web | `web_fetch` / `web_search` |
| Leave plan mode | `exit_plan_mode` |

## Subagents

- DSH has no subagent types. Where a skill names one, such as
  `Subagent (general-purpose):` or a code-reviewer, write that role and its
  instructions into the `subagent` prompt.
- Dispatch independent subagents in the same message; they run concurrently.
  Agents that write the same checkout are not independent: run one implementer
  at a time there, and overlap only read-only work such as a review of a
  committed diff.
- Delegation depth is 1 by default and enforced: a subagent cannot dispatch its
  own subagents (it fails with "subagent depth 2 exceeds maxDepth 1"). Say so in
  implementer and reviewer briefs.
- Choosing a subagent's model needs DSH's subagent model selection setting,
  which is off by default. When it is on, `subagent` takes `provider` and `model`
  and `list_subagent_models` lists the allowed routes. When it is off, every
  subagent runs on this session's model; say so rather than claiming a model tier.
- Hand artifacts over as files. Text pasted into a dispatch prompt stays in your
  context for the rest of the session.
- A subagent's report is a claim. Verify it by reading what it changed.
- Resume a subagent with `send_message`, addressed by the name or id its
  dispatch returned. This also works on a finished subagent, which keeps its
  context: use it where a skill resumes the implementer for a fix round. If the
  message is rejected, dispatch a fresh subagent with the brief, its previous
  report and the findings as files.
- When idle, wait with `wait_agent` and `timeout_ms` of 300000 to 600000; the
  default is only 30 seconds. Between waits, check `list_agents`.
- Do not let several agents amend or rebase a shared branch. Each one commits
  new commits only; rewriting history is the controller's call.

## Running bundled scripts

Skills run their helpers as `bash scripts/<name>` or `node <file>`. On macOS and
Linux, run them as written. On Windows the shell tool is `pwsh`, and a bare `bash`
can resolve to WSL; use Git for Windows' bash by absolute path. Take `bin\bash.exe`,
not `usr\bin\bash.exe`: started from `pwsh`, the latter has no `/usr/bin` on its
PATH, so scripts fail with `basename: command not found`.

```powershell
$bash = Join-Path (Split-Path (Split-Path (Split-Path (git --exec-path)))) 'bin\bash.exe'
& $bash <skill directory>/scripts/<name> <args>
```

`git --exec-path` finds Git's root whichever `git.exe` is first on PATH.

**Inside DSH's sandbox (workspace-write), Git Bash cannot start.** It fails with
`fatal error - NtCreateDirectoryObject(...): 0xC0000022`, whichever bash.exe
you pick. Don't try other bash paths. Do the script's work directly in PowerShell
and say so, or ask your human partner to run it outside the sandbox.

- Call a script by its absolute path, with the working tree you are executing in
  as the current directory. Do not copy it: some call sibling scripts.
- The brainstorming server runs in the foreground under Git Bash. Start it as a
  managed job and take the URL from the `server-started` JSON line it prints.
- `render-graphs.js` needs Graphviz's `dot`. Check `dot -V` before offering to
  render; without it, keep diagrams inline as DOT code blocks.
- If no bash is available, do the script's work directly and say so.

## Worktrees

- `enter_worktree` and `exit_worktree` are DSH's native worktree tools. They come
  with an optional bundle; if your session does not list them, use the
  `git worktree` fallback. `enter_worktree` branches from local HEAD and moves the
  session into `.agents/worktrees/<name>`. The host owns that directory: leave it
  in place when finishing.
- On Windows the sandbox denies `git add` and `git commit` once the session has
  moved into a linked worktree. Report it and ask. Commits to a `.worktrees/<name>`
  worktree work while the session stays at the repository root.

## Windows shell differences

- `&&` and `||` do not parse in Windows PowerShell 5.1. Run the commands one at a
  time and check `$LASTEXITCODE` before the next.
- Before removing a worktree, the skills list leftover work with `find ... || true`.
  In PowerShell, from the top of the worktree:
  `Get-ChildItem -Force -Directory .superpowers/sdd, .superpowers/brainstorm -ErrorAction SilentlyContinue`
  A parse error is not an empty result: remove nothing until this has run cleanly.
- Bash snippets that illustrate a technique: apply the technique in PowerShell
  rather than pasting POSIX syntax.
- Git prints forward-slash paths. Compare `(Resolve-Path (git rev-parse --git-dir)).Path`
  with `(Resolve-Path (git rev-parse --git-common-dir)).Path`, not raw strings.
- Word count without `wc -w`:
  ``(Get-Content FILE -Raw).Split(' ', "`n", "`t").Where({$_ -ne ''}).Count``

## Evidence on DSH

- A failing command shows `[exit code: N]` in its output and is not marked as a
  tool error. Read the exit code; plausible-looking output is not success.
- Long output is truncated to its tail and the full output is saved to a file
  named in the result. Read that file when your claim depends on all of it.
- `[sandbox: file access denied ...]` is a policy boundary, not a bug in the code.
  Report it and ask; never work around it.
- A test runner that starts child processes fails inside the sandbox with
  `spawn EPERM`, because the sandbox blocks their pipes. The code is not at
  fault. Run the suite in-process before asking for full access:
  `node --test --test-isolation=none <files>` (Node 22:
  `--experimental-test-isolation=none`), or run a test file with plain `node`.
  Keep the project's test script unchanged unless your human partner agrees.
- Shell network access may fail while `web_fetch` works.

## Skills on DSH

- These skills come from the `dsh-superpowers` bundle. A skill with the same name
  in a project's `.dsh/skills/` or in `~/.dsh/skills/` takes precedence.
- A skill is `<root>/<name>/SKILL.md` (or a flat `<root>/<name>.md`), one level
  deep; nested skills are not discovered.
- This bootstrap is part of your system prompt in every session and survives
  compaction. Subagents do not receive it.
