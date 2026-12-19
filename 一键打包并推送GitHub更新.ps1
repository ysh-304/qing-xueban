param(
  [string]$Version = "",
  [string]$Notes = "1. 功能优化与体验提升",
  [switch]$SkipBuild,
  [switch]$KeepVersion
)

$ErrorActionPreference = 'Stop'

function Get-NextVersion([string]$current) {
  $parts = ($current -replace '^[vV]', '').Split('.')
  $major = [int]$parts[0]
  $minor = if ($parts.Length -gt 1) { [int]$parts[1] } else { 0 }
  $minor += 1
  if ($minor -ge 10) {
    $major += 1
    $minor = 0
  }
  return "$major.$minor.0"
}

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$parentRoot = Split-Path -Parent $root
$base = Join-Path $parentRoot '_toolchain'
$appDir = Join-Path $root 'app'
$outDir = Join-Path $root '安装包'
$cfgDir = Join-Path $base 'gh-config'
New-Item -ItemType Directory -Force -Path $cfgDir | Out-Null
$tokenFile = Join-Path $cfgDir 'github_token.dpapi'

$owner = 'ysh-304'
$repoName = 'qing-xueban'
$repo = "$owner/$repoName"

function Get-SavedGitHubToken {
  if (-not (Test-Path -LiteralPath $tokenFile)) { return '' }
  try {
    $enc = (Get-Content -LiteralPath $tokenFile -Raw -Encoding UTF8).Trim()
    if (-not $enc) { return '' }
    $sec = ConvertTo-SecureString $enc
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  } catch { return '' }
}

$token = Get-SavedGitHubToken
if (-not $token) {
  throw "未找到本地 GitHub DPAPI 授权凭证：$tokenFile"
}

function Invoke-GhCurl {
  param(
    [string]$Method = 'GET',
    [string]$Uri,
    [string]$JsonBody = '',
    [string]$BinaryFile = '',
    [string]$ContentType = 'application/json; charset=utf-8',
    [int]$TimeoutSec = 30,
    [int]$MaxRetries = 8,
    [switch]$AllowNotFound
  )

  $hdrFile = Join-Path $env:TEMP ("qxb_hdr_" + [Guid]::NewGuid().ToString('N') + '.txt')
  $bodyFile = Join-Path $env:TEMP ("qxb_body_" + [Guid]::NewGuid().ToString('N') + '.json')
  $outFile = Join-Path $env:TEMP ("qxb_out_" + [Guid]::NewGuid().ToString('N') + '.txt')

  try {
    $hdrLines = @(
      "Authorization: Bearer $token",
      "User-Agent: QingXueBan-Publisher",
      "Accept: application/vnd.github+json",
      "X-GitHub-Api-Version: 2022-11-28"
    )
    if ($JsonBody -or $BinaryFile) {
      $hdrLines += "Content-Type: $ContentType"
    }
    [System.IO.File]::WriteAllLines($hdrFile, $hdrLines, [System.Text.Encoding]::ASCII)

    if ($JsonBody) {
      [System.IO.File]::WriteAllText($bodyFile, $JsonBody, [System.Text.UTF8Encoding]::new($false))
    }

    for ($attempt = 1; $attempt -le $MaxRetries; $attempt++) {
      $args = @('--http1.1', '-sS', '--max-time', "$TimeoutSec", '-X', $Method, '-H', "@$hdrFile", '-o', $outFile, '-w', '%{http_code}')
      if ($BinaryFile) {
        $args += @('--data-binary', "@$BinaryFile")
      } elseif ($JsonBody) {
        $args += @('--data-binary', "@$bodyFile")
      }
      $args += $Uri

      $statusRaw = & curl.exe @args
      $curlExit = $LASTEXITCODE
      $respText = if (Test-Path -LiteralPath $outFile) { [System.IO.File]::ReadAllText($outFile, [System.Text.Encoding]::UTF8) } else { '' }
      $statusCode = 0
      [void][int]::TryParse(($statusRaw | Out-String).Trim(), [ref]$statusCode)

      if ($curlExit -eq 0 -and $statusCode -ge 200 -and $statusCode -lt 300) {
        if (-not $respText) { return $null }
        return ($respText | ConvertFrom-Json)
      }
      if ($AllowNotFound -and $statusCode -eq 404) {
        return $null
      }
      if ($statusCode -ge 400 -and $statusCode -lt 500 -and $statusCode -ne 429) {
        throw "GitHub API 错误 HTTP $statusCode ($Method $Uri)：$respText"
      }
      if ($attempt -ge $MaxRetries) {
        throw "GitHub 请求失败（curl=$curlExit, HTTP=$statusCode, $Method $Uri）：$respText"
      }
      Write-Host "GitHub 网络波动（第 $attempt/$MaxRetries 次），1 秒后重试..." -ForegroundColor Yellow
      Start-Sleep -Seconds 1
    }
  } finally {
    Remove-Item -LiteralPath $hdrFile, $bodyFile, $outFile -Force -ErrorAction SilentlyContinue
  }
}

