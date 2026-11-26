/* Preserve the caller-cancellation entry point and environment name while
 * using the current cooperative-termination verifier and its frozen producer. */
if (!process.env.OYVYO_LAYA_TERMINATION_DIR && process.env.OYVYO_LAYA_CANCEL_DIR) {
  process.env.OYVYO_LAYA_TERMINATION_DIR = process.env.OYVYO_LAYA_CANCEL_DIR;
}
require('./verify_laya_cooperative_termination.cjs');
