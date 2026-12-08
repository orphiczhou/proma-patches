# Restart pro: kill Proma-green + relaunch with full ISOLATED env.
Write-Output 'killing pro (Proma-green)...'
Stop-Process -Name Proma-green -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 4
$remain = @(Get-Process -Name Proma-green -ErrorAction SilentlyContinue)
Write-Output "remaining Proma-green: $($remain.Count)"
if($remain.Count -eq 0){
  $env:PROMA_INSTANCE_NAME = 'pro'
  $env:PROMA_INSTANCE_ISOLATED = '1'
  $env:PROMA_INDEPENDENT_PROFILE = '1'
  Start-Process -FilePath 'D:\Proma-dev\Proma-green.exe' -WorkingDirectory 'D:\Proma-dev'
  Write-Output 'LAUNCHED pro (ISOLATED=1)'
} else {
  Write-Output 'ABORT: kill incomplete, not relaunching'
}
