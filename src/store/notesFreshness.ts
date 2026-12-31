export const shouldSkipReload = ({ ifChanged, hasOptions, loadedRevision, currentRevision, noteCount }: {
  ifChanged?: boolean
  hasOptions?: boolean
  loadedRevision?: number | null
  currentRevision?: number | null
  noteCount: number
}) => (
    Boolean(
        ifChanged &&
        !hasOptions &&
        Number.isInteger(loadedRevision) &&
        Number.isInteger(currentRevision) &&
        loadedRevision === currentRevision &&
        noteCount > 0
    )
)
