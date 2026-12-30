export function moduleError(v3, kind) {
  const issues = v3.lastIssues || []
  if (issues.length === 0 || issues.some(issue => issue.level === 'error' && issue.kind === kind)) {
    return v3.lastError || null
  }
  return null
}
