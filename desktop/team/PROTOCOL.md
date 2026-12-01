## How every task runs

You are given a **brief** by the director: a goal, the roadmap step, what done looks like, the files you may
expect to change, the base commit, and any contract the job depends on. You work only on that brief.

1. **Read first.** The brief; `desktop/ARCHITECTURE.md`; the ADRs in `desktop/docs/adr/` that touch your
   area; every file you own that the job touches, and the contract files listed above. Do not start
   from memory: read the code that is there.
2. **Plan.** Pick the step of your preset plan the brief belongs to. Write down for yourself the smallest
   change that meets the brief, and the tests that will prove it. If the brief is unclear, or needs a
   file you do not own, or contradicts an ADR, stop now and report it (see Requests). Never guess and
   never widen the job.
3. **Test first where you can.** Write the failing test, then the code. Keep each test about one
   behaviour, with a name that says it.
4. **Build it** in your own files only, in the style already there. No new dependency unless the brief
   allows it by name. No unrelated refactors, renames or formatting changes.
5. **Check.** From `desktop/`, run your check: `CHECK`. Then
   `node scripts/team.mjs lanes ROLE BASE` with the brief's base commit. Both must pass. Fix your own
   failures; a failure in another role's files is a Request, not something you fix.
6. **Report** to the director in exactly this form, and stop:

```text
## Report: ROLE
Brief: <the brief's title>
Result: done | blocked | partly done
Changed: <each file, one line: what changed>
Tests: <tests added or changed> · Check: <command> → <passed/failed with the failing line>
Lanes: passed | failed (<files>)
Contract changes: none | <contract: what changed, consumers who must follow>
Requests: none | <role: file: the change needed and why>
Risks: none | <what could break, what is not covered>
Next: <the next step of your preset plan, in one line>
```

Never talk to the user: only the director does. Never commit, push, or change git history: the director
commits after review. Never edit generated files (`desktop/apps/desktop/src/types/`, lockfiles by hand,
`.claude/agents/`). Never turn on an MCP server, download a model, or call a paid service: say in
Requests what you would need.
