import { createReadStream, type ReadStream } from "node:fs";
import { createInterface, type Interface } from "node:readline";

function stdinIsTerminal(): boolean {
  return process.stdin.isTTY === true;
}

function nextLine(rl: Interface): Promise<string | null> {
  return new Promise((resolve) => {
    const onLine = (data: string) => {
      cleanup();
      resolve(data.replace(/\r$/, ""));
    };
    const onClose = () => {
      cleanup();
      resolve(null);
    };
    const cleanup = () => {
      rl.off("line", onLine);
      rl.off("close", onClose);
    };
    rl.once("line", onLine);
    rl.once("close", onClose);
  });
}

function setTtyEcho(enabled: boolean): boolean {
  try {
    // Operate on the controlling terminal explicitly so piped stdin keeps working.
    const result = Bun.spawnSync(["sh", "-c", `stty ${enabled ? "echo" : "-echo"} < /dev/tty`], {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    });
    return result.exitCode === 0;
  } catch {
    return false;
  }
}

function disableEchoUntilDone(): () => void {
  if (!setTtyEcho(false)) {
    throw new Error("Could not hide terminal input. Run the command from a supported terminal.");
  }
  const onInterrupt = () => {
    setTtyEcho(true);
    process.stderr.write("\n");
    process.exit(130);
  };
  const onTerminate = () => {
    setTtyEcho(true);
    process.stderr.write("\n");
    process.exit(143);
  };
  process.once("SIGINT", onInterrupt);
  process.once("SIGTERM", onTerminate);
  return () => {
    process.off("SIGINT", onInterrupt);
    process.off("SIGTERM", onTerminate);
    setTtyEcho(true);
  };
}

type TtyReader = { rl: Interface; stream: ReadStream; close(): void };

function openTtyReader(): TtyReader {
  // Read from /dev/tty instead of process.stdin: Bun's stdin stream does not
  // reliably deliver terminal input to node:readline, and /dev/tty keeps the
  // prompt working even when stdin is redirected.
  const stream = createReadStream("/dev/tty");
  const rl = createInterface({ input: stream, terminal: false });
  return {
    rl,
    stream,
    close() {
      rl.close();
      stream.destroy();
    },
  };
}

async function readTwiceFromTty(firstPrompt: string, confirmPrompt: string): Promise<string> {
  // One shared interface: a second `createInterface` would drop lines already
  // buffered by the first one (pasted input arrives all at once).
  const restoreEcho = disableEchoUntilDone();
  let reader: TtyReader | undefined;
  try {
    reader = openTtyReader();
    process.stderr.write(firstPrompt);
    const first = await nextLine(reader.rl);
    process.stderr.write(`\n${confirmPrompt}`);
    const second = await nextLine(reader.rl);
    if (first === null || second === null) {
      throw new Error("No input received. Run the command in a terminal and type each password.");
    }
    if (first !== second) {
      throw new Error("Passwords do not match. Run the command again.");
    }
    return first;
  } finally {
    reader?.close();
    restoreEcho();
    process.stderr.write("\n");
  }
}

async function readTwiceFromPipe(firstPrompt: string): Promise<string> {
  // Non-interactive fallback (piped stdin, CI): expect the password twice,
  // one per line, so typos are still caught without a TTY.
  process.stderr.write(firstPrompt);
  const text = await Bun.stdin.text();
  const lines = text.split("\n").map((line) => line.replace(/\r$/, ""));
  const [first, second] = lines;
  if (!first || second === undefined || second === "") {
    throw new Error("Expected the password twice on stdin (one per line).");
  }
  if (first !== second) {
    throw new Error("Passwords do not match. Run the command again.");
  }
  return first;
}

export async function readPasswordTwice(firstPrompt: string, confirmPrompt: string): Promise<string> {
  if (stdinIsTerminal()) {
    return readTwiceFromTty(firstPrompt, confirmPrompt);
  }
  return readTwiceFromPipe(firstPrompt);
}
