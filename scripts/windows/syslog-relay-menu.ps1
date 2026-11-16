# Syslog relay menu for net-monitor (dev only): switches -> Windows UDP 514 -> WSL.
# Shows relay / firewall / IP status, then a gum menu to start/stop syslog-relay.ps1 and change its settings.
# Run on Windows, from this folder or a copy (a copy elsewhere must point $RelayScript at the repo's file):
#   powershell -ExecutionPolicy Bypass -File \\wsl.localhost\<distro>\<repo>\scripts\windows\syslog-relay-menu.ps1
# Needs gum (winget install --id charmbracelet.gum -e). Relaunches itself as administrator (the firewall rule needs it).

$RelayScript  = Join-Path $PSScriptRoot 'syslog-relay.ps1'
$ListenPort   = 514
$RuleName     = "net-monitor syslog relay (UDP $ListenPort)"   # must match syslog-relay.ps1
$SettingsFile = "$env:LOCALAPPDATA\net-monitor\syslog-relay.json"

# --- Elevate -----------------------------------------------------------------
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$isAdmin  = ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    $shell = (Get-Process -Id $PID).Path   # same PowerShell (5.1 or 7) that started us
    Start-Process $shell -Verb RunAs -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`""
    exit
}

# --- Find gum (old terminals may not have winget's PATH update yet) ----------
if (-not (Get-Command gum -ErrorAction SilentlyContinue)) {
    $gum = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\charmbracelet.gum*" -Filter gum.exe -Recurse -ErrorAction SilentlyContinue |
           Select-Object -First 1
    if (-not $gum) {
        Write-Host 'gum is not installed. Install it with: winget install --id charmbracelet.gum -e' -ForegroundColor Red
        Read-Host 'Press Enter to exit' | Out-Null
        exit 1
    }
    $env:Path = "$($gum.DirectoryName);$env:Path"
}

# --- Settings ----------------------------------------------------------------
function Get-Settings {
    $s = [pscustomobject]@{
        AllowFrom  = '192.168.0.24'
        TargetPort = 514
        LogEnabled = $false
        LogDir     = "$env:USERPROFILE\syslog-capture"
    }
    if (Test-Path $SettingsFile) {
        $saved = Get-Content $SettingsFile -Raw | ConvertFrom-Json
        foreach ($p in $saved.PSObject.Properties) {
            if ($s.PSObject.Properties[$p.Name]) { $s.$($p.Name) = $p.Value }
        }
    }
    return $s
}

function Save-Settings($s) {
    $dir = Split-Path -Parent $SettingsFile
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
    $s | ConvertTo-Json | Set-Content -Path $SettingsFile -Encoding UTF8
}

# --- Status helpers ------------------------------------------------------------
function Get-RelayProcesses {
    @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" |
      Where-Object { $_.CommandLine -like '*syslog-relay.ps1*' -and $_.ProcessId -ne $PID })
}

function Get-Listener {
    # The true "is it running" test: who owns UDP 514 right now.
    Get-NetUDPEndpoint -LocalPort $ListenPort -ErrorAction SilentlyContinue | Select-Object -First 1
}

function Get-WslIp {
    $adapter = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
               Where-Object { $_.InterfaceAlias -like 'vEthernet (WSL*' } | Select-Object -First 1
    if (-not $adapter) { return $null }
    $prefix = ($adapter.IPAddress -split '\.')[0..1] -join '.'
    $n = Get-NetNeighbor -AddressFamily IPv4 -InterfaceIndex $adapter.InterfaceIndex -ErrorAction SilentlyContinue |
         Where-Object { $_.IPAddress -like "$prefix.*" -and $_.State -ne 'Permanent' -and
                        $_.State -ne 'Unreachable' -and $_.IPAddress -ne $adapter.IPAddress } |
         Sort-Object { if ($_.State -eq 'Reachable') { 0 } else { 1 } } | Select-Object -First 1
    if ($n) { return $n.IPAddress } else { return $null }
}

function Get-LanIp([string]$allowFrom) {
    # The Windows address the switches should send to ("logging host <this>").
    $first = (($allowFrom -split '[,\s]+' | Where-Object { $_ }) | Select-Object -First 1) -replace '[/-].*$', ''
    if (-not $first) { return $null }
    $r = Find-NetRoute -RemoteIPAddress $first -ErrorAction SilentlyContinue | Where-Object IPAddress | Select-Object -First 1
    if ($r) { return "$($r.IPAddress)  ($($r.InterfaceAlias))" } else { return $null }
}

function Write-Row([string]$label, [string]$value, [string]$color = 'White') {
    Write-Host ('  {0,-16}' -f $label) -NoNewline
    Write-Host $value -ForegroundColor $color
}

function Show-Status($s, [string]$Message) {
    Clear-Host
    Write-Host "Syslog relay  (switch -> Windows UDP $ListenPort -> WSL)`n" -ForegroundColor Cyan

    $listener = Get-Listener
    if ($listener) {
        $owner = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
        $mine  = (Get-RelayProcesses).ProcessId -contains $listener.OwningProcess
        if ($mine) { Write-Row 'Relay' "RUNNING  (PID $($listener.OwningProcess))" 'Green' }
        else       { Write-Row 'Relay' "PORT $ListenPort IN USE by $($owner.ProcessName) (PID $($listener.OwningProcess))" 'Red' }
    } else {
        $stale = Get-RelayProcesses
        if ($stale) { Write-Row 'Relay' 'STOPPED  (relay window still open - check it for errors)' 'Yellow' }
        else        { Write-Row 'Relay' 'STOPPED' 'Red' }
    }

    $rule = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
    if ($rule) {
        $remote = (Get-NetFirewallAddressFilter -AssociatedNetFirewallRule $rule).RemoteAddress -join ', '
        $color  = if ($rule.Enabled -eq 'True') { 'Green' } else { 'Yellow' }
        Write-Row 'Firewall rule' "allows $remote" $color
    } else {
        Write-Row 'Firewall rule' 'none (created when the relay starts)' 'Yellow'
    }

    $lan = Get-LanIp $s.AllowFrom
    $wsl = Get-WslIp
    Write-Host "`nAddresses" -ForegroundColor Cyan
    Write-Row 'Switch -> here' $(if ($lan) { $lan } else { 'no route to the switch' }) $(if ($lan) { 'White' } else { 'Red' })
    Write-Row 'WSL' $(if ($wsl) { "${wsl}:$($s.TargetPort)" } else { 'not found (is WSL running?)' }) $(if ($wsl) { 'White' } else { 'Red' })

    Write-Host "`nSettings" -ForegroundColor Cyan
    Write-Row 'Allowed senders' $s.AllowFrom
    Write-Row 'WSL port' "$($s.TargetPort)"
    Write-Row 'Capture log' $(if ($s.LogEnabled) { "ON  -> $($s.LogDir)" } else { 'off' }) $(if ($s.LogEnabled) { 'Green' } else { 'DarkGray' })

    Write-Host ''
    if ($Message) { Write-Host "$Message`n" -ForegroundColor Yellow }
}

