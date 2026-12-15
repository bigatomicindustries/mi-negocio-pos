import { useSyncExternalStore } from "react";

const key = "mybusiness.pos.sidebar";
const eventName = "pos-sidebar-change";
let temporary: boolean | undefined;

function snapshot() {
  if (temporary !== undefined) return temporary;
  try {
    return localStorage.getItem(key) === "collapsed";
  } catch {
    return false;
  }
}

function subscribe(notify: () => void) {
  function sync(event: StorageEvent) {
    if (event.key !== null && event.key !== key) return;
    temporary = undefined;
    notify();
  }
  window.addEventListener("storage", sync);
  window.addEventListener(eventName, notify);
  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener(eventName, notify);
  };
}

function setCollapsed(value: boolean) {
  try {
    localStorage.setItem(key, value ? "collapsed" : "expanded");
    temporary = undefined;
  } catch {
    temporary = value;
  }
  window.dispatchEvent(new Event(eventName));
}

export function useSidebar() {
  const collapsed = useSyncExternalStore(subscribe, snapshot, () => false);
  return [collapsed, setCollapsed] as const;
}
