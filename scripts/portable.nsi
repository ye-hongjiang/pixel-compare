; Build in a staging directory containing the complete PixelCompare folder.
Target amd64-unicode
Name "Pixel Compare"
OutFile "${OUTPUT_NAME}"
Icon "app.ico"
RequestExecutionLevel user
SilentInstall silent
AutoCloseWindow true
CRCCheck force
SetCompressor /FINAL zlib
SetDatablockOptimize off
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "Pixel Compare"
VIAddVersionKey "FileDescription" "Pixel Compare Portable"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "LegalCopyright" "See Help > Licenses"

Section
  ; NSIS creates a private per-launch folder and removes it on exit.
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\PixelCompare"
  File /r "PixelCompare\*.*"
  ClearErrors
  ExecWait '"$OUTDIR\PixelCompare.exe"' $0
  IfErrors failed
  SetOutPath "$TEMP"
  SetErrorLevel $0
  Quit
failed:
  MessageBox MB_ICONSTOP "Pixel Compare could not start. Check free disk space and permission to run applications from the temporary folder."
  SetErrorLevel 1
SectionEnd
