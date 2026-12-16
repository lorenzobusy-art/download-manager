; Alla disinstallazione si toglie l'associazione ai link magnet, ma solo se è ancora la nostra.
!macro customUnInstall
  ReadRegStr $0 HKCU "Software\Classes\magnet\shell\open\command" ""
  StrCpy $1 '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  StrCmp $0 $1 0 +2
    DeleteRegKey HKCU "Software\Classes\magnet"
!macroend
