Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\Users\Danie\Desktop\Travel Planner"
WshShell.Run "node ""C:\Users\Danie\Desktop\Travel Planner\desktop\launcher.mjs""", 0, False
