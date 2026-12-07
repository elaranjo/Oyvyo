use std::io::{self, BufRead, Read, Write};
use zeroize::Zeroize;

use crate::protocol::MAX_LINE_BYTES;

pub(super) fn read_bounded_line<R: BufRead>(
    reader: &mut R,
) -> io::Result<Option<zeroize::Zeroizing<Vec<u8>>>> {
    let mut line = zeroize::Zeroizing::new(Vec::new());
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return if line.is_empty() {
                Ok(None)
            } else {
                Ok(Some(line))
            };
        }
        let newline = available.iter().position(|byte| *byte == b'\n');
        let take = newline.map_or(available.len(), |idx| idx + 1);
        if line.len().saturating_add(take) > MAX_LINE_BYTES {
            reader.consume(take);
            if newline.is_none() {
                loop {
                    let (consumed, found_newline) = {
                        let chunk = reader.fill_buf()?;
                        if chunk.is_empty() {
                            break;
                        }
                        match chunk.iter().position(|byte| *byte == b'\n') {
                            Some(idx) => (idx + 1, true),
                            None => (chunk.len(), false),
                        }
                    };
                    reader.consume(consumed);
                    if found_newline {
                        break;
                    }
                }
            }
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "protocol line exceeds 1 MiB",
            ));
        }
        line.extend_from_slice(&available[..take]);
        reader.consume(take);
        if newline.is_some() {
            return Ok(Some(line));
        }
    }
}

/// Small JSONL input buffer that wipes bytes as the protocol reader consumes
/// them. The standard `BufReader` retains consumed input until a later refill.
pub(super) struct ZeroizingBufReader<R> {
    inner: R,
    buffer: Vec<u8>,
    position: usize,
    filled: usize,
}

impl<R: Read> ZeroizingBufReader<R> {
    const CAPACITY: usize = 8 * 1024;

    pub(super) fn new(inner: R) -> Self {
        Self {
            inner,
            buffer: vec![0; Self::CAPACITY],
            position: 0,
            filled: 0,
        }
    }
}

impl<R: Read> BufRead for ZeroizingBufReader<R> {
    fn fill_buf(&mut self) -> io::Result<&[u8]> {
        if self.position >= self.filled {
            self.buffer.as_mut_slice().zeroize();
            self.position = 0;
            self.filled = self.inner.read(&mut self.buffer)?;
        }
        Ok(&self.buffer[self.position..self.filled])
    }

    fn consume(&mut self, amount: usize) {
        let end = self.position.saturating_add(amount).min(self.filled);
        self.buffer[self.position..end].zeroize();
        self.position = end;
    }
}

impl<R: Read> Read for ZeroizingBufReader<R> {
    fn read(&mut self, output: &mut [u8]) -> io::Result<usize> {
        if output.is_empty() {
            return Ok(0);
        }
        let available = self.fill_buf()?;
        let count = available.len().min(output.len());
        output[..count].copy_from_slice(&available[..count]);
        self.consume(count);
        Ok(count)
    }
}

impl<R> Drop for ZeroizingBufReader<R> {
    fn drop(&mut self) {
        self.buffer.as_mut_slice().zeroize();
    }
}

pub(super) fn write_json_line<W: Write, T: serde::Serialize>(
    writer: &mut W,
    value: &T,
) -> io::Result<()> {
    serde_json::to_writer(&mut *writer, value)?;
    writer.write_all(b"\n")?;
    writer.flush()
}

#[cfg(test)]
mod tests {
    use super::{read_bounded_line, write_json_line, ZeroizingBufReader};
    use std::io::{self, BufRead, Cursor, Write};

    #[test]
    fn reads_fragmented_lines_and_preserves_following_message() {
        let mut reader = Cursor::new(b"{\"protocol_version\":1}\nsecond\n");
        assert_eq!(
            read_bounded_line(&mut reader).unwrap().unwrap().as_slice(),
            b"{\"protocol_version\":1}\n"
        );
        assert_eq!(
            read_bounded_line(&mut reader).unwrap().unwrap().as_slice(),
            b"second\n"
        );
        assert!(read_bounded_line(&mut reader).unwrap().is_none());
    }

    #[test]
    fn preserves_a_final_unterminated_frame_at_eof() {
        let mut reader = Cursor::new(b"final-frame".as_slice());
        assert_eq!(
            read_bounded_line(&mut reader).unwrap().unwrap().as_slice(),
            b"final-frame"
        );
        assert!(read_bounded_line(&mut reader).unwrap().is_none());
    }

    #[test]
    fn zeroizing_protocol_reader_scrubs_consumed_input_before_refill() {
        let mut reader = ZeroizingBufReader::new(Cursor::new(b"synthetic-secret\nnext\n"));
        assert!(reader
            .fill_buf()
            .unwrap()
            .starts_with(b"synthetic-secret\n"));
        reader.consume(b"synthetic-secret\n".len());
        assert!(reader.buffer[..b"synthetic-secret\n".len()]
            .iter()
            .all(|byte| *byte == 0));
        assert!(reader.fill_buf().unwrap().starts_with(b"next\n"));
    }

    #[test]
    fn rejects_oversized_line_and_recovers_at_next_frame() {
        let mut data = vec![b'a'; crate::protocol::MAX_LINE_BYTES + 1];
        data.extend_from_slice(b"\nnext\n");
        let mut reader = Cursor::new(data);
        assert_eq!(
            read_bounded_line(&mut reader).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
        assert_eq!(
            read_bounded_line(&mut reader).unwrap().unwrap().as_slice(),
            b"next\n"
        );
    }

    #[test]
    fn writes_one_complete_jsonl_frame_and_flushes() {
        #[derive(Default)]
        struct FlushWriter {
            bytes: Vec<u8>,
            flushed: bool,
        }
        impl Write for FlushWriter {
            fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
                self.bytes.extend_from_slice(bytes);
                Ok(bytes.len())
            }
            fn flush(&mut self) -> io::Result<()> {
                self.flushed = true;
                Ok(())
            }
        }
        let mut writer = FlushWriter::default();
        write_json_line(&mut writer, &serde_json::json!({"type":"pong"})).unwrap();
        assert_eq!(writer.bytes, b"{\"type\":\"pong\"}\n");
        assert!(writer.flushed);
    }
}