# 1. 验证凭证
$me = Invoke-GhCurl -Uri 'https://api.github.com/user'
Write-Host "已加载本地 GitHub 账号：$($me.login)" -ForegroundColor Green

# 2. 处理版本号
$pkgPath = Join-Path $appDir 'package.json'
$pkgObj = Get-Content -LiteralPath $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $Version -and -not $KeepVersion) {
  $Version = Get-NextVersion $pkgObj.version
  Write-Host "按规则自动升级版本号：$($pkgObj.version) -> $Version" -ForegroundColor Cyan
}
if ($Version -and $Version -ne $pkgObj.version) {
  $pkgRaw = [System.IO.File]::ReadAllText($pkgPath, [System.Text.UTF8Encoding]::new($false))
  $pkgRaw = $pkgRaw -replace '"version":\s*"[^"]+"', "`"version`": `"$Version`""
  [System.IO.File]::WriteAllText($pkgPath, $pkgRaw, [System.Text.UTF8Encoding]::new($false))

  $gradlePath = Join-Path $appDir 'android\app\build.gradle'
  $gradleRaw = [System.IO.File]::ReadAllText($gradlePath, [System.Text.UTF8Encoding]::new($false))
  if ($gradleRaw -match 'versionCode\s+(\d+)') {
    $newCode = [int]$Matches[1] + 1
    $gradleRaw = $gradleRaw -replace 'versionCode\s+\d+', "versionCode $newCode"
  }
  $gradleRaw = $gradleRaw -replace 'versionName\s+"[^"]+"', "versionName `"$Version`""
  [System.IO.File]::WriteAllText($gradlePath, $gradleRaw, [System.Text.UTF8Encoding]::new($false))

  $verTsPath = Join-Path $appDir 'src\constants\version.ts'
  if (Test-Path -LiteralPath $verTsPath) {
    $verTsRaw = [System.IO.File]::ReadAllText($verTsPath, [System.Text.UTF8Encoding]::new($false))
    $verTsRaw = $verTsRaw -replace "APP_VERSION = '[^']+'", "APP_VERSION = '$Version'"
    if ($newCode) {
      $verTsRaw = $verTsRaw -replace 'APP_VERSION_CODE = \d+', "APP_VERSION_CODE = $newCode"
    }
    [System.IO.File]::WriteAllText($verTsPath, $verTsRaw, [System.Text.UTF8Encoding]::new($false))
  }
}

$pkgObj = Get-Content -LiteralPath $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
$ver = $pkgObj.version
$tag = "v$ver"
$cnApk = Join-Path $outDir "轻学伴-v$ver.apk"

# 3. 本地构建 APK
if (-not ($SkipBuild -and (Test-Path -LiteralPath $cnApk))) {
  & powershell.exe -ExecutionPolicy Bypass -File (Join-Path $root '一键重新打包APK.ps1')
  if ($LASTEXITCODE -ne 0) { throw '本地 APK 打包失败' }
}
if (-not (Test-Path -LiteralPath $cnApk)) { throw "未找到安装包：$cnApk" }

# 4. 检查或新建 GitHub 仓库
$repoInfo = Invoke-GhCurl -Uri "https://api.github.com/repos/$repo" -AllowNotFound
if (-not $repoInfo) {
  Write-Host "`n[1/4] 正在创建 GitHub 新仓库：$repo ..." -ForegroundColor Cyan
  $createBody = ([ordered]@{
    name        = $repoName
    description = '轻学伴 — 大学生自律学习助手（Web + Android 原生桌面小组件，单人离线版）'
    private     = $false
    auto_init   = $true
  } | ConvertTo-Json -Compress)
  $repoInfo = Invoke-GhCurl -Method 'POST' -Uri 'https://api.github.com/user/repos' -JsonBody $createBody
  Start-Sleep -Seconds 2
  Write-Host "仓库创建成功：$($repoInfo.html_url)" -ForegroundColor Green
} else {
  Write-Host "`n[1/4] 仓库已存在：$($repoInfo.html_url)" -ForegroundColor Cyan
}

