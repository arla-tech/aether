!include "MUI2.nsh"

Name "Aether 1.0.000"
OutFile "release/Aether-1.0.000-Installer.exe"
InstallDir "$LOCALAPPDATA\Programs\Aether"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ICON "../desktop/app/icon.ico"
!define MUI_UNICON "../desktop/app/icon.ico"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Russian"

Section "Install"
  SetOutPath "$INSTDIR"
  File "build/Aether.exe"
  File "build/WebView2Loader.dll"
  File "../desktop/app/icon.ico"
  SetOutPath "$INSTDIR\www"
  File /r "build/www/*.*"

  CreateShortcut "$DESKTOP\Aether.lnk" "$INSTDIR\Aether.exe" "" "$INSTDIR\icon.ico"
  CreateDirectory "$SMPROGRAMS\Aether"
  CreateShortcut "$SMPROGRAMS\Aether\Aether.lnk" "$INSTDIR\Aether.exe" "" "$INSTDIR\icon.ico"
  CreateShortcut "$SMPROGRAMS\Aether\Uninstall.lnk" "$INSTDIR\Uninstall.exe"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Aether" "DisplayName" "Aether"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Aether" "DisplayVersion" "1.0.000"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Aether" "Publisher" "ARLA TECH"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Aether" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Aether" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Aether" "UninstallString" "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\Aether.lnk"
  Delete "$SMPROGRAMS\Aether\Aether.lnk"
  Delete "$SMPROGRAMS\Aether\Uninstall.lnk"
  RMDir "$SMPROGRAMS\Aether"
  RMDir /r "$INSTDIR\www"
  Delete "$INSTDIR\Aether.exe"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Aether"
SectionEnd
