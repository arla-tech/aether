Name "Aether Portable 1.0.000"
OutFile "release/Aether-1.0.000-portable.exe"
Icon "../desktop/app/icon.ico"
RequestExecutionLevel user
SilentInstall silent
AutoCloseWindow true
SetCompressor /SOLID lzma

Section "Run"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\app"
  File "build/Aether.exe"
  File "build/WebView2Loader.dll"
  File "../desktop/app/icon.ico"
  SetOutPath "$PLUGINSDIR\app\www"
  File /r "build/www/*.*"
  SetOutPath "$PLUGINSDIR\app"
  ExecWait '"$PLUGINSDIR\app\Aether.exe"'
SectionEnd
