import { expect, test, vi } from "vitest";
import { deviceName } from "./device-name.ts";

test("a Mac goes by the name its owner gave it", () => {
  expect(
    deviceName({
      platform: "darwin",
      hostname: () => "my-mac.fritz.box",
      computerName: () => "Ana’s MacBook Pro\n",
    }),
  ).toBe("Ana’s MacBook Pro");
});

test.each([
  ["cannot be read", () => { throw new Error("ETIMEDOUT"); }],
  ["is empty", () => "\n"],
])("a Mac whose friendly name %s goes by its host name", (_, computerName) => {
  expect(
    deviceName({ platform: "darwin", hostname: () => "my-mac.fritz.box", computerName }),
  ).toBe("my-mac");
});

test.each([
  ["my-mac.local", "my-mac"],
  ["build.internal.example", "build"],
  ["plain", "plain"],
  ["", undefined],
])("elsewhere the host name %j becomes %j", (host, expected) => {
  const computerName = vi.fn(() => "unused");

  expect(deviceName({ platform: "linux", hostname: () => host, computerName })).toBe(expected);
  expect(computerName).not.toHaveBeenCalled();
});

test("a name is one printable line of at most 64 characters", () => {
  const computerName = () => `a\u0007${"é".repeat(80)}`;

  expect(deviceName({ platform: "darwin", hostname: () => "h", computerName })).toBe(
    `a${"é".repeat(63)}`,
  );
});

test("a host name that cannot be read is left out", () => {
  const hostname = () => { throw new Error("ENOSYS"); };

  expect(deviceName({ platform: "linux", hostname })).toBeUndefined();
});
