import { hasCapability, type Capability } from "@dentax/domain";
import { practiceWords, type PracticeWords } from "./labels";
import { useWork } from "./session";
import type { RoleRecord, SessionView } from "./types";

export function sessionCan(
  session: SessionView,
  roles: readonly RoleRecord[],
  capability: Capability,
): boolean {
  if (session.staff === null) return session.owner;
  const role = roles.find((item) => item.id === session.staff?.roleId);
  if (role === undefined) return false;
  return hasCapability(role, capability);
}

export function useWords(): PracticeWords {
  const { preferences } = useWork();
  return practiceWords(preferences);
}
