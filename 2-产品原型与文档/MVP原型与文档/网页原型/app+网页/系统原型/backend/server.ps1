param([ValidateRange(1024,65535)][int]$Port = 8010)

chcp 65001 > $null
Add-Type -AssemblyName System.Web
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$exe = Join-Path $root 'bin\inertialize_cli.exe'
$retimeExe = Join-Path $root 'bin\retime_cli.exe'
$bvhDir = Join-Path $root 'bvh'
$tmpDir = Join-Path $root 'tmp'
if (-not (Test-Path $tmpDir)) { New-Item -ItemType Directory -Path $tmpDir | Out-Null }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
$listener.Start()
Write-Output "Inertialization demo server on http://localhost:$port/"

$mime = @{
  '.html'='text/html; charset=utf-8'; '.css'='text/css'; '.js'='application/javascript'
  '.bvh'='text/plain; charset=utf-8'; '.json'='application/json'
}

function Send-Text($res, $text, $status=200, $ct='text/plain; charset=utf-8') {
    $res.StatusCode = $status
    $res.ContentType = $ct
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
}

while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request
    $res = $ctx.Response
    try {
        $path = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)
        # 允许主站(如 http://localhost:8000 下的序列剪辑器页面)跨源直接调用这个后端
        $res.Headers.Add('Access-Control-Allow-Origin', '*')
        $res.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        $res.Headers.Add('Access-Control-Allow-Headers', 'Content-Type')

        if ($req.HttpMethod -eq 'OPTIONS') {
            $res.StatusCode = 204
        }
        elseif ($path -eq '/api/blend') {
            $qs = [System.Web.HttpUtility]::ParseQueryString($req.Url.Query)
            $a = $qs['a']; $b = $qs['b']
            $halflife = if ($qs['halflife']) { $qs['halflife'] } else { '0.1' }
            $blendSeconds = if ($qs['blendSeconds']) { $qs['blendSeconds'] } else { '0.4' }
            $pathA = Join-Path $bvhDir ($a + '.bvh')
            $pathB = Join-Path $bvhDir ($b + '.bvh')
            if (-not (Test-Path $pathA) -or -not (Test-Path $pathB)) {
                Send-Text $res "action not found: $a / $b" 404
            } else {
                $outName = "blend_$([Guid]::NewGuid().ToString('N')).bvh"
                $outPath = Join-Path $tmpDir $outName
                $psi = New-Object System.Diagnostics.ProcessStartInfo
                $psi.FileName = $exe
                $psi.Arguments = "`"$pathA`" `"$pathB`" `"$outPath`" $halflife $blendSeconds"
                $psi.RedirectStandardError = $true
                $psi.RedirectStandardOutput = $true
                $psi.UseShellExecute = $false
                $proc = [System.Diagnostics.Process]::Start($psi)
                $stderr = $proc.StandardError.ReadToEnd()
                $proc.WaitForExit()
                if ($proc.ExitCode -eq 0 -and (Test-Path $outPath)) {
                    $content = [System.IO.File]::ReadAllText($outPath)
                    Send-Text $res $content 200 'text/plain; charset=utf-8'
                    Remove-Item $outPath -Force -ErrorAction SilentlyContinue
                } else {
                    Send-Text $res "inertialize failed: $stderr" 500
                }
            }
        }
        elseif ($path -eq '/api/blendChain') {
            $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
            $bodyText = $reader.ReadToEnd()
            $reader.Close()
            $body = $bodyText | ConvertFrom-Json
            $items = @($body.items)
            $transitions = @($body.transitions)

            if ($items.Count -lt 1) {
                Send-Text $res "need at least 1 action" 400
            } else {
                $tempFiles = New-Object System.Collections.Generic.List[string]
                $stagePaths = New-Object System.Collections.Generic.List[string]
                $ok = $true
                $errMsg = ""

                foreach ($it in $items) {
                    $origPath = Join-Path $bvhDir ($it.name + '.bvh')
                    if (-not (Test-Path $origPath)) { $ok=$false; $errMsg = "action not found: $($it.name)"; break }
                    $rate = if ($null -ne $it.rate) { [double]$it.rate } else { 1.0 }
                    if ([Math]::Abs($rate - 1.0) -gt 0.001) {
                        $rtOut = Join-Path $tmpDir ("retime_$([Guid]::NewGuid().ToString('N')).bvh")
                        $psi = New-Object System.Diagnostics.ProcessStartInfo
                        $psi.FileName = $retimeExe
                        $psi.Arguments = "`"$origPath`" `"$rtOut`" $rate"
                        $psi.RedirectStandardError = $true
                        $psi.UseShellExecute = $false
                        $proc = [System.Diagnostics.Process]::Start($psi)
                        $stderrLocal = $proc.StandardError.ReadToEnd()
                        $proc.WaitForExit()
                        if ($proc.ExitCode -ne 0 -or -not (Test-Path $rtOut)) { $ok=$false; $errMsg="retime failed for $($it.name): $stderrLocal"; break }
                        [void]$stagePaths.Add($rtOut)
                        [void]$tempFiles.Add($rtOut)
                    } else {
                        [void]$stagePaths.Add($origPath)
                    }
                }

                $finalPath = $null
                if ($ok) {
                    if ($stagePaths.Count -eq 1) {
                        $finalPath = $stagePaths[0]
                    } else {
                        $currentPath = $stagePaths[0]
                        for ($i=1; $i -lt $stagePaths.Count; $i++) {
                            $tr = if ($transitions.Count -ge $i) { $transitions[$i-1] } else { $null }
                            $hl = if ($tr -and $null -ne $tr.halflife) { [string]$tr.halflife } else { '0.1' }
                            $bs = if ($tr -and $null -ne $tr.blendSeconds) { [string]$tr.blendSeconds } else { '0.4' }
                            $outPath = Join-Path $tmpDir ("chain_$([Guid]::NewGuid().ToString('N')).bvh")
                            $psi = New-Object System.Diagnostics.ProcessStartInfo
                            $psi.FileName = $exe
                            $psi.Arguments = "`"$currentPath`" `"$($stagePaths[$i])`" `"$outPath`" $hl $bs"
                            $psi.RedirectStandardError = $true
                            $psi.UseShellExecute = $false
                            $proc = [System.Diagnostics.Process]::Start($psi)
                            $stderrLocal = $proc.StandardError.ReadToEnd()
                            $proc.WaitForExit()
                            if ($proc.ExitCode -ne 0 -or -not (Test-Path $outPath)) { $ok=$false; $errMsg="blend failed at stage $($i): $stderrLocal"; break }
                            [void]$tempFiles.Add($outPath)
                            $currentPath = $outPath
                        }
                        $finalPath = $currentPath
                    }
                }

                if ($ok -and $finalPath -and (Test-Path $finalPath)) {
                    $content = [System.IO.File]::ReadAllText($finalPath)
                    Send-Text $res $content 200 'text/plain; charset=utf-8'
                } else {
                    Send-Text $res "blendChain failed: $errMsg" 500
                }
                foreach ($tf in $tempFiles) { Remove-Item $tf -Force -ErrorAction SilentlyContinue }
            }
        }
        elseif ($path -eq '/api/actions') {
            $files = Get-ChildItem $bvhDir -Filter '*.bvh' | Select-Object -ExpandProperty BaseName
            Send-Text $res ($files | ConvertTo-Json) 200 'application/json; charset=utf-8'
        }
        else {
            if ($path -eq '/') { $path = '/index.html' }
            $filePath = Join-Path $root ($path.TrimStart('/'))
            if (Test-Path $filePath -PathType Leaf) {
                $ext = [System.IO.Path]::GetExtension($filePath).ToLower()
                $ct = $mime[$ext]; if (-not $ct) { $ct = 'application/octet-stream' }
                $res.ContentType = $ct
                $bytes = [System.IO.File]::ReadAllBytes($filePath)
                $res.ContentLength64 = $bytes.Length
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
            } else {
                Send-Text $res "404 Not Found: $path" 404
            }
        }
    } catch {
        Send-Text $res ("500: " + $_.Exception.Message) 500
    } finally {
        $res.OutputStream.Close()
    }
}
