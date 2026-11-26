//! UTF-16 transport without lossy OsString conversion. The comparator is supplied
//! by Windows (CompareStringOrdinal, ignore case); tests use an ASCII fixture.
use std::{cmp::Ordering, io};
const MAX_COMMAND: usize = 32767; // CreateProcessW, including the terminating NUL.
const MAX_ENVIRONMENT_ENTRIES: usize = 4096;
const MAX_ENVIRONMENT: usize = 1024 * 1024; // defensive bound, not a latency budget
fn invalid() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidInput,
        "invalid bounded worker launch data",
    )
}

pub(super) fn command_line(
    program: &[u16],
    args: impl IntoIterator<Item = Vec<u16>>,
) -> io::Result<Vec<u16>> {
    if program.is_empty()
        || program.len() > MAX_COMMAND - 3
        || program.contains(&0)
        || program.contains(&34)
    {
        return Err(invalid());
    }
    // CRT parses argv[0] as a pathname; its backslashes are literal.
    let mut out = vec![34];
    out.extend_from_slice(program);
    out.push(34);
    for arg in args {
        if arg.contains(&0) || arg.len() >= MAX_COMMAND {
            return Err(invalid());
        }
        if !out.is_empty() {
            out.push(32);
        }
        out.push(34);
        let mut slashes = 0;
        for unit in arg {
            if unit == 92 {
                slashes += 1;
                continue;
            }
            out.extend(std::iter::repeat_n(
                92,
                slashes * if unit == 34 { 2 } else { 1 },
            ));
            slashes = 0;
            if unit == 34 {
                out.push(92);
            }
            out.push(unit);
        }
        out.extend(std::iter::repeat_n(92, slashes * 2));
        out.push(34);
        if out.len() >= MAX_COMMAND {
            return Err(invalid());
        }
    }
    out.push(0);
    Ok(out)
}

