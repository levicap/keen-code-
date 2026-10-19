# Live smoke test for the disposable localhost crawler-demo.local site only.
# Creates a temporary read-only key, revokes it in finally, and never prints it.
[CmdletBinding()]
param([Parameter(Mandatory)][pscredential]$Credential)

$ErrorActionPreference = 'Stop'
$apiBase = 'http://127.0.0.1:8080'
$collectorBase = 'http://127.0.0.1:8081'
$origin = 'http://localhost:3005'
$siteId = '01a15398-1c89-76c8-97f3-3f91d277619e'
$publicId = 'ffmhhnxg7po354kq'
$siteBase = "/api/v1/sites/$siteId"
$keyId = $null
$keyHeaders = @{}
$humanAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

function Assert-Test($Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}
function Send-Json([string]$Uri, $Body, [hashtable]$Headers = @{}) {
    $response = Invoke-WebRequest -Method Post -Uri $Uri -Headers $Headers -ContentType 'application/json' -Body ($Body | ConvertTo-Json -Depth 20 -Compress) -SkipHttpErrorCheck -TimeoutSec 15
    $data = if ($response.Content) { $response.Content | ConvertFrom-Json -AsHashtable } else { @{} }
    return @{ Status = [int]$response.StatusCode; Data = $data }
}
function Read-Dashboard([string]$Path) {
    Invoke-RestMethod -Uri "$apiBase$Path" -WebSession $demoSession -Headers $dashboardHeaders -TimeoutSec 15
}
function Invoke-MCP([string]$Method, $Params = @{}, [hashtable]$Headers = $keyHeaders) {
    Send-Json "$apiBase/api/v1/mcp" @{ jsonrpc = '2.0'; id = 1; method = $Method; params = $Params } $Headers
}
function Call-Tool([string]$Name, $Arguments) {
    $reply = Invoke-MCP 'tools/call' @{ name = $Name; arguments = $Arguments }
    Assert-Test ($reply.Status -eq 200 -and -not $reply.Data.error -and -not $reply.Data.result.isError) "MCP tool failed: $Name"
    return $reply.Data.result.structuredContent
}

$login = Invoke-RestMethod -Method Post -Uri "$apiBase/api/v1/auth/login" -Headers @{ Origin = $origin } -ContentType 'application/json' -Body (@{ email = $Credential.UserName; password = $Credential.GetNetworkCredential().Password } | ConvertTo-Json) -SessionVariable demoSession -TimeoutSec 15
$dashboardHeaders = @{ Origin = $origin; 'X-CSRF-Token' = $login.csrf_token }
$site = Read-Dashboard $siteBase
Assert-Test ($site.name -eq 'crawler-demo.local' -and $site.public_id -eq $publicId) 'Refusing to test any site except the local crawler demo.'