# --- Actions -----------------------------------------------------------------
function Start-Relay($s) {
    if (-not (Test-Path $RelayScript)) {
        return "Relay script not reachable: $RelayScript (start WSL first)."
    }
    $allow = (($s.AllowFrom -split '[,\s]+' | Where-Object { $_ }) | ForEach-Object { "'$_'" }) -join ','
    $cmd = "& '$RelayScript' -ListenPort $ListenPort -TargetPort $($s.TargetPort) -AllowFrom $allow"
    if ($s.LogEnabled) {
        $log  = Join-Path $s.LogDir ('syslog-{0:yyyyMMdd-HHmmss}.log' -f (Get-Date))
        $cmd += " -LogFile '$log'"
    }
    $wrapped = "`$Host.UI.RawUI.WindowTitle = 'Syslog relay'; " +
               "try { $cmd } catch { Write-Host `$_ -ForegroundColor Red } " +
               "finally { Read-Host 'Relay stopped. Press Enter to close' | Out-Null }"
    $shell = (Get-Process -Id $PID).Path
    Start-Process $shell -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $wrapped | Out-Null

    # Give it a moment to bind, so the status screen is right.
    for ($i = 0; $i -lt 20 -and -not (Get-Listener); $i++) { Start-Sleep -Milliseconds 250 }
    if (Get-Listener) { return 'Relay started (see its window for incoming messages).' }
    return 'Relay did not start listening - check its window for the error.'
}

function Stop-Relay {
    $procs = Get-RelayProcesses
    foreach ($p in $procs) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
    return "Relay stopped ($($procs.Count) process(es))."
}

