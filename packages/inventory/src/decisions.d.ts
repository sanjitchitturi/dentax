export interface Decision {
  priority: number;
  kind: string;
  title: string;
  detail: string;
  action: string;
  form: string;
  record: string;
}
export function decisions(state: unknown, today?: string): Decision[];
