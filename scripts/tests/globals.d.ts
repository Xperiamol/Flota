import type {} from 'electron'

declare global {
  interface Window {
    acceptanceStorage: any
    approvalFlowSvg: any
    captureCapabilityPause: boolean
    checkEditableContextMenu: any
    checkEmbeddedWhiteboard: any
    checkHistoryLayout: any
    checkReducedRemoval: any
    checkWhiteboard: any
    checkWhiteboardToolbar: any
    debugSources: any
    demoMode: any
    generationGallerySvg: any
    getBoardContent: any
    legacyAcceptanceScene: any
    mountNoteDetailsDemo: any
    mountTodoDemo: any
    mountWhiteboard: any
    onboardingReady: boolean
    openMobileProperties: any
    rowActionsPreview: boolean
    runEditorTests: any
    runTodoTests: any
    showApprovalFlow: any
    showColorGallery: any
    showDarkWhiteboard: any
    showFeature: any
    showGenerationGallery: any
    showLegacyGallery: any
    testEditor: any
    testFilter: string
    testReady: boolean
    testStep: string
    todoTestResults: any
    toolbarCenterCheck: any
    toolbarShortcutCheck: any
    whiteboardPropWarnings: any
  }
}

declare module 'module' {
  let _load: any
}
