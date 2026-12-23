import { createJSONStorage, type StateStorage } from "zustand/middleware";

/** localStorage that never throws (private mode, quota, SSR). */
const storage: StateStorage = {
  getItem: (k) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* not persisted */ } },
  removeItem: (k) => { try { window.localStorage.removeItem(k); } catch { /* ignore */ } },
};

export const safeStorage = <T>() => createJSONStorage<T>(() => storage);
