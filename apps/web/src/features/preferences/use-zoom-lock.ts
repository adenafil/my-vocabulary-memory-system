import { useSyncExternalStore } from "react";
import { isZoomLockEnabled, subscribeZoomLock } from "./zoom-lock";

const getServerSnapshot = () => false;

export function useZoomLockEnabled(): boolean {
  return useSyncExternalStore(subscribeZoomLock, isZoomLockEnabled, getServerSnapshot);
}
