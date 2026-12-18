param([string]$StatusFile)
$ErrorActionPreference = 'Stop'
function Set-PublishStatus([string]$phase) {
    if ($StatusFile) { [System.IO.File]::WriteAllText($StatusFile, $phase) }
}
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot

Write-Host 'Compilando a versao atual...'
Set-PublishStatus 'compilando'
$previousExportSetting = $env:VITE_EMPLOYEE_EXPORT
try {
    $env:VITE_EMPLOYEE_EXPORT = 'false'
    & npm.cmd run build
    $buildExitCode = $LASTEXITCODE
} finally {
    $env:VITE_EMPLOYEE_EXPORT = $previousExportSetting
}
if ($buildExitCode -ne 0) { throw 'A compilacao falhou. Nada foi enviado.' }

$releaseName = 'ponto-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8)
$staging = Join-Path $projectRoot ('.deploy/' + $releaseName)
$app = Join-Path $staging 'app'
New-Item -ItemType Directory -Path $app -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot 'dist/index.html') -Destination $app
Copy-Item -LiteralPath (Join-Path $projectRoot 'dist/assets') -Destination $app -Recurse
$utf8 = New-Object System.Text.UTF8Encoding($false)
$remoteScript = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'publicar-servidor.sh')).Replace("`r`n", "`n")
[System.IO.File]::WriteAllText((Join-Path $staging 'publicar.sh'), $remoteScript, $utf8)
$manifest = Get-ChildItem -LiteralPath $app -File -Recurse | ForEach-Object {
    $relativePath = $_.FullName.Substring($app.Length + 1).Replace('\', '/')
    $checksum = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    "$checksum  $relativePath"
}
[System.IO.File]::WriteAllText((Join-Path $staging 'checksums.sha256'), (($manifest -join "`n") + "`n"), $utf8)

$server = 'moises.almeida@10.18.0.122'
$remotePath = '/home/moises.almeida/' + $releaseName
Write-Host 'Enviando arquivos. Digite a senha SSH no terminal quando solicitada.'
Set-PublishStatus 'enviando: aguardando autenticacao SSH, se solicitada'
& scp.exe -r $staging "${server}:$remotePath"
if ($LASTEXITCODE -ne 0) { throw 'Falha no envio. O site nao foi alterado.' }

Write-Host 'Publicando com backup. O servidor pode pedir a senha SSH e a senha sudo.'
Set-PublishStatus 'publicando: aguardando autenticacao SSH e sudo, se solicitadas'
& ssh.exe -t $server "bash $remotePath/publicar.sh"
if ($LASTEXITCODE -ne 0) { throw 'A publicacao nao foi confirmada. Confira a mensagem acima; preserve a pasta enviada e o backup.' }
Write-Host 'Concluido. Abra https://ponto.intranet.setre/ e atualize com Ctrl+F5.'
Set-PublishStatus 'concluido: arquivos publicados e hashes verificados no servidor'
