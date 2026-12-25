let channel: MessageChannel | null = null;
const waiting: (() => void)[] = [];
/**
 * A fresh task: everything queued meanwhile (a scroll, a click, a frame of the page) runs first. A
 * posted message, not a timer, so a background tab does not slow work in slices to a slice a second.
 */
export function nextTask() {
  return new Promise<void>((resolve) => {
    if (!channel) {
      channel = new MessageChannel();
      channel.port1.onmessage = () => waiting.shift()?.();
    }
    waiting.push(resolve);
    channel.port2.postMessage(null);
  });
}
