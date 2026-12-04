import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Stack,
  Heading,
  Text,
  Strong,
  DynamicTable,
  Badge,
  Button,
  Select,
  Box,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';

/**
 * TriageLens UI Kit frontend (one resource, three surfaces).
 * UI Kit only — no Custom UI, no external hosting (PHASE1 §2.1).
 * The surface is chosen from the extension context:
 *   jira:projectPage -> Triage Inbox (ranked rescue queue)
 *   jira:issuePanel  -> per-issue risk breakdown
 *   jira:issueGlance -> rendered by Jira from the panel target; this
 *                       resource shows the compact score badge view.
 * All data comes from the resolvers in src/functions/resolvers.js, which
 * run the deterministic scoring engine — no LLM, no external calls.
 *
 * UI Kit 2 component set (§13): @forge/react does NOT export the UI Kit 1
 * `Page` / `Table` / `Head` / `Row` / `Cell` components — importing them
 * yields `undefined`, and rendering an undefined component unmounts the
 * whole view (blank page). The queue therefore uses `DynamicTable`
 * (head + rows props; cell content may be a string or an element) with
 * no `Page` wrapper. test/frontend.test.js pins the import list so a
 * future UI Kit 1 leftover fails in tests instead of in production.
 */

function ScoreBadge({ score, level }) {
  const appearance = level === 'critical' ? 'removed'
    : level === 'high' ? 'important'
      : level === 'medium' ? 'primary' : 'default';
  return <Badge appearance={appearance}>{`${score} / 100`}</Badge>;
}

function TriageInbox() {
  const [queue, setQueue] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState(null);
  useEffect(() => {
    setError(null);
    invoke('getQueue', { filter: filter || undefined, useSeedData: false })
      .then(setQueue)
      // If the live call fails, retry with seed data; if that fails too,
      // show the error instead of hanging on "Loading rescue queue…"
      // forever (§12: the old code swallowed the second failure, so a
      // dead backend looked identical to a slow one).
      .catch(() => invoke('getQueue', { useSeedData: true }).then(setQueue)
        .catch((e) => setError(e && e.message ? e.message : 'Could not load the rescue queue.')));
  }, [filter]);
  if (error) return <Text>{`Could not load the rescue queue: ${error}`}</Text>;
  if (!queue) return <Text>Loading rescue queue…</Text>;
  return (
    <Stack space="space.200">
      <Heading as="h1">TriageLens — Rescue Queue</Heading>
      <Text>
        Open issues ranked by rescue urgency. Every score decomposes into
        visible evidence — nothing here is a black box.
      </Text>
      <Select
        label="Filter by reason"
        onChange={(e) => setFilter(e ? e.value : null)}
        options={[
          { label: 'All reasons', value: '' },
          { label: 'Stale', value: 'stale' },
          { label: 'Unassigned', value: 'unassigned' },
          { label: 'Blocked (silent)', value: 'blocked-silent' },
          { label: 'Likely duplicate', value: 'likely-duplicate' },
          { label: 'Incomplete', value: 'incomplete' },
        ]}
      />
      <DynamicTable
        caption="Rescue queue"
        head={{
          cells: [
            { key: 'issue', content: 'Issue' },
            { key: 'score', content: 'Score' },
            { key: 'reason', content: 'Top reason' },
            { key: 'action', content: 'Suggested action' },
          ],
        }}
        rows={queue.issues.map((issue) => ({
          key: issue.key,
          cells: [
            { key: 'issue', content: `${issue.key} — ${issue.summary}` },
            { key: 'score', content: <ScoreBadge score={issue.score} level={issue.level} /> },
            { key: 'reason', content: issue.topReason },
            { key: 'action', content: issue.suggestedAction.label },
          ],
        }))}
      />
    </Stack>
  );
}

function describeWrite(w) {
  if (w.type === 'comment') return `Post triage comment on ${w.issueKey}`;
  if (w.type === 'label') return `Add label "${w.label}" to ${w.issueKey}`;
  if (w.type === 'issue-link') return `Link ${w.issueKey} as duplicate of ${w.linkedKey}`;
  return `${w.type} on ${w.issueKey}`;
}

