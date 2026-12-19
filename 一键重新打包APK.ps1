$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$parentRoot = Split-Path -Parent $root
$base = Join-Path $parentRoot '_toolchain'
$appDir = Join-Path $root 'app'
$androidDir = Join-Path $appDir 'android'
$outDir = Join-Path $root '安装包'

if (-not (Test-Path -LiteralPath $base)) {
    throw "未找到共享便携编译环境：$base"
}

$env:JAVA_HOME = Join-Path $base 'jdk'
$env:ANDROID_HOME = Join-Path $base 'android-sdk'
$env:ANDROID_SDK_ROOT = Join-Path $base 'android-sdk'
$env:ANDROID_USER_HOME = Join-Path $base 'android-home'
$env:GRADLE_USER_HOME = Join-Path $base 'gradle-home'
$env:npm_config_cache = Join-Path $base 'npm-cache'
$env:PATH = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:PATH"

$ErrorActionPreference = 'Continue'

Write-Host '[1/4] 正在构建前端静态资源...' -ForegroundColor Cyan
Set-Location $appDir
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }

Write-Host '[2/4] 正在同步至 Capacitor 安卓工程...' -ForegroundColor Cyan
npx.cmd cap sync android
if ($LASTEXITCODE -ne 0) { throw 'Capacitor 同步失败' }

Write-Host '[3/4] 正在编译签名 Release APK...' -ForegroundColor Cyan
Set-Location $androidDir
& cmd /c "gradlew.bat assembleRelease --no-daemon"
if ($LASTEXITCODE -ne 0) { throw 'Gradle 打包失败' }

Write-Host '[4/4] 正在复制并校验安装包签名...' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$pkg = Get-Content (Join-Path $appDir 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$ver = $pkg.version
$apkSrc = Join-Path $androidDir 'app\build\outputs\apk\release\app-release.apk'
$apkDst = Join-Path $outDir "轻学伴-v$ver.apk"
Copy-Item $apkSrc $apkDst -Force

$apksigner = Join-Path $base 'android-sdk\build-tools\35.0.0\apksigner.bat'
& cmd /c "`"$apksigner`" verify `"$apkDst`""
if ($LASTEXITCODE -ne 0) { throw 'APK 签名校验失败' }

Write-Host "`n打包完成！安装包位置：$apkDst" -ForegroundColor Green
