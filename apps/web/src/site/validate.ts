export function passphraseError(value: string): string | null {
  if (value.trim() === "") return "Enter the practice passphrase.";
  if (value.length < 8) return "Use at least 8 characters.";
  if (value.length > 200) return "Use 200 characters or fewer.";
  return null;
}

export function legalNameError(value: string): string | null {
  const name = value.trim();
  if (name === "") return "Enter the legal name.";
  if (name.length > 200) return "Use 200 characters or fewer.";
  return null;
}

export function boundedTextError(value: string, max: number): string | null {
  if (value.trim().length > max)
    return `Use ${String(max)} characters or fewer.`;
  return null;
}

export function practiceCodeError(value: string): string | null {
  const code = value.trim();
  if (code.length < 4 || code.length > 40) return "Enter the practice code.";
  return null;
}

export function staffLabelError(value: string): string | null {
  const label = value.trim();
  if (label === "") return "Enter a staff label.";
  if (label.length > 80) return "Use 80 characters or fewer.";
  return null;
}

export function pinError(value: string, passphrase: string): string | null {
  const pin = value.trim();
  if (pin === "") return "Enter a PIN.";
  if (!/^\d{4,6}$/.test(pin)) return "Use 4 to 6 digits.";
  if (passphrase.trim() !== "" && pin === passphrase.trim()) {
    return "Use a PIN that differs from the practice passphrase.";
  }
  return null;
}

export function roomFieldError(value: string): string | null {
  const name = value.trim();
  if (name === "") return "Enter a room name.";
  if (name.length > 80) return "Use 80 characters or fewer.";
  return null;
}

export function duplicateRoomsError(rooms: readonly string[]): string | null {
  const seen = new Set<string>();
  for (const room of rooms) {
    const name = room.trim().toLocaleLowerCase();
    if (name === "") continue;
    if (seen.has(name)) return "Room names must differ.";
    seen.add(name);
  }
  return null;
}

export function errorProp(
  message: string | null | undefined,
): { error: string } | undefined {
  if (!message) return undefined;
  return { error: message };
}

export function nextSurgeryName(rooms: readonly string[]): string {
  for (let index = 1; index < 100; index += 1) {
    const candidate = `Surgery ${String(index)}`;
    const exists = rooms.some(
      (room) =>
        room.trim().toLocaleLowerCase() === candidate.toLocaleLowerCase(),
    );
    if (!exists) return candidate;
  }
  return "";
}
