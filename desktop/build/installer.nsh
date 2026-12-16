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

# The pinned builder's stock makensis has no LogSet support. Emit bounded
# stage records only in the E2E process's private TEMP. Never log arguments.
!include LogicLib.nsh
!macro openTvStage stage
  Push $0
  Push $1
  ReadEnvStr $0 "OPENTV_NSIS_DIAGNOSTICS"
  ${If} $0 == "1"
    GetTempFileName $0 "$TEMP"
    FileOpen $1 "$0" w
    FileWrite $1 "${stage}"
    FileClose $1
    Rename "$0" "$0.opentv-stage"
  ${EndIf}
  Pop $1
  Pop $0
  ClearErrors
!macroend

!macro customInit
  !insertmacro openTvStage "install-init"
!macroend
!macro customUnInit
  !insertmacro openTvStage "uninstall-init"
!macroend
!ifdef BUILD_UNINSTALLER
  Function un.onUninstSuccess
    !insertmacro openTvStage "uninstalled"
  FunctionEnd
!else
  Function .onInstSuccess
    !insertmacro openTvStage "installed"
  FunctionEnd
!endif

# Notification Center can launch the installed app after the banner expires.
# Keep the URI after the switch terminator and quote both paths independently.
!define UPDATE_PROTOCOL_KEY "Software\Classes\opentv-update"
!macro customInstall
  WriteRegStr SHELL_CONTEXT "${UPDATE_PROTOCOL_KEY}" "" "URL:OpenDesign TV Update"
  WriteRegStr SHELL_CONTEXT "${UPDATE_PROTOCOL_KEY}" "URL Protocol" ""
  WriteRegStr SHELL_CONTEXT "${UPDATE_PROTOCOL_KEY}\shell\open\command" "" '"$appExe" -- "%1"'
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

# electron-builder invokes the old uninstaller during upgrades too.
!macro customUnInstall
  ${IfNot} ${isUpdated}
    Push $0
    ReadRegStr $0 SHELL_CONTEXT "${UPDATE_PROTOCOL_KEY}\shell\open\command" ""
    ${If} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'
      DeleteRegKey SHELL_CONTEXT "${UPDATE_PROTOCOL_KEY}"
    ${EndIf}
    ClearErrors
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