pub(super) fn environment(
    inherited: impl IntoIterator<Item = (Vec<u16>, Vec<u16>)>,
    edits: impl IntoIterator<Item = (Vec<u16>, Option<Vec<u16>>)>,
    compare: impl Fn(&[u16], &[u16]) -> io::Result<Ordering>,
) -> io::Result<Vec<u16>> {
    let mut values: Vec<(Vec<u16>, Vec<u16>)> = Vec::new();
    let mut size = 1usize;
    for (key, value, inherited) in inherited
        .into_iter()
        .map(|(k, v)| (k, Some(v), true))
        .chain(edits.into_iter().map(|(k, v)| (k, v, false)))
    {
        // Inherited drive-current-directory entries such as =C: are legal.
        if key.is_empty()
            || key.contains(&0)
            || key.len() > 32767
            || key
                .iter()
                .enumerate()
                .any(|(i, &u)| u == 61 && !(inherited && i == 0 && key.len() > 1))
            || value
                .as_ref()
                .is_some_and(|v| v.contains(&0) || v.len() > MAX_ENVIRONMENT)
        {
            return Err(invalid());
        }
        let mut position = values.len();
        for (index, (existing, _)) in values.iter().enumerate() {
            match compare(existing, &key)? {
                Ordering::Equal => {
                    let (k, v) = values.remove(index);
                    size -= k.len() + v.len() + 2;
                    position = index;
                    break;
                }
                Ordering::Greater => {
                    position = index;
                    break;
                }
                Ordering::Less => {}
            }
        }
        if let Some(value) = value {
            if values.len() >= MAX_ENVIRONMENT_ENTRIES {
                return Err(invalid());
            }
            size = size
                .checked_add(key.len() + value.len() + 2)
                .filter(|s| *s <= MAX_ENVIRONMENT)
                .ok_or_else(invalid)?;
            values.insert(position, (key, value));
        }
    }
    let mut out = Vec::with_capacity(size.max(2));
    for (key, value) in values {
        out.extend(key);
        out.push(61);
        out.extend(value);
        out.push(0);
    }
    if out.is_empty() {
        out.push(0);
    }
    out.push(0);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn w(s: &str) -> Vec<u16> {
        s.encode_utf16().collect()
    }
    #[test]
    fn quotes_empty_spaces_quotes_and_trailing_slashes_without_changing_utf16() {
        let out = command_line(
            &w(r"C:\runtime\worker.exe"),
            [
                w(""),
                w("two words"),
                w("a\"b"),
                w("tail\\"),
                vec![0xd800, 0x20, 0xdc00],
            ],
        )
        .unwrap();
        let mut expected =
            w("\"C:\\runtime\\worker.exe\" \"\" \"two words\" \"a\\\"b\" \"tail\\\\\" \"");
        expected.extend([0xd800, 0x20, 0xdc00, 34, 0]);
        assert_eq!(out, expected);
        assert_eq!(
            command_line(&w("C:\\public\\"), []).unwrap(),
            w("\"C:\\public\\\"\0")
        );
    }
    #[test]
    fn backslashes_before_quotes_are_doubled_and_escaped() {
        assert_eq!(
            command_line(&w("worker"), [w("a\\\\\"b")]).unwrap(),
            w("\"worker\" \"a\\\\\\\\\\\"b\"\0")
        );
    }
    #[test]
    fn rejects_nul_program_quotes_and_oversized_command_lines() {
        for program in [w(""), w("bad\"program"), w("bad\0program")] {
            assert!(command_line(&program, []).is_err());
        }
        assert!(command_line(&w("worker"), [w("bad\0arg")]).is_err());
        assert!(command_line(&w("worker"), [vec![92; 32766]]).is_err());
        assert!(command_line(&w("worker"), vec![w("x"); 12000]).is_err());
    }
    fn compare(a: &[u16], b: &[u16]) -> io::Result<Ordering> {
        Ok(a.iter()
            .map(|u| if (65..=90).contains(u) { u + 32 } else { *u })
            .cmp(
                b.iter()
                    .map(|u| if (65..=90).contains(u) { u + 32 } else { *u }),
            ))
    }
    #[test]
    fn edits_remove_credentials_case_insensitively_preserve_hidden_entries_and_sort() {
        let inherited = [
            (w("Z"), w("last")),
            (w("oyvyo_gemini_api_key"), w("synthetic")),
            (w("=C:"), w(r"C:\public")),
            (w("PATH"), w("before")),
        ];
        let edits = [
            (w("OYVYO_GEMINI_API_KEY"), None),
            (w("Path"), Some(w("after"))),
            (w("A"), Some(vec![0xd800])),
        ];
        let out = environment(inherited, edits, compare).unwrap();
        let mut expected = w("=C:=C:\\public\0A=");
        expected.extend([0xd800, 0]);
        expected.extend(w("Path=after\0Z=last\0\0"));
        assert_eq!(out, expected);
    }
    #[test]
    fn empty_environment_is_double_nul_and_invalid_edits_or_comparator_fail_closed() {
        assert_eq!(environment([], [], compare).unwrap(), vec![0, 0]);
        let crowded = (0..=MAX_ENVIRONMENT_ENTRIES)
            .rev()
            .map(|i| (w(&format!("K{i:05}")), w("public")));
        assert!(environment(crowded, [], compare).is_err());
        for key in [w(""), w("=C:"), w("bad=key"), w("bad\0key")] {
            assert!(environment([], [(key, Some(w("public")))], compare).is_err());
        }
        assert!(environment([], [(w("A"), Some(w("bad\0value")))], compare).is_err());
        assert!(environment([], [(w("A"), Some(vec![65; MAX_ENVIRONMENT]))], compare).is_err());
        assert!(
            environment([(w("A"), w("a"))], [(w("B"), None)], |_, _| Err(
                io::Error::other("compare failed")
            ))
            .is_err()
        );
    }
}
