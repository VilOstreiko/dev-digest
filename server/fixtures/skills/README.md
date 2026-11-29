# Skill import fixtures

`flaky-test-gate.zip` is a skill archive for walking the import path end to end.
It is built from the `flaky-test-gate/` folder next to it:

```
flaky-test-gate/
  SKILL.md                 # the skill: frontmatter + markdown body
  scripts/check-flaky.sh   # executable part — ignored on import, never run
```

`SKILL.md` also carries `allowed-tools: Bash` in its frontmatter. DevDigest skills
are text only, so the importer drops that field and shows a warning.

## Import it in the UI

1. Open **Skills Lab → Skills** and choose **Add Skill → Import from file**.
2. Pick `server/fixtures/skills/flaky-test-gate.zip`.
3. Check the preview: name `flaky-test-gate`, type `custom`, the rendered body,
   `scripts/check-flaky.sh` listed as ignored, and the warnings for the dropped
   `allowed-tools` field and the ignored executable.
4. Confirm. Nothing is saved before this step.
5. Open **Agents → Test Quality Reviewer → Skills**, attach `flaky-test-gate`, and
   place it where it should appear in the prompt.

## Rebuild the archive

```sh
cd server/fixtures/skills && rm -f flaky-test-gate.zip && zip -r -X flaky-test-gate.zip flaky-test-gate
```

## Trust

An imported skill is someone else's instructions placed in your agent's prompt.
Read the body in the preview before confirming, the same way you would review a
pull request.
