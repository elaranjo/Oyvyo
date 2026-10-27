/* eslint-disable @typescript-eslint/no-var-requires */
const { spawnSync } = require("node:child_process");

function descendants(rows, rootPid) {
  const included = new Set([Number(rootPid)]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows) {
      if (included.has(row.parentPid) && !included.has(row.pid)) {
        included.add(row.pid);
        changed = true;
      }
    }
  }
  return rows.filter((row) => included.has(row.pid));
}

function sampleProcessTree(rootPid) {
  if (process.platform === "win32") {
    const script = [
      `$root = ${Number(rootPid)}`,
      "$all = @(Get-CimInstance Win32_Process)",
      "$ids = @($root)",
      "do {",
      "  $oldCount = $ids.Count",
      "  foreach ($item in $all) {",
      "    if (($ids -contains [int]$item.ParentProcessId) -and ($ids -notcontains [int]$item.ProcessId)) { $ids += [int]$item.ProcessId }",
      "  }",
      "} while ($ids.Count -gt $oldCount)",
      "@(Get-Process -Id $ids -ErrorAction SilentlyContinue | Select-Object @{Name='pid';Expression={$_.Id}}, @{Name='rssKb';Expression={[math]::Round($_.WorkingSet64 / 1KB)}}, @{Name='cpuSeconds';Expression={$_.CPU}}) | ConvertTo-Json -Compress"
    ].join(";");
    const result = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      {
        encoding: "utf8",
        timeout: 15000,
        windowsHide: true
      }
    );
    if (result.status !== 0) throw new Error(result.stderr || "PowerShell process sampling failed");
    const parsed = result.stdout.trim() ? JSON.parse(result.stdout) : [];
    const processes = parsed === null ? [] : Array.isArray(parsed) ? parsed : [parsed];
    return summarize(
      processes.map((item) => ({
        pid: Number(item.pid),
        rssKb: Number(item.rssKb),
        cpuSeconds: Number(item.cpuSeconds || 0)
      }))
    );
  }

  const result = spawnSync("ps", ["-axo", "pid=,ppid=,rss=,%cpu="], {
    encoding: "utf8",
    timeout: 15000
  });
  if (result.status !== 0) throw new Error(result.stderr || "ps process sampling failed");
  const rows = result.stdout.split(/\r?\n/).flatMap((line) => {
    const [pid, parentPid, rssKb, cpuPercent] = line.trim().split(/\s+/).map(Number);
    return Number.isFinite(pid) && Number.isFinite(parentPid)
      ? [{ pid, parentPid, rssKb, cpuPercent }]
      : [];
  });
  return summarize(descendants(rows, rootPid));
}

function summarize(processes) {
  return {
    processCount: processes.length,
    rssKb: processes.reduce((total, item) => total + (Number(item.rssKb) || 0), 0),
    processes: processes.map(({ pid, rssKb, cpuPercent, cpuSeconds }) => ({
      pid,
      rssKb,
      ...(Number.isFinite(cpuPercent) ? { cpuPercent } : {}),
      ...(Number.isFinite(cpuSeconds) ? { cpuSeconds } : {})
    }))
  };
}

module.exports = { sampleProcessTree };
