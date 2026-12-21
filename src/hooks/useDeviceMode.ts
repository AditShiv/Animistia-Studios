import { useEffect, useState } from 'react';

export type DeviceMode = 'mobile' | 'desktop';
export type DevicePreference = 'auto' | 'mobile' | 'desktop';

function detectDeviceType(): DeviceMode {
  if (typeof window === 'undefined') return 'desktop';
  const width = window.innerWidth;
  const isCoarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent || ''
  );

  // Mobile/tablet touch devices or narrow viewports use simplified mobile UI
  if (width < 1024 || (isCoarsePointer && width < 1200) || (isMobileUa && width < 1200)) {
    return 'mobile';
  }
  return 'desktop';
}

export function useDeviceMode() {
  const [preference, setPreference] = useState<DevicePreference>('auto');
  const [detected, setDetected] = useState<DeviceMode>(() => detectDeviceType());

  useEffect(() => {
    const update = () => {
      setDetected(detectDeviceType());
    };
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  const deviceMode: DeviceMode = preference === 'auto' ? detected : preference;

  return {
    deviceMode,
    detectedDevice: detected,
    preference,
    setPreference,
  };
}