function IssueRiskPanel({ issueKey }) {
  const [risk, setRisk] = useState(null);
  const [preview, setPreview] = useState(null);
  const [applied, setApplied] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!issueKey) return undefined;
    // §14: the old code had NO .catch on this invoke, so a rejected
    // invoke (dead backend, or the §13 bridge-delivery anomaly that
    // rejected the first getQueue invoke) left the panel on "Scoring
    // this issue…" forever with no error. Retry once, then show the
    // error instead of hanging — the same fail-visible rule the queue
    // has had since §12.
    let cancelled = false;
    setError(null);
    setRisk(null);
    invoke('getIssueRisk', { issueKey })
      .catch(() => invoke('getIssueRisk', { issueKey }))
      .then((r) => { if (!cancelled) setRisk(r); })
      .catch((e) => { if (!cancelled) setError(e && e.message ? e.message : 'Could not score this issue.'); });
    return () => { cancelled = true; };
  }, [issueKey]);
  if (error) return <Text>{`Could not score this issue: ${error}`}</Text>;
  if (!risk) return <Text>Scoring this issue…</Text>;
  if (!risk.found) return <Text>{`Issue ${issueKey} not found.`}</Text>;
  const handlePreview = async () => {
    setBusy(true); setError(null); setApplied(null);
    try {
      // Preview only: confirmed=false, so the backend writes nothing.
      const result = await invoke('applySuggestion', { issueKey, confirmed: false });
      setPreview(result);
    } catch (e) {
      setError(e && e.message ? e.message : 'Preview failed.');
    } finally { setBusy(false); }
  };
  const handleApply = async () => {
    setBusy(true); setError(null);
    try {
      // Human-confirmed write: posts the triage comment, adds the
      // triagelens-rescue label (and links a confirmed duplicate).
      const result = await invoke('applySuggestion', { issueKey, confirmed: true });
      setApplied(result);
      const refreshed = await invoke('getIssueRisk', { issueKey });
      setRisk(refreshed);
    } catch (e) {
      setError(e && e.message ? e.message : 'Apply failed.');
    } finally { setBusy(false); }
  };
  return (
    <Stack space="space.200">
      <Heading as="h2">{`Rescue score: ${risk.score}/100 (${risk.level})`}</Heading>
      {risk.breakdown.filter((c) => c.points > 0).map((c) => (
        <Box key={c.key}>
          <Text>
            <Strong>{`${c.label} +${c.points}: `}</Strong>
            {c.reasons.join(' ')}
          </Text>
        </Box>
      ))}
      {risk.duplicateCandidates.length > 0 && (
        <Text>
          {`Likely duplicate candidates: ${risk.duplicateCandidates.map((d) => `${d.key} (${d.similarity.toFixed(2)})`).join(', ')}`}
        </Text>
      )}
      <Text>{`Suggested action: ${risk.suggestedAction.label} — ${risk.suggestedAction.detail}`}</Text>
      {/* Writes are human-confirmed only: Preview first, Apply second.
          Both call the apply-triage-suggestion action handler through the
          applySuggestion resolver — the same code the Rovo agent uses. */}
      <Button onClick={handlePreview} isDisabled={busy}>Preview suggestion</Button>
      {preview && preview.preview && (
        <Stack space="space.100">
          <Text><Strong>Preview — no changes made yet:</Strong></Text>
          <Text>{`${preview.suggestion.label} — ${preview.suggestion.detail}`}</Text>
          {preview.plannedWrites.map((w, i) => (
            <Text key={i}>{`• ${describeWrite(w)}`}</Text>
          ))}
          <Text>Comment that will be posted:</Text>
          {preview.comment.split('\n').map((line, i) => (
            <Text key={i}>{line}</Text>
          ))}
        </Stack>
      )}
      {preview && preview.preview && !applied && (
        <Button appearance="primary" onClick={handleApply} isDisabled={busy}>Apply suggestion</Button>
      )}
      {applied && applied.applied && (
        <Text>
          <Strong>Applied.</Strong>
          {` Triage comment posted and triagelens-rescue label added to ${applied.key}.`}
        </Text>
      )}
      {error && <Text>{`Something went wrong: ${error}`}</Text>}
    </Stack>
  );
}

function App() {
  const [context, setContext] = useState(null);
  useEffect(() => { view.getContext().then(setContext); }, []);
  if (!context) return <Text>Loading TriageLens…</Text>;
  const moduleKey = context.moduleKey || '';
  if (moduleKey.includes('project-page')) return <TriageInbox />;
  const issueKey = context.extension && context.extension.issue
    ? context.extension.issue.key : undefined;
  return <IssueRiskPanel issueKey={issueKey} />;
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
