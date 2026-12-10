import { expect, test } from "bun:test";
import { isRunnerProcess } from "../src/runner/service";

test.skipIf(process.platform === "win32")("a reused PID does not hold the runner lock", async () => {
  const other = Bun.spawn(["sleep", "30"]);
  const runner = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 30000)", "serve"]);
  try {
    expect(isRunnerProcess(other.pid)).toBe(false);
    expect(isRunnerProcess(runner.pid)).toBe(true);
  } finally {
    other.kill();
    runner.kill();
    await Promise.all([other.exited, runner.exited]);
  }
  expect(isRunnerProcess(other.pid)).toBe(false);
});
