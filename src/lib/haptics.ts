import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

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

export async function hapticLight(): Promise<void> {
  if (!isNativeHapticsSupported()) return;
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    // Ignore on emulators or unsupported devices
  }
}

export async function hapticMedium(): Promise<void> {
  if (!isNativeHapticsSupported()) return;
  try {
    await Haptics.impact({ style: ImpactStyle.Medium });
  } catch {
    // Ignore on emulators or unsupported devices
  }
}

export async function hapticSuccess(): Promise<void> {
  if (!isNativeHapticsSupported()) return;
  try {
    await Haptics.notification({ type: NotificationType.Success });
  } catch {
    // Ignore on emulators or unsupported devices
  }
}

export async function hapticWarning(): Promise<void> {
  if (!isNativeHapticsSupported()) return;
  try {
    await Haptics.notification({ type: NotificationType.Warning });
  } catch {
    // Ignore on emulators or unsupported devices
  }
}

export async function hapticSelection(): Promise<void> {
  if (!isNativeHapticsSupported()) return;
  try {
    await Haptics.selectionChanged();
  } catch {
    // Fallback quietly
  }
}
