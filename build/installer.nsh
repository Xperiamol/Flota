; Keep an existing Windows taskbar pin valid after an upgrade.
; Do not create a new pin: only repair the shortcut when the user already has one.
!macro customInstall
  ${If} ${FileExists} "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk"
    CreateShortCut "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk" "${APP_ID}"
    System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  ${EndIf}
!macroend

; The uninstaller removes the whole install directory, so never install into a
; folder that already holds someone else's files (e.g. D:\Flota-documents).
; Runs between the directory page and the file copy; it shows no page itself.
!macro customPageAfterChangeDir
  !include FileFunc.nsh
  Page custom FlotaUseOwnFolder
  Function FlotaUseOwnFolder
    ${Do}
      ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        ${ExitDo}
      ${EndIf}
      ; 1 = exists and is not empty
      ${DirState} "$INSTDIR" $0
      ${If} $0 != 1
        ${ExitDo}
      ${EndIf}
      StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
    ${Loop}
    Abort
  FunctionEnd
!macroend
