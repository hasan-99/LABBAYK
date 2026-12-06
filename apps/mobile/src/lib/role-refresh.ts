// Lets a screen tell SignedInHome that the account's role changed (e.g. a store invite was redeemed),
// so the right workspace opens straight away without restarting the app.
const listeners = new Set<() => void>();
export const requestRoleRefresh = () => { listeners.forEach((listener) => listener()); };
export function onRoleRefresh(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
