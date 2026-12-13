

import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

/**
 * Lightweight native-safe haptics wrapper for Capacitor (iOS / Android).
 * Quietly no-ops in regular desktop/mobile Web browsers without errors.
 */
function isNativeHapticsSupported(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics');
  } catch {
    return false;
  }
}

export async function hapticLight(source?: 'age-wheel-scroll'): Promise<void> {
  if (source !== 'age-wheel-scroll' || !isNativeHapticsSupported()) return;
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    // Ignore on emulators or unsupported devices
  }
}

export async function hapticMedium(): Promise<void> {
  // Feedback is reserved for age-wheel scrolling.
}

export async function hapticSuccess(): Promise<void> {
  // Feedback is reserved for age-wheel scrolling.
}

export async function hapticWarning(): Promise<void> {
  // Feedback is reserved for age-wheel scrolling.
}
