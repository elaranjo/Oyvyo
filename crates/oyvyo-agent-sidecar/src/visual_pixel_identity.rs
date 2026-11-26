//! Exact decoded-sample identity, not a semantic claim about task progress.
use oyvyo_core::types::EffectVerificationLimits;
use sha2::{Digest, Sha256};
use std::io::Cursor;
use std::sync::atomic::{AtomicBool, Ordering};

const DECODE_BUDGET: usize = 64 * 1024 * 1024;
const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
fn framing(bytes: &[u8]) -> Result<(), &'static str> {
    if bytes.len() < 45 || &bytes[..8] != PNG_SIGNATURE {
        return Err("invalid PNG framing");
    }
    let mut offset = 8;
    let mut idat = false;
    while offset + 12 <= bytes.len() {
        let size = u32::from_be_bytes(bytes[offset..offset + 4].try_into().unwrap()) as usize;
        let end = offset
            .checked_add(12)
            .and_then(|value| value.checked_add(size))
            .filter(|&end| end <= bytes.len())
            .ok_or("truncated PNG chunk")?;
        let kind = &bytes[offset + 4..offset + 8];
        if offset == 8 && (kind != b"IHDR" || size != 13) {
            return Err("invalid PNG header");
        }
        if matches!(kind, b"acTL" | b"fcTL" | b"fdAT") {
            return Err("animated recovery frame is unsupported");
        }
        if kind == b"IDAT" {
            idat = true;
        }
        if kind == b"IEND" {
            return if size == 0 && end == bytes.len() && idat {
                Ok(())
            } else {
                Err("invalid PNG ending")
            };
        }
        offset = end;
    }
    Err("incomplete PNG frame")
}
pub fn digest_png(
    bytes: &[u8],
    limits: &EffectVerificationLimits,
    cancelled: &AtomicBool,
) -> Result<String, &'static str> {
    let check_cancelled = || {
        if cancelled.load(Ordering::Relaxed) {
            Err("recovery frame decoding cancelled")
        } else {
            Ok(())
        }
    };
    check_cancelled()?;
    if bytes.len() > limits.max_capture_bytes as usize {
        return Err("recovery frame exceeds encoded bound");
    }
    framing(bytes)?;
    let mut decoder = png::Decoder::new_with_limits(
        Cursor::new(bytes),
        png::Limits {
            bytes: DECODE_BUDGET,
        },
    );
    decoder.set_ignore_text_chunk(true);
    decoder.set_ignore_iccp_chunk(true);
    // Expand palettes/tRNS/sub-byte grayscale while preserving all 16-bit samples.
    decoder.set_transformations(png::Transformations::EXPAND);
    let header = decoder
        .read_header_info()
        .map_err(|_| "invalid PNG header")?;
    let (width, height) = (header.width, header.height);
    if width == 0
        || height == 0
        || width > u32::from(limits.max_capture_width)
        || height > u32::from(limits.max_capture_height)
    {
        return Err("decoded frame exceeds dimension bounds");
    }
    let mut reader = decoder.read_info().map_err(|_| "invalid PNG metadata")?;
    if reader.info().animation_control.is_some() {
        return Err("animated recovery frame is unsupported");
    }
    let size = reader
        .output_buffer_size()
        .filter(|&size| size <= DECODE_BUDGET)
        .ok_or("decoded frame exceeds allocation bound")?;
    // The decoder's internal budget excludes this caller-owned allocation.
    let mut output = Vec::new();
    output
        .try_reserve_exact(size)
        .map_err(|_| "decoded frame allocation unavailable")?;
    output.resize(size, 0);
    let info = reader
        .next_frame(&mut output)
        .map_err(|_| "invalid PNG pixel data")?;
    reader
        .finish()
        .map_err(|_| "invalid PNG ending or checksum")?;
    check_cancelled()?;
    if info.width != width || info.height != height {
        return Err("PNG frame dimensions changed");
    }
    let channels = match info.color_type {
        png::ColorType::Grayscale => 1,
        png::ColorType::GrayscaleAlpha => 2,
        png::ColorType::Rgb => 3,
        png::ColorType::Rgba => 4,
        _ => return Err("unsupported decoded color type"),
    };
    let sample_bytes = match info.bit_depth {
        png::BitDepth::Eight => 1,
        png::BitDepth::Sixteen => 2,
        _ => return Err("unsupported decoded sample depth"),
    };
    let stride = channels * sample_bytes;
    let pixels = (width as usize)
        .checked_mul(height as usize)
        .ok_or("decoded pixel count overflow")?;
    if info.buffer_size()
        != pixels
            .checked_mul(stride)
            .ok_or("decoded frame size overflow")?
    {
        return Err("decoded frame size mismatch");
    }
    let mut hash = Sha256::new();
    hash.update(b"oyvyo.decoded-rgba16.v1");
    hash.update(width.to_be_bytes());
    hash.update(height.to_be_bytes());
    for (index, pixel) in output[..info.buffer_size()]
        .chunks_exact(stride)
        .enumerate()
    {
        if index % 4096 == 0 {
            check_cancelled()?;
        }
        let sample = |channel: usize| {
            if sample_bytes == 1 {
                u16::from(pixel[channel]) * 257
            } else {
                u16::from_be_bytes([pixel[channel * 2], pixel[channel * 2 + 1]])
            }
        };
        let mut rgba = match channels {
            1 => [sample(0), sample(0), sample(0), u16::MAX],
            2 => [sample(0), sample(0), sample(0), sample(1)],
            3 => [sample(0), sample(1), sample(2), u16::MAX],
            4 => [sample(0), sample(1), sample(2), sample(3)],
            _ => unreachable!(),
        };
        if rgba[3] == 0 {
            rgba[..3].fill(0);
        }
        for sample in rgba {
            hash.update(sample.to_be_bytes());
        }
    }
    check_cancelled()?;
    Ok(format!("{:x}", hash.finalize()))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    pub fn encode(
        color: png::ColorType,
        depth: png::BitDepth,
        width: u32,
        height: u32,
        data: &[u8],
        metadata: bool,
    ) -> Vec<u8> {
        let mut bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut bytes, width, height);
            encoder.set_color(color);
            encoder.set_depth(depth);
            if metadata {
                encoder.set_compression(png::Compression::Fastest);
                encoder
                    .add_text_chunk(
                        "Comment".into(),
                        "Same pixels, different encoding metadata".into(),
                    )
                    .unwrap();
                encoder.set_filter(png::Filter::NoFilter);
            }
            let mut writer = encoder.write_header().unwrap();
            writer.write_image_data(data).unwrap();
        }
        bytes
    }
    fn identity(bytes: &[u8]) -> String {
        digest_png(
            bytes,
            &EffectVerificationLimits::default(),
            &AtomicBool::new(false),
        )
        .unwrap()
    }
    #[test]
    fn equal_pixels_match_across_metadata_color_layout_and_sample_depth() {
        let rgb = encode(
            png::ColorType::Rgb,
            png::BitDepth::Eight,
            1,
            1,
            &[100, 100, 100],
            false,
        );
        let metadata = encode(
            png::ColorType::Rgb,
            png::BitDepth::Eight,
            1,
            1,
            &[100, 100, 100],
            true,
        );
        let gray = encode(
            png::ColorType::Grayscale,
            png::BitDepth::Eight,
            1,
            1,
            &[100],
            false,
        );
        let rgba = encode(
            png::ColorType::Rgba,
            png::BitDepth::Eight,
            1,
            1,
            &[100, 100, 100, 255],
            false,
        );
        let sixteen = encode(
            png::ColorType::Grayscale,
            png::BitDepth::Sixteen,
            1,
            1,
            &(100_u16 * 257).to_be_bytes(),
            false,
        );
        assert_ne!(rgb, metadata);
        for other in [metadata, gray, rgba, sixteen] {
            assert_eq!(identity(&rgb), identity(&other));
        }
    }
    #[test]
    fn actual_sample_or_geometry_changes_are_distinct_without_claiming_relevance() {
        let one = encode(
            png::ColorType::Rgb,
            png::BitDepth::Eight,
            1,
            1,
            &[1, 2, 3],
            false,
        );
        let changed = encode(
            png::ColorType::Rgb,
            png::BitDepth::Eight,
            1,
            1,
            &[1, 2, 4],
            false,
        );
        assert_ne!(identity(&one), identity(&changed));
        let wide = encode(
            png::ColorType::Rgb,
            png::BitDepth::Eight,
            2,
            1,
            &[1, 2, 3, 1, 2, 3],
            false,
        );
        let tall = encode(
            png::ColorType::Rgb,
            png::BitDepth::Eight,
            1,
            2,
            &[1, 2, 3, 1, 2, 3],
            false,
        );
        assert_ne!(identity(&wide), identity(&tall));
    }
    #[test]
    fn invisible_rgb_beneath_zero_alpha_is_not_new_visual_evidence() {
        let one = encode(
            png::ColorType::Rgba,
            png::BitDepth::Eight,
            1,
            1,
            &[1, 2, 3, 0],
            false,
        );
        let two = encode(
            png::ColorType::Rgba,
            png::BitDepth::Eight,
            1,
            1,
            &[200, 250, 100, 0],
            false,
        );
        assert_eq!(identity(&one), identity(&two));
    }
    #[test]
    fn palette_transparency_and_subbyte_grayscale_expand_to_the_same_samples() {
        let mut indexed = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut indexed, 1, 1);
            encoder.set_color(png::ColorType::Indexed);
            encoder.set_depth(png::BitDepth::One);
            encoder.set_palette(vec![30, 60, 90, 200, 0, 0]);
            encoder.set_trns(vec![128, 255]);
            encoder
                .write_header()
                .unwrap()
                .write_image_data(&[0])
                .unwrap();
        }
        let rgba = encode(
            png::ColorType::Rgba,
            png::BitDepth::Eight,
            1,
            1,
            &[30, 60, 90, 128],
            false,
        );
        assert_eq!(identity(&indexed), identity(&rgba));
        let subbyte = encode(
            png::ColorType::Grayscale,
            png::BitDepth::One,
            1,
            1,
            &[0b10000000],
            false,
        );
        let white = encode(
            png::ColorType::Rgb,
            png::BitDepth::Eight,
            1,
            1,
            &[255, 255, 255],
            false,
        );
        assert_eq!(identity(&subbyte), identity(&white));
        let sixteen = encode(
            png::ColorType::Grayscale,
            png::BitDepth::Sixteen,
            1,
            1,
            &[0x64, 0x64],
            false,
        );
        let changed = encode(
            png::ColorType::Grayscale,
            png::BitDepth::Sixteen,
            1,
            1,
            &[0x64, 0x65],
            false,
        );
        assert_ne!(identity(&sixteen), identity(&changed));
    }
    #[test]
    fn corruption_truncation_trailing_data_animation_and_bounds_are_rejected() {
        let good = encode(
            png::ColorType::Rgb,
            png::BitDepth::Eight,
            1,
            1,
            &[1, 2, 3],
            false,
        );
        let mut bad = good.clone();
        let idat = bad.windows(4).position(|chunk| chunk == b"IDAT").unwrap();
        bad[idat + 4] ^= 0xff;
        let mut trailing = good.clone();
        trailing.push(0);
        let mut animated = good.clone();
        animated.splice(33..33, [0, 0, 0, 0, b'a', b'c', b'T', b'L', 0, 0, 0, 0]);
        for bytes in [bad, good[..good.len() - 1].to_vec(), trailing, animated] {
            assert!(digest_png(
                &bytes,
                &EffectVerificationLimits::default(),
                &AtomicBool::new(false)
            )
            .is_err());
        }
        let large = encode(
            png::ColorType::Grayscale,
            png::BitDepth::Eight,
            1921,
            1,
            &vec![1; 1921],
            false,
        );
        assert!(digest_png(
            &large,
            &EffectVerificationLimits::default(),
            &AtomicBool::new(false)
        )
        .is_err());
        assert!(digest_png(
            &good,
            &EffectVerificationLimits::default(),
            &AtomicBool::new(true)
        )
        .is_err());
    }
    #[test]
    fn legacy_header_only_fixture_has_invalid_idat_crc_and_is_not_visual_evidence() {
        use base64::Engine;
        let bytes=base64::engine::general_purpose::STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1ZkAAAAASUVORK5CYII=").unwrap();
        assert_eq!(
            digest_png(
                &bytes,
                &EffectVerificationLimits::default(),
                &AtomicBool::new(false)
            ),
            Err("invalid PNG pixel data")
        );
    }
    #[test]
    fn full_frame_lossless_reencoding_preserves_decoded_identity() {
        let input = if let Some(path) = std::env::var_os("OYVYO_PIXEL_FRAME_FIXTURE_PATH") {
            std::fs::read(path).expect("explicit native frame fixture must exist")
        } else {
            encode(
                png::ColorType::Rgb,
                png::BitDepth::Eight,
                2,
                2,
                &[100; 12],
                false,
            )
        };
        let mut decoder = png::Decoder::new(Cursor::new(&input));
        decoder.set_transformations(png::Transformations::EXPAND);
        let mut reader = decoder.read_info().unwrap();
        let mut buffer = vec![0; reader.output_buffer_size().unwrap()];
        let frame = reader.next_frame(&mut buffer).unwrap();
        reader.finish().unwrap();
        let recoded = encode(
            frame.color_type,
            frame.bit_depth,
            frame.width,
            frame.height,
            &buffer[..frame.buffer_size()],
            true,
        );
        assert_ne!(input, recoded);
        assert_eq!(identity(&input), identity(&recoded));
    }
}
