<#
.SYNOPSIS
  Relays syslog (UDP) arriving on the Windows host to a listener inside WSL2 (NAT mode).

.DESCRIPTION
  Dev-only alternative to networkingMode=mirrored. netsh portproxy cannot forward UDP,
  so this script listens on Windows UDP 514 and re-sends each datagram, byte for byte,
  to the WSL VM's eth0 address. The WSL IP is detected automatically and re-checked
  every 60 s (it changes when WSL restarts).

  NOTE: the forwarded packets arrive in WSL with the Windows host (172.x) as their source
  IP, not the switch's. Every line is therefore also printed (and optionally logged) here
  with the real sender address. Use -LogFile when capturing parser fixtures.

  First run must be elevated so the inbound firewall rule can be created. Later runs
  can be unelevated.

.EXAMPLE
  # Once, from an elevated PowerShell (creates the firewall rule, then keeps relaying):
  powershell -ExecutionPolicy Bypass -File .\syslog-relay.ps1 -AllowFrom 192.168.0.24

.EXAMPLE
  # Capture fixtures with the real source IP, forward to an unprivileged port in WSL:
  powershell -ExecutionPolicy Bypass -File .\syslog-relay.ps1 -TargetPort 5514 -LogFile C:\temp\syslog-capture.log

.EXAMPLE
  # Remove the firewall rule when done (elevated):
  powershell -ExecutionPolicy Bypass -File .\syslog-relay.ps1 -RemoveFirewallRule
#>
[CmdletBinding()]
param(
  # Address to listen on. 0.0.0.0 = all interfaces (the firewall rule limits who can reach it).
  [string]$ListenAddress = '0.0.0.0',
  [int]$ListenPort = 514,

  # WSL target. Leave WslIp empty to auto-detect eth0 of the (default or named) distribution.
  [string]$WslIp = '',
  [string]$Distribution = '',
  [int]$TargetPort = 514,

  # Remote addresses allowed through the Windows firewall (IPs, CIDRs or ranges).
  [string[]]$AllowFrom = @('192.168.0.24'),

  # Append "<receive time UTC>`t<source ip>:<port>`t<message>" lines here.
  [string]$LogFile = '',

  # Only print/log, do not forward to WSL.
  [switch]$NoForward,

  # Do not touch or check the firewall rule (e.g. when listening on 127.0.0.1 for a test).
  [switch]$SkipFirewall,

  [switch]$RemoveFirewallRule
)

$ErrorActionPreference = 'Stop'
# "powershell -File ... -AllowFrom a,b" passes one string; accept commas/spaces as separators.
$AllowFrom = @($AllowFrom -split '[,\s]+' | Where-Object { $_ })
$RuleName = 'net-monitor syslog relay (UDP {0})' -f $ListenPort

function Test-Admin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  return ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-WslIp {
  # 1) Windows' neighbor table on the WSL vEthernet adapter. Cheap, and safe from an elevated
  #    shell (wsl.exe there may talk to a separate admin-token WSL instance).
  $adapter = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
             Where-Object { $_.InterfaceAlias -like 'vEthernet (WSL*' } | Select-Object -First 1
  if ($adapter) {
    $prefix = ($adapter.IPAddress -split '\.')[0..1] -join '.'
    $n = Get-NetNeighbor -AddressFamily IPv4 -InterfaceIndex $adapter.InterfaceIndex -ErrorAction SilentlyContinue |
         Where-Object { $_.IPAddress -like "$prefix.*" -and $_.State -ne 'Permanent' -and
                        $_.State -ne 'Unreachable' -and $_.IPAddress -ne $adapter.IPAddress } |
         Sort-Object { if ($_.State -eq 'Reachable') { 0 } else { 1 } } | Select-Object -First 1
    if ($n) { return $n.IPAddress }
  }
  # 2) Ask WSL itself.
  $wslArgs = @()
  if ($Distribution) { $wslArgs += @('-d', $Distribution) }
  # --cd /: otherwise wsl.exe tries to chdir into the caller's (possibly \\wsl$) directory.
  $wslArgs += @('--cd', '/', '-e', 'ip', '-4', '-o', 'addr', 'show', 'eth0')
  # PS 5.1 turns native stderr into terminating errors under 'Stop'; relax it for this call.
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { $out = (& wsl.exe @wslArgs 2>&1 | ForEach-Object { "$_" }) -join ' ' }
  finally { $ErrorActionPreference = $prev }
  if ($out -match 'inet (\d{1,3}(?:\.\d{1,3}){3})/') { return $Matches[1] }
  throw "Could not detect the WSL eth0 address (wsl.exe output: '$out'). Pass -WslIp explicitly."
}

