//! Each microphone capture uses an independent Wasm instance and sample clock.
use std::cell::RefCell;
const BLOCK: usize = 1024;
const PACKET_SAMPLES: usize = 640;
struct Resampler {
    ratio: f64,
    remaining: f64,
    sum: f64,
    input: [f32; BLOCK],
    output: [i16; BLOCK * 2],
    packet: [i16; PACKET_SAMPLES + BLOCK * 2],
    buffered: usize,
}
impl Resampler {
    fn new(rate: f64) -> Self {
        let ratio = rate / 16000.;
        Self {
            ratio,
            remaining: ratio,
            sum: 0.,
            input: [0.; BLOCK],
            output: [0; BLOCK * 2],
            packet: [0; PACKET_SAMPLES + BLOCK * 2],
            buffered: 0,
        }
    }
    fn push(&mut self, length: usize) -> usize {
        let mut written = 0;
        for &sample in &self.input[..length] {
            let mut available = 1.0_f64;
            while available > 1e-9 {
                let weight = available.min(self.remaining);
                self.sum += f64::from(sample) * weight;
                available -= weight;
                self.remaining -= weight;
                if self.remaining < 1e-9 {
                    let value = (self.sum / self.ratio).clamp(-1., 1.);
                    // As with Math.round, negative half samples round toward +infinity.
                    self.output[written] =
                        (value * if value < 0. { 32768. } else { 32767. } + 0.5).floor() as i16;
                    written += 1;
                    self.sum = 0.;
                    self.remaining = self.ratio;
                }
            }
        }
        written
    }
}
thread_local! { static MIC: RefCell<Resampler> = RefCell::new(Resampler::new(16000.)); }
#[no_mangle]
pub extern "C" fn pcm_reset(rate: f64) -> bool {
    if !(8000.0..=768000.0).contains(&rate) {
        return false;
    }
    MIC.with_borrow_mut(|mic| *mic = Resampler::new(rate));
    true
}
#[no_mangle]
pub extern "C" fn pcm_capacity() -> usize {
    BLOCK
}
#[no_mangle]
pub extern "C" fn pcm_input() -> *mut f32 {
    MIC.with_borrow_mut(|mic| mic.input.as_mut_ptr())
}
// Push at most one block and expose a packet upon reaching 40 ms of speech.
// A short final packet is available via pcm_flush before releasing the worklet.
#[no_mangle]
pub extern "C" fn pcm_packet() -> *const i16 {
    MIC.with_borrow(|mic| mic.packet.as_ptr())
}
#[no_mangle]
pub extern "C" fn pcm_packet_push(length: usize) -> usize {
    if length > BLOCK {
        return 0;
    }
    MIC.with_borrow_mut(|mic| {
        let count = mic.push(length);
        let end = mic.buffered + count;
        mic.packet[mic.buffered..end].copy_from_slice(&mic.output[..count]);
        mic.buffered = end;
        if end >= PACKET_SAMPLES {
            std::mem::take(&mut mic.buffered)
        } else {
            0
        }
    })
}
#[no_mangle]
pub extern "C" fn pcm_flush() -> usize {
    MIC.with_borrow_mut(|mic| std::mem::take(&mut mic.buffered))
}
fn counter(n: f64) -> bool {
    n.fract() == 0. && (0.0..=9_007_199_254_740_991.).contains(&n)
}
// Clearing a turn sets previous_version to infinity. Late events cannot reopen it.
#[no_mangle]
pub extern "C" fn accept_caption(previous_version: f64, version: f64) -> bool {
    counter(version) && version > previous_version
}
#[no_mangle]
pub extern "C" fn accept_progress(
    message_version: f64,
    previous_seq: f64,
    version: f64,
    seq: f64,
) -> bool {
    counter(version) && counter(seq) && message_version == version && seq > previous_seq
}

mod room;
mod views;
