'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

// El instalador lo entrega electron-updater después de validar el SHA-512 del
// manifiesto. Un proceso independiente espera a que Electron libere sus archivos,
// instala en el mismo directorio y abre la aplicación, incluso en modo silencioso.
function buildInstallCommand({ installer, executable, logFile, pid }) {
  for (const file of [installer, executable, logFile]) {
    if (typeof file !== 'string' || !path.isAbsolute(file) || /[\r\n\0]/.test(file)) throw Error('Ruta de actualización inválida');
  }
  if (!/\.exe$/i.test(installer) || !/\.exe$/i.test(executable) || !Number.isSafeInteger(pid) || pid <= 0) throw Error('Instalador de Windows inválido');
  const payload = Buffer.from(JSON.stringify({ installer, executable, logFile, pid }), 'utf8').toString('base64');
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$c = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + payload + "')) | ConvertFrom-Json",
    "function Write-UpdateLog($message) { try { Add-Content -LiteralPath $c.logFile -Encoding UTF8 -Value ((Get-Date -Format o) + ' ' + $message) } catch {} }",
    "function Open-Studio { if (Test-Path -LiteralPath $c.executable) { Start-Process -FilePath $c.executable -WorkingDirectory ([IO.Path]::GetDirectoryName($c.executable)) | Out-Null } }",
    "try {",
    "  Write-UpdateLog 'Esperando el cierre de la versión anterior'",
    "  $old = Get-Process -Id ([int]$c.pid) -ErrorAction SilentlyContinue",
    "  if ($null -ne $old -and -not $old.WaitForExit(60000)) { throw 'La aplicación anterior no se cerró' }",
    "  Start-Sleep -Milliseconds 1200",
    "  $directory = [IO.Path]::GetDirectoryName($c.executable)",
    "  Write-UpdateLog 'Ejecutando instalador silencioso'",
    "  $install = Start-Process -FilePath $c.installer -ArgumentList ('/S --updated /D=' + $directory) -PassThru",
    "  if (-not $install.WaitForExit(240000)) { Write-UpdateLog 'El instalador no terminó en el tiempo previsto'; exit 2 }",
    "  if ($install.ExitCode -ne 0) { throw ('NSIS devolvió ' + $install.ExitCode) }",
    "  if (-not (Test-Path -LiteralPath $c.executable)) { throw 'No se encontró el ejecutable instalado' }",
    "  Write-UpdateLog 'Instalación terminada; abriendo la aplicación'",
    "  Open-Studio",
    "} catch {",
    "  Write-UpdateLog ('Error: ' + $_.Exception.Message)",
    "  if (-not (Get-Process -Id ([int]$c.pid) -ErrorAction SilentlyContinue)) { try { Open-Studio } catch { Write-UpdateLog $_.Exception.Message } }",
    "  exit 1",
    "}"
  ].join('\r\n');
  return Buffer.from(script, 'utf16le').toString('base64');
}

async function launchWindowsUpdate({ installer, executable, logFile, pid = process.pid }) {
  if (process.platform !== 'win32') throw Error('El instalador solo funciona en Windows');
  if (!fs.statSync(installer).isFile() || !fs.statSync(executable).isFile()) throw Error('Falta un archivo de actualización');
  const command = buildInstallCommand({ installer, executable, logFile, pid });
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  await new Promise((resolve, reject) => {
    const child = spawn(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', command], { detached: true, windowsHide: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}
module.exports = { buildInstallCommand, launchWindowsUpdate };
