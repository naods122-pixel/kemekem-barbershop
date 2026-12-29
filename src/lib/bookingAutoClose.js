// Stage A frontend Rev3.3: the booking window's automatic close belongs to ONE workflow.
//
// The booking window closes by itself a few seconds after a success screen: 6 s after "Payment Submitted" and 5 s after
// a successful reschedule. Up to Rev3.2 that close was an unconditional setTimeout. Closing the window by hand (the
// "Return to home" button, Escape, the close button or the backdrop) did not cancel it. It therefore later closed and
// reset whatever booking window was open at that moment, including a new booking that the customer, or the administrator
// for a second walk-in, had already started.
//
// createBookingAutoClose() keeps at most ONE pending automatic close and ties it to the workflow that scheduled it.
//   * invalidate(): a new workflow begins (the window opened or closed, or the component is going away). The pending
//     automatic close is cancelled, and a close belonging to an earlier workflow can never act.
//   * schedule(ms, stillApplies, close): replaces any pending automatic close. When the time comes, close() runs only if
//     no new workflow began in between AND stillApplies() is still true at that moment (the same success screen is shown
//     and no submission is in flight).
//   * cancel(): cancels the pending automatic close (the workflow was closed by hand).
// The delays and what the close does are decided by the caller; this module only decides WHETHER it may still act.

export const BOOKING_SUCCESS_STEPS = Object.freeze(['submitted', 5]);   // "Payment Submitted" and the reschedule success screen
export const isBookingSuccessStep = (step) => BOOKING_SUCCESS_STEPS.includes(step);
export const emptyBookingForm = () => ({ serviceId: '', barberId: '', date: '', time: '', name: '', phone: '', email: '' });

export function createBookingAutoClose({ setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (handle) => clearTimeout(handle) } = {}) {
  let handle = null;
  let workflow = 0;
  const cancel = () => {
    if (handle !== null) { clearTimer(handle); handle = null; }
  };
  return {
    invalidate() { workflow += 1; cancel(); },
    schedule(ms, stillApplies, close) {
      cancel();
      const mine = workflow;
      handle = setTimer(() => {
        handle = null;
        if (mine !== workflow) return;                                   // another workflow began: never touch it
        if (typeof stillApplies === 'function' && !stillApplies()) return; // the success screen is no longer the one shown
        close();
      }, ms);
    },
    cancel,
    isPending: () => handle !== null,
  };
}
