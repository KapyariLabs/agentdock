Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
hubDir = fso.GetParentFolderName(WScript.ScriptFullName)

' Ensure hub daemon is running silently in background
sh.Run "node """ & hubDir & "\server.mjs""", 0, False
WScript.Sleep 600
sh.Run "http://127.0.0.1:17440/", 1, False
