// Replaced by the deploy workflow with the real build; "dev" when run locally.
export const BUILD = { sha: 'dev', run: 0, date: '' };

/** "Build 14 · a1b2c3d · Dec 3, 5:21 AM" (date in the viewer's time zone). */
export function describeBuild(b = BUILD) {
  if (b.sha === 'dev') return 'Development build';
  const when = b.date ? new Date(b.date) : null;
  const date =
    when && !Number.isNaN(when.getTime())
      ? when.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      : '';
  return [`Build ${b.run}`, b.sha, date].filter(Boolean).join(' · ');
}

/** True when the deployed version (from version.json) differs from this one. */
export function isNewer(remote, b = BUILD) {
  return !!remote && b.sha !== 'dev' && typeof remote.sha === 'string' && remote.sha !== b.sha && (remote.run ?? 0) >= b.run;
}