# 5. 通过 Git Data API 上传完整源码树（严格排除私钥、node_modules、构建产物与 APK）
Write-Host "[2/4] 正在收集并上传源码文件（严格排除私钥与缓存）..." -ForegroundColor Cyan
$branchRef = Invoke-GhCurl -Uri "https://api.github.com/repos/$repo/git/ref/heads/main"
$parentSha = $branchRef.object.sha

function Test-ExcludedPath([string]$relPath) {
  $norm = ($relPath -replace '\\', '/').ToLowerInvariant()
  if ($norm -match '(^|/)node_modules(/|$)') { return $true }
  if ($norm -match '(^|/)app/dist(/|$)') { return $true }
  if ($norm -match '(^|/)app/android/\.gradle(/|$)') { return $true }
  if ($norm -match '(^|/)app/android/build(/|$)') { return $true }
  if ($norm -match '(^|/)app/android/app/build(/|$)') { return $true }
  if ($norm -match '(^|/)app/android/capacitor-cordova-android-plugins(/|$)') { return $true }
  if ($norm -match '(^|/)app/android/app/src/main/assets/public(/|$)') { return $true }
  if ($norm -match '(^|/)app/android/local\.properties$') { return $true }
  if ($norm -match '(^|/)keystore(/|$)') { return $true }
  if ($norm -match '\.(jks|keystore)$') { return $true }
  if ($norm -match 'keystore\.properties$') { return $true }
  if ($norm -match '^安装包(/|$)') { return $true }
  if ($norm -match '\.apk$') { return $true }
  if ($norm -match '\.dpapi$') { return $true }
  if ($norm -match '(^|/)thumbs\.db$|(^|/)\.ds_store$') { return $true }
  return $false
}

function Test-IsBinaryFile([string]$fullPath) {
  $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
  if ($ext -in @('.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.jar', '.zip', '.pdf', '.ttf', '.otf', '.woff', '.woff2')) {
    return $true
  }
  $fs = [System.IO.File]::OpenRead($fullPath)
  try {
    $len = [Math]::Min(4096, [int]$fs.Length)
    if ($len -eq 0) { return $false }
    $buf = New-Object byte[] $len
    [void]$fs.Read($buf, 0, $len)
    return ($buf -contains [byte]0)
  } finally {
    $fs.Close()
  }
}

