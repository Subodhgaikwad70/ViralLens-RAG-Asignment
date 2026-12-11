let tail: Promise<void> = Promise.resolve();

export function enqueue(task: () => Promise<void>): void {
  tail = tail.then(task, () => task());
}
