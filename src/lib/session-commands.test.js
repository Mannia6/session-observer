import { expect, test } from "vitest";
import { sessionCommands } from "./session-commands";

test("příkazy bezpečně citují cestu a neznámou relaci nelze obnovit", () => {
  const id = "12345678-1234-1234-1234-123456789abc";
  const commands = sessionCommands({ cwd: "/tmp/a'b;$(touch x)", sourceType: "codex", sessionId: id }, id);
  expect(commands.start).toBe("cd '/tmp/a'\\''b;$(touch x)' && codex");
  expect(commands.resume).toBe(`${commands.start} resume '${id}'`);
  expect(sessionCommands({ cwd: "/tmp/test", sourceType: "claude", sessionId: "bad" }, "bad").resume).toBe("");
  expect(sessionCommands({ cwd: "relative", sourceType: "codex", sessionId: id }, id).start).toBe("");
  expect(sessionCommands({ cwd: "/tmp/test", sourceType: "codex", sessionId: id, isSubagent: true }, id).resume).toBe("");
  expect(sessionCommands({ cwd: "/tmp/test", sourceType: "claude", sessionId: id }, id).resume).toContain(`claude --resume '${id}'`);
});
