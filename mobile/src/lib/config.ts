import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string; eas?: { projectId?: string } };

export const API_URL = (extra.apiUrl ?? "https://optimus.lancehawks.com").replace(/\/$/, "");

export const EAS_PROJECT_ID: string | undefined = extra.eas?.projectId ?? Constants.easConfig?.projectId;
