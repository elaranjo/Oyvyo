//! Nonblocking admission with bounded data, control, rejection and shutdown
//! reserves. FIFO dispatch is preserved; cancellation flags are applied by the
//! reader before publication. Persistent overload closes admission fail-closed.
use std::collections::VecDeque;
use std::sync::{Condvar, Mutex};

#[derive(Clone, Copy, Debug)]
pub enum Class {
    Data,
    Control,
    Rejection,
    Shutdown,
}
impl Class {
    fn index(self) -> usize {
        match self {
            Self::Data => 0,
            Self::Control => 1,
            Self::Rejection => 2,
            Self::Shutdown => 3,
        }
    }
}
const SLOTS: [usize; 4] = [32, 64, 32, 1];
const BYTES: [usize; 4] = [64 * 1024 * 1024, 1024 * 1024, 64 * 1024, 1024];
struct State<T> {
    queue: VecDeque<(T, Class, usize)>,
    slots: [usize; 4],
    bytes: [usize; 4],
    closed: bool,
    failure: Option<&'static str>,
}
pub struct Inbox<T> {
    state: Mutex<State<T>>,
    ready: Condvar,
    space: Condvar,
}
impl<T> Default for Inbox<T> {
    fn default() -> Self {
        Self {
            state: Mutex::new(State {
                queue: VecDeque::new(),
                slots: [0; 4],
                bytes: [0; 4],
                closed: false,
                failure: None,
            }),
            ready: Condvar::new(),
            space: Condvar::new(),
        }
    }
}
impl<T> Inbox<T> {
    pub fn push(
        &self,
        item: T,
        class: Class,
        bytes: usize,
        before_publish: impl FnOnce(&T),
    ) -> Result<(), T> {
        let mut state = self.state.lock().unwrap();
        let index = class.index();
        if state.closed
            || state.slots[index] >= SLOTS[index]
            || bytes > BYTES[index].saturating_sub(state.bytes[index])
        {
            return Err(item);
        }
        before_publish(&item);
        state.slots[index] += 1;
        state.bytes[index] += bytes;
        state.queue.push_back((item, class, bytes));
        self.ready.notify_one();
        Ok(())
    }
    // Only trusted output producers use this wait. Inbound admission stays
    // nonblocking so cancel/shutdown cannot be hidden behind a full data queue.
    pub fn push_wait(&self, item: T, class: Class, bytes: usize) -> Result<(), T> {
        let mut state = self.state.lock().unwrap();
        let index = class.index();
        if bytes > BYTES[index] {
            return Err(item);
        }
        loop {
            if state.closed {
                return Err(item);
            }
            if state.slots[index] < SLOTS[index]
                && bytes <= BYTES[index].saturating_sub(state.bytes[index])
            {
                state.slots[index] += 1;
                state.bytes[index] += bytes;
                state.queue.push_back((item, class, bytes));
                self.ready.notify_one();
                return Ok(());
            }
            state = self.space.wait(state).unwrap();
        }
    }
    pub fn pop(&self) -> Result<Option<T>, &'static str> {
        let mut state = self.state.lock().unwrap();
        loop {
            if let Some(failure) = state.failure {
                return Err(failure);
            }
            if let Some((item, class, bytes)) = state.queue.pop_front() {
                state.slots[class.index()] -= 1;
                state.bytes[class.index()] -= bytes;
                self.space.notify_all();
                return Ok(Some(item));
            }
            if state.closed {
                return Ok(None);
            }
            state = self.ready.wait(state).unwrap();
        }
    }
    pub fn close(&self) {
        let mut state = self.state.lock().unwrap();
        state.closed = true;
        self.ready.notify_all();
        self.space.notify_all();
    }
    pub fn fail(&self, reason: &'static str) {
        let mut state = self.state.lock().unwrap();
        state.closed = true;
        state.failure = Some(reason);
        state.queue.clear();
        state.slots = [0; 4];
        state.bytes = [0; 4];
        self.ready.notify_all();
        self.space.notify_all();
    }
    pub fn failure(&self) -> Option<&'static str> {
        self.state.lock().unwrap().failure
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn controls_and_shutdown_remain_admissible_when_data_and_rejections_are_full() {
        let inbox = Inbox::default();
        for n in 0..32 {
            assert!(inbox.push(n, Class::Data, 1, |_| {}).is_ok());
        }
        let mut tracked = false;
        assert_eq!(
            inbox.push(999, Class::Data, 1, |_| tracked = true),
            Err(999)
        );
        assert!(!tracked);
        for n in 32..64 {
            assert!(inbox.push(n, Class::Rejection, 1, |_| {}).is_ok());
        }
        for n in 64..128 {
            assert!(inbox.push(n, Class::Control, 1, |_| {}).is_ok());
        }
        assert_eq!(inbox.push(999, Class::Control, 1, |_| {}), Err(999));
        assert!(inbox.push(128, Class::Shutdown, 1, |_| {}).is_ok());
        inbox.close();
        for n in 0..129 {
            assert_eq!(inbox.pop(), Ok(Some(n)));
        }
        assert_eq!(inbox.pop(), Ok(None));
    }
    #[test]
    fn bytes_are_bounded_independently_of_slots_and_returned_after_pop() {
        let inbox = Inbox::default();
        for class in [
            Class::Data,
            Class::Control,
            Class::Rejection,
            Class::Shutdown,
        ] {
            let limit = BYTES[class.index()];
            assert!(inbox.push(1, class, limit, |_| {}).is_ok());
            assert_eq!(inbox.push(2, class, 1, |_| {}), Err(2));
            assert_eq!(inbox.pop(), Ok(Some(1)));
            assert!(inbox.push(3, class, limit, |_| {}).is_ok());
            assert_eq!(inbox.pop(), Ok(Some(3)));
        }
    }
    #[test]
    fn persistent_overload_discards_unprocessed_work_and_wakes_a_waiting_consumer() {
        let inbox = std::sync::Arc::new(Inbox::default());
        let consumer = std::sync::Arc::clone(&inbox);
        let worker = std::thread::spawn(move || consumer.pop());
        inbox.fail("request_queue_overloaded");
        assert_eq!(worker.join().unwrap(), Err("request_queue_overloaded"));
        assert_eq!(inbox.push(1, Class::Data, 1, |_| {}), Err(1));
        let queued = Inbox::default();
        queued.push(2, Class::Data, 1, |_| {}).unwrap();
        queued.fail("request_queue_overloaded");
        assert_eq!(queued.pop(), Err("request_queue_overloaded"));
    }
}
