// «حدّث الآن»: the person asks for the newest version themselves. Look, download, and restart into it,
// saying each step. Kept free of the phone's modules so the order of the steps can be tested by itself.

export type UpdateNowStep = 'idle' | 'checking' | 'downloading' | 'restarting' | 'latest' | 'busy' | 'failed';

export type UpdateNowDeps = {
  check: () => Promise<{ isAvailable: boolean; isRollBackToEmbedded?: boolean }>;
  fetch: () => Promise<{ isNew: boolean; isRollBackToEmbedded?: boolean }>;
  reload: () => Promise<void>;
  /** Something that must not be cut off is running: an order being sent, something being saved. */
  busy: () => boolean;
  /** A downloaded version is already waiting on the phone. */
  pending: () => boolean;
  tell: (step: UpdateNowStep) => void;
  wait: (ms: number) => Promise<void>;
  /** Runs right before the restart (remembering the open page). Its failure does not stop the restart. */
  beforeRestart?: () => Promise<void>;
};

/** A weak connection gets a long time to download, but not for ever. */
export const UPDATE_NOW = { checkTimeout: 30_000, fetchTimeout: 5 * 60_000, pause: 900 };

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    work.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

/** Returns where it ended. `restarting` means the restart was asked for; the app is about to start again. */
export async function updateNow(deps: UpdateNowDeps, timing: typeof UPDATE_NOW = UPDATE_NOW): Promise<UpdateNowStep> {
  const end = (step: UpdateNowStep) => { deps.tell(step); return step; };
  if (deps.busy()) return end('busy');
  try {
    // A version that is already downloaded needs no look at the server (and works without a connection).
    if (!deps.pending()) {
      deps.tell('checking');
      const found = await within(deps.check(), timing.checkTimeout);
      if (found.isAvailable || found.isRollBackToEmbedded) {
        deps.tell('downloading');
        const got = await within(deps.fetch(), timing.fetchTimeout);
        if (!got.isNew && !got.isRollBackToEmbedded && !deps.pending()) return end('latest');
      } else if (!deps.pending()) return end('latest');
    }
    if (deps.busy()) return end('busy');
    deps.tell('restarting');
    await deps.wait(timing.pause);
    // Something started while the message was on the screen: the version stays downloaded and takes over later.
    if (deps.busy()) return end('busy');
    if (deps.beforeRestart) await deps.beforeRestart().catch(() => undefined);
    await deps.reload();
    return 'restarting';
  } catch {
    return end('failed');
  }
}
