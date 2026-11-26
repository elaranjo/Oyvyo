/* Actual chat finalizer -> committed journal -> actual result inbox and volatile context store. Models/approval/notification sink are fixtures; explicit physical-close capability enabled in this harness only. */
process.env.OYVYO_TERMINAL_RESULT_PUBLICATION='1';
require('./smoke_terminal_host_finalizer.cjs');
