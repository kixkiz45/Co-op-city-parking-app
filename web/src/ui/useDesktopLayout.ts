import { useSyncExternalStore } from "react";

const query = window.matchMedia?.("(min-width: 960px)");

function subscribe(listener: () => void) {
  query?.addEventListener("change", listener);
  return () => query?.removeEventListener("change", listener);
}

export function useDesktopLayout() {
  return useSyncExternalStore(subscribe, () => query?.matches ?? false);
}
