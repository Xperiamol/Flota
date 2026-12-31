export const shouldSkipReload = ({ ifChanged, hasOptions, loadedRevision, currentRevision, noteCount }) => (
    Boolean(
        ifChanged &&
        !hasOptions &&
        Number.isInteger(loadedRevision) &&
        Number.isInteger(currentRevision) &&
        loadedRevision === currentRevision &&
        noteCount > 0
    )
)