function Send-TestMessage {
    $text  = '<190>{0:MMM dd HH:mm:ss}: %NMON-6-TEST: syslog relay test from {1}' -f (Get-Date), $env:COMPUTERNAME
    $bytes = [Text.Encoding]::ASCII.GetBytes($text)
    $udp   = New-Object Net.Sockets.UdpClient
    try { [void]$udp.Send($bytes, $bytes.Length, '127.0.0.1', $ListenPort) } finally { $udp.Close() }
    return 'Test message sent to 127.0.0.1 - it should show in the relay window and in WSL.'
}

function Edit-AllowFrom($s) {
    $value = gum input --header 'Allowed senders: IPs, CIDRs or ranges, comma separated' --value $s.AllowFrom --width 60
    if ($LASTEXITCODE -ne 0 -or -not $value) { return $null }
    $items = @($value -split '[,\s]+' | Where-Object { $_ })
    $bad = $items | Where-Object { $_ -notmatch '^\d{1,3}(\.\d{1,3}){3}(/\d{1,2}|-\d{1,3}(\.\d{1,3}){3})?$' }
    if ($bad) { return "Not an IP / CIDR / range: $($bad -join ', ')" }
    $s.AllowFrom = $items -join ', '
    Save-Settings $s
    return 'Allowed senders saved.'
}

function Edit-TargetPort($s) {
    $choice = gum choose --header 'Port the relay sends to inside WSL' '514  (tcpdump / Docker published port)' '5514  (Node listener without root)' 'Other...'
    if ($LASTEXITCODE -ne 0 -or -not $choice) { return $null }
    if ($choice -like 'Other*') {
        $choice = gum input --header 'WSL UDP port' --value "$($s.TargetPort)"
        if ($LASTEXITCODE -ne 0 -or -not $choice) { return $null }
    }
    $port = 0
    if (-not [int]::TryParse(($choice -split ' ')[0], [ref]$port) -or $port -lt 1 -or $port -gt 65535) {
        return "Not a valid port: $choice"
    }
    $s.TargetPort = $port
    Save-Settings $s
    return "WSL port set to $port."
}

# --- Main loop ---------------------------------------------------------------
$Host.UI.RawUI.WindowTitle = 'Syslog Relay'
$message = ''
while ($true) {
    $settings = Get-Settings
    Show-Status $settings $message
    $message = ''

    $running = [bool](Get-RelayProcesses)
    $rule    = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
    $options = @()
    $options += if ($running) { 'Stop relay' } else { 'Start relay' }
    if ($running) { $options += 'Send test message' }
    $options += 'Allowed senders...', 'WSL port...'
    $options += if ($settings.LogEnabled) { 'Capture log: turn OFF' } else { 'Capture log: turn ON' }
    if (Test-Path $settings.LogDir) { $options += 'Open capture folder' }
    if ($rule -and -not $running) { $options += 'Remove firewall rule' }
    $options += 'Refresh', 'Quit'

    $choice = gum choose --header 'Enter = select, Esc = quit' @options
    if ($LASTEXITCODE -ne 0 -or $choice -in @($null, '', 'Quit')) { break }

    $restartNote = if ($running) { ' Restart the relay to apply.' } else { '' }
    try {
        switch -Wildcard ($choice) {
            'Start relay'          { $message = Start-Relay $settings }
            'Stop relay'           { $message = Stop-Relay }
            'Send test message'    { $message = Send-TestMessage }
            'Allowed senders*'     { $m = Edit-AllowFrom $settings;  if ($m) { $message = $m + $restartNote } }
            'WSL port*'            { $m = Edit-TargetPort $settings; if ($m) { $message = $m + $restartNote } }
            'Capture log*'         {
                $settings.LogEnabled = -not $settings.LogEnabled
                if ($settings.LogEnabled -and -not (Test-Path $settings.LogDir)) {
                    New-Item -ItemType Directory -Path $settings.LogDir | Out-Null
                }
                Save-Settings $settings
                $message = "Capture log $(if ($settings.LogEnabled) { 'ON' } else { 'OFF' }).$restartNote"
            }
            'Open capture folder'  { Start-Process explorer.exe $settings.LogDir }
            'Remove firewall rule' {
                Remove-NetFirewallRule -DisplayName $RuleName -ErrorAction Stop
                $message = 'Firewall rule removed.'
            }
        }
    } catch {
        $message = "Failed: $($_.Exception.Message)"
    }
}
