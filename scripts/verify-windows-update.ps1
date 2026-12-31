$ErrorActionPreference = 'Stop'
$new = (Get-Item dist-electron/*Setup*.exe | Select-Object -First 1).FullName
New-Item -ItemType Directory -Force old | Out-Null
gh release download v4.11.1 -R Xperiamol/Flota -p '*.exe' -D old --clobber
$old = (Get-Item old/*.exe | Select-Object -First 1).FullName
$dir = 'D:\Apps\Flota Custom'
$exe = Join-Path $dir 'Flota.exe'

# 前面的步骤启动过打包好的 Flota。静默安装时它还开着，安装程序会直接退出
Get-Process Flota -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "still running: $($_.Path)"; $_ | Stop-Process -Force }
while (Get-Process Flota -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 200 }

$setup = Start-Process $old -ArgumentList '/S', "/D=$dir" -Wait -PassThru
if (-not (Test-Path $exe)) { throw "Old version was not installed in $dir (exit code $($setup.ExitCode))" }
Write-Host "installed: $((Get-Item $exe).VersionInfo.ProductVersion)"

# 参数从应用代码里取，测的就是实际用的那一组
$installArgs = node -p "require('./electron/services/update/installUpdate.js').WINDOWS_ARGS.join(' ')"
Write-Host "updating with: $installArgs"
$setup = Start-Process $new -ArgumentList $installArgs -Wait -PassThru
Write-Host "installer exit code: $($setup.ExitCode)"

$expected = node -p "require('./package.json').version"
$actual = (Get-Item $exe).VersionInfo.ProductVersion
Write-Host "updated: $actual"
if (-not $actual.StartsWith($expected)) { throw "Expected $expected in $dir, found $actual" }
$running = $null
foreach ($i in 1..30) {
  $running = Get-Process Flota -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
  if ($running) { break }
  Start-Sleep 1
}
if (-not $running) { throw 'Flota did not reopen after the update' }
Write-Host 'reopened after update'
$running | Stop-Process -Force
