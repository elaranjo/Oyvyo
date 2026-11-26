/* Real chat close -> host sanitized context -> explicit fixture-selected fresh window -> real runtime/CDP/Rust continuation. */
process.env.OYVYO_TERMINAL_RUNTIME_CONTINUATION='1';
require('./smoke_terminal_host_finalizer.cjs');