try {
    $created = Invoke-RestMethod -Method Post -Uri "$apiBase$siteBase/api-keys" -WebSession $demoSession -Headers $dashboardHeaders -ContentType 'application/json' -Body '{"name":"Temporary localhost MCP/bot smoke test"}'
    $keyId = $created.key.id
    $keyHeaders = @{ Authorization = "Bearer $($created.secret)"; Accept = 'application/json, text/event-stream' }

    Assert-Test ((Invoke-MCP 'initialize' @{} @{}).Status -eq 401) 'MCP accepted a missing credential.'
    $init = Invoke-MCP 'initialize' @{ protocolVersion = '2025-06-18'; capabilities = @{}; clientInfo = @{ name = 'keen-local-smoke-test'; version = '1' } }
    Assert-Test ($init.Status -eq 200 -and $init.Data.result.serverInfo.name -eq 'keen-analytics') 'MCP initialization failed.'
    $listed = Invoke-MCP 'tools/list'
    $names = @($listed.Data.result.tools | ForEach-Object { $_.name })
    Assert-Test ($names.Count -ge 30 -and $names -contains 'get_bot_traffic' -and $names -notcontains 'create_goal') 'Read-only MCP tool permissions are incorrect.'
    $denied = Invoke-MCP 'tools/call' @{ name = 'create_goal'; arguments = @{ name = 'Must not be created'; kind = 'purchase' } }
    Assert-Test ($denied.Data.result.isError -eq $true) 'A read-only site key was allowed to write.'

    $today = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow, $site.timezone).Date
    $monthStart = [DateTime]::new($today.Year, $today.Month, 1)
    $ranges = @(
        @{ Name = 'month'; From = $monthStart; To = $today; CompareFrom = $monthStart.AddMonths(-1); CompareTo = $monthStart.AddDays(-1) },
        @{ Name = '7 days'; From = $today.AddDays(-6); To = $today; CompareFrom = $today.AddDays(-13); CompareTo = $today.AddDays(-7) }
    )
    foreach ($range in $ranges) {
        $argsForTool = @{ period = 'custom'; from = $range.From.ToString('yyyy-MM-dd'); to = $range.To.ToString('yyyy-MM-dd'); compare = 'custom'; compare_from = $range.CompareFrom.ToString('yyyy-MM-dd'); compare_to = $range.CompareTo.ToString('yyyy-MM-dd'); filters = @(@{ dim = 'source'; op = 'is'; values = @('Google') }) }
        $query = "period=custom&from=$($argsForTool.from)&to=$($argsForTool.to)&compare=custom&compare_from=$($argsForTool.compare_from)&compare_to=$($argsForTool.compare_to)&f.source=Google"
        $dashboard = Read-Dashboard "$siteBase/stats/overview?$query"
        $mcp = Call-Tool 'get_overview' $argsForTool
        Assert-Test ($mcp.current.visitors -eq $dashboard.current.visitors -and $mcp.previous.visitors -eq $dashboard.previous.visitors) 'MCP and dashboard totals disagree.'
        Assert-Test ($mcp.current.visitors -gt 0 -and $mcp.previous.visitors -gt 0) 'Historical Google traffic is missing from one comparison period.'
        $series = Read-Dashboard "$siteBase/stats/timeseries?$query"
        Assert-Test ($series.points.Count -eq ($range.To - $range.From).Days + 1 -and $series.compare_points.Count -eq ($range.CompareTo - $range.CompareFrom).Days + 1) 'A chart period was truncated.'
        Assert-Test (@($series.points | Where-Object { $null -ne $_.visitors -and $_.visitors -gt 0 }).Count -gt 1 -and @($series.compare_points | Where-Object { $null -ne $_.visitors -and $_.visitors -gt 0 }).Count -gt 1) 'Both chart lines need multiple reportable data points.'
        Write-Output "PASS $($range.Name) comparison (Google): A=$($mcp.current.visitors), B=$($mcp.previous.visitors); chart buckets=$($series.points.Count)/$($series.compare_points.Count)"
    }

    # Trusted forwarding is simulated locally; this does not send requests to Google.
    $feed = Invoke-RestMethod 'https://developers.google.com/static/crawling/ipranges/common-crawlers.json' -TimeoutSec 15
    $googleIp = (($feed.prefixes | Where-Object ipv4Prefix | Select-Object -First 1).ipv4Prefix -split '/')[0]
    Assert-Test ($googleIp) 'No official Google crawler prefix available for the verification test.'
    $runPath = '/__keen_test__/bots-' + [guid]::NewGuid().ToString('N').Substring(0, 10)
    $forward = @{ hostname = 'crawler-demo.local'; path = "$runPath`?token=discard-this#fragment"; user_agent = $humanAgent; client_ip = '192.0.2.5' }
    $ready = $null
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        $ready = Send-Json "$collectorBase/api/v1/bot-events" $forward $keyHeaders
        if ($ready.Status -eq 202) { break }
        Start-Sleep -Milliseconds 500
    }
    Assert-Test ($ready.Status -eq 202 -and $ready.Data.recorded -eq $false) 'Collector key cache or human-forwarding classification failed.'
    $before = (Read-Dashboard "$siteBase/stats/overview?period=today").current.pageviews
    $forward.user_agent = 'GPTBot/1.0'
    for ($i = 0; $i -lt 12; $i++) {
        $sent = Send-Json "$collectorBase/api/v1/bot-events" $forward $keyHeaders
        Assert-Test ($sent.Status -eq 202 -and $sent.Data.recorded) 'GPTBot forwarding was not recorded.'
    }
    $forward.user_agent = 'Googlebot/2.1'; $forward.client_ip = $googleIp
    for ($i = 0; $i -lt 6; $i++) {
        $sent = Send-Json "$collectorBase/api/v1/bot-events" $forward $keyHeaders
        Assert-Test ($sent.Status -eq 202 -and $sent.Data.recorded) 'Verified Googlebot forwarding was not recorded.'
    }
    for ($i = 0; $i -lt 8; $i++) {
        $sent = Send-Json "$collectorBase/e" @{ s = $publicId; p = $runPath } @{ Origin = 'https://crawler-demo.local'; 'User-Agent' = 'ClaudeBot/1.0' }
        Assert-Test ($sent.Status -eq 202) 'Browser-route ClaudeBot request failed.'
    }
    $forward.hostname = 'not-this-site.example'
    Assert-Test ((Send-Json "$collectorBase/api/v1/bot-events" $forward $keyHeaders).Status -eq 403) 'Forwarding accepted another hostname.'
    $forward.hostname = 'crawler-demo.local'
    Assert-Test ((Send-Json "$collectorBase/api/v1/bot-events" $forward @{}).Status -eq 401) 'Forwarding accepted a missing key.'

    $encodedPath = [Uri]::EscapeDataString($runPath)
    $report = $null
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        $report = Read-Dashboard "$siteBase/stats/bots?period=today&page=$encodedPath"
        if ($report.requests -eq 26) { break }
        Start-Sleep -Milliseconds 500
    }
    Assert-Test ($report.requests -eq 26 -and $report.ai_requests -eq 20 -and $report.verified_requests -eq 6) 'Bot classification or official-IP verification totals are incorrect.'
    Assert-Test (((Read-Dashboard "$siteBase/stats/overview?period=today").current.pageviews) -eq $before) 'Bots entered the human traffic report.'
    $serialized = $report | ConvertTo-Json -Depth 20
    Assert-Test ($serialized -notmatch 'discard-this|fragment|192\.0\.2\.5|user_agent|visitor_id|session_id') 'Bot reporting leaked raw request data.'
    $mcpBots = Call-Tool 'get_bot_traffic' @{ period = 'today'; page = $runPath }
    Assert-Test ($mcpBots.requests -eq 26 -and $mcpBots.verified_requests -eq 6) 'MCP and dashboard bot reports disagree.'
    Write-Output 'PASS live bot pipeline: 12 unverified GPTBot + 8 ClaudeBot + 6 IP-verified Googlebot; human totals unchanged; raw request data discarded'

    $humanPath = $runPath + '-human'
    for ($i = 0; $i -lt 6; $i++) {
        # Proxy headers are intentionally not trusted by the local collector.
        # Six realistic browser versions give six anonymous identities without
        # weakening that setting or relying on spoofed client addresses.
        $controlAgent = $humanAgent.Replace('Chrome/140.0.0.0', "Chrome/140.0.7339.$(100 + $i)")
        $sent = Send-Json "$collectorBase/e" @{ s = $publicId; p = $humanPath } @{ Origin = 'https://crawler-demo.local'; 'User-Agent' = $controlAgent }
        Assert-Test ($sent.Status -eq 202) 'Human collection failed.'
    }
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        $human = Read-Dashboard "$siteBase/stats/overview?period=today&f.page=$([Uri]::EscapeDataString($humanPath))"
        if ($human.current.pageviews -eq 6) { break }
        Start-Sleep -Milliseconds 500
    }
    Assert-Test ($human.current.visitors -eq 6 -and $human.current.pageviews -eq 6) 'Expected six distinct human-control visitors and six pageviews.'
    Write-Output "PASS live human control: 6 visitors / 6 pageviews; MCP exposes $($names.Count) read-only tools"
}
finally {
    if ($keyId) {
        $null = Invoke-WebRequest -Method Delete -Uri "$apiBase$siteBase/api-keys/$keyId" -WebSession $demoSession -Headers $dashboardHeaders -TimeoutSec 15
        Assert-Test ((Invoke-MCP 'tools/list').Status -eq 401) 'Revoked MCP key still works.'
        Write-Output 'PASS temporary API key revoked; subsequent MCP requests return 401'
    }
}
