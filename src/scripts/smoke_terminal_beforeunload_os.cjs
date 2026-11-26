/* Interactive native dialog proof: operator chooses Stay then Close via the real OS UI. No scripted dialog choice. Models/approval are fixtures. */
process.env.OYVYO_TERMINAL_BEFOREUNLOAD_OS='1';
process.env.OYVYO_BROWSER_SMOKE_DIAGNOSTICS='1';
delete process.env.OYVYO_BROWSER_SMOKE_BEFOREUNLOAD_CHOICES;
require('./smoke_terminal_host_finalizer.cjs');
