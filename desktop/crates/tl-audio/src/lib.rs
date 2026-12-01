//! The mixer. Step 4 mixes decoded tracks (gain, pan, fades, ducking), runs effects, measures peak and
//! loudness (EBU R128), and drives the playback clock that video follows. Step 1 fixes the basic
//! conversions every part of the mixer shares.

/// Decibels to a linear gain factor (`0 dB` → `1.0`, `-6 dB` → about `0.5`).
pub fn db_to_gain(db: f32) -> f32 {
    10f32.powf(db / 20.0)
}

/// A linear gain factor to decibels (silence is negative infinity).
pub fn gain_to_db(gain: f32) -> f32 {
    20.0 * gain.log10()
}

/// Equal-power pan: `pan` from -1 (left) to 1 (right) → (left gain, right gain); the centre is -3 dB each.
pub fn pan_gains(pan: f32) -> (f32, f32) {
    let angle = (pan.clamp(-1.0, 1.0) + 1.0) * std::f32::consts::FRAC_PI_4;
    (angle.cos(), angle.sin())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decibels_and_gain_convert_both_ways() {
        assert!((db_to_gain(0.0) - 1.0).abs() < 1e-6);
        assert!((db_to_gain(-6.0) - 0.501).abs() < 1e-3);
        assert!((gain_to_db(db_to_gain(-12.5)) + 12.5).abs() < 1e-4);
        assert_eq!(gain_to_db(0.0), f32::NEG_INFINITY);
    }

    #[test]
    fn equal_power_pan_keeps_power_constant() {
        for pan in [-1.0, -0.5, 0.0, 0.3, 1.0] {
            let (l, r) = pan_gains(pan);
            assert!((l * l + r * r - 1.0).abs() < 1e-6);
        }
        let (l, r) = pan_gains(-1.0);
        assert!((l - 1.0).abs() < 1e-6 && r.abs() < 1e-6);
    }
}
