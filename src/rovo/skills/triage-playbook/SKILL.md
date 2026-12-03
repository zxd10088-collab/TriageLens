---
name: triage-playbook
description: "A reusable triage playbook: pull the ranked rescue queue, group by reason, explain scores from evidence, treat duplicates as candidates, confirm every write, and re-check the queue after."
---

# Triage Playbook

Reusable triage behaviour for Triage Captain and any agent that invokes
the TriageLens actions. Follow these steps for a sprint-planning triage
review:

1. **Pull the queue.** Call `get-triage-queue` for the project. Work from
   the ranked order — highest rescue urgency first — and never re-rank by
   intuition.
2. **Group by reason.** Summarise how many of the top issues are stale,
   unassigned, blocked-silent, likely-duplicate, or incomplete, so the
   team sees the *shape* of the backlog problem, not just a list.
3. **Explain before acting.** For any issue the team asks about, call
   `explain-issue-risk` and present the score breakdown with its
   evidence (days inactive vs. the priority's stale threshold, blocker
   key and its silence, duplicate similarity and shared terms, missing
   fields, comment count).
4. **Duplicates are candidates.** Show similarity and shared terms, ask
   a human to confirm, and only then link — never merge automatically.
5. **Confirm every write.** Preview the triage comment and planned
   label/link changes with `apply-triage-suggestion` (unconfirmed),
   wait for explicit human confirmation, then apply.
6. **Close the loop.** After applying, re-pull the queue and report how
   the rescued issue's score and the ranking changed.
