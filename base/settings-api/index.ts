export type SettingSchema = {
  key: string;
  label: string;
  type: "boolean" | "number" | "string" | "select";
  default: unknown;
  description?: string;
  options?: Array<{ label: string; value: string | number }>;
};

export type SettingsApi = {
  register(schema: SettingSchema): { dispose(): void };
  get<T>(key: string, fallback: T): T;
  set<T>(key: string, value: T): Promise<void>;
};