$allFiles = Get-ChildItem -LiteralPath $root -Recurse -File
$targetFiles = @()
foreach ($file in $allFiles) {
  $rel = $file.FullName.Substring($root.Length).TrimStart('\', '/')
  if (Test-ExcludedPath $rel) { continue }
  $targetFiles += [pscustomobject]@{
    File    = $file
    GitPath = ($rel -replace '\\', '/')
    IsBin   = (Test-IsBinaryFile $file.FullName)
  }
}

$binFiles = @($targetFiles | Where-Object { $_.IsBin })
$textFiles = @($targetFiles | Where-Object { -not $_.IsBin })
Write-Host "待推送共 $($targetFiles.Count) 个文件（文本 $($textFiles.Count) 个将一次合并提交，二进制 $($binFiles.Count) 个单独上传）" -ForegroundColor Cyan

$treeEntries = @()
$uploadedCount = 0

foreach ($item in $textFiles) {
  $rawText = [System.IO.File]::ReadAllText($item.File.FullName, [System.Text.UTF8Encoding]::new($false))
  $treeEntries += [ordered]@{
    path    = $item.GitPath
    mode    = '100644'
    type    = 'blob'
    content = $rawText
  }
  $uploadedCount += 1
}

$binIdx = 0
foreach ($item in $binFiles) {
  $binIdx += 1
  Write-Host "上传二进制资源 [$binIdx/$($binFiles.Count)]：$($item.GitPath)" -ForegroundColor DarkCyan
  $bytes = [System.IO.File]::ReadAllBytes($item.File.FullName)
  $b64 = [Convert]::ToBase64String($bytes)
  $blobBody = ([ordered]@{ content = $b64; encoding = 'base64' } | ConvertTo-Json -Compress)
  $blob = Invoke-GhCurl -Method 'POST' -Uri "https://api.github.com/repos/$repo/git/blobs" -JsonBody $blobBody -TimeoutSec 60
  $treeEntries += [ordered]@{
    path = $item.GitPath
    mode = '100644'
    type = 'blob'
    sha  = $blob.sha
  }
  $uploadedCount += 1
}

Write-Host "正在一次性创建文件树（$uploadedCount 个文件）..." -ForegroundColor Cyan
$treeBody = ([ordered]@{ tree = $treeEntries } | ConvertTo-Json -Depth 6 -Compress)
$newTree = Invoke-GhCurl -Method 'POST' -Uri "https://api.github.com/repos/$repo/git/trees" -JsonBody $treeBody -TimeoutSec 90

$commitMsg = "feat: release $tag`n`n$Notes"
$commitBody = ([ordered]@{
  message = $commitMsg
  tree    = $newTree.sha
  parents = @($parentSha)
} | ConvertTo-Json -Compress)
$newCommit = Invoke-GhCurl -Method 'POST' -Uri "https://api.github.com/repos/$repo/git/commits" -JsonBody $commitBody

$refBody = ([ordered]@{ sha = $newCommit.sha; force = $false } | ConvertTo-Json -Compress)
Invoke-GhCurl -Method 'PATCH' -Uri "https://api.github.com/repos/$repo/git/refs/heads/main" -JsonBody $refBody | Out-Null
Write-Host "源码提交已推送至 main 分支：$($newCommit.sha.Substring(0, 7))" -ForegroundColor Green

# 6. 创建或更新 Release 并上传 APK 附件
Write-Host "[3/4] 正在发布 Release $tag 并上传 APK 安装包..." -ForegroundColor Cyan
$relBody = ([ordered]@{
  tag_name   = $tag
  name       = "轻学伴 $tag"
  body       = $Notes
  draft      = $false
  prerelease = $false
} | ConvertTo-Json -Compress)
$release = Invoke-GhCurl -Uri "https://api.github.com/repos/$repo/releases/tags/$tag" -AllowNotFound
if ($release) {
  $release = Invoke-GhCurl -Method 'PATCH' -Uri "https://api.github.com/repos/$repo/releases/$($release.id)" -JsonBody $relBody
} else {
  $release = Invoke-GhCurl -Method 'POST' -Uri "https://api.github.com/repos/$repo/releases" -JsonBody $relBody
}

$asciiName = "QingXueBan-v$ver.apk"
foreach ($existingAsset in $release.assets) {
  if ($existingAsset.name -eq $asciiName) {
    Invoke-GhCurl -Method 'DELETE' -Uri "https://api.github.com/repos/$repo/releases/assets/$($existingAsset.id)" | Out-Null
  }
}

$uploadBase = ($release.upload_url -replace '\{\?.*$', '')
$uploadUri = "${uploadBase}?name=$asciiName"
$asset = Invoke-GhCurl -Method 'POST' -Uri $uploadUri -BinaryFile $cnApk -ContentType 'application/vnd.android.package-archive' -TimeoutSec 180
Write-Host "安装包附件上传成功：$($asset.browser_download_url)" -ForegroundColor Green

# 7. 更新 version.json
Write-Host "[4/4] 正在同步 version.json 版本清单..." -ForegroundColor Cyan
$verJsonObj = [ordered]@{
  version        = $ver
  publishedAt    = (Get-Date).ToString('yyyy-MM-dd')
  notes          = $Notes
  apkUrl         = $asset.browser_download_url
  releasePageUrl = $release.html_url
}
$verJsonB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes(($verJsonObj | ConvertTo-Json -Depth 4)))
$curVerFile = Invoke-GhCurl -Uri "https://api.github.com/repos/$repo/contents/version.json" -AllowNotFound
$putObj = [ordered]@{
  message = "chore: update version.json for $tag"
  content = $verJsonB64
}
if ($curVerFile -and $curVerFile.sha) { $putObj.sha = $curVerFile.sha }
Invoke-GhCurl -Method 'PUT' -Uri "https://api.github.com/repos/$repo/contents/version.json" -JsonBody ($putObj | ConvertTo-Json -Compress) | Out-Null

Write-Host "`n========================================" -ForegroundColor Green
Write-Host "发布成功！新仓库与最新版本：$tag" -ForegroundColor Green
Write-Host "GitHub 仓库：$($repoInfo.html_url)" -ForegroundColor Green
Write-Host "Release 页面：$($release.html_url)" -ForegroundColor Green
Write-Host "安装包直链：$($asset.browser_download_url)" -ForegroundColor Green
Write-Host "上传源码文件数：$uploadedCount" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
