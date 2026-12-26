// A hard stop for a call to another service. The SDK's own timeouts bound one
// attempt; they do not bound a call (a throttling answer can stretch the wait
// before a retry), and the function has to answer inside its own timeout.

/** An error whose `name` says which deadline passed. */
export class DeadlineError extends Error {
	constructor(name: string) {
		super('the call ran past its deadline');
		this.name = name;
	}
}

/**
 * Runs `start` and rejects with a DeadlineError named `name` if it has not
 * settled within `ms`. The signal handed to `start` is aborted at that moment
 * so the call lets go of its socket.
 */
export async function withDeadline<T>(
	name: string,
	ms: number,
	start: (signal: AbortSignal) => Promise<T>
): Promise<T> {
	const abort = new AbortController();
	// Through an async function, so a `start` that throws at once, or hands back
	// a plain value, is a settled promise like any other.
	const running = (async () => start(abort.signal))();
	// The race's loser must not surface later as an unhandled rejection.
	running.catch(() => undefined);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const deadline = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			const error = new DeadlineError(name);
			abort.abort(error);
			reject(error);
		}, ms);
	});
	try {
		return await Promise.race([running, deadline]);
	} finally {
		clearTimeout(timer);
	}
}
