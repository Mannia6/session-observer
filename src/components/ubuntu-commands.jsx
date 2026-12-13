import { useState } from "react";
import { Button, Group, Stack, Text } from "@mantine/core";
import { sessionCommands } from "../lib/session-commands";

export function UbuntuCommands({ session, sessionId, open }) {
  const [copyError, setCopyError] = useState("");
  const commands = sessionCommands(session, sessionId);

  return (
    <details className="session-command-panel" open={open}>
      <summary>Příkazy pro Ubuntu</summary>
      <Stack gap="xs" mt="xs">
        {[["Pracovní adresář", commands.cwd], ["Nová relace", commands.start], ["Pokračovat v relaci", commands.resume]].map(([label, value]) => (
          <Group key={label} gap="xs" align="start" wrap="nowrap">
            <Text size="xs" style={{ overflowWrap: "anywhere", flex: 1 }}><strong>{label}:</strong> {value || "Nedostupné"}</Text>
            {value && <Button size="compact-xs" variant="subtle" aria-label={`Kopírovat: ${label}`} onClick={async () => {
              try { await navigator.clipboard.writeText(value); setCopyError(""); } catch { setCopyError("Kopírování se nezdařilo."); }
            }}>Kopírovat</Button>}
          </Group>
        ))}
        {copyError && <Text size="xs" c="red" role="alert">{copyError}</Text>}
      </Stack>
    </details>
  );
}
