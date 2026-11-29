# Gera o leitor de tela com o compilador de C# que vem com o Windows, para que
# nenhuma ferramenta precise ser instalada. O resultado vai para resources/bin,
# de onde o instalador o pega.
#
#   powershell -File native/reader/build.ps1

$ErrorActionPreference = 'Stop'

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
if (-not (Test-Path $compiler)) { throw "The .NET Framework compiler was not found at $compiler" }

$out = Join-Path $here '..\..\resources\bin'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$exe = Join-Path $out 'harness-reader.exe'

$arguments = @(
  '/nologo',
  '/target:exe',
  '/platform:anycpu',
  '/optimize+',
  '/warn:4',
  "/out:$exe",
  "/win32manifest:$(Join-Path $here 'app.manifest')",
  "/reference:$(Join-Path $framework 'WPF\UIAutomationClient.dll')",
  "/reference:$(Join-Path $framework 'WPF\UIAutomationTypes.dll')",
  "/reference:$(Join-Path $framework 'WPF\WindowsBase.dll')",
  "/reference:$(Join-Path $framework 'System.Web.Extensions.dll')",
  (Join-Path $here 'Reader.cs')
)

& $compiler @arguments
if ($LASTEXITCODE -ne 0) { throw "The compiler failed with exit code $LASTEXITCODE" }

Write-Host "reader: $exe ($((Get-Item $exe).Length) bytes)"
