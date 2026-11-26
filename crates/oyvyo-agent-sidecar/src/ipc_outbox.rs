//! One writer, bounded serialized frames, and a reserved lane for pure controls.
//! The ordered actor waits for bounded output space. The reader never waits;
//! saturation of its reserved pure-control lane terminates admission fail-closed.
use crate::{
    ipc_inbox::{Class, Inbox},
    protocol::MAX_LINE_BYTES,
};
use std::{
    io::{self, Write},
    sync::Arc,
};

#[derive(Default)]
pub struct Outbox {
    queue: Inbox<Vec<u8>>,
}
struct Frame(Vec<u8>);
impl Write for Frame {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > MAX_LINE_BYTES.saturating_sub(self.0.len()) {
            return Err(io::Error::other("response exceeds protocol frame limit"));
        }
        self.0.extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
impl Outbox {
    pub fn send(&self, response: &impl serde::Serialize, class: Class) -> Result<(), ()> {
        let mut frame = Frame(Vec::new());
        serde_json::to_writer(&mut frame, response).map_err(|_| ())?;
        frame.0.push(b'\n');
        let bytes = frame.0.len();
        self.queue
            .push(frame.0, class, bytes, |_| {})
            .map_err(|_| ())
    }
    pub fn send_ordered(&self, response: &impl serde::Serialize, class: Class) -> Result<(), ()> {
        let mut frame = Frame(Vec::new());
        serde_json::to_writer(&mut frame, response).map_err(|_| ())?;
        frame.0.push(b'\n');
        let bytes = frame.0.len();
        self.queue.push_wait(frame.0, class, bytes).map_err(|_| ())
    }
    pub fn pop(&self) -> Result<Option<Vec<u8>>, &'static str> {
        self.queue.pop()
    }
    pub fn close(&self) {
        self.queue.close();
    }
    pub fn fail(&self, code: &'static str) {
        self.queue.fail(code);
    }
}
pub struct CloseOnDrop(pub Arc<Outbox>);
impl Drop for CloseOnDrop {
    fn drop(&mut self) {
        self.0.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn data_saturation_preserves_control_and_shutdown_reserves() {
        let q = Outbox::default();
        for _ in 0..32 {
            q.send(&"data", Class::Data).unwrap();
        }
        assert!(q.send(&"overflow", Class::Data).is_err());
        for _ in 0..64 {
            q.send(&"control", Class::Control).unwrap();
        }
        assert!(q.send(&"overflow", Class::Control).is_err());
        q.send(&"shutdown", Class::Shutdown).unwrap();
        q.close();
        for _ in 0..32 {
            assert_eq!(q.pop().unwrap().unwrap(), b"\"data\"\n");
        }
        for _ in 0..64 {
            assert_eq!(q.pop().unwrap().unwrap(), b"\"control\"\n");
        }
        assert_eq!(q.pop().unwrap().unwrap(), b"\"shutdown\"\n");
        assert_eq!(q.pop(), Ok(None));
    }
    #[test]
    fn oversized_serialization_never_publishes_a_partial_frame() {
        let q = Outbox::default();
        assert!(q.send(&"x".repeat(MAX_LINE_BYTES), Class::Data).is_err());
        q.send(&"next", Class::Data).unwrap();
        q.close();
        assert_eq!(q.pop().unwrap().unwrap(), b"\"next\"\n");
        assert_eq!(q.pop(), Ok(None));
    }
    #[test]
    fn response_bytes_are_bounded_even_before_slot_saturation() {
        let q = Outbox::default();
        let large = "x".repeat(MAX_LINE_BYTES - 3);
        for _ in 0..8 {
            q.send(&large, Class::Data).unwrap();
        }
        assert!(q.send(&"x", Class::Data).is_err());
        q.fail("response_queue_overloaded");
        assert_eq!(q.pop(), Err("response_queue_overloaded"));
        assert!(q.send(&"next", Class::Control).is_err());
    }
    #[test]
    fn ordered_backpressure_releases_on_pop_without_consuming_control_reserve() {
        let q = Arc::new(Outbox::default());
        for _ in 0..32 {
            q.send(&"queued", Class::Data).unwrap();
        }
        let producer = Arc::clone(&q);
        let (started, waiting) = std::sync::mpsc::channel();
        let worker = std::thread::spawn(move || {
            started.send(()).unwrap();
            producer.send_ordered(&"next", Class::Data)
        });
        waiting.recv().unwrap();
        q.send(&"control", Class::Control).unwrap();
        assert_eq!(q.pop().unwrap().unwrap(), b"\"queued\"\n");
        assert!(worker.join().unwrap().is_ok());
        q.close();
        for _ in 0..31 {
            q.pop().unwrap().unwrap();
        }
        assert_eq!(q.pop().unwrap().unwrap(), b"\"control\"\n");
        assert_eq!(q.pop().unwrap().unwrap(), b"\"next\"\n");
    }
    #[test]
    fn close_or_failure_wakes_a_blocked_ordered_producer() {
        for fail in [false, true] {
            let q = Arc::new(Outbox::default());
            for _ in 0..32 {
                q.send(&"queued", Class::Data).unwrap();
            }
            let producer = Arc::clone(&q);
            let worker = std::thread::spawn(move || producer.send_ordered(&"next", Class::Data));
            if fail {
                q.fail("response_queue_overloaded");
            } else {
                q.close();
            }
            assert!(worker.join().unwrap().is_err());
        }
    }
    #[test]
    fn ordered_oversize_returns_error_instead_of_waiting_forever() {
        let q = Outbox::default();
        assert!(q
            .send_ordered(&"x".repeat(MAX_LINE_BYTES), Class::Data)
            .is_err());
        q.close();
        assert_eq!(q.pop(), Ok(None));
    }

    #[test]
    fn actor_exit_wakes_writer_even_during_panic() {
        let q = Arc::new(Outbox::default());
        let worker = Arc::clone(&q);
        let handle = std::thread::spawn(move || {
            let _close = CloseOnDrop(worker);
            panic!("controlled actor panic");
        });
        assert_eq!(q.pop(), Ok(None));
        assert!(handle.join().is_err());
    }
}
