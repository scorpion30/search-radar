# Registers the Windows task that refreshes the "🏆 أقوى المشاريع" tab every day at 9:30 AM
# (or as soon as the PC is on, if it was off at 9:30). Run once:  powershell -ExecutionPolicy Bypass -File D:\MyBusiness\Search-Radar\tools\install-daily-task.ps1
$node = (Get-Command node).Source
$act = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -Command `"& '$node' 'D:\MyBusiness\Search-Radar\tools\daily-ideas.mjs' 8`"" -WorkingDirectory "D:\MyBusiness\Search-Radar"
$trg = New-ScheduledTaskTrigger -Daily -At 9:30am
$set = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "Search Radar daily ideas" -Action $act -Trigger $trg -Settings $set -Force `
  -Description "Collects what people write, local AI finds problems, saves data/ideas/latest.json for scorpion30.github.io/search-radar" | Select-Object TaskName, State
Write-Host "Done. Log: D:\MyBusiness\Search-Radar\_logs\daily-ideas.log"
