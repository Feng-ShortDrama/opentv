# The assisted installer appends APP_FILENAME to a selected directory.
# An earlier silent /D install can have any name. Keep its recorded path
# when the user accepts it, and use the normal guard for new destinations.
!macro customPageAfterChangeDir
  !define /redef MUI_PAGE_CUSTOMFUNCTION_PRE preserveInstallLocation
  Function preserveInstallLocation
    ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $0 == ""
    ${OrIf} $0 != $INSTDIR
      Call instFilesPre
    ${EndIf}
  FunctionEnd
!macroend

# electron-builder invokes the old uninstaller during upgrades too.
!macro customUnInstall
  ${IfNot} ${isUpdated}
    Push $0
    System::Call 'kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
    nsExec::Exec /TIMEOUT=30000 '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\resources\app-server\server\mcp\cleanup-cli.mjs"'
    Pop $0
    System::Call 'kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
    ${If} $0 != "0"
      DetailPrint "Some local agent settings could not be restored."
    ${EndIf}
    Pop $0
  ${EndIf}
!macroend