function Sync-FirewallRule {
  $wanted = ($AllowFrom | Sort-Object) -join ','
  $rule = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
  if ($rule) {
    $current = ((Get-NetFirewallAddressFilter -AssociatedNetFirewallRule $rule).RemoteAddress | Sort-Object) -join ','
    if ($current -eq $wanted -and $rule.Enabled -eq 'True') { return }
  }
  if (-not (Test-Admin)) {
    throw ("Firewall rule '$RuleName' is missing or out of date (want RemoteAddress=$wanted). " +
           "Run this script once from an elevated PowerShell, or pass -SkipFirewall.")
  }
  if ($rule) { $rule | Remove-NetFirewallRule }
  New-NetFirewallRule -DisplayName $RuleName -Direction Inbound -Action Allow -Protocol UDP `
    -LocalPort $ListenPort -RemoteAddress $AllowFrom -Profile Any | Out-Null
  Write-Host "Firewall rule '$RuleName' created (RemoteAddress=$wanted)."
}

if ($RemoveFirewallRule) {
  if (-not (Test-Admin)) { throw 'Removing the firewall rule needs an elevated PowerShell.' }
  Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Write-Host "Firewall rule '$RuleName' removed (if it existed)."
  return
}

if (-not $SkipFirewall) { Sync-FirewallRule }

$autoIp = -not $WslIp
$target = $null
if (-not $NoForward) {
  if ($autoIp) { $WslIp = Get-WslIp }
  $target = New-Object System.Net.IPEndPoint ([System.Net.IPAddress]::Parse($WslIp)), $TargetPort
}

$listenEp = New-Object System.Net.IPEndPoint ([System.Net.IPAddress]::Parse($ListenAddress)), $ListenPort
$listener = New-Object System.Net.Sockets.UdpClient
$listener.Client.SetSocketOption([System.Net.Sockets.SocketOptionLevel]::Socket,
                                 [System.Net.Sockets.SocketOptionName]::ReuseAddress, $false)
$listener.Client.Bind($listenEp)
$listener.Client.ReceiveTimeout = 1000   # lets Ctrl+C and the WSL IP re-check run
$sender = New-Object System.Net.Sockets.UdpClient   # separate socket: ICMP unreachable can't break the listener

$utf8NoBom = New-Object System.Text.UTF8Encoding $false   # no BOM: the log feeds parser fixtures
if ($LogFile) {
  $dir = Split-Path -Parent $LogFile
  if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
}

$dest = if ($NoForward) { '(not forwarding)' } else { "${WslIp}:$TargetPort" }
Write-Host "Listening on ${ListenAddress}:$ListenPort -> $dest. Ctrl+C to stop."

$lastCheck = Get-Date
$count = 0
try {
  while ($true) {
    if ($autoIp -and -not $NoForward -and ((Get-Date) - $lastCheck).TotalSeconds -ge 60) {
      $lastCheck = Get-Date
      try {
        $ip = Get-WslIp
        if ($ip -ne $WslIp) {
          Write-Host "WSL IP changed: $WslIp -> $ip"
          $WslIp = $ip
          $target = New-Object System.Net.IPEndPoint ([System.Net.IPAddress]::Parse($WslIp)), $TargetPort
        }
      } catch { Write-Warning $_.Exception.Message }
    }

    $remote = New-Object System.Net.IPEndPoint ([System.Net.IPAddress]::Any), 0
    try {
      $bytes = $listener.Receive([ref]$remote)
    } catch {
      $se = $_.Exception.GetBaseException()
      if ($se -is [System.Net.Sockets.SocketException] -and
          ($se.SocketErrorCode -eq 'TimedOut' -or $se.SocketErrorCode -eq 'ConnectionReset')) { continue }
      throw
    }

    $count++
    if (-not $NoForward) { [void]$sender.Send($bytes, $bytes.Length, $target) }

    $text = [System.Text.Encoding]::UTF8.GetString($bytes).TrimEnd("`r", "`n", [char]0)
    $stamp = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    $line = "{0}`t{1}:{2}`t{3}" -f $stamp, $remote.Address, $remote.Port, $text
    Write-Host $line
    if ($LogFile) { [System.IO.File]::AppendAllText($LogFile, $line + "`n", $utf8NoBom) }
  }
} finally {
  $listener.Close()
  $sender.Close()
  Write-Host "Stopped. $count message(s) relayed."
}
