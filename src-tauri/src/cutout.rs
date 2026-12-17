//! Finds the subject of a photo with macOS's own Vision, on this computer. Nothing is sent anywhere.

/// How much of each pixel belongs to the subject, row by row, for a `w` by `h` PNG. None when nothing was found, or
/// the system cannot look for it: macOS 13 and older, and Windows.
#[cfg(not(target_os = "macos"))]
pub fn mask(_png: &[u8], _w: usize, _h: usize) -> Option<Vec<u8>> {
    None
}

#[cfg(target_os = "macos")]
pub fn mask(png: &[u8], w: usize, h: usize) -> Option<Vec<u8>> {
    use objc2::rc::{autoreleasepool, Allocated, Retained};
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2::{msg_send, Encoding, RefEncode};
    use objc2_foundation::{NSArray, NSData, NSDictionary, NSError};
    use std::{ffi::c_void, ptr::null_mut};

    #[repr(C)]
    struct CVBuffer([u8; 0]);
    unsafe impl RefEncode for CVBuffer {
        const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("__CVBuffer", &[]));
    }
    #[link(name = "Vision", kind = "framework")]
    extern "C" {}
    #[link(name = "CoreVideo", kind = "framework")]
    extern "C" {
        fn CVPixelBufferLockBaseAddress(b: *mut CVBuffer, flags: u64) -> i32;
        fn CVPixelBufferUnlockBaseAddress(b: *mut CVBuffer, flags: u64) -> i32;
        fn CVPixelBufferGetBaseAddress(b: *mut CVBuffer) -> *const c_void;
        fn CVPixelBufferGetWidth(b: *mut CVBuffer) -> usize;
        fn CVPixelBufferGetHeight(b: *mut CVBuffer) -> usize;
        fn CVPixelBufferGetBytesPerRow(b: *mut CVBuffer) -> usize;
        fn CVPixelBufferGetPixelFormatType(b: *mut CVBuffer) -> u32;
        fn CVPixelBufferRelease(b: *mut CVBuffer);
    }
    const READ_ONLY: u64 = 1;

    // Looked up by name: the class came with macOS 14, and the app must still start without it.
    let request_class = AnyClass::get(c"VNGenerateForegroundInstanceMaskRequest")?;
    let handler_class = AnyClass::get(c"VNImageRequestHandler")?;
    autoreleasepool(|_| unsafe {
        let no_error: *mut *mut NSError = null_mut();
        let data = NSData::with_bytes(png);
        let options = NSDictionary::<AnyObject, AnyObject>::new();
        let handler: Allocated<AnyObject> = msg_send![handler_class, alloc];
        let handler: Retained<AnyObject> = msg_send![handler, initWithData: &*data, options: &*options];
        let request: Retained<AnyObject> = msg_send![request_class, new];
        let requests = NSArray::from_retained_slice(std::slice::from_ref(&request));
        let done: bool = msg_send![&*handler, performRequests: &*requests, error: no_error];
        if !done {
            return None;
        }
        let results: Option<Retained<NSArray<AnyObject>>> = msg_send![&*request, results];
        let found = results?.firstObject()?;
        let instances: Retained<AnyObject> = msg_send![&*found, allInstances];
        let buf: *mut CVBuffer = msg_send![
            &*found,
            generateScaledMaskForImageForInstances: &*instances,
            fromRequestHandler: &*handler,
            error: no_error
        ];
        if buf.is_null() {
            return None;
        }
        let mut out = None;
        if CVPixelBufferLockBaseAddress(buf, READ_ONLY) == 0 {
            let base = CVPixelBufferGetBaseAddress(buf).cast::<u8>();
            let row = CVPixelBufferGetBytesPerRow(buf);
            let size = (CVPixelBufferGetWidth(buf), CVPixelBufferGetHeight(buf));
            if !base.is_null() && size == (w, h) {
                match &CVPixelBufferGetPixelFormatType(buf).to_be_bytes() {
                    b"L00f" => {
                        let at = |x: usize, y: usize| base.add(y * row).cast::<f32>().add(x).read_unaligned();
                        let px = |i: usize| (at(i % w, i / w).clamp(0.0, 1.0) * 255.0).round() as u8;
                        out = Some((0..w * h).map(px).collect());
                    }
                    b"L008" => out = Some((0..w * h).map(|i| *base.add(i / w * row + i % w)).collect()),
                    _ => {}
                }
            }
            CVPixelBufferUnlockBaseAddress(buf, READ_ONLY);
        }
        CVPixelBufferRelease(buf);
        out
    })
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    /// By hand, on a real photo: KEYDUCK_PHOTO=cat.png cargo test cutout -- --ignored
    /// Writes the mask next to it as <name>.mask (one byte a pixel).
    #[test]
    #[ignore]
    fn finds_the_subject_of_a_real_photo() {
        let path = std::env::var("KEYDUCK_PHOTO").unwrap();
        let png = std::fs::read(&path).unwrap();
        let image = tauri::image::Image::from_bytes(&png).unwrap();
        let (w, h) = (image.width() as usize, image.height() as usize);
        let mask = super::mask(&png, w, h).expect("no subject found");
        let kept = mask.iter().filter(|&&a| a > 127).count();
        println!("{path}: {w}x{h}, subject {}%", kept * 100 / mask.len());
        assert!(kept > mask.len() / 50 && kept < mask.len() * 98 / 100);
        std::fs::write(format!("{path}.mask"), &mask).unwrap();
    }
}
