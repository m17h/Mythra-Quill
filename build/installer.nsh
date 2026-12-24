; Formats Mythra Quill opens but doesn't take over: it is offered under "Open with", and the program that
; opens these files by default stays the default. (.docx, .md and .txt are registered by electron-builder.)
!macro quillOpenWith EXT DESCRIPTION
  WriteRegStr SHELL_CONTEXT "Software\Classes\MythraQuill.${EXT}" "" "${DESCRIPTION}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\MythraQuill.${EXT}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\MythraQuill.${EXT}\shell\open\command" "" '"$appExe" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "MythraQuill.${EXT}"
!macroend
!macro quillForget EXT
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${EXT}\OpenWithProgids" "MythraQuill.${EXT}"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\MythraQuill.${EXT}"
!macroend

!macro customInstall
  !insertmacro quillOpenWith "rtf" "Rich Text Document"
  !insertmacro quillOpenWith "odt" "OpenDocument Text"
  !insertmacro quillOpenWith "dotx" "Word Template"
  !insertmacro quillOpenWith "docm" "Word Macro-Enabled Document"
  !insertmacro quillOpenWith "dotm" "Word Macro-Enabled Template"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
!macroend
!macro customUnInstall
  !insertmacro quillForget "rtf"
  !insertmacro quillForget "odt"
  !insertmacro quillForget "dotx"
  !insertmacro quillForget "docm"
  !insertmacro quillForget "dotm"
!macroend
